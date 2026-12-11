import {
  ActionResult,
  DiscordConnectorConfigInput,
  DiscordConnectorConfigInputSchema,
  NativeChatMessage,
  NativeConnectorStatus,
} from '@onechat/shared';
import type { SqliteSearchStore } from '../search/sqlite-store';
import {
  createInitialConnectorStatus,
  redactSecrets,
  runAbortablePollLoop,
  toIsoTimestamp,
} from './connector-utils';
import type { CredentialVault } from './credential-vault';
import type { NativeConnector, NativeConnectorCallbacks } from './types';

/** Default Discord REST API v10 base URL. */
export const DEFAULT_DISCORD_API_BASE_URL = 'https://discord.com/api/v10';

const VAULT_KEY = 'discord';
const DISCORD_TEXT_CHANNEL_TYPES = new Set([0, 5]);

/** Configuration and dependency injection options for `DiscordNativeConnector`. */
export interface DiscordConnectorOptions {
  vault: CredentialVault;
  searchStore: Pick<SqliteSearchStore, 'upsertNativeMessage' | 'clearConnectorMessages'>;
  callbacks?: NativeConnectorCallbacks;
  fetchImpl?: typeof fetch;
  apiBaseUrl?: string;
  pollIntervalMs?: number;
  pollErrorBaseDelayMs?: number;
  pollErrorMaxDelayMs?: number;
}

interface StoredDiscordCredentials {
  botToken: string;
  channelIds?: string[];
  linkedServiceId: string | null;
}

interface DiscordUser {
  id: string;
  username: string;
  global_name?: string | null;
  bot?: boolean;
}

interface DiscordGuild {
  id: string;
  name: string;
}

interface DiscordChannel {
  id: string;
  name?: string;
  type?: number;
}

interface DiscordMessage {
  id: string;
  channel_id?: string;
  content?: string;
  timestamp?: string;
  author?: DiscordUser;
  attachments?: Array<{ filename?: string }>;
}

/**
 * Compares two Discord snowflake IDs numerically so delta polling tracks the highest ID.
 *
 * @param a - First snowflake string.
 * @param b - Second snowflake string.
 * @returns `true` if `a` is strictly newer than `b`.
 */
function isSnowflakeNewer(a: string, b: string | undefined): boolean {
  if (!b) {
    return true;
  }
  if (a.length !== b.length) {
    return a.length > b.length;
  }
  return a > b;
}

/**
 * Native official Discord Bot API v10 connector.
 * Enforces `user.bot === true` on `/users/@me` (failing closed on user tokens),
 * discovers accessible text channels, ingests recent messages into SQLite FTS5,
 * polls deltas cleanly, and sends replies via `/channels/{id}/messages`.
 */
export class DiscordNativeConnector implements NativeConnector {
  public readonly id = 'discord' as const;

  private readonly vault: CredentialVault;

  private readonly searchStore: Pick<
    SqliteSearchStore,
    'upsertNativeMessage' | 'clearConnectorMessages'
  >;

  private readonly callbacks: NativeConnectorCallbacks;

  private readonly fetchImpl: typeof fetch;

  private readonly apiBaseUrl: string;

  private readonly pollIntervalMs: number;

  private readonly pollErrorBaseDelayMs: number;

  private readonly pollErrorMaxDelayMs: number;

  private status: NativeConnectorStatus;

  private activeToken: string | null = null;

  private configuredChannelIds: string[] | undefined;

  private botUserId: string | null = null;

  private pollAbortController: AbortController | null = null;

  private pollPromise: Promise<void> | null = null;

  private readonly lastMessageByChannel = new Map<string, string>();

  private readonly channelTitles = new Map<string, string>();

  private readonly seenMessageIds = new Set<string>();

  /**
   * Creates a new DiscordNativeConnector instance.
   *
   * @param options - Vault, SQLite search store, callbacks, and optional transport overrides.
   */
  constructor(options: DiscordConnectorOptions) {
    this.vault = options.vault;
    this.searchStore = options.searchStore;
    this.callbacks = options.callbacks ?? {};
    this.fetchImpl = options.fetchImpl ?? fetch;
    this.apiBaseUrl = (options.apiBaseUrl ?? DEFAULT_DISCORD_API_BASE_URL).replace(/\/+$/, '');
    this.pollIntervalMs = options.pollIntervalMs ?? 8000;
    this.pollErrorBaseDelayMs = options.pollErrorBaseDelayMs ?? 1000;
    this.pollErrorMaxDelayMs = options.pollErrorMaxDelayMs ?? 30_000;
    this.status = createInitialConnectorStatus('discord');
  }

