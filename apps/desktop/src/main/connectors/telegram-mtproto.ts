import type {
  ActionResult,
  ConnectorAuthStepInput,
  NativeChatMessage,
  TelegramConnectorConfigInput,
} from '@onechat/shared';
import { Api, TelegramClient, sessions } from 'telegram';
import { NewMessage, NewMessageEvent } from 'telegram/events';
import { redactSecrets, toIsoTimestamp } from './connector-utils';
import type { TelegramMtprotoConnectResult, TelegramMtprotoTransport } from './telegram-connector';

/** Normalized dialog summary returned by `GramJsClientAdapter.getDialogs`. */
export interface GramJsDialogSummary {
  chatId: string;
  chatTitle: string;
  lastMessageId: number;
  lastMessageText: string;
  lastMessageDate: number;
  senderName: string;
  outgoing: boolean;
}

/** Normalized user profile returned by `GramJsClientAdapter.getMe`. */
export interface GramJsUserProfile {
  id: string;
  firstName?: string;
  lastName?: string;
  username?: string;
}

/** Normalized incoming/outgoing MTProto message event. */
export interface GramJsMessageEvent {
  chatId: string;
  chatTitle: string;
  senderName: string;
  messageId: number;
  text: string;
  date: number;
  outgoing: boolean;
}

/**
 * Minimal GramJS client abstraction allowing `GramJsMtprotoTransport` to run against either
 * the real `telegram` MTProto client or an in-memory unit-test mock.
 */
export interface GramJsClientAdapter {
  connect(): Promise<void>;
  disconnect(): Promise<void>;
  isUserAuthorized(): Promise<boolean>;
  getMe(): Promise<GramJsUserProfile>;
  sendCode(
    apiCredentials: { apiId: number; apiHash: string },
    phoneNumber: string,
  ): Promise<{ phoneCodeHash: string; isCodeViaApp: boolean }>;
  signInWithCode(params: {
    phoneNumber: string;
    phoneCodeHash: string;
    phoneCode: string;
  }): Promise<unknown>;
  signInWithPassword(params: {
    apiCredentials: { apiId: number; apiHash: string };
    password: string;
  }): Promise<unknown>;
  getDialogs(limit: number): Promise<GramJsDialogSummary[]>;
  sendMessage(chatId: string, text: string): Promise<{ id: number; date: number }>;
  saveSession(): string;
  onNewMessage(handler: (event: GramJsMessageEvent) => void): () => void;
}

/** Configuration options for `GramJsMtprotoTransport`. */
export interface GramJsMtprotoTransportOptions {
  createClient?: (params: {
    apiId: number;
    apiHash: string;
    sessionString: string;
  }) => GramJsClientAdapter;
  dialogLimit?: number;
}

/**
 * Formats a display name from Telegram user profile fields.
 *
 * @param user - User fields (`firstName`, `lastName`, `username`).
 * @param fallback - Fallback display label.
 * @returns Human-readable display label.
 */
function formatUserDisplayName(
  user: { firstName?: string; lastName?: string; username?: string } | undefined,
  fallback: string,
): string {
  if (!user) {
    return fallback;
  }
  const fullName = [user.firstName, user.lastName].filter(Boolean).join(' ').trim();
  if (fullName) {
    return fullName;
  }
  if (user.username) {
    return `@${user.username}`;
  }
  return fallback;
}

/**
 * Checks whether a GramJS RPC error indicates Telegram Cloud Password (2FA) is required.
 *
 * @param error - Unknown thrown error.
 * @returns `true` if Telegram returned `SESSION_PASSWORD_NEEDED`.
 */
function isSessionPasswordNeededError(error: unknown): boolean {
  if (!error || typeof error !== 'object') {
    return false;
  }
  const errObj = error as { errorMessage?: unknown; message?: unknown };
  if (errObj.errorMessage === 'SESSION_PASSWORD_NEEDED') {
    return true;
  }
  return typeof errObj.message === 'string' && /SESSION_PASSWORD_NEEDED/i.test(errObj.message);
}

/**
 * Resolves a numeric/string chat identifier for GramJS `sendMessage` / `getInputEntity`.
 *
 * @param chatId - Stringified Telegram chat ID or `@username`.
 * @returns Numeric or string entity reference.
 */
function parseGramJsChatTarget(chatId: string): string | number {
  if (/^-?\d+$/.test(chatId)) {
    const asNumber = Number(chatId);
    if (Number.isSafeInteger(asNumber)) {
      return asNumber;
    }
  }
  return chatId;
}

/**
 * Creates the production `GramJsClientAdapter` backed by the `telegram` (GramJS) package.
 *
 * @param params - Telegram API ID, API hash, and optional StringSession string.
 * @returns Concrete `GramJsClientAdapter`.
 */
