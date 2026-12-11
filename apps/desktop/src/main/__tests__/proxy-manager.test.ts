import { EventEmitter } from 'events';
import type { Session } from 'electron';
import type { ProxyConfig } from '@onechat/shared';
import {
  DEFAULT_PROXY_TEST_URL,
  MAX_PROXY_AUTH_RETRIES,
  PROXY_TEST_TIMEOUT_MS,
  ProxyManager,
  buildElectronProxyConfig,
} from '../proxy-manager';

const appEmitter = new EventEmitter();
const mockNetFetch = jest.fn();
const mockSessions = new Map<
  string,
  {
    setProxy: jest.Mock;
    clearStorageData: jest.Mock;
  }
>();

jest.mock('electron', () => ({
  app: {
    on: (event: string, listener: (...args: unknown[]) => void) => {
      appEmitter.on(event, listener);
    },
    removeListener: (event: string, listener: (...args: unknown[]) => void) => {
      appEmitter.removeListener(event, listener);
    },
  },
  session: {
    fromPartition: (partition: string) => {
      let existing = mockSessions.get(partition);
      if (!existing) {
        existing = {
          setProxy: jest.fn(() => Promise.resolve()),
          clearStorageData: jest.fn(() => Promise.resolve()),
        };
        mockSessions.set(partition, existing);
      }
      return existing;
    },
  },
  net: {
    fetch: (...args: unknown[]) => mockNetFetch(...args),
  },
}));

