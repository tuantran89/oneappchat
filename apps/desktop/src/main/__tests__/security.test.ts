import { EventEmitter } from 'events';
import fs from 'fs';
import os from 'os';
import path from 'path';
import type { Session, WebContents } from 'electron';
import {
  ALLOWED_SERVICE_PERMISSIONS,
  BASELINE_SERVICE_PERMISSIONS,
  attachWebContentsGuards,
  configureSessionSecurity,
  createDefaultPermissionPrompt,
  extractChromeClientHints,
  isAllowedInternalNavigation,
  isHttpsOrigin,
  isLikelyOAuthPopupUrl,
  sanitizeFolderName,
  sanitizeUserAgent,
} from '../security';
import { PermissionStore } from '../permission-store';

const mockOpenExternal = jest.fn<Promise<void>, unknown[]>(() => Promise.resolve());
const mockShowMessageBox = jest.fn<Promise<{ response: number }>, unknown[]>(() =>
  Promise.resolve({ response: 2 }),
);

jest.mock('electron', () => ({
  shell: {
    openExternal: (...args: unknown[]) => mockOpenExternal(...args),
  },
  dialog: {
    showMessageBox: (...args: unknown[]) => mockShowMessageBox(...args),
  },
}));

describe('security module', () => {
  let tmpDir: string;

  beforeEach(() => {
    jest.clearAllMocks();
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'onechat-security-test-'));
  });

  afterEach(() => {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it('strips Electron, OneChatApp, and @onechat/desktop tokens into a canonical Chrome UA', () => {
    const rawPackaged =
      'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) ' +
      'OneChatApp/1.0.0 Chrome/130.0.6723.137 Electron/33.2.0 Safari/537.36';
    const sanitized = sanitizeUserAgent(rawPackaged);

    expect(sanitized).toBe(
      'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.6723.137 Safari/537.36',
    );

    const rawDev =
      'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) ' +
      '@onechat/desktop/1.0.0 Chrome/130.0.6723.137 Electron/33.2.1 Safari/537.36';
    expect(sanitizeUserAgent(rawDev)).not.toContain('@onechat/desktop');
    expect(sanitizeUserAgent(rawDev)).toContain('Chrome/130.0.6723.137');

    expect(extractChromeClientHints(sanitized)).toEqual({
      major: '130',
      platform: 'Windows',
    });
    expect(
      extractChromeClientHints(
        'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) Chrome/131.0.0.0 Safari/537.36',
      ),
    ).toEqual({
      major: '131',
      platform: 'macOS',
    });
    expect(extractChromeClientHints('Mozilla/5.0 (X11; Linux x86_64) Chrome/99.0')).toEqual({
      major: '131',
      platform: 'Linux',
    });
  });

  it('sanitizes download subfolder names against path traversal and illegal characters', () => {
    expect(sanitizeFolderName('Work: Zalo / Team*')).toBe('Work_ Zalo _ Team_');
    expect(sanitizeFolderName('..\\..\\etc')).toBe('____etc');
    expect(sanitizeFolderName('   ')).toBe('Service');
  });

  it('validates internal navigation & auth allowlist while blocking dangerous schemes', () => {
    const allowed = ['id.zalo.me', 'facebook.com', 'accounts.google.com'];
    const jsUrl = ['javascript', ':alert(1)'].join('');

    expect(
      isAllowedInternalNavigation('https://chat.zalo.me/thread/1', 'https://chat.zalo.me', allowed),
    ).toBe(true);
    expect(
      isAllowedInternalNavigation(
        'https://id.zalo.me/account/login',
        'https://chat.zalo.me',
        allowed,
      ),
    ).toBe(true);
    expect(
      isAllowedInternalNavigation(
        'https://m.facebook.com/login',
        'https://www.messenger.com',
        allowed,
      ),
    ).toBe(true);
    expect(
      isAllowedInternalNavigation(
        'https://evil.example.com/phish',
        'https://chat.zalo.me',
        allowed,
      ),
    ).toBe(false);
    expect(isAllowedInternalNavigation(jsUrl, 'https://chat.zalo.me', allowed)).toBe(false);
    expect(
      isAllowedInternalNavigation('file:///C:/Windows/win.ini', 'https://chat.zalo.me', allowed),
    ).toBe(false);
    expect(
      isAllowedInternalNavigation('data:text/html,<h1>x</h1>', 'https://chat.zalo.me', allowed),
    ).toBe(false);

    // Microsoft Entra ID & common SSO hosts are allowed even for Custom Web Apps
    expect(
      isAllowedInternalNavigation(
        'https://login.microsoftonline.com/common/oauth2/v2.0/authorize',
        'https://teams.cloud.microsoft',
        [],
      ),
    ).toBe(true);
    expect(
      isLikelyOAuthPopupUrl('https://sso.corp-idp.example.com/adfs/oauth2/authorize?client_id=123'),
    ).toBe(true);
    expect(isLikelyOAuthPopupUrl('https://news.example.com/article/2026')).toBe(false);
    expect(ALLOWED_SERVICE_PERMISSIONS.has('storage-access')).toBe(true);
    expect(ALLOWED_SERVICE_PERMISSIONS.has('top-level-storage-access')).toBe(true);
  });

  it('checks HTTPS origins strictly', () => {
    expect(isHttpsOrigin('https://chat.zalo.me/app')).toBe(true);
    expect(isHttpsOrigin('http://chat.zalo.me/app')).toBe(false);
    expect(isHttpsOrigin('file:///tmp/a')).toBe(false);
    expect(isHttpsOrigin('not a url')).toBe(false);
    expect(isHttpsOrigin(undefined)).toBe(false);
  });

  it('configures session UA, strict HTTPS permissions, and download tracking', () => {
    const sessEmitter = new EventEmitter();
    const handlers: {
      request?: (...args: unknown[]) => void;
      check?: (...args: unknown[]) => boolean;
      beforeSend?: (
        details: { requestHeaders: Record<string, string> },
        cb: (res: { requestHeaders: Record<string, string> }) => void,
      ) => void;
    } = {};
    let currentUa = 'Chrome/130.0 Electron/33.0 OneChatApp/1.0';

    const mockSession = Object.assign(sessEmitter, {
      getUserAgent: () => currentUa,
      setUserAgent: (ua: string) => {
        currentUa = ua;
      },
      webRequest: {
        onBeforeSendHeaders: jest.fn((fn: typeof handlers.beforeSend) => {
          handlers.beforeSend = fn;
        }),
      },
      setPermissionRequestHandler: jest.fn((fn: (...args: unknown[]) => void) => {
        handlers.request = fn;
      }),
      setPermissionCheckHandler: jest.fn((fn: (...args: unknown[]) => boolean) => {
        handlers.check = fn;
      }),
    }) as unknown as Session;

    const updates: Array<{ state: string }> = [];
    const completed: unknown[] = [];

    configureSessionSecurity(mockSession, {
      serviceId: 'svc-zalo',
      serviceName: 'Zalo Work',
      stripElectronFromUA: true,
      downloadsDir: tmpDir,
      getAutoSubfolderDownloads: () => true,
      onDownloadUpdated: (rec) => updates.push(rec),
      onDownloadCompleted: (rec, svcName) => completed.push({ rec, svcName }),
    });

    expect(currentUa).toBe('Chrome/130.0');

    let outHeaders: Record<string, string> = {};
    handlers.beforeSend?.({ requestHeaders: { Accept: '*/*' } }, (res) => {
      outHeaders = res.requestHeaders;
    });
    expect(outHeaders['Sec-CH-UA']).toContain('"Google Chrome";v="130"');
    expect(outHeaders['Sec-CH-UA-Mobile']).toBe('?0');

    // Permission request checks
    const cb = jest.fn();
    const fakeWc = { getURL: () => 'https://chat.zalo.me' };
    handlers.request?.(fakeWc, 'notifications', cb, {
      requestingUrl: 'https://chat.zalo.me',
    });
    expect(cb).toHaveBeenLastCalledWith(true);

    handlers.request?.(fakeWc, 'geolocation', cb, {
      requestingUrl: 'https://chat.zalo.me',
    });
    expect(cb).toHaveBeenLastCalledWith(false);

    handlers.request?.(fakeWc, 'media', cb, {
      requestingUrl: 'http://insecure.example.com',
    });
    expect(cb).toHaveBeenLastCalledWith(false);

    expect(handlers.check?.(fakeWc, 'notifications', 'https://chat.zalo.me')).toBe(true);
    expect(handlers.check?.(fakeWc, 'notifications', '')).toBe(true);
    // Sensitive permissions fail closed when no PermissionStore allow decision exists
    expect(handlers.check?.(fakeWc, 'clipboard-read', 'https://chat.zalo.me')).toBe(false);
    expect(handlers.check?.(fakeWc, 'media', 'https://chat.zalo.me')).toBe(false);
    expect(handlers.check?.(fakeWc, 'usb', 'https://chat.zalo.me')).toBe(false);
    expect(BASELINE_SERVICE_PERMISSIONS.has('notifications')).toBe(true);
    expect(BASELINE_SERVICE_PERMISSIONS.has('speaker-selection')).toBe(true);
    expect(BASELINE_SERVICE_PERMISSIONS.has('screen-wake-lock')).toBe(true);
    expect(BASELINE_SERVICE_PERMISSIONS.has('persistent-storage')).toBe(true);
    expect(BASELINE_SERVICE_PERMISSIONS.has('media')).toBe(false);

    // Pre-create report.pdf to exercise filename collision counter
    const targetDir = path.join(tmpDir, 'OneChat', 'Zalo Work');
    fs.mkdirSync(targetDir, { recursive: true });
    fs.writeFileSync(path.join(targetDir, 'report.pdf'), 'existing');

    // Simulate download lifecycle (completed, cancelled, interrupted)
    let savePath = '';
    const downloadItem = Object.assign(new EventEmitter(), {
      getFilename: () => 'report.pdf',
      setSavePath: (p: string) => {
        savePath = p;
      },
      getSavePath: () => savePath,
      getReceivedBytes: () => 512,
      getTotalBytes: () => 1024,
    });

    sessEmitter.emit('will-download', {}, downloadItem);
    expect(savePath).toContain('report (1).pdf');
    expect(updates.length).toBe(1);

    downloadItem.emit('updated', {}, 'progressing');
    downloadItem.emit('updated', {}, 'interrupted');
    downloadItem.emit('done', {}, 'completed');
    expect(updates.map((u) => u.state)).toEqual([
      'progressing',
      'progressing',
      'interrupted',
      'completed',
    ]);
    expect(completed.length).toBe(1);

    const cancelledItem = Object.assign(new EventEmitter(), {
      getFilename: () => 'cancel',
      setSavePath: jest.fn(),
      getSavePath: () => '',
      getReceivedBytes: () => 0,
      getTotalBytes: () => 100,
    });
    sessEmitter.emit('will-download', {}, cancelledItem);
    cancelledItem.emit('done', {}, 'cancelled');
    expect(updates[updates.length - 1].state).toBe('cancelled');

    // Calling configureSessionSecurity again does not attach duplicate will-download listeners.
    configureSessionSecurity(mockSession, {
      serviceId: 'svc-zalo',
      serviceName: 'Zalo Work',
      stripElectronFromUA: false,
      getAutoSubfolderDownloads: () => false,
    });
    expect(sessEmitter.listenerCount('will-download')).toBe(1);
  });

  it('guards window.open popups and will-navigate events on WebContents', () => {
    const wcEmitter = new EventEmitter();
    const openRef: { handler?: (details: { url: string }) => unknown } = {};
    const jsUrl = ['javascript', ':alert(1)'].join('');

    const mockWc = Object.assign(wcEmitter, {
      setWindowOpenHandler: jest.fn((fn: (details: { url: string }) => unknown) => {
        openRef.handler = fn;
      }),
    }) as unknown as WebContents;

    attachWebContentsGuards(mockWc, {
      serviceUrl: 'https://chat.zalo.me',
      allowedAuthHosts: ['id.zalo.me'],
      partition: 'persist:service_svc-zalo',
      stripElectronFromUA: true,
    });

    // Auth host opens sandboxed child BrowserWindow in same partition
    const authResult = openRef.handler?.({ url: 'https://id.zalo.me/oauth' }) as {
      action: string;
      overrideBrowserWindowOptions?: { webPreferences?: Record<string, unknown> };
    };
    expect(authResult.action).toBe('allow');
    expect(authResult.overrideBrowserWindowOptions?.webPreferences).toEqual({
      partition: 'persist:service_svc-zalo',
      sandbox: true,
      contextIsolation: true,
      nodeIntegration: false,
    });

    // External HTTPS opens in default browser and denies popup
    const extResult = openRef.handler?.({ url: 'https://docs.example.com/guide' }) as {
      action: string;
    };
    expect(extResult.action).toBe('deny');
    expect(mockOpenExternal).toHaveBeenCalledWith('https://docs.example.com/guide');

    // Dangerous scheme denied without opening external
    mockOpenExternal.mockClear();
    const badResult = openRef.handler?.({ url: jsUrl }) as { action: string };
    expect(badResult.action).toBe('deny');
    expect(mockOpenExternal).not.toHaveBeenCalled();

    // will-navigate allows in-app HTTPS SSO redirects (e.g. corporate SAML/Entra ID)
    // while blocking non-HTTP schemes like msteams:// or file:// without calling openExternal
    mockOpenExternal.mockClear();
    const navEvent1 = { preventDefault: jest.fn() };
    wcEmitter.emit('will-navigate', navEvent1, 'https://chat.zalo.me/inbox');
    expect(navEvent1.preventDefault).not.toHaveBeenCalled();

    const navEvent2 = { preventDefault: jest.fn() };
    wcEmitter.emit(
      'will-navigate',
      navEvent2,
      'https://login.microsoftonline.com/common/oauth2/v2.0/authorize',
    );
    expect(navEvent2.preventDefault).not.toHaveBeenCalled();
    expect(mockOpenExternal).not.toHaveBeenCalled();

    const navEvent3 = { preventDefault: jest.fn() };
    wcEmitter.emit('will-navigate', navEvent3, 'msteams://l/chat/0/0');
    expect(navEvent3.preventDefault).toHaveBeenCalledTimes(1);
    expect(mockOpenExternal).not.toHaveBeenCalled();

    const navEvent4 = { preventDefault: jest.fn() };
    wcEmitter.emit('will-navigate', navEvent4, 'file:///etc/passwd');
    expect(navEvent4.preventDefault).toHaveBeenCalledTimes(1);

    // did-create-window strips Electron UA on auth child window
    let childUa = 'Mozilla/5.0 Electron/33.0 Safari/537.36';
    const childWc = Object.assign(new EventEmitter(), {
      getUserAgent: () => childUa,
      setUserAgent: (ua: string) => {
        childUa = ua;
      },
      setWindowOpenHandler: jest.fn(),
    });
    wcEmitter.emit('did-create-window', { webContents: childWc });
    expect(childUa).not.toContain('Electron/');
  });

  it('prompts for sensitive permissions, coalesces concurrent requests, and persists allow/deny decisions', async () => {
    const sessEmitter = new EventEmitter();
    const handlers: {
      request?: (...args: unknown[]) => void;
      check?: (...args: unknown[]) => boolean;
    } = {};

    const mockSession = Object.assign(sessEmitter, {
      getUserAgent: () => 'Chrome/131.0',
      setUserAgent: jest.fn(),
      setPermissionRequestHandler: jest.fn((fn: (...args: unknown[]) => void) => {
        handlers.request = fn;
      }),
      setPermissionCheckHandler: jest.fn((fn: (...args: unknown[]) => boolean) => {
        handlers.check = fn;
      }),
    }) as unknown as Session;

    const permissionStore = new PermissionStore(tmpDir);
    let resolvePrompt!: (choice: 'allow-remember' | 'allow-once' | 'deny-remember') => void;
    const promptPermission = jest.fn(
      () =>
        new Promise<'allow-remember' | 'allow-once' | 'deny-remember'>((resolve) => {
          resolvePrompt = resolve;
        }),
    );

    configureSessionSecurity(mockSession, {
      serviceId: 'svc-zalo',
      serviceName: 'Zalo',
      stripElectronFromUA: false,
      getAutoSubfolderDownloads: () => false,
      permissionStore,
      promptPermission,
    });

    const fakeWc = { getURL: () => 'https://chat.zalo.me' };

    // Two concurrent requests for (origin, media) coalesce into a single prompt
    const cb1 = jest.fn();
    const cb2 = jest.fn();
    handlers.request?.(fakeWc, 'media', cb1, { requestingUrl: 'https://chat.zalo.me/call' });
    handlers.request?.(fakeWc, 'media', cb2, { requestingUrl: 'https://chat.zalo.me/call' });
    expect(promptPermission).toHaveBeenCalledTimes(1);

    resolvePrompt('allow-remember');
    await new Promise((r) => {
      setImmediate(r);
    });
    expect(cb1).toHaveBeenCalledWith(true);
    expect(cb2).toHaveBeenCalledWith(true);
    expect(permissionStore.getDecision('https://chat.zalo.me', 'media')).toBe('allow');
    expect(handlers.check?.(fakeWc, 'media', 'https://chat.zalo.me')).toBe(true);

    // Cached allow does not prompt again
    const cb3 = jest.fn();
    handlers.request?.(fakeWc, 'media', cb3, { requestingUrl: 'https://chat.zalo.me' });
    expect(cb3).toHaveBeenCalledWith(true);
    expect(promptPermission).toHaveBeenCalledTimes(1);

    // Allow once permits without persisting
    promptPermission.mockResolvedValueOnce('allow-once');
    const cbOnce = jest.fn();
    handlers.request?.(fakeWc, 'clipboard-read', cbOnce, { requestingUrl: 'https://chat.zalo.me' });
    await new Promise((r) => {
      setImmediate(r);
    });
    expect(cbOnce).toHaveBeenCalledWith(true);
    expect(permissionStore.getDecision('https://chat.zalo.me', 'clipboard-read')).toBeNull();
    expect(handlers.check?.(fakeWc, 'clipboard-read', 'https://chat.zalo.me')).toBe(false);

    // Deny & Remember persists deny and blocks subsequent checks/requests
    promptPermission.mockResolvedValueOnce('deny-remember');
    const cbDeny = jest.fn();
    handlers.request?.(fakeWc, 'display-capture', cbDeny, {
      requestingUrl: 'https://chat.zalo.me',
    });
    await new Promise((r) => {
      setImmediate(r);
    });
    expect(cbDeny).toHaveBeenCalledWith(false);
    expect(permissionStore.getDecision('https://chat.zalo.me', 'display-capture')).toBe('deny');

    const cbDenyCached = jest.fn();
    handlers.request?.(fakeWc, 'display-capture', cbDenyCached, {
      requestingUrl: 'https://chat.zalo.me',
    });
    expect(cbDenyCached).toHaveBeenCalledWith(false);
    expect(promptPermission).toHaveBeenCalledTimes(3);

    // Prompt handler throws -> fail closed
    promptPermission.mockRejectedValueOnce(new Error('Dialog failed'));
    const cbFail = jest.fn();
    handlers.request?.(fakeWc, 'clipboard-read', cbFail, {
      requestingUrl: 'https://chat.zalo.me',
    });
    await new Promise((r) => {
      setImmediate(r);
    });
    expect(cbFail).toHaveBeenCalledWith(false);

    // Verify default Electron dialog prompt mapping
    const defaultPrompt = createDefaultPermissionPrompt(() => null);
    mockShowMessageBox.mockResolvedValueOnce({ response: 0 });
    expect(
      await defaultPrompt({
        origin: 'https://chat.zalo.me',
        permission: 'media',
        serviceName: 'Zalo',
      }),
    ).toBe('allow-remember');
    mockShowMessageBox.mockResolvedValueOnce({ response: 1 });
    expect(
      await defaultPrompt({
        origin: 'https://chat.zalo.me',
        permission: 'clipboard-read',
        serviceName: 'Zalo',
      }),
    ).toBe('allow-once');
    mockShowMessageBox.mockResolvedValueOnce({ response: 2 });
    expect(
      await defaultPrompt({
        origin: 'https://chat.zalo.me',
        permission: 'display-capture',
        serviceName: 'Zalo',
      }),
    ).toBe('deny-remember');
  });

  it('delegates external links to onRouteExternalUrl before shell.openExternal and intercepts cross-service will-navigate', () => {
    const wcEmitter = new EventEmitter();
    let windowOpenHandler: ((details: { url: string }) => { action: string }) | undefined;
    const fakeWc = Object.assign(wcEmitter, {
      setWindowOpenHandler: jest.fn((fn: (details: { url: string }) => { action: string }) => {
        windowOpenHandler = fn;
      }),
      getUserAgent: () => 'Chrome/131.0.0.0',
      setUserAgent: jest.fn(),
    }) as unknown as WebContents;

    const onRouteExternalUrl = jest.fn((url: string) => url.includes('teams.microsoft.com'));

    attachWebContentsGuards(fakeWc, {
      serviceUrl: 'https://chat.zalo.me',
      allowedAuthHosts: ['id.zalo.me'],
      partition: 'persist:service_svc-zalo',
      onRouteExternalUrl,
    });

    // Routed external popup skips shell.openExternal
    expect(windowOpenHandler?.({ url: 'https://teams.microsoft.com/l/chat/1' })).toEqual({
      action: 'deny',
    });
    expect(onRouteExternalUrl).toHaveBeenCalledWith('https://teams.microsoft.com/l/chat/1');
    expect(mockOpenExternal).not.toHaveBeenCalled();

    // Unrouted external popup falls back to shell.openExternal
    expect(windowOpenHandler?.({ url: 'https://news.example.com/post' })).toEqual({
      action: 'deny',
    });
    expect(mockOpenExternal).toHaveBeenCalledWith('https://news.example.com/post');

    // Cross-service top-level will-navigate is prevented when routed internally
    const routedNavEvent = { preventDefault: jest.fn() };
    wcEmitter.emit('will-navigate', routedNavEvent, 'https://teams.microsoft.com/l/meetup');
    expect(routedNavEvent.preventDefault).toHaveBeenCalledTimes(1);

    // Non-routed HTTPS redirect (e.g. corporate SAML/ADFS) is NOT prevented
    const ssoNavEvent = { preventDefault: jest.fn() };
    wcEmitter.emit('will-navigate', ssoNavEvent, 'https://adfs.corp.example.com/ls/idp');
    expect(ssoNavEvent.preventDefault).not.toHaveBeenCalled();
  });

  it('handles session media allow-once, display-media requests, and landscape call popouts', async () => {
    const sessEmitter = new EventEmitter();
    const handlers: {
      request?: (...args: unknown[]) => void;
      check?: (...args: unknown[]) => boolean;
      displayMedia?: (
        req: {
          securityOrigin?: string;
          frame?: { url: string };
          videoRequested?: boolean;
          audioRequested?: boolean;
        },
        cb: (streams: { video?: unknown; audio?: unknown }) => void,
      ) => void;
    } = {};

    const mockSession = Object.assign(sessEmitter, {
      getUserAgent: () => 'Chrome/136.0',
      setUserAgent: jest.fn(),
      setPermissionRequestHandler: jest.fn((fn: (...args: unknown[]) => void) => {
        handlers.request = fn;
      }),
      setPermissionCheckHandler: jest.fn((fn: (...args: unknown[]) => boolean) => {
        handlers.check = fn;
      }),
      setDisplayMediaRequestHandler: jest.fn(
        (fn: NonNullable<typeof handlers.displayMedia>) => {
          handlers.displayMedia = fn;
        },
      ),
    }) as unknown as Session;

    const permissionStore = new PermissionStore(tmpDir);
    const promptPermission = jest.fn(async () => 'allow-once' as const);
    const fakeVideoSource = { id: 'screen:0:0', name: 'Entire Screen' };
    const onDisplayMediaRequest = jest.fn(async () => ({
      video: fakeVideoSource as never,
      audio: 'loopback' as const,
    }));

    configureSessionSecurity(mockSession, {
      serviceId: 'svc-teams',
      serviceName: 'Teams',
      stripElectronFromUA: false,
      getAutoSubfolderDownloads: () => false,
      permissionStore,
      promptPermission,
      onDisplayMediaRequest,
    });

    const fakeWc = { getURL: () => 'https://teams.cloud.microsoft' };

    // Media allow-once passes in-session permission checks without persisting to disk
    const cbMedia = jest.fn();
    handlers.request?.(fakeWc, 'media', cbMedia, {
      requestingUrl: 'https://teams.cloud.microsoft/call',
    });
    await new Promise((r) => {
      setImmediate(r);
    });
    expect(cbMedia).toHaveBeenCalledWith(true);
    expect(permissionStore.getDecision('https://teams.cloud.microsoft', 'media')).toBeNull();
    expect(handlers.check?.(fakeWc, 'media', 'https://teams.cloud.microsoft')).toBe(true);

    // Display media rejects insecure http:// origin immediately
    const dmInsecureCb = jest.fn();
    handlers.displayMedia?.(
      { securityOrigin: 'http://insecure.example.com', videoRequested: true },
      dmInsecureCb,
    );
    expect(dmInsecureCb).toHaveBeenCalledWith({});
    expect(onDisplayMediaRequest).not.toHaveBeenCalled();

    // Display media resolves selected video + loopback audio on HTTPS origin
    const dmAllowCb = jest.fn();
    handlers.displayMedia?.(
      {
        securityOrigin: 'https://teams.cloud.microsoft',
        videoRequested: true,
        audioRequested: true,
      },
      dmAllowCb,
    );
    await new Promise((r) => {
      setImmediate(r);
    });
    expect(onDisplayMediaRequest).toHaveBeenCalledWith({
      origin: 'https://teams.cloud.microsoft',
      serviceName: 'Teams',
      videoRequested: true,
      audioRequested: true,
    });
    expect(dmAllowCb).toHaveBeenCalledWith({
      video: fakeVideoSource,
      audio: 'loopback',
    });

    // Display media cancellation (null) and rejection both fail closed with {}
    onDisplayMediaRequest.mockResolvedValueOnce(null as never);
    const dmCancelCb = jest.fn();
    handlers.displayMedia?.(
      { frame: { url: 'https://teams.cloud.microsoft/meet' }, videoRequested: true },
      dmCancelCb,
    );
    await new Promise((r) => {
      setImmediate(r);
    });
    expect(dmCancelCb).toHaveBeenCalledWith({});

    onDisplayMediaRequest.mockRejectedValueOnce(new Error('picker crashed'));
    const dmErrCb = jest.fn();
    handlers.displayMedia?.(
      { securityOrigin: 'https://teams.cloud.microsoft', videoRequested: true },
      dmErrCb,
    );
    await new Promise((r) => {
      setImmediate(r);
    });
    expect(dmErrCb).toHaveBeenCalledWith({});

    // Saved deny for display-capture skips picker completely
    permissionStore.setDecision('https://teams.cloud.microsoft', 'display-capture', 'deny');
    onDisplayMediaRequest.mockClear();
    const dmDeniedCb = jest.fn();
    handlers.displayMedia?.(
      { securityOrigin: 'https://teams.cloud.microsoft', videoRequested: true },
      dmDeniedCb,
    );
    expect(dmDeniedCb).toHaveBeenCalledWith({});
    expect(onDisplayMediaRequest).not.toHaveBeenCalled();

    // Same-host call popouts open in landscape dimensions; OAuth popups stay narrow
    const wcEmitter = new EventEmitter();
    let windowOpenHandler:
      | ((details: { url: string }) => {
          action: string;
          overrideBrowserWindowOptions?: {
            width?: number;
            height?: number;
            minWidth?: number;
            minHeight?: number;
          };
        })
      | undefined;
    const teamsWc = Object.assign(wcEmitter, {
      setWindowOpenHandler: jest.fn((fn: typeof windowOpenHandler) => {
        windowOpenHandler = fn;
      }),
    }) as unknown as WebContents;

    attachWebContentsGuards(teamsWc, {
      serviceUrl: 'https://teams.cloud.microsoft',
      allowedAuthHosts: ['login.microsoftonline.com'],
      partition: 'persist:service_svc-teams',
    });

    const callPopup = windowOpenHandler?.({
      url: 'https://teams.cloud.microsoft/call/room-1',
    });
    expect(callPopup?.action).toBe('allow');
    expect(callPopup?.overrideBrowserWindowOptions).toMatchObject({
      width: 1080,
      height: 720,
      minWidth: 480,
      minHeight: 400,
    });

    const oauthPopup = windowOpenHandler?.({
      url: 'https://login.microsoftonline.com/common/oauth2/v2.0/authorize?client_id=abc',
    });
    expect(oauthPopup?.action).toBe('allow');
    expect(oauthPopup?.overrideBrowserWindowOptions).toMatchObject({
      width: 540,
      height: 720,
      minWidth: 380,
      minHeight: 480,
    });
  });
});
