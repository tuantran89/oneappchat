import crypto from 'crypto';
import { Session, app, net, session } from 'electron';
import { ProxyConfig, ProxyProtocol, ProxyTestResult, isSafeHttpUrl } from '@onechat/shared';

/** Default connectivity check target URL used by ProxyManager.testConnection. */
export const DEFAULT_PROXY_TEST_URL = 'https://cloudflare.com/cdn-cgi/trace';

/** Timeout in milliseconds for proxy connectivity tests. */
export const PROXY_TEST_TIMEOUT_MS = 5000;

/** Maximum consecutive proxy authentication attempts per request key to prevent loops. */
export const MAX_PROXY_AUTH_RETRIES = 2;

const ALLOWED_PROTOCOLS: ReadonlySet<ProxyProtocol> = new Set([
  'http',
  'https',
  'socks4',
  'socks5',
]);

interface StoredProxyCredentials {
  username: string;
  password: string;
}

interface ProxyLoginDetails {
  url?: string;
}

interface ProxyLoginAuthInfo {
  isProxy?: boolean;
  host?: string;
  port?: number;
}

type ProxyLoginCallback = (username?: string, password?: string) => void;

type AppLoginListener = (
  event: Electron.Event,
  webContents: Electron.WebContents,
  details: ProxyLoginDetails,
  authInfo: ProxyLoginAuthInfo,
  callback: ProxyLoginCallback,
) => void;

/**
 * Validates a custom ProxyConfig and converts it into Electron's `session.setProxy` format.
 * Rejects whitespace, semicolons, commas, or newlines in host/bypass rules to prevent proxy
 * rule injection attacks.
 *
 * @param proxy - Optional ProxyConfig from a service or session profile.
 * @returns Electron ProxyConfig object (`{ mode: 'direct' }` or `{ mode: 'fixed_servers', ... }`).
 */
export function buildElectronProxyConfig(proxy?: ProxyConfig): Electron.ProxyConfig {
  if (!proxy || proxy.mode === 'direct') {
    return { mode: 'direct' };
  }

  if (!ALLOWED_PROTOCOLS.has(proxy.protocol)) {
    throw new Error(`Unsupported proxy protocol: ${String(proxy.protocol)}`);
  }

  const host = typeof proxy.host === 'string' ? proxy.host.trim() : '';
  if (host.length === 0 || /[\s;,\r\n]/.test(host)) {
    throw new Error('Proxy host must be a valid hostname or IP without whitespace or semicolons.');
  }

  if (!Number.isInteger(proxy.port) || proxy.port < 1 || proxy.port > 65535) {
    throw new Error('Proxy port must be an integer between 1 and 65535.');
  }

  const rawBypass = typeof proxy.bypassList === 'string' ? proxy.bypassList.trim() : '';
  if (/[\r\n]/.test(rawBypass)) {
    throw new Error('Proxy bypass list must not contain newline characters.');
  }

  return {
    mode: 'fixed_servers',
    proxyRules: `${proxy.protocol}://${host}:${proxy.port}`,
    proxyBypassRules: rawBypass.length > 0 ? rawBypass : '<local>',
  };
}

/**
 * Manages per-session proxy rules, authenticated proxy credential fulfillment via Electron's
 * `app.on('login')` event with retry loop protection, and ephemeral proxy connectivity tests.
 */
export class ProxyManager {
  private readonly sessionCredentials = new WeakMap<Session, StoredProxyCredentials>();

  private readonly authRetryCounts = new Map<string, number>();

  private readonly loginListener: AppLoginListener;

  private disposed = false;

  /**
   * Creates a new ProxyManager and attaches the global `app.on('login')` proxy auth listener.
   */
  constructor() {
    this.loginListener = (event, webContents, details, authInfo, callback) => {
      if (!authInfo?.isProxy || !webContents?.session) {
        return;
      }

      const creds = this.sessionCredentials.get(webContents.session);
      if (!creds) {
        return;
      }

      const requestKey = [
        webContents.id,
        authInfo.host ?? '',
        authInfo.port ?? 0,
        details?.url ?? '',
      ].join('|');

      const attempts = this.authRetryCounts.get(requestKey) ?? 0;
      event.preventDefault();

      if (attempts >= MAX_PROXY_AUTH_RETRIES) {
        callback();
        return;
      }

      if (this.authRetryCounts.size > 500) {
        this.authRetryCounts.clear();
      }
      this.authRetryCounts.set(requestKey, attempts + 1);
      callback(creds.username, creds.password);
    };

    if (app && typeof app.on === 'function') {
      app.on('login', this.loginListener as unknown as (...args: unknown[]) => void);
    }
  }

