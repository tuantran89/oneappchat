import crypto from 'crypto';
import http from 'http';
import type { AddressInfo } from 'net';
import { shell } from 'electron';
import { redactSecrets } from './connector-utils';

/** Default OAuth browser authorization timeout (120 seconds). */
export const DEFAULT_OAUTH_TIMEOUT_MS = 120_000;

/** Vietnamese success page rendered in the system browser after loopback OAuth completion. */
export const OAUTH_SUCCESS_HTML = `<!DOCTYPE html>
<html lang="vi">
<head>
  <meta charset="utf-8" />
  <title>OneChatApp — Đăng nhập thành công</title>
  <style>
    body { font-family: system-ui, -apple-system, sans-serif; background: #0f172a; color: #f8fafc;
      display: flex; align-items: center; justify-content: center; min-height: 100vh; margin: 0; }
    .card { background: #1e293b; border: 1px solid #334155; border-radius: 16px;
      padding: 32px 36px; max-width: 480px; text-align: center; box-shadow: 0 20px 50px rgba(0,0,0,0.4); }
    h1 { font-size: 20px; margin: 0 0 12px; color: #38bdf8; }
    p { font-size: 14px; line-height: 1.6; color: #cbd5e1; margin: 0; }
  </style>
</head>
<body>
  <div class="card">
    <h1>OneChatApp</h1>
    <p>Đăng nhập thành công — Bạn có thể đóng tab này và quay lại OneChatApp</p>
  </div>
</body>
</html>`;

/** Generated PKCE challenge/verifier pair using RFC 7636 S256. */
export interface PkcePair {
  codeVerifier: string;
  codeChallenge: string;
  codeChallengeMethod: 'S256';
}

/** Input parameters supplied to the OAuth loopback runner. */
export interface LoopbackAuthRequest {
  buildAuthorizeUrl: (params: {
    redirectUri: string;
    state: string;
    codeChallenge: string;
    codeChallengeMethod: 'S256';
  }) => string;
  openExternalUrl?: (url: string) => Promise<void>;
  timeoutMs?: number;
  signal?: AbortSignal;
  callbackPath?: string;
}

/** Authorization code and PKCE verifier captured from the OAuth loopback redirect. */
export interface LoopbackAuthResult {
  code: string;
  state: string;
  redirectUri: string;
  codeVerifier: string;
}

/** Injectable runner abstraction enabling deterministic OAuth loopback unit tests. */
export type LoopbackAuthRunner = (request: LoopbackAuthRequest) => Promise<LoopbackAuthResult>;

/** Normalized OAuth 2.0 token endpoint response. */
export interface OAuthTokenResponse {
  accessToken: string;
  refreshToken?: string;
  expiresIn?: number;
  tokenType?: string;
  scope?: string;
}

interface RawOAuthTokenPayload {
  access_token?: string;
  refresh_token?: string;
  expires_in?: number;
  token_type?: string;
  scope?: string;
  error?: string;
  error_description?: string;
}

/**
 * Generates an RFC 7636 PKCE `code_verifier` and `S256` SHA-256 `code_challenge`.
 *
 * @returns PKCE verifier and S256 challenge pair.
 */
export function generatePkcePair(): PkcePair {
  const codeVerifier = crypto.randomBytes(32).toString('base64url');
  const codeChallenge = crypto.createHash('sha256').update(codeVerifier).digest('base64url');
  return {
    codeVerifier,
    codeChallenge,
    codeChallengeMethod: 'S256',
  };
}

/**
 * Generates a cryptographically random OAuth 2.0 CSRF `state` token.
 *
 * @returns URL-safe random state string.
 */
export function generateOAuthState(): string {
  return crypto.randomBytes(24).toString('base64url');
}

/**
 * Opens an external OAuth authorization URL in the user's default system browser.
 *
 * @param url - Authorization URL to open.
 */
export async function defaultOpenExternalUrl(url: string): Promise<void> {
  if (!shell || typeof shell.openExternal !== 'function') {
    throw new Error('Electron shell.openExternal is unavailable.');
  }
  await shell.openExternal(url);
}

/**
 * Renders an error HTML page for rejected or CSRF-mismatched OAuth callbacks.
 *
 * @param message - Safe error description.
 * @returns Escaped HTML document string.
 */
