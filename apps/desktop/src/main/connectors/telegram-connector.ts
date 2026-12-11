import {
  ActionResult,
  NativeChatMessage,
  NativeConnectorStatus,
  TelegramConnectorConfigInput,
  TelegramConnectorConfigInputSchema,
} from '@onechat/shared';
import type { SqliteSearchStore } from '../search/sqlite-store';
import type { CredentialVault } from './credential-vault';
import type { NativeConnector, NativeConnectorCallbacks } from './types';

/** Default official Telegram Bot API endpoint. */
export const DEFAULT_TELEGRAM_API_BASE_URL = 'https://api.telegram.org';

const VAULT_KEY = 'telegram';

/** Optional pluggable MTProto transport interface for future Telegram user-session support. */
export interface TelegramMtprotoTransport {
  connect: (
    input: TelegramConnectorConfigInput,
  ) => Promise<{ accountLabel: string; username: string | null }>;
  disconnect: () => Promise<void>;
  sendMessage: (chatId: string, text: string) => Promise<ActionResult>;
}

/** Configuration and dependency injection options for `TelegramNativeConnector`. */
export interface TelegramConnectorOptions {
  vault: CredentialVault;
  searchStore: Pick<SqliteSearchStore, 'upsertNativeMessage' | 'clearConnectorMessages'>;
  callbacks?: NativeConnectorCallbacks;
  fetchImpl?: typeof fetch;
  pollTimeoutSeconds?: number;
  pollErrorBaseDelayMs?: number;
  pollErrorMaxDelayMs?: number;
  mtprotoTransport?: TelegramMtprotoTransport;
}

interface StoredTelegramCredentials {
  botToken?: string;
  apiBaseUrl: string;
  linkedServiceId: string | null;
  apiId?: number;
  apiHash?: string;
  sessionString?: string;
}

interface TelegramApiResponse<T> {
  ok: boolean;
  result?: T;
  description?: string;
}

interface TelegramUser {
  id: number;
  first_name?: string;
  last_name?: string;
  username?: string;
}

interface TelegramChat {
  id: number | string;
  title?: string;
  first_name?: string;
  last_name?: string;
  username?: string;
}

interface TelegramMessage {
  message_id: number;
  date?: number;
  text?: string;
  caption?: string;
  from?: TelegramUser;
  chat: TelegramChat;
}

interface TelegramUpdate {
  update_id: number;
  message?: TelegramMessage;
  edited_message?: TelegramMessage;
  channel_post?: TelegramMessage;
}

/**
 * Waits for `delayMs` milliseconds, resolving immediately if `signal` aborts.
 *
 * @param delayMs - Backoff duration in milliseconds.
 * @param signal - AbortSignal cancelling the sleep.
 */
function abortableDelay(delayMs: number, signal: AbortSignal): Promise<void> {
  if (signal.aborted || delayMs <= 0) {
    return Promise.resolve();
  }
  return new Promise((resolve) => {
    let timer: NodeJS.Timeout;
    const onAbort = (): void => {
      clearTimeout(timer);
      resolve();
    };
    timer = setTimeout(() => {
      signal.removeEventListener('abort', onAbort);
      resolve();
    }, delayMs);
    if (typeof timer.unref === 'function') {
      timer.unref();
    }
    signal.addEventListener('abort', onAbort, { once: true });
  });
}

/**
 * Redacts any occurrence of a bot token from an error string before surfacing it.
 *
 * @param message - Raw error message.
 * @param botToken - Sensitive token to scrub.
 * @returns Redacted error string.
 */
function redactToken(message: string, botToken?: string): string {
  if (!botToken) {
    return message;
  }
  return message.split(botToken).join('[REDACTED]');
}

/**
 * Resolves a human-readable display name for a Telegram chat object.
 *
 * @param chat - Telegram chat payload.
 * @returns Friendly chat title.
 */
function resolveChatTitle(chat: TelegramChat): string {
  if (chat.title && chat.title.trim()) {
    return chat.title.trim();
  }
  const fullName = [chat.first_name, chat.last_name].filter(Boolean).join(' ').trim();
  if (fullName) {
    return fullName;
  }
  if (chat.username) {
    return `@${chat.username}`;
  }
  return `Chat ${chat.id}`;
}

/**
 * Resolves a human-readable display name for a Telegram sender object.
 *
 * @param from - Optional Telegram user payload.
 * @param fallback - Fallback label when `from` is absent (e.g., channel posts).
 * @returns Sender display name.
 */
function resolveSenderName(from: TelegramUser | undefined, fallback: string): string {
  if (!from) {
    return fallback;
  }
  const fullName = [from.first_name, from.last_name].filter(Boolean).join(' ').trim();
  if (fullName) {
    return fullName;
  }
  if (from.username) {
    return `@${from.username}`;
  }
  return fallback;
}