  /**
   * Returns a defensive snapshot of the connector's current lifecycle status.
   *
   * @returns Current NativeConnectorStatus.
   */
  public getStatus(): NativeConnectorStatus {
    return { ...this.status };
  }

  /**
   * Authenticates an official Discord Bot token against `/users/@me` (`user.bot === true`),
   * stores encrypted secrets in `CredentialVault`, syncs text channels, and starts delta polling.
   *
   * @param rawInput - Discord connector configuration payload.
   * @returns Updated NativeConnectorStatus snapshot.
   */
  public async connect(rawInput: unknown): Promise<NativeConnectorStatus> {
    let input: DiscordConnectorConfigInput;
    try {
      input = DiscordConnectorConfigInputSchema.parse(rawInput);
    } catch (error) {
      return this.setStatus({
        state: 'error',
        authStep: 'none',
        error: error instanceof Error ? error.message : 'Invalid Discord connector input.',
      });
    }

    await this.stopPolling();

    const cleanToken = input.botToken
      .trim()
      .replace(/^Bot\s+/i, '')
      .trim();
    const linkedServiceId = input.linkedServiceId ?? null;
    if (!cleanToken || /\s/.test(cleanToken)) {
      return this.setStatus({
        state: 'error',
        accountLabel: null,
        username: null,
        authStep: 'none',
        error: 'Valid Discord botToken is required without internal whitespace.',
      });
    }

    this.setStatus({
      state: 'connecting',
      linkedServiceId,
      authStep: 'none',
      error: null,
    });

    try {
      const response = await this.fetchImpl(`${this.apiBaseUrl}/users/@me`, {
        method: 'GET',
        headers: {
          Authorization: `Bot ${cleanToken}`,
        },
      });

      if (!response.ok) {
        if (response.status === 401 || response.status === 403) {
          throw new Error(
            'Discord rejected the credentials. Only official Discord Bot tokens are supported.',
          );
        }
        throw new Error(`Discord /users/@me failed with HTTP ${response.status}.`);
      }

      const user = (await response.json()) as DiscordUser;
      if (user.bot !== true) {
        throw new Error(
          'Only official Discord Bot tokens are supported; personal user accounts are not allowed.',
        );
      }

      const accountLabel = user.global_name?.trim() || user.username || 'Discord Bot';
      const username = user.username ? `@${user.username}` : null;

      this.vault.saveSecret<StoredDiscordCredentials>(VAULT_KEY, {
        botToken: cleanToken,
        channelIds: input.channelIds,
        linkedServiceId,
      });

      this.activeToken = cleanToken;
      this.configuredChannelIds = input.channelIds;
      this.botUserId = user.id;
      this.lastMessageByChannel.clear();
      this.channelTitles.clear();
      this.seenMessageIds.clear();

      const connected = this.setStatus({
        state: 'connected',
        accountLabel,
        username,
        linkedServiceId,
        lastSyncAt: new Date().toISOString(),
        authStep: 'none',
        error: null,
      });

      await this.syncChannels(cleanToken);
      this.startPolling(cleanToken);
      return connected;
    } catch (error) {
      const rawMessage =
        error instanceof Error ? error.message : 'Failed to connect to Discord API.';
      return this.setStatus({
        state: 'error',
        accountLabel: null,
        username: null,
        authStep: 'none',
        error: redactSecrets(rawMessage, [cleanToken]),
      });
    }
  }

  /**
   * Restores a previously connected Discord Bot session from encrypted vault storage.
   *
   * @returns Resulting NativeConnectorStatus snapshot.
   */
  public async reconnectFromVault(): Promise<NativeConnectorStatus> {
    const stored = this.vault.readSecret<StoredDiscordCredentials>(VAULT_KEY);
    if (!stored) {
      return this.getStatus();
    }
    return this.connect(stored);
  }

  /**
   * Disconnects the Discord connector, stops polling, and clears vault credentials.
   *
   * @returns Disconnected NativeConnectorStatus snapshot.
   */
  public async disconnect(): Promise<NativeConnectorStatus> {
    await this.stopPolling();
    this.activeToken = null;
    this.configuredChannelIds = undefined;
    this.botUserId = null;
    this.lastMessageByChannel.clear();
    this.channelTitles.clear();
    this.seenMessageIds.clear();
    this.vault.deleteSecret(VAULT_KEY);

    return this.setStatus({
      state: 'disconnected',
      accountLabel: null,
      username: null,
      linkedServiceId: null,
      lastSyncAt: null,
      authStep: 'none',
      error: null,
    });
  }

