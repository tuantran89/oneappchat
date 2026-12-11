import {
  ActionResult,
  NativeChatMessage,
  NativeConnectorStatus,
  SlackConnectorConfigInput,
  SlackConnectorConfigInputSchema,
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

/** Default Slack Web API base URL. */
export const DEFAULT_SLACK_API_BASE_URL = 'https://slack.com/api';

const VAULT_KEY = 'slack';

/** Configuration and dependency injection options for `SlackNativeConnector`. */
export interface SlackConnectorOptions {
  vault: CredentialVault;
  searchStore: Pick<SqliteSearchStore, 'upsertNativeMessage' | 'clearConnectorMessages'>;
  callbacks?: NativeConnectorCallbacks;
  fetchImpl?: typeof fetch;
  apiBaseUrl?: string;
  pollIntervalMs?: number;
  pollErrorBaseDelayMs?: number;
  pollErrorMaxDelayMs?: number;
}

interface StoredSlackCredentials {
  token: string;
  appToken?: string;
  linkedServiceId: string | null;
}

interface SlackAuthTestResponse {
  ok: boolean;
  error?: string;
  team?: string;
  user?: string;
  user_id?: string;
}

interface SlackConversation {
  id: string;
  name?: string;
  is_im?: boolean;
  user?: string;
}

interface SlackConversationsListResponse {
  ok: boolean;
  error?: string;
  channels?: SlackConversation[];
}

interface SlackMessage {
  ts: string;
  text?: string;
  user?: string;
  username?: string;
  bot_id?: string;
  subtype?: string;
}

interface SlackHistoryResponse {
  ok: boolean;
  error?: string;
  messages?: SlackMessage[];
}

interface SlackPostMessageResponse {
  ok: boolean;
  error?: string;
  ts?: string;
  channel?: string;
}

/**
 * Resolves a human-readable channel or DM title from a Slack conversation record.
 *
 * @param channel - Slack conversation object.
 * @returns Friendly chat title.
 */
function resolveSlackChatTitle(channel: SlackConversation): string {
  if (channel.name && channel.name.trim()) {
    return `#${channel.name.trim()}`;
  }
  if (channel.is_im && channel.user) {
    return `DM (${channel.user})`;
  }
  return `Slack ${channel.id}`;
}

/**
 * Native Slack Web API connector supporting both Bot (`xoxb-`) and User (`xoxp-`) tokens.
 * Verifies identity via `auth.test`, ingests public/private channels and DMs into SQLite FTS5,
 * polls deltas cleanly, and sends replies via `chat.postMessage`.
 */
export class SlackNativeConnector implements NativeConnector {
  public readonly id = 'slack' as const;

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

  private activeAppToken: string | null = null;

  private selfUserId: string | null = null;

  private pollAbortController: AbortController | null = null;

  private pollPromise: Promise<void> | null = null;

  private readonly channelCursors = new Map<string, string>();

  private readonly seenMessageIds = new Set<string>();

  private readonly channelTitles = new Map<string, string>();

  /**
   * Creates a new SlackNativeConnector instance.
   *
   * @param options - Vault, SQLite search store, callbacks, and optional transport overrides.
   */
  constructor(options: SlackConnectorOptions) {
    this.vault = options.vault;
    this.searchStore = options.searchStore;
    this.callbacks = options.callbacks ?? {};
    this.fetchImpl = options.fetchImpl ?? fetch;
    this.apiBaseUrl = (options.apiBaseUrl ?? DEFAULT_SLACK_API_BASE_URL).replace(/\/+$/, '');
    this.pollIntervalMs = options.pollIntervalMs ?? 8000;
    this.pollErrorBaseDelayMs = options.pollErrorBaseDelayMs ?? 1000;
    this.pollErrorMaxDelayMs = options.pollErrorMaxDelayMs ?? 30_000;
    this.status = createInitialConnectorStatus('slack');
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
   * Validates Slack credentials via `auth.test`, persists encrypted secrets in `CredentialVault`,
   * syncs recent channel/DM messages, and starts delta polling.
   *
   * @param rawInput - Slack connector configuration payload.
   * @returns Updated NativeConnectorStatus snapshot.
   */
  public async connect(rawInput: unknown): Promise<NativeConnectorStatus> {
    let input: SlackConnectorConfigInput;
    try {
      input = SlackConnectorConfigInputSchema.parse(rawInput);
    } catch (error) {
      return this.setStatus({
        state: 'error',
        authStep: 'none',
        error: error instanceof Error ? error.message : 'Invalid Slack connector input.',
      });
    }

    await this.stopPolling();

    const token = input.token.trim();
    const appToken = input.appToken?.trim() || undefined;
    const linkedServiceId = input.linkedServiceId ?? null;

    if (!token || /\s/.test(token)) {
      return this.setStatus({
        state: 'error',
        accountLabel: null,
        username: null,
        authStep: 'none',
        error: 'Slack token is required and must not contain whitespace.',
      });
    }

    this.setStatus({
      state: 'connecting',
      linkedServiceId,
      authStep: 'none',
      error: null,
    });

    try {
      const auth = await this.callSlackGet<SlackAuthTestResponse>(token, 'auth.test');
      if (!auth.ok) {
        throw new Error(auth.error ?? 'Slack rejected the provided token.');
      }

      const accountLabel = auth.team
        ? `${auth.user ?? 'Slack'} (${auth.team})`
        : (auth.user ?? 'Slack');
      const username = auth.user ? `@${auth.user}` : null;

      this.vault.saveSecret<StoredSlackCredentials>(VAULT_KEY, {
        token,
        appToken,
        linkedServiceId,
      });

      this.activeToken = token;
      this.activeAppToken = appToken ?? null;
      this.selfUserId = auth.user_id ?? null;
      this.channelCursors.clear();
      this.seenMessageIds.clear();
      this.channelTitles.clear();

      const connected = this.setStatus({
        state: 'connected',
        accountLabel,
        username,
        linkedServiceId,
        lastSyncAt: new Date().toISOString(),
        authStep: 'none',
        error: null,
      });

      await this.syncConversations(token);
      this.startPolling(token);
      return connected;
    } catch (error) {
      const rawMessage =
        error instanceof Error ? error.message : 'Failed to connect to Slack Web API.';
      return this.setStatus({
        state: 'error',
        accountLabel: null,
        username: null,
        authStep: 'none',
        error: redactSecrets(rawMessage, [token, appToken]),
      });
    }
  }

  /**
   * Restores a previously connected Slack session from encrypted vault storage.
   *
   * @returns Resulting NativeConnectorStatus snapshot.
   */
  public async reconnectFromVault(): Promise<NativeConnectorStatus> {
    const stored = this.vault.readSecret<StoredSlackCredentials>(VAULT_KEY);
    if (!stored) {
      return this.getStatus();
    }
    return this.connect(stored);
  }

  /**
   * Disconnects the Slack connector, cancels polling, and deletes stored vault credentials.
   *
   * @returns Disconnected NativeConnectorStatus snapshot.
   */
  public async disconnect(): Promise<NativeConnectorStatus> {
    await this.stopPolling();
    this.activeToken = null;
    this.activeAppToken = null;
    this.selfUserId = null;
    this.channelCursors.clear();
    this.seenMessageIds.clear();
    this.channelTitles.clear();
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
   * Sends a message to a Slack channel or DM via `chat.postMessage` and indexes it locally.
   *
   * @param chatId - Destination Slack channel or DM ID.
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
      return { ok: false, error: 'Slack connector is not connected.' };
    }

    const token = this.activeToken;
    try {
      const response = await this.fetchImpl(`${this.apiBaseUrl}/chat.postMessage`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json; charset=utf-8',
        },
        body: JSON.stringify({
          channel: cleanChatId,
          text: cleanText,
        }),
      });

      if (!response.ok) {
        return {
          ok: false,
          error: `Slack chat.postMessage failed with HTTP ${response.status}.`,
        };
      }

      const payload = (await response.json()) as SlackPostMessageResponse;
      if (!payload.ok) {
        return {
          ok: false,
          error: redactSecrets(payload.error ?? 'Slack rejected the outgoing message.', [
            token,
            this.activeAppToken,
          ]),
        };
      }

      const ts = payload.ts ?? String(Date.now() / 1000);
      const messageId = `slack:${cleanChatId}:${ts}`;
      const outgoingMsg: NativeChatMessage = {
        id: messageId,
        connectorId: 'slack',
        chatId: cleanChatId,
        chatTitle: this.channelTitles.get(cleanChatId) ?? cleanChatId,
        senderName: this.status.accountLabel ?? 'You',
        text: cleanText,
        timestamp: toIsoTimestamp(ts),
        outgoing: true,
      };

      this.seenMessageIds.add(messageId);
      this.channelCursors.set(cleanChatId, ts);
      this.searchStore.upsertNativeMessage(outgoingMsg, this.status.linkedServiceId);
      this.status = { ...this.status, lastSyncAt: new Date().toISOString() };
      this.callbacks.onMessage?.({ ...outgoingMsg }, this.status.linkedServiceId);
      return { ok: true };
    } catch (error) {
      const rawMessage = error instanceof Error ? error.message : 'Failed to send Slack message.';
      return { ok: false, error: redactSecrets(rawMessage, [token, this.activeAppToken]) };
    }
  }

  /** Stops active polling cleanly on app shutdown without erasing vault credentials. */
  public async dispose(): Promise<void> {
    await this.stopPolling();
    this.activeToken = null;
    this.activeAppToken = null;
  }

  /** Performs an authenticated Slack Web API GET request. */
  private async callSlackGet<T>(
    token: string,
    methodPath: string,
    signal?: AbortSignal,
  ): Promise<T> {
    const response = await this.fetchImpl(`${this.apiBaseUrl}/${methodPath}`, {
      method: 'GET',
      headers: {
        Authorization: `Bearer ${token}`,
      },
      signal,
    });
    if (!response.ok) {
      throw new Error(`Slack ${methodPath.split('?')[0]} failed with HTTP ${response.status}.`);
    }
    return (await response.json()) as T;
  }

  /** Lists accessible Slack conversations and ingests new messages per channel. */
  private async syncConversations(token: string, signal?: AbortSignal): Promise<void> {
    const list = await this.callSlackGet<SlackConversationsListResponse>(
      token,
      'conversations.list?types=public_channel,private_channel,im,mpim&limit=25',
      signal,
    );
    if (!list.ok) {
      throw new Error(list.error ?? 'Slack conversations.list failed.');
    }

    const channels = list.channels ?? [];
    const syncTasks = channels.map(async (channel) => {
      if (signal?.aborted) {
        return;
      }
      const chatTitle = resolveSlackChatTitle(channel);
      this.channelTitles.set(channel.id, chatTitle);

      const cursor = this.channelCursors.get(channel.id);
      const historyQuery = cursor
        ? `conversations.history?channel=${encodeURIComponent(channel.id)}&oldest=${encodeURIComponent(cursor)}&limit=15`
        : `conversations.history?channel=${encodeURIComponent(channel.id)}&limit=15`;

      let history: SlackHistoryResponse;
      try {
        history = await this.callSlackGet<SlackHistoryResponse>(token, historyQuery, signal);
      } catch {
        return;
      }
      if (!history.ok || !Array.isArray(history.messages)) {
        return;
      }

      let newestTs = cursor ?? '';
      const ordered = [...history.messages].reverse();
      ordered.forEach((msg) => {
        const text = (msg.text ?? '').trim();
        if (!text || !msg.ts) {
          return;
        }
        if (msg.ts > newestTs) {
          newestTs = msg.ts;
        }
        const messageId = `slack:${channel.id}:${msg.ts}`;
        if (this.seenMessageIds.has(messageId)) {
          return;
        }
        this.seenMessageIds.add(messageId);

        const normalized: NativeChatMessage = {
          id: messageId,
          connectorId: 'slack',
          chatId: channel.id,
          chatTitle,
          senderName: msg.username || msg.user || 'Slack User',
          text,
          timestamp: toIsoTimestamp(msg.ts),
          outgoing: Boolean(this.selfUserId && msg.user === this.selfUserId),
        };

        this.searchStore.upsertNativeMessage(normalized, this.status.linkedServiceId);
        this.status = { ...this.status, lastSyncAt: new Date().toISOString() };
        this.callbacks.onMessage?.({ ...normalized }, this.status.linkedServiceId);
      });

      if (newestTs) {
        this.channelCursors.set(channel.id, newestTs);
      }
    });

    await Promise.all(syncTasks);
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
      task: (signal) => this.syncConversations(token, signal),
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
        // Polling errors are contained within the loop.
      }
      this.pollPromise = null;
    }
  }

  /** Updates internal status and emits a defensive snapshot to status listeners. */
  private setStatus(patch: Partial<NativeConnectorStatus>): NativeConnectorStatus {
    this.status = {
      ...this.status,
      ...patch,
      connectorId: 'slack',
    };
    const snapshot = this.getStatus();
    this.callbacks.onStatusChanged?.(snapshot);
    return snapshot;
  }
}