/**
 * Zero-bloat native Telegram connector supporting the official Telegram Bot HTTP Long-Poll API
 * (`getMe`, `getUpdates`, `sendMessage`) plus an optional pluggable `TelegramMtprotoTransport`.
 * Credentials are stored exclusively in OS-encrypted `CredentialVault`.
 */
export class TelegramNativeConnector implements NativeConnector {
  public readonly id = 'telegram' as const;

  private readonly vault: CredentialVault;

  private readonly searchStore: Pick<
    SqliteSearchStore,
    'upsertNativeMessage' | 'clearConnectorMessages'
  >;

  private readonly callbacks: NativeConnectorCallbacks;

  private readonly fetchImpl: typeof fetch;

  private readonly pollTimeoutSeconds: number;

  private readonly pollErrorBaseDelayMs: number;

  private readonly pollErrorMaxDelayMs: number;

  private readonly mtprotoTransport?: TelegramMtprotoTransport;

  private status: NativeConnectorStatus;

  private activeToken: string | null = null;

  private activeApiBaseUrl: string = DEFAULT_TELEGRAM_API_BASE_URL;

  private usingMtproto: boolean = false;

  private pollAbortController: AbortController | null = null;

  private pollPromise: Promise<void> | null = null;

  private updateOffset: number = 0;