describe('proxy-manager module', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    appEmitter.removeAllListeners();
    mockSessions.clear();
  });

  describe('buildElectronProxyConfig', () => {
    it('returns direct mode when proxy is omitted or mode is direct', () => {
      expect(buildElectronProxyConfig(undefined)).toEqual({ mode: 'direct' });
      expect(
        buildElectronProxyConfig({
          mode: 'direct',
          protocol: 'http',
          host: '',
          port: 0,
        }),
      ).toEqual({ mode: 'direct' });
    });

    it('builds fixed_servers config for valid custom HTTP/HTTPS/SOCKS4/SOCKS5 proxies', () => {
      const cfg: ProxyConfig = {
        mode: 'custom',
        protocol: 'socks5',
        host: '127.0.0.1',
        port: 1080,
      };
      expect(buildElectronProxyConfig(cfg)).toEqual({
        mode: 'fixed_servers',
        proxyRules: 'socks5://127.0.0.1:1080',
        proxyBypassRules: '<local>',
      });

      expect(
        buildElectronProxyConfig({
          mode: 'custom',
          protocol: 'https',
          host: 'proxy.corp.local',
          port: 8443,
          bypassList: 'localhost,*.corp.local',
        }),
      ).toEqual({
        mode: 'fixed_servers',
        proxyRules: 'https://proxy.corp.local:8443',
        proxyBypassRules: 'localhost,*.corp.local',
      });
    });

    it('rejects host rule injection, invalid ports, invalid protocols, and newline bypass lists', () => {
      expect(() =>
        buildElectronProxyConfig({
          mode: 'custom',
          protocol: 'http',
          host: '127.0.0.1:8080;https=evil.com:443',
          port: 8080,
        }),
      ).toThrow();

      expect(() =>
        buildElectronProxyConfig({
          mode: 'custom',
          protocol: 'http',
          host: 'bad host',
          port: 8080,
        }),
      ).toThrow();

      expect(() =>
        buildElectronProxyConfig({
          mode: 'custom',
          protocol: 'http',
          host: '127.0.0.1',
          port: 0,
        }),
      ).toThrow();

      expect(() =>
        buildElectronProxyConfig({
          mode: 'custom',
          protocol: 'http',
          host: '127.0.0.1',
          port: 70000,
        }),
      ).toThrow();

      expect(() =>
        buildElectronProxyConfig({
          mode: 'custom',
          protocol: 'ftp' as ProxyConfig['protocol'],
          host: '127.0.0.1',
          port: 8080,
        }),
      ).toThrow();

      expect(() =>
        buildElectronProxyConfig({
          mode: 'custom',
          protocol: 'http',
          host: '127.0.0.1',
          port: 8080,
          bypassList: '<local>\nevil.com',
        }),
      ).toThrow();
    });
  });

  describe('ProxyManager', () => {
    it('applies proxy rules to sessions and fulfills authenticated proxy login with retry cap', async () => {
      const manager = new ProxyManager();
      const fakeSession = {
        setProxy: jest.fn(() => Promise.resolve()),
      } as unknown as Session;

      await manager.applyToSession(fakeSession, {
        mode: 'custom',
        protocol: 'http',
        host: 'proxy.example.com',
        port: 8080,
        username: 'alice',
        password: 'secret',
      });

      expect(fakeSession.setProxy).toHaveBeenCalledWith({
        mode: 'fixed_servers',
        proxyRules: 'http://proxy.example.com:8080',
        proxyBypassRules: '<local>',
      });

      // Non-proxy HTTP auth events are ignored
      const nonProxyEvent = { preventDefault: jest.fn() };
      const nonProxyCb = jest.fn();
      appEmitter.emit(
        'login',
        nonProxyEvent,
        { id: 1, session: fakeSession },
        { url: 'https://chat.zalo.me' },
        { isProxy: false, host: 'chat.zalo.me', port: 443 },
        nonProxyCb,
      );
      expect(nonProxyEvent.preventDefault).not.toHaveBeenCalled();
      expect(nonProxyCb).not.toHaveBeenCalled();

      // Authenticated proxy retries up to MAX_PROXY_AUTH_RETRIES then aborts to avoid infinite loop
      for (let attempt = 0; attempt < MAX_PROXY_AUTH_RETRIES; attempt += 1) {
        const evt = { preventDefault: jest.fn() };
        const cb = jest.fn();
        appEmitter.emit(
          'login',
          evt,
          { id: 1, session: fakeSession },
          { url: 'https://chat.zalo.me' },
          { isProxy: true, host: 'proxy.example.com', port: 8080 },
          cb,
        );
        expect(evt.preventDefault).toHaveBeenCalledTimes(1);
        expect(cb).toHaveBeenCalledWith('alice', 'secret');
      }

      const loopEvt = { preventDefault: jest.fn() };
      const loopCb = jest.fn();
      appEmitter.emit(
        'login',
        loopEvt,
        { id: 1, session: fakeSession },
        { url: 'https://chat.zalo.me' },
        { isProxy: true, host: 'proxy.example.com', port: 8080 },
        loopCb,
      );
      expect(loopEvt.preventDefault).toHaveBeenCalledTimes(1);
      expect(loopCb).toHaveBeenCalledWith();

      // Switching back to direct clears stored credentials
      await manager.applyToSession(fakeSession, {
        mode: 'direct',
        protocol: 'http',
        host: '',
        port: 0,
      });
      const clearedEvt = { preventDefault: jest.fn() };
      const clearedCb = jest.fn();
      appEmitter.emit(
        'login',
        clearedEvt,
        { id: 2, session: fakeSession },
        { url: 'https://chat.zalo.me' },
        { isProxy: true, host: 'proxy.example.com', port: 8080 },
        clearedCb,
      );
      expect(clearedEvt.preventDefault).not.toHaveBeenCalled();

      manager.dispose();
      manager.dispose(); // idempotent
      expect(appEmitter.listenerCount('login')).toBe(0);
    });

    it('tests connectivity through an ephemeral session, cleans up storage, and handles errors/timeouts', async () => {
      const manager = new ProxyManager();
      const validProxy: ProxyConfig = {
        mode: 'custom',
        protocol: 'socks5',
        host: '127.0.0.1',
        port: 1080,
      };

      // Invalid target URL
      const badUrlRes = await manager.testConnection(validProxy, 'file:///etc/passwd');
      expect(badUrlRes.ok).toBe(false);
      expect(badUrlRes.error).toContain('HTTP(S)');

      // Invalid proxy config
      const badProxyRes = await manager.testConnection({
        mode: 'custom',
        protocol: 'http',
        host: 'bad host;inject',
        port: 8080,
      });
      expect(badProxyRes.ok).toBe(false);

      // Successful HTTP 200 test
      mockNetFetch.mockResolvedValueOnce({ ok: true, status: 200 });
      const okRes = await manager.testConnection(validProxy);
      expect(okRes.ok).toBe(true);
      expect(okRes.statusCode).toBe(200);
      expect(typeof okRes.latencyMs).toBe('number');
      expect(mockNetFetch).toHaveBeenCalledWith(
        DEFAULT_PROXY_TEST_URL,
        expect.objectContaining({ method: 'GET' }),
      );
      expect(mockSessions.size).toBe(1);
      const [firstPartition, firstTempSess] = Array.from(mockSessions.entries())[0];
      expect(firstPartition).toMatch(/^temp:proxy-test-/);
      expect(firstTempSess.setProxy).toHaveBeenCalledWith({
        mode: 'fixed_servers',
        proxyRules: 'socks5://127.0.0.1:1080',
        proxyBypassRules: '<local>',
      });
      expect(firstTempSess.clearStorageData).toHaveBeenCalledTimes(1);

      // Non-2xx status
      mockNetFetch.mockResolvedValueOnce({ ok: false, status: 407 });
      const authFailRes = await manager.testConnection(validProxy, 'https://example.com');
      expect(authFailRes).toMatchObject({ ok: false, statusCode: 407, error: 'HTTP 407' });

      // Network error
      mockNetFetch.mockRejectedValueOnce(new Error('ERR_PROXY_CONNECTION_FAILED'));
      const netErrRes = await manager.testConnection(validProxy);
      expect(netErrRes).toMatchObject({ ok: false, error: 'ERR_PROXY_CONNECTION_FAILED' });

      // Timeout via AbortController
      jest.useFakeTimers();
      try {
        mockNetFetch.mockImplementationOnce(
          (_url: string, init: { signal?: AbortSignal }) =>
            new Promise((_resolve, reject) => {
              const onAbort = () => {
                const abortErr = new Error('Aborted');
                abortErr.name = 'AbortError';
                reject(abortErr);
              };
              if (init?.signal?.aborted) {
                onAbort();
                return;
              }
              init?.signal?.addEventListener('abort', onAbort);
            }),
        );
        const pendingTest = manager.testConnection(validProxy);
        await Promise.resolve();
        jest.advanceTimersByTime(PROXY_TEST_TIMEOUT_MS + 10);
        const timeoutRes = await pendingTest;
        expect(timeoutRes.ok).toBe(false);
        expect(timeoutRes.error).toContain(`${PROXY_TEST_TIMEOUT_MS}ms`);
      } finally {
        jest.useRealTimers();
      }

      manager.dispose();
    });
  });
});
