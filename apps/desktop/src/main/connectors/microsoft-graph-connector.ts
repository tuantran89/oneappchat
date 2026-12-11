import {
  ActionResult,
  MicrosoftGraphConnectorConfigInput,
  MicrosoftGraphConnectorConfigInputSchema,
  NativeChatMessage,
  NativeConnectorStatus,
} from '@onechat/shared';
import type { SqliteSearchStore } from '../search/sqlite-store';
import {
  createInitialConnectorStatus,
  redactSecrets,
  runAbortablePollLoop,
  stripHtmlToText,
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

/** Default Microsoft Graph REST API v1.0 base URL. */
export const DEFAULT_MS_GRAPH_BASE_URL = 'https://graph.microsoft.com/v1.0';

/** Default Microsoft Entra ID OAuth 2.0 base URL. */
export const DEFAULT_MS_AUTH_BASE_URL = 'https://login.microsoftonline.com';

/** Default Microsoft Graph delegated scopes for Teams + Outlook Mail. */
export const MS_GRAPH_SCOPES = 'User.Read offline_access Chat.ReadWrite Mail.ReadWrite';

const VAULT_KEY = 'microsoft-graph';

/** Configuration and dependency injection options for `MicrosoftGraphConnector`. */
export interface MicrosoftGraphConnectorOptions {
  vault: CredentialVault;
  searchStore: Pick<SqliteSearchStore, 'upsertNativeMessage' | 'clearConnectorMessages'>;
  callbacks?: NativeConnectorCallbacks;
  fetchImpl?: typeof fetch;
  openExternalUrl?: (url: string) => Promise<void>;
  loopbackAuthRunner?: LoopbackAuthRunner;
  graphBaseUrl?: string;
  authBaseUrl?: string;
  pollIntervalMs?: number;
  pollErrorBaseDelayMs?: number;
  pollErrorMaxDelayMs?: number;
}

interface StoredMsGraphCredentials {
  clientId: string;
  tenantId: string;
  accessToken: string;
  refreshToken?: string;
  expiresAt: number;
  linkedServiceId: string | null;
}

interface MsGraphUser {
  id?: string;
  displayName?: string;
  mail?: string;
  userPrincipalName?: string;
}

interface MsGraphChat {
  id: string;
  topic?: string | null;
  chatType?: string;
}

interface MsGraphChatMessage {
  id: string;
  createdDateTime?: string;
  from?: {
    user?: {
      id?: string;
      displayName?: string;
    };
  };
  body?: {
    content?: string;
    contentType?: string;
  };
}

interface MsGraphMailMessage {
  id: string;
  subject?: string;
  bodyPreview?: string;
  receivedDateTime?: string;
  body?: {
    content?: string;
    contentType?: string;
  };
  from?: {
    emailAddress?: {
      name?: string;
      address?: string;
    };
  };
}

interface GraphListResponse<T> {
  value?: T[];
}

/**
 * Native Microsoft Graph connector using Entra ID OAuth 2.0 PKCE loopback sign-on.
 * Syncs Microsoft Teams chats (`teams:<id>`) and Outlook inbox mail (`outlook:<id>`) into
 * SQLite FTS5, refreshes tokens automatically, and sends native replies.
 */
export class MicrosoftGraphConnector implements NativeConnector {
  public readonly id = 'microsoft-graph' as const;

  private readonly vault: CredentialVault;

  private readonly searchStore: Pick<
    SqliteSearchStore,
    'upsertNativeMessage' | 'clearConnectorMessages'
  >;

  private readonly callbacks: NativeConnectorCallbacks;

  private readonly fetchImpl: typeof fetch;

  private readonly openExternalUrl?: (url: string) => Promise<void>;

  private readonly loopbackAuthRunner: LoopbackAuthRunner;

  private readonly graphBaseUrl: string;

  private readonly authBaseUrl: string;

  private readonly pollIntervalMs: number;

  private readonly pollErrorBaseDelayMs: number;

  private readonly pollErrorMaxDelayMs: number;

  private status: NativeConnectorStatus;

  private activeCreds: StoredMsGraphCredentials | null = null;

  private selfUserId: string | null = null;

  private authAbortController: AbortController | null = null;

  private pollAbortController: AbortController | null = null;

  private pollPromise: Promise<void> | null = null;

  private readonly seenMessageIds = new Set<string>();

  private readonly chatTitles = new Map<string, string>();

  /**
   * Creates a new MicrosoftGraphConnector instance.
   *
   * @param options - Vault, SQLite store, callbacks, and optional OAuth/fetch overrides.
   */
  constructor(options: MicrosoftGraphConnectorOptions) {
    this.vault = options.vault;
    this.searchStore = options.searchStore;
    this.callbacks = options.callbacks ?? {};
    this.fetchImpl = options.fetchImpl ?? fetch;
    this.openExternalUrl = options.openExternalUrl;
    this.loopbackAuthRunner = options.loopbackAuthRunner ?? defaultLoopbackAuthRunner;
    this.graphBaseUrl = (options.graphBaseUrl ?? DEFAULT_MS_GRAPH_BASE_URL).replace(/\/+$/, '');
    this.authBaseUrl = (options.authBaseUrl ?? DEFAULT_MS_AUTH_BASE_URL).replace(/\/+$/, '');
    this.pollIntervalMs = options.pollIntervalMs ?? 12_000;
    this.pollErrorBaseDelayMs = options.pollErrorBaseDelayMs ?? 1000;
    this.pollErrorMaxDelayMs = options.pollErrorMaxDelayMs ?? 30_000;
    this.status = createInitialConnectorStatus('microsoft-graph');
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
   * Launches Microsoft Entra OAuth 2.0 PKCE browser sign-in, exchanges the authorization code,
   * stores encrypted tokens in `CredentialVault`, syncs Teams + Outlook, and starts polling.
   *
   * @param rawInput - Microsoft Graph connector configuration payload.
   * @returns Updated NativeConnectorStatus snapshot.
   */
  public async connect(rawInput: unknown): Promise<NativeConnectorStatus> {
    let input: MicrosoftGraphConnectorConfigInput;
    try {
      input = MicrosoftGraphConnectorConfigInputSchema.parse(rawInput);
    } catch (error) {
      return this.setStatus({
        state: 'error',
        authStep: 'none',
        error: error instanceof Error ? error.message : 'Invalid Microsoft Graph connector input.',
      });
    }

    await this.stopPolling();
    this.abortInFlightAuth();

    const clientId = (input.clientId ?? process.env.ONECHAT_MS_CLIENT_ID ?? '').trim();
    const tenantId = (input.tenantId ?? 'common').trim() || 'common';
    const linkedServiceId = input.linkedServiceId ?? null;

    if (!clientId) {
      return this.setStatus({
        state: 'error',
        accountLabel: null,
        username: null,
        authStep: 'none',
        error: 'Microsoft Entra clientId is required (or set ONECHAT_MS_CLIENT_ID).',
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
      const authorizeEndpoint = `${this.authBaseUrl}/${encodeURIComponent(tenantId)}/oauth2/v2.0/authorize`;
      const tokenEndpoint = `${this.authBaseUrl}/${encodeURIComponent(tenantId)}/oauth2/v2.0/token`;

      const authResult = await this.loopbackAuthRunner({
        openExternalUrl: this.openExternalUrl,
        signal: authAbort.signal,
        buildAuthorizeUrl: ({ redirectUri, state, codeChallenge, codeChallengeMethod }) => {
          const params = new URLSearchParams({
            client_id: clientId,
            response_type: 'code',
            redirect_uri: redirectUri,
            response_mode: 'query',
            scope: MS_GRAPH_SCOPES,
            state,
            code_challenge: codeChallenge,
            code_challenge_method: codeChallengeMethod,
          });
          return `${authorizeEndpoint}?${params.toString()}`;
        },
      });

      const tokens = await exchangeOAuthCode({
        tokenUrl: tokenEndpoint,
        clientId,
        code: authResult.code,
        redirectUri: authResult.redirectUri,
        codeVerifier: authResult.codeVerifier,
        fetchImpl: this.fetchImpl,
      });

      const creds: StoredMsGraphCredentials = {
        clientId,
        tenantId,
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
          error instanceof Error ? error.message : 'Microsoft Graph OAuth login failed.',
          [clientId],
        ),
      });
    } finally {
      if (this.authAbortController === authAbort) {
        this.authAbortController = null;
      }
    }
  }

  /**
   * Restores a Microsoft Graph session from `CredentialVault`, refreshing expired tokens if needed.
   *
   * @returns Resulting NativeConnectorStatus snapshot.
   */
  public async reconnectFromVault(): Promise<NativeConnectorStatus> {
    const stored = this.vault.readSecret<StoredMsGraphCredentials>(VAULT_KEY);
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
          error instanceof Error ? error.message : 'Failed to restore Microsoft Graph session.',
          [stored.accessToken, stored.refreshToken],
        ),
      });
    }
  }

  /**
   * Disconnects the Microsoft Graph connector, stops polling, and erases stored tokens.
   *
   * @returns Disconnected NativeConnectorStatus snapshot.
   */
  public async disconnect(): Promise<NativeConnectorStatus> {
    this.abortInFlightAuth();
    await this.stopPolling();
    this.activeCreds = null;
    this.selfUserId = null;
    this.seenMessageIds.clear();
    this.chatTitles.clear();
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
   * Sends a reply to a Teams chat (`teams:<id>`) or Outlook email (`outlook:<id>`).
   *
   * @param chatId - Prefixed thread ID (`teams:<id>` or `outlook:<id>`).
   * @param text - Non-empty reply body.
   * @returns ActionResult indicating delivery success or error.
   */
  public async sendMessage(chatId: string, text: string): Promise<ActionResult> {
    const cleanChatId = chatId.trim();
    const cleanText = text.trim();
    if (!cleanChatId || !cleanText) {
      return { ok: false, error: 'chatId and non-empty text are required.' };
    }
    if (this.status.state !== 'connected' || !this.activeCreds) {
      return { ok: false, error: 'Microsoft Graph connector is not connected.' };
    }

    try {
      if (cleanChatId.startsWith('teams:')) {
        const teamsChatId = cleanChatId.slice('teams:'.length);
        await this.graphRequest('POST', `/me/chats/${encodeURIComponent(teamsChatId)}/messages`, {
          body: { content: cleanText },
        });
      } else if (cleanChatId.startsWith('outlook:')) {
        const outlookMsgId = cleanChatId.slice('outlook:'.length);
        await this.graphRequest('POST', `/me/messages/${encodeURIComponent(outlookMsgId)}/reply`, {
          comment: cleanText,
        });
      } else {
        return {
          ok: false,
          error: 'Invalid Microsoft Graph chatId prefix (expected teams: or outlook:).',
        };
      }

      const messageId = `ms:out:${cleanChatId}:${Date.now()}`;
      const outgoingMsg: NativeChatMessage = {
        id: messageId,
        connectorId: 'microsoft-graph',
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
          error instanceof Error ? error.message : 'Failed to send Microsoft Graph reply.',
          [this.activeCreds?.accessToken, this.activeCreds?.refreshToken],
        ),
      };
    }
  }

  /** Stops polling and cancels in-flight OAuth flows cleanly without erasing vault tokens. */
  public async dispose(): Promise<void> {
    this.abortInFlightAuth();
    await this.stopPolling();
    this.activeCreds = null;
  }

  /**
   * Verifies tokens against `/me`, persists encrypted credentials,
   * syncs Teams + Outlook, and starts polling.
   */
  private async activateWithCredentials(
    initialCreds: StoredMsGraphCredentials,
  ): Promise<NativeConnectorStatus> {
    this.activeCreds = { ...initialCreds };
    if (Date.now() >= initialCreds.expiresAt - 60_000 && initialCreds.refreshToken) {
      await this.refreshActiveToken();
    }

    const me = await this.graphRequest<MsGraphUser>('GET', '/me');
    const active = this.activeCreds;
    if (!active) {
      throw new Error('Microsoft Graph credentials cleared during activation.');
    }

    this.vault.saveSecret<StoredMsGraphCredentials>(VAULT_KEY, active);
    this.selfUserId = me.id ?? null;
    this.seenMessageIds.clear();
    this.chatTitles.clear();

    const accountLabel =
      me.displayName?.trim() || me.mail || me.userPrincipalName || 'Microsoft Account';
    const username = me.mail || me.userPrincipalName || null;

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

  /** Executes a Microsoft Graph REST request, refreshing expired access tokens once on HTTP 401. */
  private async graphRequest<T>(
    method: 'GET' | 'POST',
    endpoint: string,
    body?: unknown,
    signal?: AbortSignal,
    allowRetry: boolean = true,
  ): Promise<T> {
    const creds = this.activeCreds;
    if (!creds) {
      throw new Error('Microsoft Graph credentials are not loaded.');
    }

    const headers: Record<string, string> = {
      Authorization: `Bearer ${creds.accessToken}`,
    };
    if (body !== undefined) {
      headers['Content-Type'] = 'application/json';
    }

    const response = await this.fetchImpl(`${this.graphBaseUrl}${endpoint}`, {
      method,
      headers,
      body: body !== undefined ? JSON.stringify(body) : undefined,
      signal,
    });

    if (response.status === 401 && allowRetry && creds.refreshToken) {
      await this.refreshActiveToken();
      return this.graphRequest<T>(method, endpoint, body, signal, false);
    }

    if (!response.ok) {
      const err = new Error(
        `Microsoft Graph ${endpoint.split('?')[0]} failed with HTTP ${response.status}.`,
      );
      (err as Error & { status?: number }).status = response.status;
      throw err;
    }

    if (response.status === 204 || response.status === 202) {
      return undefined as T;
    }

    const text = await response.text();
    if (!text) {
      return undefined as T;
    }
    return JSON.parse(text) as T;
  }

  /** Refreshes the active OAuth access token using the stored `refresh_token` and updates vault. */
  private async refreshActiveToken(): Promise<void> {
    const creds = this.activeCreds;
    if (!creds?.refreshToken) {
      throw new Error('Microsoft Graph refresh_token is unavailable.');
    }
    const tokenEndpoint = `${this.authBaseUrl}/${encodeURIComponent(creds.tenantId)}/oauth2/v2.0/token`;
    const renewed = await refreshOAuthToken({
      tokenUrl: tokenEndpoint,
      clientId: creds.clientId,
      refreshToken: creds.refreshToken,
      scope: MS_GRAPH_SCOPES,
      fetchImpl: this.fetchImpl,
    });

    const updated: StoredMsGraphCredentials = {
      ...creds,
      accessToken: renewed.accessToken,
      refreshToken: renewed.refreshToken ?? creds.refreshToken,
      expiresAt: Date.now() + (renewed.expiresIn ?? 3600) * 1000,
    };
    this.activeCreds = updated;
    this.vault.saveSecret<StoredMsGraphCredentials>(VAULT_KEY, updated);
  }

  /** Syncs both Microsoft Teams chats and Outlook inbox messages into SQLite FTS5. */
  private async syncAllSources(signal?: AbortSignal): Promise<void> {
    await Promise.all([this.syncTeamsChats(signal), this.syncOutlookInbox(signal)]);
  }

  /**
   * Syncs Microsoft Teams chats (`/me/chats` + `/messages`),
   * gracefully skipping 403/404 when unlicensed.
   */
  private async syncTeamsChats(signal?: AbortSignal): Promise<void> {
    let chatsPayload: GraphListResponse<MsGraphChat>;
    try {
      chatsPayload = await this.graphRequest<GraphListResponse<MsGraphChat>>(
        'GET',
        '/me/chats?$top=15',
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

    const chats = chatsPayload?.value ?? [];
    await Promise.all(
      chats.map(async (chat) => {
        if (signal?.aborted) {
          return;
        }
        const chatId = `teams:${chat.id}`;
        const chatTitle = chat.topic?.trim() || `Teams ${chat.chatType ?? 'Chat'}`;
        this.chatTitles.set(chatId, chatTitle);

        let messagesPayload: GraphListResponse<MsGraphChatMessage>;
        try {
          messagesPayload = await this.graphRequest<GraphListResponse<MsGraphChatMessage>>(
            'GET',
            `/me/chats/${encodeURIComponent(chat.id)}/messages?$top=15`,
            undefined,
            signal,
          );
        } catch {
          return;
        }

        const msgs = [...(messagesPayload?.value ?? [])].reverse();
        msgs.forEach((msg) => {
          const text = stripHtmlToText(msg.body?.content);
          if (!text || !msg.id) {
            return;
          }
          const messageId = `ms:teams:${chat.id}:${msg.id}`;
          if (this.seenMessageIds.has(messageId)) {
            return;
          }
          this.seenMessageIds.add(messageId);

          const normalized: NativeChatMessage = {
            id: messageId,
            connectorId: 'microsoft-graph',
            chatId,
            chatTitle,
            senderName: msg.from?.user?.displayName || 'Teams User',
            text,
            timestamp: toIsoTimestamp(msg.createdDateTime),
            outgoing: Boolean(this.selfUserId && msg.from?.user?.id === this.selfUserId),
          };
          this.recordSyncedMessage(normalized);
        });
      }),
    );
  }

  /** Syncs Outlook inbox messages (`/me/mailFolders/inbox/messages?$top=15`). */
  private async syncOutlookInbox(signal?: AbortSignal): Promise<void> {
    const mailPayload = await this.graphRequest<GraphListResponse<MsGraphMailMessage>>(
      'GET',
      '/me/mailFolders/inbox/messages?$top=15',
      undefined,
      signal,
    );

    const messages = [...(mailPayload?.value ?? [])].reverse();
    messages.forEach((msg) => {
      if (!msg.id) {
        return;
      }
      const chatId = `outlook:${msg.id}`;
      const chatTitle = msg.subject?.trim() || 'Outlook Mail';
      this.chatTitles.set(chatId, chatTitle);

      const text = msg.bodyPreview?.trim() || stripHtmlToText(msg.body?.content) || chatTitle;
      if (!text) {
        return;
      }

      const messageId = `ms:outlook:${msg.id}`;
      if (this.seenMessageIds.has(messageId)) {
        return;
      }
      this.seenMessageIds.add(messageId);

      const senderName =
        msg.from?.emailAddress?.name?.trim() ||
        msg.from?.emailAddress?.address?.trim() ||
        'Outlook Sender';

      const normalized: NativeChatMessage = {
        id: messageId,
        connectorId: 'microsoft-graph',
        chatId,
        chatTitle,
        senderName,
        text,
        timestamp: toIsoTimestamp(msg.receivedDateTime),
        outgoing: false,
      };
      this.recordSyncedMessage(normalized);
    });
  }

  /** Persists a synced message into SQLite FTS5 and notifies message listeners. */
  private recordSyncedMessage(message: NativeChatMessage): void {
    this.searchStore.upsertNativeMessage(message, this.status.linkedServiceId);
    this.status = { ...this.status, lastSyncAt: new Date().toISOString() };
    this.callbacks.onMessage?.({ ...message }, this.status.linkedServiceId);
  }

  /** Aborts any active OAuth loopback wait. */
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

  /** Updates internal status and emits a snapshot to status listeners. */
  private setStatus(patch: Partial<NativeConnectorStatus>): NativeConnectorStatus {
    this.status = {
      ...this.status,
      ...patch,
      connectorId: 'microsoft-graph',
    };
    const snapshot = this.getStatus();
    this.callbacks.onStatusChanged?.(snapshot);
    return snapshot;
  }
}