  /**
   * Creates a new TelegramNativeConnector instance.
   *
   * @param options - Vault, SQLite search store, callbacks, and optional transport overrides.
   */
  constructor(options: TelegramConnectorOptions) {
    this.vault = options.vault;
    this.searchStore = options.searchStore;
    this.callbacks = options.callbacks ?? {};
    this.fetchImpl = options.fetchImpl ?? fetch;
    this.pollTimeoutSeconds = options.pollTimeoutSeconds ?? 15;
    this.pollErrorBaseDelayMs = options.pollErrorBaseDelayMs ?? 1000;
    this.pollErrorMaxDelayMs = options.pollErrorMaxDelayMs ?? 30_000;
    this.mtprotoTransport = options.mtprotoTransport;

    this.status = {
      connectorId: 'telegram',
      state: 'disconnected',
      accountLabel: null,
      username: null,
      linkedServiceId: null,
      lastSyncAt: null,
      error: null,
    };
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
   * Validates Telegram credentials, persists them inside OS-encrypted `CredentialVault`,
   * and starts background message ingestion.
   *
   * @param rawInput - Telegram connector configuration input.
   * @returns Resulting NativeConnectorStatus snapshot.
   */
  public async connect(rawInput: unknown): Promise<NativeConnectorStatus> {
    let input: TelegramConnectorConfigInput;
    try {
      input = TelegramConnectorConfigInputSchema.parse(rawInput);
    } catch (error) {
      return this.setStatus({
        state: 'error',
        error: error instanceof Error ? error.message : 'Invalid Telegram connector input.',
      });
    }

    await this.stopPolling();

    const apiBaseUrl = (input.apiBaseUrl ?? DEFAULT_TELEGRAM_API_BASE_URL).replace(/\/+$/, '');
    const linkedServiceId = input.linkedServiceId ?? null;

    this.setStatus({
      state: 'connecting',
      linkedServiceId,
      error: null,
    });

    if (!input.botToken && this.mtprotoTransport && input.apiId && input.apiHash) {
      return this.connectWithMtproto(input, apiBaseUrl, linkedServiceId);
    }

    const botToken = input.botToken?.trim();
    if (!botToken) {
      return this.setStatus({
        state: 'error',
        accountLabel: null,
        username: null,
        error: 'Telegram botToken is required.',
      });
    }
    if (/[\s/?#\\]/.test(botToken)) {
      return this.setStatus({
        state: 'error',
        accountLabel: null,
        username: null,
        error: 'Telegram botToken contains invalid path characters.',
      });
    }

    try {
      const meUrl = `${apiBaseUrl}/bot${botToken}/getMe`;
      const response = await this.fetchImpl(meUrl, { method: 'GET' });
      if (!response.ok) {
        throw new Error(`Telegram getMe failed with HTTP ${response.status}.`);
      }

      const payload = (await response.json()) as TelegramApiResponse<TelegramUser>;
      if (!payload.ok || !payload.result) {
        throw new Error(payload.description ?? 'Telegram rejected the provided bot token.');
      }

      const user = payload.result;
      const accountLabel =
        [user.first_name, user.last_name].filter(Boolean).join(' ').trim() ||
        user.username ||
        'Telegram Bot';
      const username = user.username ? `@${user.username}` : null;

      const stored: StoredTelegramCredentials = {
        botToken,
        apiBaseUrl,
        linkedServiceId,
      };
      this.vault.saveSecret(VAULT_KEY, stored);

      this.activeToken = botToken;
      this.activeApiBaseUrl = apiBaseUrl;
      this.usingMtproto = false;

      const connectedStatus = this.setStatus({
        state: 'connected',
        accountLabel,
        username,
        linkedServiceId,
        lastSyncAt: new Date().toISOString(),
        error: null,
      });

      this.startPolling();
      return connectedStatus;
    } catch (error) {
      const rawMessage =
        error instanceof Error ? error.message : 'Failed to connect to Telegram API.';
      return this.setStatus({
        state: 'error',
        accountLabel: null,
        username: null,
        error: redactToken(rawMessage, botToken),
      });
    }
  }

  /**
   * Attempts to restore a previously connected Telegram session from encrypted vault storage.
   *
   * @returns Resulting NativeConnectorStatus snapshot.
   */
  public async reconnectFromVault(): Promise<NativeConnectorStatus> {
    const stored = this.vault.readSecret<StoredTelegramCredentials>(VAULT_KEY);
    if (!stored) {
      return this.getStatus();
    }
    return this.connect(stored);
  }

  /**
   * Disconnects the Telegram connector, cancels active polling, and removes vault credentials.
   *
   * @returns Disconnected NativeConnectorStatus snapshot.
   */
  public async disconnect(): Promise<NativeConnectorStatus> {
    await this.stopPolling();
    if (this.usingMtproto && this.mtprotoTransport) {
      try {
        await this.mtprotoTransport.disconnect();
      } catch {
        // Ignore transport teardown errors during explicit disconnect.
      }
    }

    this.activeToken = null;
    this.usingMtproto = false;
    this.updateOffset = 0;
    this.vault.deleteSecret(VAULT_KEY);

    return this.setStatus({
      state: 'disconnected',
      accountLabel: null,
      username: null,
      linkedServiceId: null,
      lastSyncAt: null,
      error: null,
    });
  }

  /**
   * Sends a native text reply to a Telegram chat and indexes the outgoing message in SQLite.
   *
   * @param chatId - Destination Telegram chat ID.
   * @param text - Non-empty message text.
   * @returns ActionResult indicating delivery success or failure.
   */
  public async sendMessage(chatId: string, text: string): Promise<ActionResult> {
    const cleanChatId = chatId.trim();
    const cleanText = text.trim();
    if (!cleanChatId || !cleanText) {
      return { ok: false, error: 'chatId and non-empty text are required.' };
    }

    if (this.status.state !== 'connected') {
      return { ok: false, error: 'Telegram connector is not connected.' };
    }

    if (this.usingMtproto && this.mtprotoTransport) {
      return this.mtprotoTransport.sendMessage(cleanChatId, cleanText);
    }

    if (!this.activeToken) {
      return { ok: false, error: 'Telegram credentials are not loaded.' };
    }

    const token = this.activeToken;
    try {
      const url = `${this.activeApiBaseUrl}/bot${token}/sendMessage`;
      const response = await this.fetchImpl(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          chat_id: cleanChatId,
          text: cleanText,
        }),
      });

      if (!response.ok) {
        return { ok: false, error: `Telegram sendMessage failed with HTTP ${response.status}.` };
      }

      const payload = (await response.json()) as TelegramApiResponse<TelegramMessage>;
      if (!payload.ok || !payload.result) {
        return {
          ok: false,
          error: payload.description ?? 'Telegram rejected the outgoing message.',
        };
      }

      const sent = payload.result;
      const chatTitle = resolveChatTitle(sent.chat);
      const outgoingMsg: NativeChatMessage = {
        id: `tg:${sent.chat.id}:${sent.message_id}`,
        connectorId: 'telegram',
        chatId: String(sent.chat.id),
        chatTitle,
        senderName: this.status.accountLabel ?? 'You',
        text: sent.text ?? cleanText,
        timestamp: new Date((sent.date ?? Math.floor(Date.now() / 1000)) * 1000).toISOString(),
        outgoing: true,
      };

      this.searchStore.upsertNativeMessage(outgoingMsg, this.status.linkedServiceId);
      this.status = { ...this.status, lastSyncAt: new Date().toISOString() };
      this.callbacks.onMessage?.({ ...outgoingMsg }, this.status.linkedServiceId);
      return { ok: true };
    } catch (error) {
      const rawMessage = error instanceof Error ? error.message : 'Failed to send message.';
      return { ok: false, error: redactToken(rawMessage, token) };
    }
  }

  /** Stops active polling cleanly on app shutdown without erasing vault credentials. */
  public async dispose(): Promise<void> {
    await this.stopPolling();
    this.activeToken = null;
  }

  /** Connects via an injected MTProto transport when configured without a bot token. */
  private async connectWithMtproto(
    input: TelegramConnectorConfigInput,
    apiBaseUrl: string,
    linkedServiceId: string | null,
  ): Promise<NativeConnectorStatus> {
    if (!this.mtprotoTransport) {
      return this.setStatus({ state: 'error', error: 'MTProto transport is not configured.' });
    }
    try {
      const profile = await this.mtprotoTransport.connect(input);
      this.vault.saveSecret(VAULT_KEY, {
        apiBaseUrl,
        linkedServiceId,
        apiId: input.apiId,
        apiHash: input.apiHash,
        sessionString: input.sessionString,
      });
      this.usingMtproto = true;
      this.activeToken = null;
      return this.setStatus({
        state: 'connected',
        accountLabel: profile.accountLabel,
        username: profile.username,
        linkedServiceId,
        lastSyncAt: new Date().toISOString(),
        error: null,
      });
    } catch (error) {
      return this.setStatus({
        state: 'error',
        accountLabel: null,
        username: null,
        error: error instanceof Error ? error.message : 'MTProto connection failed.',
      });
    }
  }

  /** Starts the background `getUpdates` long-polling loop. */
  private startPolling(): void {
    if (!this.activeToken) {
      return;
    }
    const controller = new AbortController();
    this.pollAbortController = controller;
    const token = this.activeToken;
    const apiBaseUrl = this.activeApiBaseUrl;

    this.pollPromise = this.runPollLoop(token, apiBaseUrl, controller.signal);
  }

  /** Cancels any active `getUpdates` poll loop and awaits its termination. */
  private async stopPolling(): Promise<void> {
    if (this.pollAbortController) {
      this.pollAbortController.abort();
      this.pollAbortController = null;
    }
    if (this.pollPromise) {
      try {
        await this.pollPromise;
      } catch {
        // Poll loop exit errors are handled internally.
      }
      this.pollPromise = null;
    }
  }

  /** Continuously polls `getUpdates` with exponential backoff until aborted. */
  private async runPollLoop(token: string, apiBaseUrl: string, signal: AbortSignal): Promise<void> {
    let consecutiveErrors = 0;

    while (!signal.aborted) {
      try {
        const url =
          `${apiBaseUrl}/bot${token}/getUpdates` +
          `?offset=${this.updateOffset}&timeout=${this.pollTimeoutSeconds}`;
        // eslint-disable-next-line no-await-in-loop
        const response = await this.fetchImpl(url, { method: 'GET', signal });
        if (!response.ok) {
          throw new Error(`HTTP ${response.status}`);
        }
        // eslint-disable-next-line no-await-in-loop
        const payload = (await response.json()) as TelegramApiResponse<TelegramUpdate[]>;
        if (!payload.ok || !Array.isArray(payload.result)) {
          throw new Error(payload.description ?? 'Unexpected getUpdates response');
        }

        consecutiveErrors = 0;
        payload.result.forEach((update) => {
          this.handleIncomingUpdate(update);
        });
      } catch {
        if (signal.aborted) {
          break;
        }
        consecutiveErrors += 1;
        const backoff = Math.min(
          this.pollErrorMaxDelayMs,
          this.pollErrorBaseDelayMs * 2 ** (consecutiveErrors - 1),
        );
        // eslint-disable-next-line no-await-in-loop
        await abortableDelay(backoff, signal);
      }
    }
  }

  /** Normalizes a Telegram Update, persists it to SQLite FTS5, and notifies listeners. */
  private handleIncomingUpdate(update: TelegramUpdate): void {
    if (typeof update.update_id === 'number') {
      this.updateOffset = Math.max(this.updateOffset, update.update_id + 1);
    }

    const msg = update.message ?? update.edited_message ?? update.channel_post;
    if (!msg || !msg.chat) {
      return;
    }

    const text = (msg.text ?? msg.caption ?? '').trim();
    if (!text) {
      return;
    }

    const chatTitle = resolveChatTitle(msg.chat);
    const senderName = resolveSenderName(msg.from, chatTitle);
    const normalized: NativeChatMessage = {
      id: `tg:${msg.chat.id}:${msg.message_id}`,
      connectorId: 'telegram',
      chatId: String(msg.chat.id),
      chatTitle,
      senderName,
      text,
      timestamp: new Date((msg.date ?? Math.floor(Date.now() / 1000)) * 1000).toISOString(),
      outgoing: false,
    };

    this.searchStore.upsertNativeMessage(normalized, this.status.linkedServiceId);
    this.status = { ...this.status, lastSyncAt: new Date().toISOString() };
    this.callbacks.onMessage?.({ ...normalized }, this.status.linkedServiceId);
  }

  /** Updates internal status state and notifies status subscribers. */
  private setStatus(patch: Partial<NativeConnectorStatus>): NativeConnectorStatus {
    this.status = {
      ...this.status,
      ...patch,
      connectorId: 'telegram',
    };
    const snapshot = this.getStatus();
    this.callbacks.onStatusChanged?.(snapshot);
    return snapshot;
  }
}