  /**
   * Sends a message to a Discord channel via `POST /channels/{chatId}/messages`.
   *
   * @param chatId - Destination Discord channel ID.
   * @param text - Non-empty message text.
   * @returns ActionResult indicating delivery success or error.
   */
  public async sendMessage(chatId: string, text: string): Promise<ActionResult> {
    const cleanChatId = chatId.trim();
    const cleanText = text.trim();
    if (!cleanChatId || !cleanText) {
      return { ok: false, error: 'chatId and non-empty text are required.' };
    }
    if (this.status.state !== 'connected' || !this.activeToken) {
      return { ok: false, error: 'Discord connector is not connected.' };
    }

    const token = this.activeToken;
    try {
      const response = await this.fetchImpl(
        `${this.apiBaseUrl}/channels/${encodeURIComponent(cleanChatId)}/messages`,
        {
          method: 'POST',
          headers: {
            Authorization: `Bot ${token}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({ content: cleanText }),
        },
      );

      if (!response.ok) {
        return {
          ok: false,
          error: `Discord sendMessage failed with HTTP ${response.status}.`,
        };
      }

      const sent = (await response.json()) as DiscordMessage;
      const messageId = `discord:${cleanChatId}:${sent.id ?? Date.now()}`;
      if (sent.id) {
        this.lastMessageByChannel.set(cleanChatId, sent.id);
      }
      this.seenMessageIds.add(messageId);

      const outgoingMsg: NativeChatMessage = {
        id: messageId,
        connectorId: 'discord',
        chatId: cleanChatId,
        chatTitle: this.channelTitles.get(cleanChatId) ?? `Channel ${cleanChatId}`,
        senderName: this.status.accountLabel ?? 'Discord Bot',
        text: sent.content?.trim() || cleanText,
        timestamp: toIsoTimestamp(sent.timestamp),
        outgoing: true,
      };

      this.searchStore.upsertNativeMessage(outgoingMsg, this.status.linkedServiceId);
      this.status = { ...this.status, lastSyncAt: new Date().toISOString() };
      this.callbacks.onMessage?.({ ...outgoingMsg }, this.status.linkedServiceId);
      return { ok: true };
    } catch (error) {
      const rawMessage = error instanceof Error ? error.message : 'Failed to send Discord message.';
      return { ok: false, error: redactSecrets(rawMessage, [token]) };
    }
  }

  /** Stops active polling cleanly on app shutdown without erasing vault credentials. */
  public async dispose(): Promise<void> {
    await this.stopPolling();
    this.activeToken = null;
  }

  /** Performs an authenticated Discord Bot API GET request. */
  private async callDiscordGet<T>(
    token: string,
    endpoint: string,
    signal?: AbortSignal,
  ): Promise<T> {
    const response = await this.fetchImpl(`${this.apiBaseUrl}${endpoint}`, {
      method: 'GET',
      headers: {
        Authorization: `Bot ${token}`,
      },
      signal,
    });
    if (!response.ok) {
      throw new Error(`Discord ${endpoint.split('?')[0]} failed with HTTP ${response.status}.`);
    }
    return (await response.json()) as T;
  }

  /** Resolves accessible text channel IDs and titles from config or bot guilds. */
  private async resolveTargetChannels(
    token: string,
    signal?: AbortSignal,
  ): Promise<Array<{ id: string; title: string }>> {
    if (this.configuredChannelIds && this.configuredChannelIds.length > 0) {
      const explicitChannels = await Promise.all(
        this.configuredChannelIds.map(async (channelId) => {
          const cached = this.channelTitles.get(channelId);
          if (cached) {
            return { id: channelId, title: cached };
          }
          try {
            const ch = await this.callDiscordGet<DiscordChannel>(
              token,
              `/channels/${encodeURIComponent(channelId)}`,
              signal,
            );
            const title = ch.name ? `#${ch.name}` : `Channel ${channelId}`;
            this.channelTitles.set(channelId, title);
            return { id: channelId, title };
          } catch {
            return { id: channelId, title: `Channel ${channelId}` };
          }
        }),
      );
      return explicitChannels;
    }