export function createDefaultGramJsClientAdapter(params: {
  apiId: number;
  apiHash: string;
  sessionString: string;
}): GramJsClientAdapter {
  const stringSession = new sessions.StringSession(params.sessionString);
  const client = new TelegramClient(stringSession, params.apiId, params.apiHash, {
    connectionRetries: 3,
  });

  return {
    connect: async () => {
      await client.connect();
    },
    disconnect: async () => {
      try {
        await client.disconnect();
      } catch {
        // Ignore socket teardown errors.
      }
      try {
        await client.destroy();
      } catch {
        // Ignore destroy errors.
      }
    },
    isUserAuthorized: () => client.isUserAuthorized(),
    getMe: async () => {
      const me = await client.getMe();
      return {
        id: me.id?.toString() ?? '',
        firstName: me.firstName ?? undefined,
        lastName: me.lastName ?? undefined,
        username: me.username ?? undefined,
      };
    },
    sendCode: (apiCredentials, phoneNumber) => client.sendCode(apiCredentials, phoneNumber),
    signInWithCode: async ({ phoneNumber, phoneCodeHash, phoneCode }) =>
      client.invoke(
        new Api.auth.SignIn({
          phoneNumber,
          phoneCodeHash,
          phoneCode,
        }),
      ),
    signInWithPassword: async ({ apiCredentials, password }) =>
      client.signInWithPassword(apiCredentials, {
        password: async () => password,
        onError: async (err) => {
          throw err;
        },
      }),
    getDialogs: async (limit) => {
      const dialogs = await client.getDialogs({ limit });
      const summaries: GramJsDialogSummary[] = [];

      dialogs.forEach((dialog) => {
        const chatId = dialog.id?.toString();
        const msg = dialog.message;
        const text = (msg?.message ?? msg?.text ?? '').trim();
        if (!chatId || !msg || !text) {
          return;
        }
        const chatTitle = dialog.title?.trim() || dialog.name?.trim() || `Chat ${chatId}`;
        const entity = dialog.entity as
          { firstName?: string; lastName?: string; username?: string; title?: string } | undefined;
        const senderName = msg.out
          ? 'You'
          : formatUserDisplayName(entity, entity?.title || chatTitle);

        summaries.push({
          chatId,
          chatTitle,
          lastMessageId: msg.id ?? Date.now(),
          lastMessageText: text,
          lastMessageDate: msg.date ?? Math.floor(Date.now() / 1000),
          senderName,
          outgoing: Boolean(msg.out),
        });
      });

      return summaries;
    },
    sendMessage: async (chatId, text) => {
      const sent = await client.sendMessage(parseGramJsChatTarget(chatId), { message: text });
      return {
        id: sent.id ?? Date.now(),
        date: sent.date ?? Math.floor(Date.now() / 1000),
      };
    },
    saveSession: () => stringSession.save(),
    onNewMessage: (handler) => {
      const eventBuilder = new NewMessage({});
      const callback = async (event: NewMessageEvent): Promise<void> => {
        const msg = event.message;
        const text = (msg.message ?? msg.text ?? '').trim();
        if (!text) {
          return;
        }
        const chatId =
          event.chatId?.toString() ?? msg.chatId?.toString() ?? msg.senderId?.toString() ?? '';
        if (!chatId) {
          return;
        }

        let chatTitle = `Chat ${chatId}`;
        let senderName = msg.out ? 'You' : chatTitle;
        try {
          const chatEntity = (await event.getChat()) as
            | { title?: string; firstName?: string; lastName?: string; username?: string }
            | undefined;
          if (chatEntity?.title) {
            chatTitle = chatEntity.title.trim();
          } else if (chatEntity) {
            chatTitle = formatUserDisplayName(chatEntity, chatTitle);
          }
          if (!msg.out) {
            const sender = (await msg.getSender()) as
              | { firstName?: string; lastName?: string; username?: string; title?: string }
              | undefined;
            senderName = formatUserDisplayName(sender, sender?.title || chatTitle);
          }
        } catch {
          // Keep fallback chat/sender labels if entity lookup fails.
        }

        handler({
          chatId,
          chatTitle,
          senderName,
          messageId: msg.id ?? Date.now(),
          text,
          date: msg.date ?? Math.floor(Date.now() / 1000),
          outgoing: Boolean(msg.out),
        });
      };

      client.addEventHandler(callback, eventBuilder);
      return () => {
        client.removeEventHandler(callback, eventBuilder);
      };
    },
  };
}

/**
 * Production Telegram MTProto user-account transport powered by `telegram` (GramJS).
 * Supports existing `StringSession` restoration, interactive phone + SMS/App code + 2FA SRP
 * login steps, initial dialog sync, live `NewMessage` streaming, and native reply sending.
 */
