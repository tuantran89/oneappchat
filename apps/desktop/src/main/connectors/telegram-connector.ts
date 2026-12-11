import {
  ActionResult,
  ConnectorAuthStepInput,
  ConnectorAuthStepInputSchema,
  NativeChatMessage,
  NativeConnectorAuthStep,
  NativeConnectorStatus,
  TelegramConnectorConfigInput,
  TelegramConnectorConfigInputSchema,
} from '@onechat/shared';
import type { SqliteSearchStore } from '../search/sqlite-store';
import {
  abortableDelay,
  createInitialConnectorStatus,
  redactSecrets,
  toIsoTimestamp,
} from './connector-utils';
import type { CredentialVault } from './credential-vault';
import type { NativeConnector, NativeConnectorCallbacks } from './types';

/** Default official Telegram Bot API endpoint. */
export const DEFAULT_TELEGRAM_API_BASE_URL = 'https://api.telegram.org';

const VAULT_KEY = 'telegram';

/** Result returned by `TelegramMtprotoTransport.connect` and `submitAuthStep`. */
export interface TelegramMtprotoConnectResult {
  state?: 'connecting' | 'connected';
  authStep?: NativeConnectorAuthStep;
  accountLabel?: string;
  username?: string | null;
  sessionString?: string;
  error?: string | null;
}

/** Optional pluggable MTProto transport interface for Telegram user-session support. */
export interface TelegramMtprotoTransport {
  connect: (input: TelegramConnectorConfigInput) => Promise<TelegramMtprotoConnectResult>;
  submitAuthStep?: (input: ConnectorAuthStepInput) => Promise<TelegramMtprotoConnectResult>;
  disconnect: () => Promise<void>;
  sendMessage: (chatId: string, text: string) => Promise<ActionResult>;
  setMessageListener?: (
    listener: ((message: Omit<NativeChatMessage, 'connectorId'>) => void) | null,
  ) => void;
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
  mode?: 'bot' | 'mtproto';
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
 * Native Telegram connector supporting both the official Telegram Bot HTTP Long-Poll API
 * (`getMe`, `getUpdates`, `sendMessage`) and interactive MTProto user-account login via
 * `TelegramMtprotoTransport` (`GramJsMtprotoTransport`).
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

  private pendingMtprotoContext: {
    apiBaseUrl: string;
    linkedServiceId: string | null;
    apiId?: number;
    apiHash?: string;
  } | null = null;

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

    this.status = createInitialConnectorStatus('telegram');

