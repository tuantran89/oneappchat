import {
  ActionResult,
  GoogleConnectorConfigInput,
  GoogleConnectorConfigInputSchema,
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
import {
  LoopbackAuthRunner,
  defaultLoopbackAuthRunner,
  exchangeOAuthCode,
  refreshOAuthToken,
} from './oauth-loopback';
import type { NativeConnector, NativeConnectorCallbacks } from './types';

/** Default Google OAuth 2.0 authorization endpoint. */
export const DEFAULT_GOOGLE_AUTH_URL = 'https://accounts.google.com/o/oauth2/v2/auth';

/** Default Google OAuth 2.0 token endpoint. */
export const DEFAULT_GOOGLE_TOKEN_URL = 'https://oauth2.googleapis.com/token';

/** Default Google OAuth userinfo endpoint. */
export const DEFAULT_GOOGLE_USERINFO_URL = 'https://www.googleapis.com/oauth2/v2/userinfo';

/** Default Gmail REST API v1 base URL. */
export const DEFAULT_GMAIL_API_BASE_URL = 'https://gmail.googleapis.com/gmail/v1';

/** Default Google Chat REST API v1 base URL. */
export const DEFAULT_GCHAT_API_BASE_URL = 'https://chat.googleapis.com/v1';

/** Google OAuth 2.0 scopes for Gmail and Google Chat native integration. */
export const GOOGLE_CONNECTOR_SCOPES = [
  'openid',
  'email',
  'profile',
  'https://www.googleapis.com/auth/gmail.modify',
  'https://www.googleapis.com/auth/chat.spaces.readonly',
  'https://www.googleapis.com/auth/chat.messages',
].join(' ');

const VAULT_KEY = 'google';

/** Configuration and dependency injection options for `GoogleNativeConnector`. */
export interface GoogleConnectorOptions {
  vault: CredentialVault;
  searchStore: Pick<SqliteSearchStore, 'upsertNativeMessage' | 'clearConnectorMessages'>;
  callbacks?: NativeConnectorCallbacks;
  fetchImpl?: typeof fetch;
  openExternalUrl?: (url: string) => Promise<void>;
  loopbackAuthRunner?: LoopbackAuthRunner;
  authUrl?: string;
  tokenUrl?: string;
  userInfoUrl?: string;
  gmailBaseUrl?: string;
  chatBaseUrl?: string;
  pollIntervalMs?: number;
  pollErrorBaseDelayMs?: number;
  pollErrorMaxDelayMs?: number;
}

interface StoredGoogleCredentials {
  clientId: string;
  clientSecret?: string;
  accessToken: string;
  refreshToken?: string;
  expiresAt: number;
  linkedServiceId: string | null;
}

interface GoogleUserInfo {
  email?: string;
  name?: string;
}

interface GmailMessageRef {
  id: string;
  threadId?: string;
}

interface GmailListResponse {
  messages?: GmailMessageRef[];
}

interface GmailHeader {
  name?: string;
  value?: string;
}

interface GmailMessageDetail {
  id: string;
  threadId?: string;
  snippet?: string;
  internalDate?: string;
  payload?: {
    headers?: GmailHeader[];
  };
}

interface GoogleChatSpace {
  name: string;
  displayName?: string;
}

interface GoogleChatSpacesResponse {
  spaces?: GoogleChatSpace[];
}

interface GoogleChatMessage {
  name: string;
  text?: string;
  createTime?: string;
  sender?: {
    name?: string;
    displayName?: string;
  };
}

interface GoogleChatMessagesResponse {
  messages?: GoogleChatMessage[];
}

interface GmailThreadReplyMeta {
  subject: string;
  replyTo: string;
  messageIdHeader?: string;
}

/**
 * Extracts a case-insensitive header value from a Gmail message payload.
 *
 * @param headers - Gmail header array.
 * @param targetName - Header name to match.
 * @returns Header value or empty string.
 */
function findGmailHeader(headers: GmailHeader[] | undefined, targetName: string): string {
  if (!headers) {
    return '';
  }
  const needle = targetName.toLowerCase();
  const match = headers.find((header) => header.name?.toLowerCase() === needle);
  return match?.value?.trim() ?? '';
}

/**
 * Extracts a display name and email address from an RFC 2822 `From` header.
 *
 * @param rawFrom - Raw `From` header value (e.g., `"Alice <alice@example.com>"`).
 * @returns Friendly sender name and extracted email address.
 */
function parseFromHeader(rawFrom: string): { displayName: string; email: string } {
  const angleMatch = rawFrom.match(/^(.*?)<([^>]+)>/);
  if (angleMatch) {
    const displayName = angleMatch[1].replace(/^"|"$/g, '').trim() || angleMatch[2].trim();
    return { displayName, email: angleMatch[2].trim() };
  }
  return { displayName: rawFrom.trim() || 'Gmail Sender', email: rawFrom.trim() };
}

/**
 * Encodes an RFC 2822 email reply as base64url for Gmail `users/me/messages/send`.
 *
 * @param params - Reply metadata and plain-text body.
 * @returns Base64url-encoded RFC 2822 payload.
 */
function buildGmailReplyRaw(params: {
  to: string;
  subject: string;
  inReplyTo?: string;
  bodyText: string;
}): string {
  const subjectLine = /^re:/i.test(params.subject) ? params.subject : `Re: ${params.subject}`;
  const lines = [
    params.to ? `To: ${params.to}` : '',
    `Subject: ${subjectLine}`,
    params.inReplyTo ? `In-Reply-To: ${params.inReplyTo}` : '',
    params.inReplyTo ? `References: ${params.inReplyTo}` : '',
    'MIME-Version: 1.0',
    'Content-Type: text/plain; charset="UTF-8"',
    '',
    params.bodyText,
  ].filter((line, index, arr) => line.length > 0 || index === arr.length - 2);

  return Buffer.from(lines.join('\r\n'), 'utf8').toString('base64url');
}

/**
 * Native Google Workspace & Personal connector using OAuth 2.0 Desktop Loopback + PKCE.
 * Syncs Gmail inbox messages (`gmail:<threadId>`) and Google Chat spaces (`gchat:<spaceName>`)
 * into SQLite FTS5, gracefully handling 403/404 on Google Chat for personal Gmail accounts.
 */
export class GoogleNativeConnector implements NativeConnector {
  public readonly id = 'google' as const;

  private readonly vault: CredentialVault;

  private readonly searchStore: Pick<
    SqliteSearchStore,
    'upsertNativeMessage' | 'clearConnectorMessages'
  >;

  private readonly callbacks: NativeConnectorCallbacks;

  private readonly fetchImpl: typeof fetch;

  private readonly openExternalUrl?: (url: string) => Promise<void>;

  private readonly loopbackAuthRunner: LoopbackAuthRunner;

  private readonly authUrl: string;

  private readonly tokenUrl: string;

  private readonly userInfoUrl: string;

  private readonly gmailBaseUrl: string;

  private readonly chatBaseUrl: string;

  private readonly pollIntervalMs: number;

  private readonly pollErrorBaseDelayMs: number;

  private readonly pollErrorMaxDelayMs: number;

  private status: NativeConnectorStatus;

  private activeCreds: StoredGoogleCredentials | null = null;

  private selfEmail: string | null = null;

  private selfName: string | null = null;

  private authAbortController: AbortController | null = null;

  private pollAbortController: AbortController | null = null;

  private pollPromise: Promise<void> | null = null;

  private readonly seenMessageIds = new Set<string>();

  private readonly chatTitles = new Map<string, string>();

  private readonly gmailThreadMeta = new Map<string, GmailThreadReplyMeta>();

  /**
   * Creates a new GoogleNativeConnector instance.
   *
   * @param options - Vault, SQLite store, callbacks, and optional OAuth/API overrides.
   */
  constructor(options: GoogleConnectorOptions) {
    this.vault = options.vault;
    this.searchStore = options.searchStore;
    this.callbacks = options.callbacks ?? {};
    this.fetchImpl = options.fetchImpl ?? fetch;
    this.openExternalUrl = options.openExternalUrl;
    this.loopbackAuthRunner = options.loopbackAuthRunner ?? defaultLoopbackAuthRunner;
    this.authUrl = options.authUrl ?? DEFAULT_GOOGLE_AUTH_URL;
    this.tokenUrl = options.tokenUrl ?? DEFAULT_GOOGLE_TOKEN_URL;
    this.userInfoUrl = options.userInfoUrl ?? DEFAULT_GOOGLE_USERINFO_URL;
    this.gmailBaseUrl = (options.gmailBaseUrl ?? DEFAULT_GMAIL_API_BASE_URL).replace(/\/+$/, '');
    this.chatBaseUrl = (options.chatBaseUrl ?? DEFAULT_GCHAT_API_BASE_URL).replace(/\/+$/, '');
    this.pollIntervalMs = options.pollIntervalMs ?? 12_000;
    this.pollErrorBaseDelayMs = options.pollErrorBaseDelayMs ?? 1000;
    this.pollErrorMaxDelayMs = options.pollErrorMaxDelayMs ?? 30_000;
    this.status = createInitialConnectorStatus('google');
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
   * Launches Google OAuth 2.0 Desktop Loopback + PKCE browser sign-in, persists encrypted
   * credentials in `CredentialVault`, syncs Gmail + Google Chat, and starts polling.
   *
   * @param rawInput - Google connector configuration payload.
   * @returns Updated NativeConnectorStatus snapshot.
   */
  public async connect(rawInput: unknown): Promise<NativeConnectorStatus> {
    let input: GoogleConnectorConfigInput;
    try {
      input = GoogleConnectorConfigInputSchema.parse(rawInput);
    } catch (error) {
      return this.setStatus({
        state: 'error',
        authStep: 'none',
        error: error instanceof Error ? error.message : 'Invalid Google connector input.',
      });
    }

    await this.stopPolling();
    this.abortInFlightAuth();

    const clientId = (input.clientId ?? process.env.ONECHAT_GOOGLE_CLIENT_ID ?? '').trim();
    const clientSecret =
      (input.clientSecret ?? process.env.ONECHAT_GOOGLE_CLIENT_SECRET ?? '').trim() || undefined;
    const linkedServiceId = input.linkedServiceId ?? null;

    if (!clientId) {
      return this.setStatus({
        state: 'error',
        accountLabel: null,
        username: null,
        authStep: 'none',
        error: 'Google OAuth clientId is required (or set ONECHAT_GOOGLE_CLIENT_ID).',
      });
    }

    const authAbort = new AbortController();
    this.authAbortController = authAbort;

    this.setStatus({
      state: 'connecting',
      linkedServiceId,
      authStep: 'oauth-browser',
      error: null,
    });

    try {
      const authResult = await this.loopbackAuthRunner({
        openExternalUrl: this.openExternalUrl,
        signal: authAbort.signal,
        buildAuthorizeUrl: ({ redirectUri, state, codeChallenge, codeChallengeMethod }) => {
          const params = new URLSearchParams({
            client_id: clientId,
            redirect_uri: redirectUri,
            response_type: 'code',
            scope: GOOGLE_CONNECTOR_SCOPES,
            access_type: 'offline',
            prompt: 'consent',
            state,
            code_challenge: codeChallenge,
            code_challenge_method: codeChallengeMethod,
          });
          return `${this.authUrl}?${params.toString()}`;
        },
      });

      const tokens = await exchangeOAuthCode({
        tokenUrl: this.tokenUrl,
        clientId,
        clientSecret,
        code: authResult.code,
        redirectUri: authResult.redirectUri,
        codeVerifier: authResult.codeVerifier,
        fetchImpl: this.fetchImpl,
      });

      const creds: StoredGoogleCredentials = {
        clientId,
        clientSecret,
        accessToken: tokens.accessToken,
        refreshToken: tokens.refreshToken,
        expiresAt: Date.now() + (tokens.expiresIn ?? 3600) * 1000,
        linkedServiceId,
      };

      return await this.activateWithCredentials(creds);
    } catch (error) {
      return this.setStatus({
        state: 'error',
        accountLabel: null,
        username: null,
        authStep: 'none',
        error: redactSecrets(
          error instanceof Error ? error.message : 'Google OAuth login failed.',
          [clientId, clientSecret],
        ),
      });
    } finally {
      if (this.authAbortController === authAbort) {
        this.authAbortController = null;
      }
    }
  }

  /**
   * Restores a Google session from encrypted `CredentialVault` storage,
   * refreshing tokens if needed.
   *
   * @returns Resulting NativeConnectorStatus snapshot.
   */
  public async reconnectFromVault(): Promise<NativeConnectorStatus> {
    const stored = this.vault.readSecret<StoredGoogleCredentials>(VAULT_KEY);
    if (!stored) {
      return this.getStatus();
    }
    await this.stopPolling();
    this.setStatus({
      state: 'connecting',
      linkedServiceId: stored.linkedServiceId,
      authStep: 'none',
      error: null,
    });

    try {
      return await this.activateWithCredentials(stored);
    } catch (error) {
      return this.setStatus({
        state: 'error',
        accountLabel: null,
        username: null,
        authStep: 'none',
        error: redactSecrets(
          error instanceof Error ? error.message : 'Failed to restore Google session.',
          [stored.accessToken, stored.refreshToken, stored.clientSecret],
        ),
      });
    }
  }

  /**
   * Disconnects the Google connector, stops polling, and clears stored vault credentials.
   *
   * @returns Disconnected NativeConnectorStatus snapshot.
   */
  public async disconnect(): Promise<NativeConnectorStatus> {
    this.abortInFlightAuth();
    await this.stopPolling();
    this.activeCreds = null;
    this.selfEmail = null;
    this.selfName = null;
    this.seenMessageIds.clear();
    this.chatTitles.clear();
    this.gmailThreadMeta.clear();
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
   * Sends a reply to a Gmail thread (`gmail:<threadId>`) or
   * Google Chat space (`gchat:<spaceName>`).
   *
   * @param chatId - Prefixed thread ID (`gmail:<threadId>` or `gchat:<spaceName>`).
   * @param text - Non-empty reply text.
   * @returns ActionResult indicating delivery success or error.
   */
  public async sendMessage(chatId: string, text: string): Promise<ActionResult> {
    const cleanChatId = chatId.trim();
    const cleanText = text.trim();
    if (!cleanChatId || !cleanText) {
      return { ok: false, error: 'chatId and non-empty text are required.' };
    }
    if (this.status.state !== 'connected' || !this.activeCreds) {
      return { ok: false, error: 'Google connector is not connected.' };
    }

    try {
      if (cleanChatId.startsWith('gmail:')) {
        const threadId = cleanChatId.slice('gmail:'.length);
        const meta = this.gmailThreadMeta.get(threadId);
        const raw = buildGmailReplyRaw({
          to: meta?.replyTo ?? '',
          subject: meta?.subject ?? 'OneChatApp Reply',
          inReplyTo: meta?.messageIdHeader,
          bodyText: cleanText,
        });

        await this.authedRequest('POST', `${this.gmailBaseUrl}/users/me/messages/send`, {
          raw,
          threadId,
        });
      } else if (cleanChatId.startsWith('gchat:')) {
        const spaceName = cleanChatId.slice('gchat:'.length);
        const normalizedSpace = spaceName.startsWith('spaces/') ? spaceName : `spaces/${spaceName}`;
        await this.authedRequest('POST', `${this.chatBaseUrl}/${normalizedSpace}/messages`, {
          text: cleanText,
        });
      } else {
        return {
          ok: false,
          error: 'Invalid Google chatId prefix (expected gmail: or gchat:).',
        };
      }

      const messageId = `google:out:${cleanChatId}:${Date.now()}`;
      const outgoingMsg: NativeChatMessage = {
        id: messageId,
        connectorId: 'google',
        chatId: cleanChatId,
        chatTitle: this.chatTitles.get(cleanChatId) ?? cleanChatId,
        senderName: this.status.accountLabel ?? 'You',
        text: cleanText,
        timestamp: new Date().toISOString(),
        outgoing: true,
      };

      this.seenMessageIds.add(messageId);
      this.searchStore.upsertNativeMessage(outgoingMsg, this.status.linkedServiceId);
      this.status = { ...this.status, lastSyncAt: new Date().toISOString() };
      this.callbacks.onMessage?.({ ...outgoingMsg }, this.status.linkedServiceId);
      return { ok: true };
    } catch (error) {
      return {
        ok: false,
        error: redactSecrets(
          error instanceof Error ? error.message : 'Failed to send Google message.',
          [
            this.activeCreds?.accessToken,
            this.activeCreds?.refreshToken,
            this.activeCreds?.clientSecret,
          ],
        ),
      };
    }
  }

  /** Stops polling and cancels pending OAuth flows cleanly without erasing vault secrets. */
  public async dispose(): Promise<void> {
    this.abortInFlightAuth();
    await this.stopPolling();
    this.activeCreds = null;
  }

  /**
   * Validates credentials via userinfo, persists encrypted vault secrets,
   * syncs Gmail + Chat, and starts polling.
   */
  private async activateWithCredentials(
    initialCreds: StoredGoogleCredentials,
  ): Promise<NativeConnectorStatus> {
    this.activeCreds = { ...initialCreds };
    if (Date.now() >= initialCreds.expiresAt - 60_000 && initialCreds.refreshToken) {
      await this.refreshActiveToken();
    }

    const userInfo = await this.authedRequest<GoogleUserInfo>('GET', this.userInfoUrl);
    const active = this.activeCreds;
    if (!active) {
      throw new Error('Google credentials cleared during activation.');
    }

    this.vault.saveSecret<StoredGoogleCredentials>(VAULT_KEY, active);
    this.selfEmail = userInfo.email?.trim() || null;
    this.selfName = userInfo.name?.trim() || null;
    this.seenMessageIds.clear();
    this.chatTitles.clear();
    this.gmailThreadMeta.clear();

    const accountLabel = this.selfName || this.selfEmail || 'Google Account';
    const username = this.selfEmail;

    const connected = this.setStatus({
      state: 'connected',
      accountLabel,
      username,
      linkedServiceId: active.linkedServiceId,
      lastSyncAt: new Date().toISOString(),
      authStep: 'none',
      error: null,
    });

    await this.syncAllSources();
    this.startPolling();
    return connected;
  }

  /** Executes an authenticated Google API request, refreshing access tokens once on HTTP 401. */
  private async authedRequest<T>(
    method: 'GET' | 'POST',
    url: string,
    body?: unknown,
    signal?: AbortSignal,
    allowRetry: boolean = true,
  ): Promise<T> {
    const creds = this.activeCreds;
    if (!creds) {
      throw new Error('Google credentials are not loaded.');
    }

    const headers: Record<string, string> = {
      Authorization: `Bearer ${creds.accessToken}`,
    };
    if (body !== undefined) {
      headers['Content-Type'] = 'application/json';
    }

    const response = await this.fetchImpl(url, {
      method,
      headers,
      body: body !== undefined ? JSON.stringify(body) : undefined,
      signal,
    });

    if (response.status === 401 && allowRetry && creds.refreshToken) {
      await this.refreshActiveToken();
      return this.authedRequest<T>(method, url, body, signal, false);
    }

    if (!response.ok) {
      const err = new Error(`Google API request failed with HTTP ${response.status}.`);
      (err as Error & { status?: number }).status = response.status;
      throw err;
    }

    const text = await response.text();
    if (!text) {
      return undefined as T;
    }
    return JSON.parse(text) as T;
  }

  /** Refreshes the active Google access token using the stored refresh token. */
  private async refreshActiveToken(): Promise<void> {
    const creds = this.activeCreds;
    if (!creds?.refreshToken) {
      throw new Error('Google refresh_token is unavailable.');
    }

    const renewed = await refreshOAuthToken({
      tokenUrl: this.tokenUrl,
      clientId: creds.clientId,
      clientSecret: creds.clientSecret,
      refreshToken: creds.refreshToken,
      fetchImpl: this.fetchImpl,
    });

    const updated: StoredGoogleCredentials = {
      ...creds,
      accessToken: renewed.accessToken,
      refreshToken: renewed.refreshToken ?? creds.refreshToken,
      expiresAt: Date.now() + (renewed.expiresIn ?? 3600) * 1000,
    };
    this.activeCreds = updated;
    this.vault.saveSecret<StoredGoogleCredentials>(VAULT_KEY, updated);
  }

  /** Syncs Gmail inbox and Google Chat spaces in parallel. */
  private async syncAllSources(signal?: AbortSignal): Promise<void> {
    await Promise.all([this.syncGmailInbox(signal), this.syncGoogleChatSpaces(signal)]);
  }

  /** Syncs Gmail inbox threads (`users/me/messages?q=in:inbox&maxResults=15`). */
  private async syncGmailInbox(signal?: AbortSignal): Promise<void> {
    const listUrl = `${this.gmailBaseUrl}/users/me/messages?q=${encodeURIComponent('in:inbox')}&maxResults=15`;
    const list = await this.authedRequest<GmailListResponse>('GET', listUrl, undefined, signal);
    const refs = (list?.messages ?? []).filter(
      (ref) => !this.seenMessageIds.has(`google:gmail:${ref.id}`),
    );

    const details = await Promise.all(
      refs.map(async (ref) => {
        if (signal?.aborted) {
          return null;
        }
        try {
          return await this.authedRequest<GmailMessageDetail>(
            'GET',
            `${this.gmailBaseUrl}/users/me/messages/${encodeURIComponent(ref.id)}?format=metadata&metadataHeaders=Subject&metadataHeaders=From&metadataHeaders=Message-ID`,
            undefined,
            signal,
          );
        } catch {
          return null;
        }
      }),
    );

    const chronological = details.filter((d): d is GmailMessageDetail => d !== null).reverse();
    chronological.forEach((detail) => {
      const headers = detail.payload?.headers;
      const subject = findGmailHeader(headers, 'Subject') || 'Gmail';
      const rawFrom = findGmailHeader(headers, 'From');
      const messageIdHeader = findGmailHeader(headers, 'Message-ID') || undefined;
      const parsedFrom = parseFromHeader(rawFrom);
      const threadId = detail.threadId || detail.id;
      const chatId = `gmail:${threadId}`;

      this.chatTitles.set(chatId, subject);
      this.gmailThreadMeta.set(threadId, {
        subject,
        replyTo: parsedFrom.email,
        messageIdHeader,
      });

      const text = (detail.snippet ?? '').trim() || subject;
      if (!text) {
        return;
      }

      const messageId = `google:gmail:${detail.id}`;
      if (this.seenMessageIds.has(messageId)) {
        return;
      }
      this.seenMessageIds.add(messageId);

      const normalized: NativeChatMessage = {
        id: messageId,
        connectorId: 'google',
        chatId,
        chatTitle: subject,
        senderName: parsedFrom.displayName,
        text,
        timestamp: toIsoTimestamp(detail.internalDate),
        outgoing: Boolean(
          this.selfEmail && parsedFrom.email.toLowerCase() === this.selfEmail.toLowerCase(),
        ),
      };
      this.recordSyncedMessage(normalized);
    });
  }

  /**
   * Syncs Google Chat spaces (`chat/v1/spaces` + `/messages`).
   * Gracefully catches HTTP 403/404 when Google Chat API is unavailable on personal accounts.
   */
  private async syncGoogleChatSpaces(signal?: AbortSignal): Promise<void> {
    let spacesPayload: GoogleChatSpacesResponse;
    try {
      spacesPayload = await this.authedRequest<GoogleChatSpacesResponse>(
        'GET',
        `${this.chatBaseUrl}/spaces?pageSize=15`,
        undefined,
        signal,
      );
    } catch (error) {
      const { status } = error as { status?: number };
      if (status === 403 || status === 404) {
        return;
      }
      throw error;
    }

    const spaces = spacesPayload?.spaces ?? [];
    await Promise.all(
      spaces.map(async (space) => {
        if (signal?.aborted) {
          return;
        }
        const chatId = `gchat:${space.name}`;
        const chatTitle = space.displayName?.trim() || space.name;
        this.chatTitles.set(chatId, chatTitle);

        let msgsPayload: GoogleChatMessagesResponse;
        try {
          msgsPayload = await this.authedRequest<GoogleChatMessagesResponse>(
            'GET',
            `${this.chatBaseUrl}/${space.name}/messages?pageSize=15`,
            undefined,
            signal,
          );
        } catch (error) {
          const { status } = error as { status?: number };
          if (status === 403 || status === 404) {
            return;
          }
          return;
        }

        const ordered = [...(msgsPayload?.messages ?? [])].reverse();
        ordered.forEach((msg) => {
          const text = (msg.text ?? '').trim();
          if (!text || !msg.name) {
            return;
          }
          const messageId = `google:gchat:${msg.name}`;
          if (this.seenMessageIds.has(messageId)) {
            return;
          }
          this.seenMessageIds.add(messageId);

          const senderName = msg.sender?.displayName || msg.sender?.name || 'Google Chat User';
          const normalized: NativeChatMessage = {
            id: messageId,
            connectorId: 'google',
            chatId,
            chatTitle,
            senderName,
            text,
            timestamp: toIsoTimestamp(msg.createTime),
            outgoing: Boolean(this.selfName && senderName === this.selfName),
          };
          this.recordSyncedMessage(normalized);
        });
      }),
    );
  }

  /** Persists a synced message into SQLite FTS5 and notifies message listeners. */
  private recordSyncedMessage(message: NativeChatMessage): void {
    this.searchStore.upsertNativeMessage(message, this.status.linkedServiceId);
    this.status = { ...this.status, lastSyncAt: new Date().toISOString() };
    this.callbacks.onMessage?.({ ...message }, this.status.linkedServiceId);
  }

  /** Aborts any in-flight OAuth loopback wait. */
  private abortInFlightAuth(): void {
    if (this.authAbortController) {
      this.authAbortController.abort();
      this.authAbortController = null;
    }
  }

  /** Starts the background delta-polling loop. */
  private startPolling(): void {
    const controller = new AbortController();
    this.pollAbortController = controller;
    this.pollPromise = runAbortablePollLoop({
      signal: controller.signal,
      pollIntervalMs: this.pollIntervalMs,
      errorBaseDelayMs: this.pollErrorBaseDelayMs,
      errorMaxDelayMs: this.pollErrorMaxDelayMs,
      task: (signal) => this.syncAllSources(signal),
    });
  }

  /** Cancels active polling and awaits completion. */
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

  /** Updates internal status and emits a defensive snapshot to status listeners. */
  private setStatus(patch: Partial<NativeConnectorStatus>): NativeConnectorStatus {
    this.status = {
      ...this.status,
      ...patch,
      connectorId: 'google',
    };
    const snapshot = this.getStatus();
    this.callbacks.onStatusChanged?.(snapshot);
    return snapshot;
  }
}