export class GramJsMtprotoTransport implements TelegramMtprotoTransport {
  private readonly createClient: (params: {
    apiId: number;
    apiHash: string;
    sessionString: string;
  }) => GramJsClientAdapter;

  private readonly dialogLimit: number;

  private client: GramJsClientAdapter | null = null;

  private detachNewMessageListener: (() => void) | null = null;

  private messageListener: ((message: Omit<NativeChatMessage, 'connectorId'>) => void) | null =
    null;

  private pendingAuth: {
    apiId: number;
    apiHash: string;
    phoneNumber: string;
    phoneCodeHash: string;
    awaitingPassword: boolean;
  } | null = null;

  private accountLabel: string = 'Telegram User';

  private readonly chatTitles = new Map<string, string>();

  /**
   * Creates a new GramJsMtprotoTransport instance.
   *
   * @param options - Optional client factory override for unit testing and dialog fetch limit.
   */
  constructor(options: GramJsMtprotoTransportOptions = {}) {
    this.createClient = options.createClient ?? createDefaultGramJsClientAdapter;
    this.dialogLimit = options.dialogLimit ?? 20;
  }

  /**
   * Registers or clears the callback receiving synced dialogs and live MTProto messages.
   *
   * @param listener - Callback receiving normalized message payloads without `connectorId`.
   */
  public setMessageListener(
    listener: ((message: Omit<NativeChatMessage, 'connectorId'>) => void) | null,
  ): void {
    this.messageListener = listener;
  }

  /**
   * Starts MTProto connection using a stored `sessionString` or initiates phone verification.
   *
   * @param input - Telegram connector configuration input with MTProto credentials.
   * @returns Connection status (`connected` or interactive `connecting` auth step).
   */
  public async connect(input: TelegramConnectorConfigInput): Promise<TelegramMtprotoConnectResult> {
    await this.disconnect();

    const apiId = input.apiId ?? Number(process.env.ONECHAT_TELEGRAM_API_ID);
    const apiHash = (input.apiHash ?? process.env.ONECHAT_TELEGRAM_API_HASH ?? '').trim();
    if (!Number.isFinite(apiId) || apiId <= 0 || !apiHash) {
      throw new Error(
        'Telegram API ID and API Hash are required for MTProto (or set ONECHAT_TELEGRAM_API_ID / ONECHAT_TELEGRAM_API_HASH).',
      );
    }

    const initialSession = input.sessionString?.trim() ?? '';
    const client = this.createClient({
      apiId,
      apiHash,
      sessionString: initialSession,
    });
    this.client = client;

    try {
      await client.connect();
      const authorized = await client.isUserAuthorized();
      if (authorized) {
        return await this.finalizeAuthorizedSession(client);
      }

      const phoneNumber = input.phoneNumber?.trim();
      if (!phoneNumber) {
        await this.disconnect();
        throw new Error('Telegram MTProto requires either a valid sessionString or a phoneNumber.');
      }

      const { phoneCodeHash } = await client.sendCode({ apiId, apiHash }, phoneNumber);
      this.pendingAuth = {
        apiId,
        apiHash,
        phoneNumber,
        phoneCodeHash,
        awaitingPassword: false,
      };

      if (input.phoneCode?.trim()) {
        return await this.submitAuthStep({
          code: input.phoneCode.trim(),
          password: input.password,
        });
      }

      return {
        state: 'connecting',
        authStep: 'telegram-code',
      };
    } catch (error) {
      const sanitized = redactSecrets(
        error instanceof Error ? error.message : 'Telegram MTProto connection failed.',
        [apiHash, input.sessionString, input.password],
      );
      if (!this.pendingAuth) {
        await this.disconnect();
      }
      throw new Error(sanitized);
    }
  }