  /**
   * Applies the resolved proxy configuration to a target Electron Session and updates
   * stored proxy credentials for `app.on('login')` fulfillment.
   *
   * @param sess - Target Electron Session.
   * @param proxy - Optional ProxyConfig (`undefined` or `mode: 'direct'` resets to direct).
   */
  public async applyToSession(sess: Session, proxy?: ProxyConfig): Promise<void> {
    const electronConfig = buildElectronProxyConfig(proxy);

    if (
      proxy?.mode === 'custom' &&
      typeof proxy.username === 'string' &&
      proxy.username.length > 0
    ) {
      this.sessionCredentials.set(sess, {
        username: proxy.username,
        password: proxy.password ?? '',
      });
    } else {
      this.sessionCredentials.delete(sess);
    }

    if (typeof sess.setProxy === 'function') {
      await sess.setProxy(electronConfig);
    }
  }

  /**
   * Tests end-to-end connectivity through a candidate ProxyConfig using an ephemeral
   * isolated session partition and a 5-second timeout, clearing temporary storage afterward.
   *
   * @param proxy - Candidate ProxyConfig to test.
   * @param targetUrl - Optional HTTP(S) endpoint URL (defaults to Cloudflare trace).
   * @returns ProxyTestResult containing success status, latency, HTTP status, or error.
   */
  public async testConnection(
    proxy: ProxyConfig,
    targetUrl: string = DEFAULT_PROXY_TEST_URL,
  ): Promise<ProxyTestResult> {
    if (!isSafeHttpUrl(targetUrl)) {
      return { ok: false, error: 'Target URL must be a valid HTTP(S) URL.' };
    }

    try {
      buildElectronProxyConfig(proxy);
    } catch (error) {
      return {
        ok: false,
        error: error instanceof Error ? error.message : 'Invalid proxy configuration.',
      };
    }

    const tempPartition = `temp:proxy-test-${crypto.randomUUID()}`;
    const tempSession = session.fromPartition(tempPartition);
    const controller = new AbortController();
    let timedOut = false;

    const timer = setTimeout(() => {
      timedOut = true;
      controller.abort();
    }, PROXY_TEST_TIMEOUT_MS);
    if (typeof timer.unref === 'function') {
      timer.unref();
    }

    const startedAt = Date.now();
    try {
      await this.applyToSession(tempSession, proxy);

      const fetchInit = {
        method: 'GET',
        signal: controller.signal,
        session: tempSession,
      } as RequestInit & { session: Session };

      const response = await net.fetch(targetUrl, fetchInit);
      const latencyMs = Math.max(0, Date.now() - startedAt);
      if (response.ok) {
        return {
          ok: true,
          latencyMs,
          statusCode: response.status,
        };
      }
      return {
        ok: false,
        latencyMs,
        statusCode: response.status,
        error: `HTTP ${response.status}`,
      };
    } catch (error) {
      const latencyMs = Math.max(0, Date.now() - startedAt);
      if (timedOut || (error instanceof Error && error.name === 'AbortError')) {
        return {
          ok: false,
          latencyMs,
          error: `Proxy connection timed out after ${PROXY_TEST_TIMEOUT_MS}ms.`,
        };
      }
      return {
        ok: false,
        latencyMs,
        error: error instanceof Error ? error.message : 'Proxy connection test failed.',
      };
    } finally {
      clearTimeout(timer);
      this.sessionCredentials.delete(tempSession);
      if (typeof tempSession.clearStorageData === 'function') {
        await tempSession.clearStorageData().catch(() => {});
      }
    }
  }

  /**
   * Detaches the `app.on('login')` listener and clears cached auth retry counters.
   */
  public dispose(): void {
    if (this.disposed) {
      return;
    }
    this.disposed = true;
    this.authRetryCounts.clear();
    if (app && typeof app.removeListener === 'function') {
      app.removeListener('login', this.loginListener as unknown as (...args: unknown[]) => void);
    }
  }
}