    if (this.mtprotoTransport?.setMessageListener) {
      this.mtprotoTransport.setMessageListener((msg) => {
        const normalized: NativeChatMessage = {
          ...msg,
          connectorId: 'telegram',
        };
        this.searchStore.upsertNativeMessage(normalized, this.status.linkedServiceId);
        this.status = { ...this.status, lastSyncAt: new Date().toISOString() };
        this.callbacks.onMessage?.({ ...normalized }, this.status.linkedServiceId);
      });
    }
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
   * Validates Telegram credentials (Bot API or MTProto user session), persists encrypted
   * secrets in `CredentialVault`, and starts background message ingestion.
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
        authStep: 'none',
        error: error instanceof Error ? error.message : 'Invalid Telegram connector input.',
      });
    }

    await this.stopPolling();

    const apiBaseUrl = (input.apiBaseUrl ?? DEFAULT_TELEGRAM_API_BASE_URL).replace(/\/+$/, '');
    const linkedServiceId = input.linkedServiceId ?? null;

    this.setStatus({
      state: 'connecting',
      linkedServiceId,
      authStep: 'none',
      error: null,
    });

    const envApiId = process.env.ONECHAT_TELEGRAM_API_ID
      ? Number(process.env.ONECHAT_TELEGRAM_API_ID)
      : undefined;
    const resolvedApiId =
      input.apiId ?? (envApiId && Number.isFinite(envApiId) && envApiId > 0 ? envApiId : undefined);
    const resolvedApiHash =
      input.apiHash?.trim() || process.env.ONECHAT_TELEGRAM_API_HASH?.trim() || undefined;

    const wantsMtproto =
      input.mode === 'mtproto' ||
      (!input.botToken &&
        Boolean(this.mtprotoTransport) &&
        Boolean(input.phoneNumber || input.sessionString || (resolvedApiId && resolvedApiHash)));

    if (wantsMtproto) {
      if (!this.mtprotoTransport) {
        return this.setStatus({
          state: 'error',
          authStep: 'none',
          error: 'MTProto transport is not configured.',
        });
      }
      return this.connectWithMtproto(
        {
          ...input,
          mode: 'mtproto',
          apiId: resolvedApiId,
          apiHash: resolvedApiHash,
        },
        apiBaseUrl,
        linkedServiceId,
      );
    }

    const botToken = input.botToken?.trim();
    if (!botToken) {
      return this.setStatus({
        state: 'error',
        accountLabel: null,
        username: null,
        authStep: 'none',
        error: 'Telegram botToken is required.',
      });
    }
    if (/[\s/?#\\]/.test(botToken)) {
      return this.setStatus({
        state: 'error',
        accountLabel: null,
        username: null,
        authStep: 'none',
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
        mode: 'bot',
        botToken,
        apiBaseUrl,
        linkedServiceId,
      };
      this.vault.saveSecret(VAULT_KEY, stored);

      this.activeToken = botToken;
      this.activeApiBaseUrl = apiBaseUrl;
      this.usingMtproto = false;
      this.pendingMtprotoContext = null;

      const connectedStatus = this.setStatus({
        state: 'connected',
        accountLabel,
        username,
        linkedServiceId,
        lastSyncAt: new Date().toISOString(),
        authStep: 'none',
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
        authStep: 'none',
        error: redactSecrets(rawMessage, [botToken]),
      });
    }
  }

  /**
   * Submits an interactive authentication step (login code or 2FA password) for an in-progress
   * Telegram MTProto user-session login.
   *
   * @param rawInput - Interactive step payload (`code` or `password`).
   * @returns Updated NativeConnectorStatus snapshot.
   */
  public async submitAuthStep(rawInput: unknown): Promise<NativeConnectorStatus> {
    let stepInput: ConnectorAuthStepInput;
    try {
      stepInput = ConnectorAuthStepInputSchema.parse(rawInput);
    } catch (error) {
      return this.setStatus({
        state: 'error',
        authStep: 'none',
        error: error instanceof Error ? error.message : 'Invalid Telegram auth step payload.',
      });
    }

    if (!this.mtprotoTransport?.submitAuthStep || !this.pendingMtprotoContext) {
      return this.setStatus({
        state: 'error',
        authStep: 'none',
        error: 'No active Telegram MTProto authentication step is awaiting input.',
      });
    }

    const context = this.pendingMtprotoContext;
    try {
      const result = await this.mtprotoTransport.submitAuthStep(stepInput);
      return this.applyMtprotoResult(result, context);
    } catch (error) {
      return this.setStatus({
        state: 'error',
        authStep: this.status.authStep ?? 'none',
        error: redactSecrets(
          error instanceof Error ? error.message : 'Telegram MTProto verification failed.',
          [context.apiHash, stepInput.code, stepInput.password],
        ),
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
    if ((this.usingMtproto || this.pendingMtprotoContext) && this.mtprotoTransport) {
      try {
        await this.mtprotoTransport.disconnect();
      } catch {
        // Ignore transport teardown errors during explicit disconnect.
      }
    }

    this.activeToken = null;
    this.usingMtproto = false;
    this.pendingMtprotoContext = null;
    this.updateOffset = 0;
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
        timestamp: toIsoTimestamp(sent.date),
        outgoing: true,
      };

      this.searchStore.upsertNativeMessage(outgoingMsg, this.status.linkedServiceId);
      this.status = { ...this.status, lastSyncAt: new Date().toISOString() };
      this.callbacks.onMessage?.({ ...outgoingMsg }, this.status.linkedServiceId);
      return { ok: true };
    } catch (error) {
      const rawMessage = error instanceof Error ? error.message : 'Failed to send message.';
      return { ok: false, error: redactSecrets(rawMessage, [token]) };
    }
  }

  /** Stops active polling and MTProto connections cleanly on app shutdown without erasing vault. */
  public async dispose(): Promise<void> {
    await this.stopPolling();
    if ((this.usingMtproto || this.pendingMtprotoContext) && this.mtprotoTransport) {
      try {
        await this.mtprotoTransport.disconnect();
      } catch {
        // Ignore teardown errors during shutdown.
      }
    }
    this.activeToken = null;
    this.pendingMtprotoContext = null;
  }

  /** Connects via an injected MTProto transport when configured without a bot token. */
  private async connectWithMtproto(
    input: TelegramConnectorConfigInput,
    apiBaseUrl: string,
    linkedServiceId: string | null,
  ): Promise<NativeConnectorStatus> {
    if (!this.mtprotoTransport) {
      return this.setStatus({
        state: 'error',
        authStep: 'none',
        error: 'MTProto transport is not configured.',
      });
    }

    const context = {
      apiBaseUrl,
      linkedServiceId,
      apiId: input.apiId,
      apiHash: input.apiHash,
    };

    try {
      const result = await this.mtprotoTransport.connect(input);
      return this.applyMtprotoResult(result, context, input.sessionString);
    } catch (error) {
      this.pendingMtprotoContext = null;
      return this.setStatus({
        state: 'error',
        accountLabel: null,
        username: null,
        authStep: 'none',
        error: redactSecrets(
          error instanceof Error ? error.message : 'MTProto connection failed.',
          [input.apiHash, input.sessionString, input.password],
        ),
      });
    }
  }

  /** Transitions connector status and vault state based on an MTProto transport step result. */
  private applyMtprotoResult(
    result: TelegramMtprotoConnectResult,
    context: {
      apiBaseUrl: string;
      linkedServiceId: string | null;
      apiId?: number;
      apiHash?: string;
    },
    fallbackSessionString?: string,
  ): NativeConnectorStatus {
    if (result.state === 'connecting') {
      this.pendingMtprotoContext = context;
      this.usingMtproto = false;
      this.activeToken = null;
      return this.setStatus({
        state: 'connecting',
        authStep: result.authStep ?? 'telegram-code',
        linkedServiceId: context.linkedServiceId,
        error: result.error ?? null,
      });
    }

    this.pendingMtprotoContext = null;
    const sessionString = result.sessionString ?? fallbackSessionString;
    this.vault.saveSecret<StoredTelegramCredentials>(VAULT_KEY, {
      mode: 'mtproto',
      apiBaseUrl: context.apiBaseUrl,
      linkedServiceId: context.linkedServiceId,
      apiId: context.apiId,
      apiHash: context.apiHash,
      sessionString,
    });
    this.usingMtproto = true;
    this.activeToken = null;

    return this.setStatus({
      state: 'connected',
      accountLabel: result.accountLabel ?? 'Telegram User',
      username: result.username ?? null,
      linkedServiceId: context.linkedServiceId,
      lastSyncAt: new Date().toISOString(),
      authStep: 'none',
      error: null,
    });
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
      timestamp: toIsoTimestamp(msg.date),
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