function buildErrorHtml(message: string): string {
  const escaped = message.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  return `<!DOCTYPE html>
<html lang="vi">
<head><meta charset="utf-8" /><title>OneChatApp — Lỗi đăng nhập</title></head>
<body style="font-family:system-ui,sans-serif;background:#0f172a;color:#f8fafc;padding:32px;">
  <h2>Đăng nhập không thành công</h2>
  <p>${escaped}</p>
</body>
</html>`;
}

/**
 * Starts an ephemeral `127.0.0.1:0` HTTP loopback server, launches the OAuth browser flow
 * with PKCE `S256` and strict `state` CSRF validation, and resolves with the authorization code.
 *
 * @param request - Loopback OAuth configuration and URL builder.
 * @returns Captured authorization code, validated state, redirect URI, and PKCE verifier.
 */
export async function defaultLoopbackAuthRunner(
  request: LoopbackAuthRequest,
): Promise<LoopbackAuthResult> {
  const callbackPath = request.callbackPath ?? '/oauth/callback';
  const timeoutMs = request.timeoutMs ?? DEFAULT_OAUTH_TIMEOUT_MS;
  const openExternal = request.openExternalUrl ?? defaultOpenExternalUrl;
  const pkce = generatePkcePair();
  const expectedState = generateOAuthState();

  return new Promise<LoopbackAuthResult>((resolve, reject) => {
    let settled = false;
    let timeoutHandle: NodeJS.Timeout | null = null;
    let server: http.Server;

    let onAbort: () => void = () => {};

    const cleanup = (): void => {
      if (timeoutHandle) {
        clearTimeout(timeoutHandle);
        timeoutHandle = null;
      }
      if (request.signal) {
        request.signal.removeEventListener('abort', onAbort);
      }
      try {
        if (typeof server.closeAllConnections === 'function') {
          server.closeAllConnections();
        }
        server.close();
      } catch {
        // Ignore close errors if server failed before listening.
      }
    };

    const fail = (err: Error): void => {
      if (settled) {
        return;
      }
      settled = true;
      cleanup();
      reject(err);
    };

    const succeed = (result: LoopbackAuthResult): void => {
      if (settled) {
        return;
      }
      settled = true;
      cleanup();
      resolve(result);
    };

    onAbort = (): void => {
      fail(new Error('OAuth browser login was cancelled.'));
    };

    if (request.signal?.aborted) {
      reject(new Error('OAuth browser login was cancelled.'));
      return;
    }

    server = http.createServer((req, res) => {
      const reqUrl = new URL(req.url ?? '/', 'http://127.0.0.1');
      if (reqUrl.pathname !== callbackPath) {
        res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
        res.end('Not found');
        return;
      }

      const oauthError = reqUrl.searchParams.get('error');
      const oauthErrorDesc = reqUrl.searchParams.get('error_description');
      if (oauthError) {
        const message = oauthErrorDesc ? `${oauthError}: ${oauthErrorDesc}` : oauthError;
        res.writeHead(400, { 'Content-Type': 'text/html; charset=utf-8' });
        res.end(buildErrorHtml(message));
        fail(new Error(`OAuth authorization failed: ${message}`));
        return;
      }

      const returnedState = reqUrl.searchParams.get('state');
      if (!returnedState || returnedState !== expectedState) {
        const msg = 'OAuth state mismatch (CSRF check failed).';
        res.writeHead(400, { 'Content-Type': 'text/html; charset=utf-8' });
        res.end(buildErrorHtml(msg));
        fail(new Error(msg));
        return;
      }

      const code = reqUrl.searchParams.get('code')?.trim();
      if (!code) {
        const msg = 'Missing authorization code in OAuth callback.';
        res.writeHead(400, { 'Content-Type': 'text/html; charset=utf-8' });
        res.end(buildErrorHtml(msg));
        fail(new Error(msg));
        return;
      }

      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
      res.end(OAUTH_SUCCESS_HTML);

      const address = server.address() as AddressInfo;
      const redirectUri = `http://127.0.0.1:${address.port}${callbackPath}`;
      succeed({
        code,
        state: returnedState,
        redirectUri,
        codeVerifier: pkce.codeVerifier,
      });
    });

    server.on('error', (err) => {
      fail(err instanceof Error ? err : new Error('OAuth loopback server error.'));
    });

    if (request.signal) {
      request.signal.addEventListener('abort', onAbort, { once: true });
    }

    timeoutHandle = setTimeout(() => {
      fail(new Error(`OAuth login timed out after ${Math.round(timeoutMs / 1000)}s.`));
    }, timeoutMs);
    if (typeof timeoutHandle.unref === 'function') {
      timeoutHandle.unref();
    }

    server.listen(0, '127.0.0.1', () => {
      if (settled) {
        return;
      }
      const address = server.address() as AddressInfo;
      const redirectUri = `http://127.0.0.1:${address.port}${callbackPath}`;
      const authorizeUrl = request.buildAuthorizeUrl({
        redirectUri,
        state: expectedState,
        codeChallenge: pkce.codeChallenge,
        codeChallengeMethod: pkce.codeChallengeMethod,
      });

      Promise.resolve(openExternal(authorizeUrl)).catch((err) => {
        fail(
          err instanceof Error
            ? err
            : new Error('Failed to open system browser for OAuth authorization.'),
        );
      });
    });
  });
}