  /**
   * Completes an interactive Telegram MTProto login step (OTP code or 2FA SRP password).
   *
   * @param input - Interactive step payload containing `code` and/or `password`.
   * @returns Next interactive step or finalized `connected` session result.
   */
  public async submitAuthStep(
    input: ConnectorAuthStepInput,
  ): Promise<TelegramMtprotoConnectResult> {
    const { client } = this;
    const pending = this.pendingAuth;
    if (!client || !pending) {
      throw new Error('No pending Telegram MTProto authentication session.');
    }

    if (!pending.awaitingPassword) {
      const code = input.code?.trim();
      if (!code) {
        return {
          state: 'connecting',
          authStep: 'telegram-code',
          error: 'Telegram login code is required.',
        };
      }

      try {
        await client.signInWithCode({
          phoneNumber: pending.phoneNumber,
          phoneCodeHash: pending.phoneCodeHash,
          phoneCode: code,
        });
        this.pendingAuth = null;
        return await this.finalizeAuthorizedSession(client);
      } catch (error) {
        if (isSessionPasswordNeededError(error)) {
          pending.awaitingPassword = true;
          if (input.password) {
            return this.submitAuthStep({ password: input.password });
          }
          return {
            state: 'connecting',
            authStep: 'telegram-password',
          };
        }
        throw new Error(
          redactSecrets(
            error instanceof Error ? error.message : 'Telegram login code verification failed.',
            [pending.apiHash, code],
          ),
        );
      }
    }

    const { password } = input;
    if (!password) {
      return {
        state: 'connecting',
        authStep: 'telegram-password',
        error: 'Telegram 2FA cloud password is required.',
      };
    }

    try {
      await client.signInWithPassword({
        apiCredentials: { apiId: pending.apiId, apiHash: pending.apiHash },
        password,
      });
      this.pendingAuth = null;
      return await this.finalizeAuthorizedSession(client);
    } catch (error) {
      throw new Error(
        redactSecrets(
          error instanceof Error ? error.message : 'Telegram 2FA password verification failed.',
          [pending.apiHash, password],
        ),
      );
    }
  }

  /**
   * Disconnects the active MTProto client and clears in-memory listeners and auth state.
   */
  public async disconnect(): Promise<void> {
    if (this.detachNewMessageListener) {
      try {
        this.detachNewMessageListener();
      } catch {
        // Ignore handler detachment errors.
      }
      this.detachNewMessageListener = null;
    }
    this.pendingAuth = null;
    this.chatTitles.clear();

    if (this.client) {
      const current = this.client;
      this.client = null;
      await current.disconnect();
    }
  }

  /**
   * Sends a message to a Telegram user, group, or channel via the authorized MTProto session.
   *
   * @param chatId - Destination Telegram chat ID or `@username`.
   * @param text - Non-empty message text.
   * @returns ActionResult indicating delivery success or failure.
   */
  public async sendMessage(chatId: string, text: string): Promise<ActionResult> {
    const cleanChatId = chatId.trim();
    const cleanText = text.trim();
    if (!cleanChatId || !cleanText) {
      return { ok: false, error: 'chatId and non-empty text are required.' };
    }
    if (!this.client) {
      return { ok: false, error: 'Telegram MTProto client is not connected.' };
    }

    try {
      const sent = await this.client.sendMessage(cleanChatId, cleanText);
      const chatTitle = this.chatTitles.get(cleanChatId) ?? `Chat ${cleanChatId}`;
      this.messageListener?.({
        id: `tg-mt:${cleanChatId}:${sent.id}`,
        chatId: cleanChatId,
        chatTitle,
        senderName: this.accountLabel,
        text: cleanText,
        timestamp: toIsoTimestamp(sent.date),
        outgoing: true,
      });
      return { ok: true };
    } catch (error) {
      return {
        ok: false,
        error: error instanceof Error ? error.message : 'Failed to send MTProto message.',
      };
    }
  }

  /**
   * Finalizes an authorized MTProto client: loads profile, exports session,
   * syncs dialogs, and listens for live messages.
   */
  private async finalizeAuthorizedSession(
    client: GramJsClientAdapter,
  ): Promise<TelegramMtprotoConnectResult> {
    const me = await client.getMe();
    const accountLabel = formatUserDisplayName(me, 'Telegram User');
    const username = me.username ? `@${me.username}` : null;
    const sessionString = client.saveSession();

    this.accountLabel = accountLabel;

    this.detachNewMessageListener?.();
    this.detachNewMessageListener = client.onNewMessage((event) => {
      this.chatTitles.set(event.chatId, event.chatTitle);
      this.messageListener?.({
        id: `tg-mt:${event.chatId}:${event.messageId}`,
        chatId: event.chatId,
        chatTitle: event.chatTitle,
        senderName: event.outgoing ? accountLabel : event.senderName,
        text: event.text,
        timestamp: toIsoTimestamp(event.date),
        outgoing: event.outgoing,
      });
    });

    try {
      const dialogs = await client.getDialogs(this.dialogLimit);
      dialogs.forEach((dialog) => {
        this.chatTitles.set(dialog.chatId, dialog.chatTitle);
        this.messageListener?.({
          id: `tg-mt:${dialog.chatId}:${dialog.lastMessageId}`,
          chatId: dialog.chatId,
          chatTitle: dialog.chatTitle,
          senderName: dialog.outgoing ? accountLabel : dialog.senderName,
          text: dialog.lastMessageText,
          timestamp: toIsoTimestamp(dialog.lastMessageDate),
          outgoing: dialog.outgoing,
        });
      });
    } catch {
      // Initial dialog sync failure should not prevent the authenticated session from connecting.
    }

    return {
      state: 'connected',
      authStep: 'none',
      accountLabel,
      username,
      sessionString,
    };
  }
}