    const guilds = await this.callDiscordGet<DiscordGuild[]>(token, '/users/@me/guilds', signal);
    const channelGroups = await Promise.all(
      guilds.slice(0, 10).map(async (guild) => {
        try {
          const channels = await this.callDiscordGet<DiscordChannel[]>(
            token,
            `/guilds/${encodeURIComponent(guild.id)}/channels`,
            signal,
          );
          return channels
            .filter((ch) => DISCORD_TEXT_CHANNEL_TYPES.has(ch.type ?? -1))
            .map((ch) => {
              const title = ch.name ? `#${ch.name} (${guild.name})` : `${guild.name} (${ch.id})`;
              this.channelTitles.set(ch.id, title);
              return { id: ch.id, title };
            });
        } catch {
          return [];
        }
      }),
    );

    return channelGroups.flat();
  }

  /** Syncs recent messages across all accessible Discord channels. */
  private async syncChannels(token: string, signal?: AbortSignal): Promise<void> {
    const targets = await this.resolveTargetChannels(token, signal);
    await Promise.all(
      targets.map(async ({ id: channelId, title: chatTitle }) => {
        if (signal?.aborted) {
          return;
        }
        const afterId = this.lastMessageByChannel.get(channelId);
        const query = afterId
          ? `/channels/${encodeURIComponent(channelId)}/messages?after=${encodeURIComponent(afterId)}&limit=15`
          : `/channels/${encodeURIComponent(channelId)}/messages?limit=15`;

        let messages: DiscordMessage[];
        try {
          messages = await this.callDiscordGet<DiscordMessage[]>(token, query, signal);
        } catch {
          return;
        }
        if (!Array.isArray(messages)) {
          return;
        }

        let highestId = afterId;
        const chronological = [...messages].reverse();
        chronological.forEach((msg) => {
          const fallbackAttachment = msg.attachments?.[0]?.filename
            ? `[Attachment: ${msg.attachments[0].filename}]`
            : '';
          const text = (msg.content ?? '').trim() || fallbackAttachment;
          if (!text || !msg.id) {
            return;
          }

          if (isSnowflakeNewer(msg.id, highestId)) {
            highestId = msg.id;
          }

          const messageId = `discord:${channelId}:${msg.id}`;
          if (this.seenMessageIds.has(messageId)) {
            return;
          }
          this.seenMessageIds.add(messageId);

          const senderName =
            msg.author?.global_name?.trim() || msg.author?.username || 'Discord User';
          const normalized: NativeChatMessage = {
            id: messageId,
            connectorId: 'discord',
            chatId: channelId,
            chatTitle,
            senderName,
            text,
            timestamp: toIsoTimestamp(msg.timestamp),
            outgoing: Boolean(this.botUserId && msg.author?.id === this.botUserId),
          };

          this.searchStore.upsertNativeMessage(normalized, this.status.linkedServiceId);
          this.status = { ...this.status, lastSyncAt: new Date().toISOString() };
          this.callbacks.onMessage?.({ ...normalized }, this.status.linkedServiceId);
        });

        if (highestId) {
          this.lastMessageByChannel.set(channelId, highestId);
        }
      }),
    );
  }

  /** Starts the background abortable delta-polling loop. */
  private startPolling(token: string): void {
    const controller = new AbortController();
    this.pollAbortController = controller;
    this.pollPromise = runAbortablePollLoop({
      signal: controller.signal,
      pollIntervalMs: this.pollIntervalMs,
      errorBaseDelayMs: this.pollErrorBaseDelayMs,
      errorMaxDelayMs: this.pollErrorMaxDelayMs,
      task: (signal) => this.syncChannels(token, signal),
    });
  }

  /** Cancels any active polling loop and awaits its completion. */
  private async stopPolling(): Promise<void> {
    if (this.pollAbortController) {
      this.pollAbortController.abort();
      this.pollAbortController = null;
    }
    if (this.pollPromise) {
      try {
        await this.pollPromise;
      } catch {
        // Polling errors are handled inside runAbortablePollLoop.
      }
      this.pollPromise = null;
    }
  }

  /** Updates internal status and notifies listeners. */
  private setStatus(patch: Partial<NativeConnectorStatus>): NativeConnectorStatus {
    this.status = {
      ...this.status,
      ...patch,
      connectorId: 'discord',
    };
    const snapshot = this.getStatus();
    this.callbacks.onStatusChanged?.(snapshot);
    return snapshot;
  }
}