/**
 * Posts an application/x-www-form-urlencoded request to an OAuth 2.0 token endpoint
 * and normalizes the returned access/refresh tokens.
 *
 * @param tokenUrl - Provider OAuth token endpoint URL.
 * @param bodyParams - Form parameters for code exchange or token refresh.
 * @param fetchImpl - Injectable fetch implementation.
 * @param secretsToRedact - Secret strings to scrub from any error text.
 * @returns Normalized OAuthTokenResponse.
 */
async function postOAuthTokenRequest(
  tokenUrl: string,
  bodyParams: URLSearchParams,
  fetchImpl: typeof fetch,
  secretsToRedact: ReadonlyArray<string | undefined>,
): Promise<OAuthTokenResponse> {
  const response = await fetchImpl(tokenUrl, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/x-www-form-urlencoded',
    },
    body: bodyParams.toString(),
  });

  let payload: RawOAuthTokenPayload = {};
  try {
    payload = (await response.json()) as RawOAuthTokenPayload;
  } catch {
    if (!response.ok) {
      throw new Error(`OAuth token endpoint failed with HTTP ${response.status}.`);
    }
  }

  if (!response.ok || payload.error || !payload.access_token) {
    const rawDetail =
      payload.error_description ||
      payload.error ||
      `OAuth token request failed with HTTP ${response.status}.`;
    throw new Error(redactSecrets(rawDetail, secretsToRedact));
  }

  return {
    accessToken: payload.access_token,
    refreshToken: payload.refresh_token,
    expiresIn: typeof payload.expires_in === 'number' ? payload.expires_in : undefined,
    tokenType: payload.token_type,
    scope: payload.scope,
  };
}

/**
 * Exchanges an OAuth 2.0 authorization code + PKCE `code_verifier` for tokens.
 *
 * @param params - Token endpoint, client metadata, authorization code, and PKCE verifier.
 * @returns Normalized OAuthTokenResponse.
 */
export async function exchangeOAuthCode(params: {
  tokenUrl: string;
  clientId: string;
  clientSecret?: string;
  code: string;
  redirectUri: string;
  codeVerifier: string;
  fetchImpl?: typeof fetch;
}): Promise<OAuthTokenResponse> {
  const form = new URLSearchParams({
    grant_type: 'authorization_code',
    client_id: params.clientId,
    code: params.code,
    redirect_uri: params.redirectUri,
    code_verifier: params.codeVerifier,
  });
  if (params.clientSecret) {
    form.set('client_secret', params.clientSecret);
  }
  return postOAuthTokenRequest(params.tokenUrl, form, params.fetchImpl ?? fetch, [
    params.clientSecret,
    params.code,
    params.codeVerifier,
  ]);
}

/**
 * Renews an expired OAuth 2.0 access token using a stored `refresh_token`.
 *
 * @param params - Token endpoint, client credentials, and refresh token.
 * @returns Renewed OAuthTokenResponse.
 */
export async function refreshOAuthToken(params: {
  tokenUrl: string;
  clientId: string;
  clientSecret?: string;
  refreshToken: string;
  scope?: string;
  fetchImpl?: typeof fetch;
}): Promise<OAuthTokenResponse> {
  const form = new URLSearchParams({
    grant_type: 'refresh_token',
    client_id: params.clientId,
    refresh_token: params.refreshToken,
  });
  if (params.clientSecret) {
    form.set('client_secret', params.clientSecret);
  }
  if (params.scope) {
    form.set('scope', params.scope);
  }
  return postOAuthTokenRequest(params.tokenUrl, form, params.fetchImpl ?? fetch, [
    params.clientSecret,
    params.refreshToken,
  ]);
}
