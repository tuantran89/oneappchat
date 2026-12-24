import { EventEmitter } from 'events';
import fs from 'fs';
import os from 'os';
import path from 'path';
import vm from 'vm';
import type { BrowserWindow } from 'electron';
import { DesktopLoginQrSnapshotSchema, createDefaultConfig } from '@onechat/shared';
import { ClipboardBridge } from '../clipboard-bridge';
import { buildCompactPaneAdaptationScript, shouldUseCompactPane } from '../compact-css';
import {
  SPLIT_DIVIDER_PX,
  ViewManager,
  buildLoginQrInspectionScript,
  buildNotificationShimScript,
  calculatePaneBounds,
  calculateTileBounds,
  classifyLoadFailure,
} from '../view-manager';
import type { ProxyManager } from '../proxy-manager';

interface MockWebContents extends EventEmitter {
  id: number;
  destroyed: boolean;
  audioMuted: boolean;
  zoomFactor: number;
  userAgent: string;
  isDestroyed: () => boolean;
  getUserAgent: () => string;
  setUserAgent: jest.Mock;
  setWindowOpenHandler: jest.Mock;
  setAudioMuted: jest.Mock;
  isAudioMuted: () => boolean;
  setZoomFactor: jest.Mock;
  insertCSS: jest.Mock;
  removeInsertedCSS: jest.Mock;
  findInPage: jest.Mock;
  stopFindInPage: jest.Mock;
  focus: jest.Mock;
  insertText: jest.Mock;
  reload: jest.Mock;
  reloadIgnoringCache: jest.Mock;
  loadURL: jest.Mock;
  executeJavaScript: jest.Mock;
  capturePage: jest.Mock;
  getURL: jest.Mock;
  getOSProcessId: jest.Mock;
  close: jest.Mock;
  copyImageAt: jest.Mock;
  paste: jest.Mock;
  isCrashed: jest.Mock;
  invalidate: jest.Mock;
}

interface MockWebContentsViewInstance {
  options: Record<string, unknown>;
  webContents: MockWebContents;
  bounds: { x: number; y: number; width: number; height: number };
  visible: boolean;
  setBounds: jest.Mock;
  getBounds: jest.Mock;
  setVisible: jest.Mock;
  setBackgroundColor: jest.Mock;
}

const createdViews: MockWebContentsViewInstance[] = [];
const mockSessionClearStorage = jest.fn(() => Promise.resolve());
let nextWcId = 100;

function createMockSession() {
  const emitter = new EventEmitter();
  return Object.assign(emitter, {
    getUserAgent: () => 'Mozilla/5.0 Chrome/130.0 Electron/33.0 Safari/537.36',
    setUserAgent: jest.fn(),
    setPermissionRequestHandler: jest.fn(),
    setPermissionCheckHandler: jest.fn(),
    clearStorageData: mockSessionClearStorage,
  });
}

const mockSessions = new Map<string, ReturnType<typeof createMockSession>>();

function createMockWebContentsView(options: Record<string, unknown>): MockWebContentsViewInstance {
  const emitter = new EventEmitter();
  const wc: MockWebContents = Object.assign(emitter, {
    id: nextWcId,
    destroyed: false,
    audioMuted: false,
    zoomFactor: 1,
    userAgent: 'Mozilla/5.0 Chrome/130.0 Electron/33.0 Safari/537.36',
    isDestroyed: () => wc.destroyed,
    getUserAgent: () => wc.userAgent,
    setUserAgent: jest.fn((ua: string) => {
      wc.userAgent = ua;
    }),
    setWindowOpenHandler: jest.fn(),
    setAudioMuted: jest.fn((m: boolean) => {
      wc.audioMuted = m;
    }),
    isAudioMuted: () => wc.audioMuted,
    setZoomFactor: jest.fn((z: number) => {
      wc.zoomFactor = z;
    }),
    insertCSS: jest.fn(() => Promise.resolve('css-key-1')),
    removeInsertedCSS: jest.fn(() => Promise.resolve()),
    findInPage: jest.fn(() => {
      wc.emit('found-in-page', {}, { activeMatchOrdinal: 1, matches: 3 });
    }),
    stopFindInPage: jest.fn(),
    focus: jest.fn(),
    insertText: jest.fn(() => Promise.resolve()),
    reload: jest.fn(),
    reloadIgnoringCache: jest.fn(),
    loadURL: jest.fn(() => Promise.resolve()),
    executeJavaScript: jest.fn(() => Promise.resolve()),
    capturePage: jest.fn(() =>
      Promise.resolve({
        isEmpty: () => false,
        toPNG: () => Buffer.from('mock-png-bytes'),
      }),
    ),
    getURL: jest.fn(() => 'https://chat.zalo.me/'),
    getOSProcessId: jest.fn(() => 4242),
    close: jest.fn(() => {
      wc.destroyed = true;
    }),
    copyImageAt: jest.fn(),
    paste: jest.fn(),
    isCrashed: jest.fn(() => false),
    invalidate: jest.fn(),
  });
  nextWcId += 1;

  const instance: MockWebContentsViewInstance = {
    options,
    webContents: wc,
    bounds: {
      x: 0,
      y: 0,
      width: 0,
      height: 0,
    },
    visible: false,
    setBounds: jest.fn((next: { x: number; y: number; width: number; height: number }) => {
      instance.bounds = next;
    }),
    getBounds: jest.fn(() => instance.bounds),
    setVisible: jest.fn((v: boolean) => {
      instance.visible = v;
    }),
    setBackgroundColor: jest.fn(),
  };

  createdViews.push(instance);
  return instance;
}

jest.mock('electron', () => ({
  WebContentsView: jest
    .fn()
    .mockImplementation((opts: Record<string, unknown>) => createMockWebContentsView(opts)),
  session: {
    fromPartition: (partition: string) => {
      if (!mockSessions.has(partition)) {
        mockSessions.set(partition, createMockSession());
      }
      return mockSessions.get(partition);
    },
  },
  Menu: {
    buildFromTemplate: jest.fn(() => ({ popup: jest.fn() })),
  },
  ClipboardItem: jest.fn().mockImplementation((items: Record<string, Blob>) => ({
    items,
    types: Object.keys(items),
    getType: async (type: string) => items[type],
  })),
  clipboard: {
    write: jest.fn(async () => undefined),
    writeText: jest.fn(async () => undefined),
    read: jest.fn(async () => []),
  },
  nativeImage: {
    createFromPath: jest.fn(() => ({
      isEmpty: () => true,
      resize: () => ({ isEmpty: () => true, toDataURL: () => '' }),
    })),
    createFromDataURL: jest.fn(() => ({ isEmpty: () => false })),
  },
  shell: {
    openExternal: jest.fn(() => Promise.resolve()),
  },
}));

describe('view-manager module', () => {
  let tmpDir: string;

  beforeEach(() => {
    jest.clearAllMocks();
    createdViews.length = 0;
    mockSessions.clear();
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'onechat-vm-test-'));
  });

  afterEach(() => {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it('calculates single-pane and 2-pane split bounds with 4px divider gap', () => {
    const single = calculatePaneBounds(
      {
        x: 68,
        y: 70,
        width: 1004,
        height: 700,
      },
      0.5,
      false,
    );
    expect(single.primary).toEqual({
      x: 68,
      y: 70,
      width: 1004,
      height: 700,
    });
    expect(single.secondary).toBeNull();

    const split = calculatePaneBounds(
      {
        x: 68,
        y: 70,
        width: 1004,
        height: 700,
      },
      0.4,
      true,
    );
    expect(split.primary).toEqual({
      x: 68,
      y: 70,
      width: 400,
      height: 700,
    });
    expect(split.secondary).toEqual({
      x: 68 + 400 + SPLIT_DIVIDER_PX,
      y: 70,
      width: 600,
      height: 700,
    });

    const clamped = calculatePaneBounds(
      {
        x: 0,
        y: 0,
        width: 104,
        height: 100,
      },
      0.99,
      true,
    );
    expect(clamped.primary.width).toBe(80);
    expect(clamped.secondary?.width).toBe(20);
  });

  it('builds a main-world Notification shim script that posts nonce-tagged messages', () => {
    const script = buildNotificationShimScript('nonce-abc-123');
    const posted: unknown[] = [];
    const sandbox: Record<string, unknown> = {
      window: {
        postMessage: (msg: unknown) => posted.push(msg),
      },
    };
    vm.runInNewContext(script, sandbox);
    vm.runInNewContext(script, sandbox);

    type ShimWindow = {
      Notification: new (
        title: string,
        opts?: { body?: string; tag?: string },
      ) => { close: () => void };
    };
    const NotifCtor = (sandbox.window as ShimWindow).Notification;
    const instance = new NotifCtor('Alice', { body: 'Ping!', tag: 'msg-1' });
    instance.close();

    expect(posted).toEqual([
      {
        type: 'onechat:notification',
        nonce: 'nonce-abc-123',
        __onechatNotifNonce: 'nonce-abc-123',
        title: 'Alice',
        body: 'Ping!',
        tag: 'msg-1',
      },
    ]);
  });

  it('keeps Messenger in its native layout and restores the pane after a successful retry', () => {
    const config = createDefaultConfig();
    const messenger = config.services.find(({ recipeId }) => recipeId === 'messenger')!;
    messenger.desktopPaneMode = 'compact';
    const onServiceLoadFailureChanged = jest.fn();
    const manager = new ViewManager({
      mainWindow: {
        isDestroyed: () => false,
        contentView: { addChildView: jest.fn(), removeChildView: jest.fn() },
      } as unknown as BrowserWindow,
      servicePreloadPath: '/preload/service.js',
      getConfig: () => config,
      clipboardBridge: new ClipboardBridge(tmpDir),
      onServiceLoadFailureChanged,
    });

    manager.setBounds({ x: 0, y: 0, width: 550, height: 700 });
    manager.activate(messenger.id);
    const [view] = createdViews;
    const wc = view.webContents;
    expect(wc.loadURL).toHaveBeenCalledWith('https://www.facebook.com/messages/');
    expect(wc.executeJavaScript).toHaveBeenCalledWith(
      expect.stringContaining("removeAttribute('data-onechat-compact-view')"),
    );
    wc.emit('did-fail-load', {}, -3, 'ERR_ABORTED', messenger.url, true);
    wc.emit('did-fail-load', {}, -106, 'ERR_INTERNET_DISCONNECTED', messenger.url, false);
    expect(view.visible).toBe(true);
    wc.emit('did-fail-load', {}, -106, 'ERR_INTERNET_DISCONNECTED', messenger.url, true);
    expect(view.visible).toBe(false);
    expect(onServiceLoadFailureChanged).toHaveBeenLastCalledWith(
      messenger.id,
      true,
      expect.objectContaining({
        kind: 'offline',
        code: -106,
        description: 'ERR_INTERNET_DISCONNECTED',
      }),
    );

    expect(manager.reload(messenger.id)).toBe(true);
    expect(wc.loadURL).toHaveBeenCalledTimes(2);
    wc.emit('did-navigate', {}, 'https://www.facebook.com/login.php', 200, 'OK');
    expect(view.visible).toBe(true);
    expect(onServiceLoadFailureChanged).toHaveBeenLastCalledWith(messenger.id, false);
  });

  it('creates sandboxed isolated views, handles split layout, overlay suspension, and controls', async () => {
    const config = createDefaultConfig();
    config.services[0].customCss = 'body { color: #fff; }';
    const contentView = {
      addChildView: jest.fn(),
      removeChildView: jest.fn(),
    };
    const mainWindow = {
      isDestroyed: () => false,
      contentView,
    } as unknown as BrowserWindow;

    const onHibernationChanged = jest.fn();
    const onMediaStateChanged = jest.fn();
    const onShortcutCommand = jest.fn();
    const bridge = new ClipboardBridge(tmpDir);

    const vmgr = new ViewManager({
      mainWindow,
      servicePreloadPath: '/preload/service.js',
      getConfig: () => config,
      clipboardBridge: bridge,
      downloadsDir: tmpDir,
      onHibernationChanged,
      onMediaStateChanged,
      onShortcutCommand,
    });

    // Edge cases on unloaded/missing services return false or null cleanly
    expect(vmgr.reload('missing')).toBe(false);
    expect(vmgr.hibernate('missing')).toBe(false);
    expect(vmgr.wake('missing')).toBe(false);
    expect(vmgr.setZoom('missing', 1.2)).toBe(false);
    expect(vmgr.setAudioMuted('missing', true)).toBe(false);
    expect(await vmgr.setCustomCss('missing', 'body{}')).toBe(false);
    expect(await vmgr.findInPage('missing', 'abc')).toEqual({
      activeMatchOrdinal: 0,
      matches: 0,
    });
    expect(vmgr.stopFindInPage('missing')).toBe(false);
    expect(await vmgr.insertText('missing', 'hi')).toBe(false);
    expect(vmgr.getWebContents('missing')).toBeNull();
    expect(vmgr.getLastActiveAt('missing')).toBeNull();
    expect(vmgr.getOtherSplitWebContents('missing')).toBeNull();
    expect(vmgr.validateNotificationNonce('missing', 'abc')).toBe(false);

    vmgr.setBounds({
      x: 68,
      y: 70,
      width: 1004,
      height: 700,
    });
    vmgr.activate('svc-zalo-work', 'svc-telegram-work', 0.5);

    expect(createdViews).toHaveLength(2);
    const [zaloView, tgView] = createdViews;
    const zaloPrefs = zaloView.options.webPreferences as Record<string, unknown>;
    expect(zaloPrefs.partition).toBe('persist:service_svc-zalo-work');
    expect(zaloPrefs.sandbox).toBe(true);
    expect(zaloPrefs.contextIsolation).toBe(true);
    expect(zaloPrefs.nodeIntegration).toBe(false);
    expect(zaloPrefs.preload).toBe('/preload/service.js');

    const args = zaloPrefs.additionalArguments as string[];
    const nonceArg = args.find((a) => a.startsWith('--onechat-notif-nonce=')) ?? '';
    const extractedNonce = nonceArg.slice('--onechat-notif-nonce='.length);
    expect(vmgr.validateNotificationNonce('svc-zalo-work', extractedNonce)).toBe(true);
    expect(vmgr.validateNotificationNonce('svc-zalo-work', 'wrong')).toBe(false);

    expect(zaloView.visible).toBe(true);
    expect(tgView.visible).toBe(true);
    expect(zaloView.bounds.width).toBe(500);
    expect(tgView.bounds.x).toBe(68 + 500 + 4);
    expect(vmgr.getActiveServiceIds()).toEqual(['svc-zalo-work', 'svc-telegram-work']);
    expect(vmgr.getLastActiveAt('svc-zalo-work')).not.toBeNull();
    expect(vmgr.getOtherSplitWebContents('svc-zalo-work')).toBe(tgView.webContents);
    expect(vmgr.getOtherSplitWebContents('svc-telegram-work')).toBe(zaloView.webContents);
    expect(vmgr.isSenderForService(zaloView.webContents.id, 'svc-zalo-work')).toBe(true);
    expect(vmgr.isSenderForService(tgView.webContents.id, 'svc-zalo-work')).toBe(false);

    // Modal overlay hides all native views and removes them from contentView
    vmgr.setOverlayActive(true);
    expect(zaloView.visible).toBe(false);
    expect(tgView.visible).toBe(false);
    expect(contentView.removeChildView).toHaveBeenCalled();

    vmgr.setOverlayActive(false);
    expect(zaloView.visible).toBe(true);
    expect(tgView.visible).toBe(true);

    // Force-hidden (Lock/Blur) hides views even when overlayActive is false
    vmgr.setForceHidden(true);
    expect(zaloView.visible).toBe(false);
    vmgr.setForceHidden(false);
    expect(zaloView.visible).toBe(true);

    // Explicit dual-pane setBounds
    vmgr.setBounds(
      {
        x: 70,
        y: 70,
        width: 400,
        height: 600,
      },
      {
        x: 474,
        y: 70,
        width: 400,
        height: 600,
      },
    );
    expect(zaloView.bounds.width).toBe(400);
    expect(tgView.bounds.x).toBe(474);

    // Per-service controls
    expect(vmgr.setZoom('svc-zalo-work', 1.25)).toBe(true);
    expect(zaloView.webContents.setZoomFactor).toHaveBeenCalledWith(1.25);

    expect(vmgr.setAudioMuted('svc-zalo-work', true)).toBe(true);
    expect(zaloView.webContents.setAudioMuted).toHaveBeenCalledWith(true);

    await vmgr.setCustomCss('svc-zalo-work', 'body { background: #000; }');
    expect(zaloView.webContents.insertCSS).toHaveBeenCalledWith('body { background: #000; }');
    await vmgr.setCustomCss('svc-zalo-work', '');
    expect(zaloView.webContents.removeInsertedCSS).toHaveBeenCalledWith('css-key-1');

    const findRes = await vmgr.findInPage('svc-zalo-work', 'hello');
    expect(findRes).toEqual({ activeMatchOrdinal: 1, matches: 3 });
    expect(await vmgr.findInPage('svc-zalo-work', '   ')).toEqual({
      activeMatchOrdinal: 0,
      matches: 0,
    });
    expect(vmgr.stopFindInPage('svc-zalo-work')).toBe(true);

    zaloView.webContents.executeJavaScript.mockResolvedValueOnce(true);
    expect(await vmgr.insertText('svc-zalo-work', 'On my way!')).toBe(true);
    expect(zaloView.webContents.focus).toHaveBeenCalled();
    zaloView.webContents.executeJavaScript.mockResolvedValueOnce(null);
    expect(await vmgr.insertText('svc-zalo-work', 'No composer')).toBe(false);
    zaloView.webContents.getURL.mockReturnValueOnce('https://external.example/');
    expect(await vmgr.insertText('svc-zalo-work', 'Secret')).toBe(false);
    vmgr.setOverlayActive(true);
    expect(await vmgr.insertText('svc-zalo-work', 'Hidden')).toBe(false);
    vmgr.setOverlayActive(false);

    expect(vmgr.reload('svc-zalo-work', false)).toBe(true);
    expect(zaloView.webContents.reload).toHaveBeenCalled();
    expect(vmgr.reload('svc-zalo-work', true)).toBe(true);
    expect(zaloView.webContents.reloadIgnoringCache).toHaveBeenCalled();

    await vmgr.resetSession('svc-zalo-work');
    expect(mockSessionClearStorage).toHaveBeenCalled();

    // Media events & dom-ready shim
    zaloView.webContents.emit('media-started-playing');
    expect(vmgr.getActiveAudioIds()).toContain('svc-zalo-work');
    expect(onMediaStateChanged).toHaveBeenCalled();
    zaloView.webContents.emit('media-paused');
    expect(vmgr.getActiveAudioIds()).not.toContain('svc-zalo-work');

    zaloView.webContents.emit('dom-ready');
    expect(zaloView.webContents.executeJavaScript).toHaveBeenCalled();

    // Hibernation & wake
    expect(vmgr.hibernate('svc-telegram-work')).toBe(true);
    expect(vmgr.isLoaded('svc-telegram-work')).toBe(false);
    expect(vmgr.getSleepingIds()).toContain('svc-telegram-work');
    expect(onHibernationChanged).toHaveBeenLastCalledWith({ 'svc-telegram-work': true });
    expect(vmgr.getOtherSplitWebContents('svc-zalo-work')).toBeNull();

    vmgr.activate('svc-zalo-work', 'svc-telegram-work');
    expect(vmgr.isLoaded('svc-telegram-work')).toBe(false);

    expect(vmgr.wake('svc-telegram-work')).toBe(true);
    expect(vmgr.isLoaded('svc-telegram-work')).toBe(true);
    expect(vmgr.getSleepingIds()).not.toContain('svc-telegram-work');

    // Sync config muting & deleted service removal
    config.workspaces[0].isMuted = true;
    config.services = config.services.filter((s) => s.id !== 'svc-telegram-work');
    vmgr.syncWithConfig(config);
    expect(vmgr.isLoaded('svc-telegram-work')).toBe(false);
    expect(zaloView.webContents.setAudioMuted).toHaveBeenLastCalledWith(true);

    // Null bounds hides views & destroyAll cleans up
    vmgr.setBounds(null);
    expect(zaloView.visible).toBe(false);
    vmgr.destroyAll();
    expect(vmgr.isLoaded('svc-zalo-work')).toBe(false);
  });

  it('captures live login QR via direct data URL, capturePage rect/full fallback, and wakes hibernated views', async () => {
    const config = createDefaultConfig();
    const contentView = {
      addChildView: jest.fn(),
      removeChildView: jest.fn(),
    };
    const mainWindow = {
      isDestroyed: () => false,
      contentView,
    } as unknown as BrowserWindow;

    const bridge = new ClipboardBridge(tmpDir);
    const vmgr = new ViewManager({
      mainWindow,
      servicePreloadPath: '/preload/service.js',
      getConfig: () => config,
      clipboardBridge: bridge,
      downloadsDir: tmpDir,
    });

    expect(buildLoginQrInspectionScript()).toContain('data-link-code');

    // Missing service returns schema-valid error snapshot
    const missing = await vmgr.captureServiceLoginQr('svc-nonexistent');
    expect(DesktopLoginQrSnapshotSchema.parse(missing)).toMatchObject({
      ok: false,
      serviceId: 'svc-nonexistent',
      recipeId: 'custom',
      error: 'Service not found.',
    });

    // Hibernated service is woken automatically and captured
    vmgr.activate('svc-zalo-work');
    vmgr.hibernate('svc-zalo-work');
    expect(vmgr.isLoaded('svc-zalo-work')).toBe(false);

    const wokeSnap = await vmgr.captureServiceLoginQr('svc-zalo-work');
    const recreated = createdViews[createdViews.length - 1];
    expect(vmgr.isLoaded('svc-zalo-work')).toBe(true);
    expect(DesktopLoginQrSnapshotSchema.parse(wokeSnap)).toMatchObject({
      ok: true,
      serviceId: 'svc-zalo-work',
      recipeId: 'zalo',
      serviceName: 'Zalo',
    });

    // Explicit direct data URL + pairingCode capture
    recreated.webContents.executeJavaScript.mockResolvedValueOnce({
      directDataUrl: 'data:image/png;base64,iVBORw0KGgo=',
      pairingCode: 'WXYZ-9876',
      pageUrl: 'https://chat.zalo.me/login',
    });
    const directSnap = await vmgr.captureServiceLoginQr('svc-zalo-work');
    expect(DesktopLoginQrSnapshotSchema.parse(directSnap)).toMatchObject({
      ok: true,
      qrImageDataUrl: 'data:image/png;base64,iVBORw0KGgo=',
      pairingCode: 'WXYZ-9876',
      pageUrl: 'https://chat.zalo.me/login',
    });

    // Rect capturePage path when no directDataUrl is returned
    recreated.webContents.executeJavaScript.mockResolvedValueOnce({
      rect: {
        x: 20,
        y: 30,
        width: 240,
        height: 240,
      },
      pageUrl: 'https://chat.zalo.me/',
    });
    const rectSnap = await vmgr.captureServiceLoginQr('svc-zalo-work');
    expect(recreated.webContents.capturePage).toHaveBeenCalledWith({
      x: 20,
      y: 30,
      width: 240,
      height: 240,
    });
    expect(rectSnap.ok).toBe(true);
    expect(rectSnap.qrImageDataUrl).toMatch(/^data:image\/png;base64,/);

    // Fallback to full capturePage when cropped rect capture is empty
    recreated.webContents.executeJavaScript.mockResolvedValueOnce({
      rect: {
        x: 5,
        y: 5,
        width: 200,
        height: 200,
      },
    });
    recreated.webContents.capturePage
      .mockResolvedValueOnce({ isEmpty: () => true, toPNG: () => Buffer.alloc(0) })
      .mockResolvedValueOnce({ isEmpty: () => false, toPNG: () => Buffer.from('full-png') });
    const fullSnap = await vmgr.captureServiceLoginQr('svc-zalo-work');
    expect(fullSnap.ok).toBe(true);
    expect(fullSnap.qrImageDataUrl).toBe(
      `data:image/png;base64,${Buffer.from('full-png').toString('base64')}`,
    );

    // Graceful failure when both script and capturePage yield nothing
    recreated.webContents.executeJavaScript.mockRejectedValueOnce(new Error('exec failed'));
    recreated.webContents.capturePage.mockResolvedValueOnce({
      isEmpty: () => true,
      toPNG: () => Buffer.alloc(0),
    });
    const emptySnap = await vmgr.captureServiceLoginQr('svc-zalo-work');
    expect(DesktopLoginQrSnapshotSchema.parse(emptySnap).ok).toBe(false);

    vmgr.destroyAll();
  });

  it('calculates exact non-overlapping tile bounds for all 6 TileLayoutPreset modes', () => {
    const vp = {
      x: 10,
      y: 20,
      width: 1008,
      height: 604,
    };

    const single = calculateTileBounds(vp, 'single', 0.5);
    expect(single.primary).toEqual(vp);
    expect(single.secondary).toBeNull();
    expect(single.tertiary).toBeNull();

    const twoCol = calculateTileBounds(vp, '2-col', 0.5);
    expect(twoCol.primary).toEqual({
      x: 10,
      y: 20,
      width: 502,
      height: 604,
    });
    expect(twoCol.secondary).toEqual({
      x: 10 + 502 + SPLIT_DIVIDER_PX,
      y: 20,
      width: 502,
      height: 604,
    });
    expect(twoCol.tertiary).toBeNull();

    const twoRow = calculateTileBounds(vp, '2-row', 0.5);
    expect(twoRow.primary).toEqual({
      x: 10,
      y: 20,
      width: 1008,
      height: 300,
    });
    expect(twoRow.secondary).toEqual({
      x: 10,
      y: 20 + 300 + SPLIT_DIVIDER_PX,
      width: 1008,
      height: 300,
    });
    expect(twoRow.tertiary).toBeNull();

    const threeCol = calculateTileBounds(vp, '3-col', 0.4, 0.5);
    expect(threeCol.primary).toEqual({
      x: 10,
      y: 20,
      width: 400,
      height: 604,
    });
    expect(threeCol.secondary).toEqual({
      x: 10 + 400 + SPLIT_DIVIDER_PX,
      y: 20,
      width: 300,
      height: 604,
    });
    expect(threeCol.tertiary).toEqual({
      x: 10 + 400 + SPLIT_DIVIDER_PX + 300 + SPLIT_DIVIDER_PX,
      y: 20,
      width: 300,
      height: 604,
    });

    const mainLeft = calculateTileBounds(vp, 'main-left-2', 0.6, 0.5);
    expect(mainLeft.primary).toEqual({
      x: 10,
      y: 20,
      width: 602,
      height: 604,
    });
    expect(mainLeft.secondary).toEqual({
      x: 10 + 602 + SPLIT_DIVIDER_PX,
      y: 20,
      width: 402,
      height: 300,
    });
    expect(mainLeft.tertiary).toEqual({
      x: 10 + 602 + SPLIT_DIVIDER_PX,
      y: 20 + 300 + SPLIT_DIVIDER_PX,
      width: 402,
      height: 300,
    });

    const mainRight = calculateTileBounds(vp, 'main-right-2', 0.6, 0.5);
    expect(mainRight.secondary).toEqual({
      x: 10,
      y: 20,
      width: 402,
      height: 300,
    });
    expect(mainRight.tertiary).toEqual({
      x: 10,
      y: 20 + 300 + SPLIT_DIVIDER_PX,
      width: 402,
      height: 300,
    });
    expect(mainRight.primary).toEqual({
      x: 10 + 402 + SPLIT_DIVIDER_PX,
      y: 20,
      width: 602,
      height: 604,
    });

    const twoTopOneBottom = calculateTileBounds(vp, '2-top-1-bottom', 0.4, 0.5);
    expect(twoTopOneBottom.primary).toEqual({
      x: 10,
      y: 20,
      width: 402,
      height: 300,
    });
    expect(twoTopOneBottom.secondary).toEqual({
      x: 10 + 402 + SPLIT_DIVIDER_PX,
      y: 20,
      width: 602,
      height: 300,
    });
    expect(twoTopOneBottom.tertiary).toEqual({
      x: 10,
      y: 20 + 300 + SPLIT_DIVIDER_PX,
      width: 1008,
      height: 300,
    });
  });

  it('supports 3-pane tiling, shared partition lifecycle, proxy sync, and internal URL routing', () => {
    const config = createDefaultConfig();
    config.workspaces[0].tileLayout = 'main-left-2';
    config.workspaces[0].splitRatio = 0.5;
    config.workspaces[0].secondarySplitRatio = 0.5;
    config.services[0].profileMode = 'workspace-shared';
    config.services[1].profileMode = 'workspace-shared';
    config.profiles = [
      {
        id: 'prof-vpn',
        name: 'VPN',
        proxy: {
          mode: 'custom',
          protocol: 'socks5',
          host: '127.0.0.1',
          port: 1080,
        },
      },
    ];

    const contentView = {
      addChildView: jest.fn(),
      removeChildView: jest.fn(),
    };
    const mainWindow = {
      isDestroyed: () => false,
      contentView,
    } as unknown as BrowserWindow;

    const mockProxyManager = {
      applyToSession: jest.fn(() => Promise.resolve()),
    } as unknown as ProxyManager;
    const onInternalUrlRouted = jest.fn();
    const bridge = new ClipboardBridge(tmpDir);

    const vmgr = new ViewManager({
      mainWindow,
      servicePreloadPath: '/preload/service.js',
      getConfig: () => config,
      clipboardBridge: bridge,
      downloadsDir: tmpDir,
      proxyManager: mockProxyManager,
      onInternalUrlRouted,
    });

    vmgr.setBounds({
      x: 0,
      y: 0,
      width: 1004,
      height: 604,
    });
    vmgr.activate('svc-zalo-work', 'svc-telegram-work', 'svc-teams-work');

    expect(createdViews).toHaveLength(3);
    const [zaloView, tgView, teamsView] = createdViews;
    expect((zaloView.options.webPreferences as Record<string, unknown>).partition).toBe(
      'persist:profile_ws_ws-work',
    );
    expect((tgView.options.webPreferences as Record<string, unknown>).partition).toBe(
      'persist:profile_ws_ws-work',
    );
    expect((teamsView.options.webPreferences as Record<string, unknown>).partition).toBe(
      'persist:service_svc-teams-work',
    );
    expect(zaloView.visible).toBe(true);
    expect(tgView.visible).toBe(true);
    expect(teamsView.visible).toBe(true);
    expect(vmgr.getActiveServiceIds()).toEqual([
      'svc-zalo-work',
      'svc-telegram-work',
      'svc-teams-work',
    ]);
    expect(zaloView.bounds).toEqual({ x: 0, y: 0, width: 500, height: 604 });
    expect(tgView.bounds).toEqual({ x: 504, y: 0, width: 500, height: 300 });
    expect(teamsView.bounds).toEqual({ x: 504, y: 304, width: 500, height: 300 });

    // Explicit 3-pane bounds
    vmgr.setBounds(
      { x: 0, y: 0, width: 300, height: 600 },
      { x: 304, y: 0, width: 300, height: 600 },
      { x: 608, y: 0, width: 300, height: 600 },
    );
    expect(teamsView.bounds).toEqual({ x: 608, y: 0, width: 300, height: 600 });

    // Internal URL routing: Teams link inside Zalo wakes hibernated Teams & routes internally
    vmgr.hibernate('svc-teams-work');
    expect(vmgr.isLoaded('svc-teams-work')).toBe(false);
    const openHandler = zaloView.webContents.setWindowOpenHandler.mock.calls[0][0] as (details: {
      url: string;
    }) => { action: string };
    const openDecision = openHandler({ url: 'https://teams.microsoft.com/l/chat/19' });
    expect(openDecision).toEqual({ action: 'deny' });
    expect(vmgr.isLoaded('svc-teams-work')).toBe(true);
    const wokenTeamsView = createdViews[createdViews.length - 1];
    expect(wokenTeamsView.webContents.loadURL).toHaveBeenCalledWith(
      'https://teams.microsoft.com/l/chat/19',
    );
    expect(onInternalUrlRouted).toHaveBeenCalledWith({
      targetServiceId: 'svc-teams-work',
      targetWorkspaceId: 'ws-work',
      url: 'https://teams.microsoft.com/l/chat/19',
    });

    // Removing one service sharing `persist:profile_ws_ws-work` must NOT clear shared storage
    mockSessionClearStorage.mockClear();
    config.services = config.services.filter((s) => s.id !== 'svc-telegram-work');
    vmgr.syncWithConfig(config);
    expect(mockSessionClearStorage).not.toHaveBeenCalled();

    // Migrating Zalo to custom-profile recreates view on new partition without wiping old storage
    config.services[0].profileMode = 'custom-profile';
    config.services[0].profileId = 'prof-vpn';
    vmgr.syncWithConfig(config);
    expect(mockSessionClearStorage).not.toHaveBeenCalled();
    const migratedZaloView = createdViews[createdViews.length - 1];
    expect((migratedZaloView.options.webPreferences as Record<string, unknown>).partition).toBe(
      'persist:profile_prof-vpn',
    );
    expect(mockProxyManager.applyToSession).toHaveBeenCalledWith(
      expect.anything(),
      config.profiles[0].proxy,
    );

    // Removing the last remaining service on `persist:profile_prof-vpn` DOES clear storage
    config.services = config.services.filter((s) => s.id !== 'svc-zalo-work');
    vmgr.syncWithConfig(config);
    expect(mockSessionClearStorage).toHaveBeenCalledTimes(1);

    vmgr.destroyAll();
  });

  it('evaluates <700px compact panes, injects/clears responsive CSS, and supports 2-top-1-bottom + previews', async () => {
    expect(shouldUseCompactPane(699)).toBe(true);
    expect(shouldUseCompactPane(700)).toBe(false);
    expect(shouldUseCompactPane(0)).toBe(false);
    expect(shouldUseCompactPane(1200, 'compact')).toBe(true);
    expect(shouldUseCompactPane(400, 'desktop')).toBe(false);

    // Verify compact script behavior in a lightweight VM DOM
    const attrs = new Map<string, string>();
    const elementsById = new Map<string, Record<string, unknown>>();
    const docListeners = new Map<string, (ev: unknown) => void>();
    const makeNode = () => ({
      id: '',
      type: '',
      textContent: '',
      parentNode: {
        removeChild: (child: { id?: string }) => {
          if (child.id) {
            elementsById.delete(child.id);
          }
        },
      },
      listeners: new Map<string, (ev: unknown) => void>(),
      appendChild: (child: { id?: string }) => {
        if (child.id) {
          elementsById.set(child.id, child);
        }
      },
      addEventListener(type: string, fn: (ev: unknown) => void) {
        this.listeners.set(type, fn);
      },
    });
    const fakeDocument = {
      documentElement: {
        setAttribute: (k: string, v: string) => attrs.set(k, v),
        getAttribute: (k: string) => attrs.get(k) ?? null,
        removeAttribute: (k: string) => attrs.delete(k),
        appendChild: (child: { id?: string }) => {
          if (child.id) {
            elementsById.set(child.id, child);
          }
        },
      },
      head: makeNode(),
      body: makeNode(),
      createElement: () => makeNode(),
      getElementById: (id: string) => elementsById.get(id) ?? null,
      addEventListener: (type: string, fn: (ev: unknown) => void) => {
        docListeners.set(type, fn);
      },
    };
    const dispatchResizeSpy = jest.fn();
    const sandbox: Record<string, unknown> = {
      document: fakeDocument,
      window: {
        dispatchEvent: dispatchResizeSpy,
        requestAnimationFrame: (cb: () => void) => cb(),
      },
      Event: class MockEvent {
        public readonly type: string;

        constructor(type: string) {
          this.type = type;
        }
      },
    };

    vm.runInNewContext(buildCompactPaneAdaptationScript('zalo', true), sandbox);
    expect(attrs.get('data-onechat-compact-active')).toBe('true');
    expect(attrs.get('data-onechat-compact-view')).toBe('list');
    const styleNode = elementsById.get('__onechat_compact_css');
    expect(String(styleNode?.textContent)).toContain('min-width: 0 !important');
    expect(String(styleNode?.textContent)).not.toContain('display: none');
    expect(String(styleNode?.textContent)).toContain('left: -200vw !important');

    // Clicking a conversation item switches to chat view and mounts #__onechat_back_to_list
    dispatchResizeSpy.mockClear();
    const clickListener = docListeners.get('click');
    clickListener?.({
      target: {
        closest: (selector: string) => (selector.includes('.msg-item') ? {} : null),
      },
    });
    expect(attrs.get('data-onechat-compact-view')).toBe('chat');
    const backBtn = elementsById.get('__onechat_back_to_list') as
      { textContent: string; listeners: Map<string, (ev: unknown) => void> } | undefined;
    expect(backBtn?.textContent).toBe('← Back to list');
    vm.runInNewContext(buildCompactPaneAdaptationScript('zalo', true, 'vi'), sandbox);
    expect(backBtn?.textContent).toBe('← Danh sách');
    expect(attrs.get('data-onechat-compact-view')).toBe('chat');

    // Clicking the back pill returns to list view, removes the pill, and dispatches resize
    const resizeBeforeBack = dispatchResizeSpy.mock.calls.length;
    backBtn?.listeners.get('click')?.({ stopPropagation: jest.fn() });
    expect(attrs.get('data-onechat-compact-view')).toBe('list');
    expect(elementsById.has('__onechat_back_to_list')).toBe(false);
    expect(dispatchResizeSpy.mock.calls.length).toBeGreaterThan(resizeBeforeBack);

    // Entering compact mode while a Zalo chat is open stays in chat view (no forced blank list)
    vm.runInNewContext(buildCompactPaneAdaptationScript('zalo', false), sandbox);
    (fakeDocument as Record<string, unknown>).querySelector = (selector: string) =>
      selector.includes('#richInput') ? {} : null;
    vm.runInNewContext(buildCompactPaneAdaptationScript('zalo', true), sandbox);
    expect(attrs.get('data-onechat-compact-view')).toBe('chat');
    expect(elementsById.has('__onechat_back_to_list')).toBe(true);
    delete (fakeDocument as Record<string, unknown>).querySelector;

    // Native responsive recipes (Microsoft Teams) never inject forced compact CSS
    vm.runInNewContext(buildCompactPaneAdaptationScript('teams', true), sandbox);
    expect(elementsById.has('__onechat_compact_css')).toBe(false);
    expect(attrs.has('data-onechat-compact-active')).toBe(false);
    expect(attrs.has('data-onechat-compact-view')).toBe(false);

    // Non-multi-column recipe clears view attribute; disabling removes style & attributes cleanly
    vm.runInNewContext(buildCompactPaneAdaptationScript('zalo', true), sandbox);
    vm.runInNewContext(buildCompactPaneAdaptationScript('gmail', true), sandbox);
    expect(attrs.has('data-onechat-compact-view')).toBe(false);
    vm.runInNewContext(buildCompactPaneAdaptationScript('zalo', false), sandbox);
    expect(elementsById.has('__onechat_compact_css')).toBe(false);
    expect(attrs.has('data-onechat-compact-active')).toBe(false);

    // ViewManager 2-top-1-bottom layout + compact CSS injection + captureActivePreviews
    const config = createDefaultConfig();
    config.workspaces[0].tileLayout = '2-top-1-bottom';
    config.workspaces[0].splitRatio = 0.5;
    config.workspaces[0].secondarySplitRatio = 0.5;

    const contentView = {
      addChildView: jest.fn(),
      removeChildView: jest.fn(),
    };
    const mainWindow = {
      isDestroyed: () => false,
      contentView,
    } as unknown as BrowserWindow;

    const vmgr = new ViewManager({
      mainWindow,
      servicePreloadPath: '/preload/service.js',
      getConfig: () => config,
      clipboardBridge: new ClipboardBridge(tmpDir),
      downloadsDir: tmpDir,
    });

    vmgr.setBounds({ x: 0, y: 0, width: 1004, height: 604 });
    vmgr.activate('svc-zalo-work', 'svc-telegram-work', 'svc-teams-work');

    const [zaloView, tgView, teamsView] = createdViews;
    expect(zaloView.bounds).toEqual({ x: 0, y: 0, width: 500, height: 300 });
    expect(tgView.bounds).toEqual({ x: 504, y: 0, width: 500, height: 300 });
    expect(teamsView.bounds).toEqual({ x: 0, y: 304, width: 1004, height: 300 });

    // Top panes (500px < 700px) get compact CSS enabled; bottom pane (1004px >= 700px) gets cleared
    expect(zaloView.webContents.executeJavaScript).toHaveBeenCalledWith(
      expect.stringContaining('__onechat_compact_css'),
    );
    expect(zaloView.webContents.executeJavaScript).toHaveBeenCalledWith(
      expect.stringContaining('← Back to list'),
    );
    const teamsFirstScript = String(
      teamsView.webContents.executeJavaScript.mock.calls[0]?.[0] ?? '',
    );
    expect(teamsFirstScript).not.toContain('← Back to list');

    config.settings.language = 'vi';
    vmgr.syncWithConfig(config);
    expect(zaloView.webContents.executeJavaScript).toHaveBeenLastCalledWith(
      expect.stringContaining('← Danh sách'),
    );

    // dom-ready re-applies compact adaptation
    zaloView.webContents.executeJavaScript.mockClear();
    zaloView.webContents.emit('dom-ready');
    expect(zaloView.webContents.executeJavaScript).toHaveBeenCalledWith(
      expect.stringContaining('← Danh sách'),
    );

    // syncWithConfig with desktopPaneMode='desktop' disables compact mode without reload
    zaloView.webContents.executeJavaScript.mockClear();
    config.services[0].desktopPaneMode = 'desktop';
    vmgr.syncWithConfig(config);
    expect(zaloView.webContents.reload).not.toHaveBeenCalled();
    expect(zaloView.webContents.executeJavaScript).toHaveBeenCalledWith(
      expect.stringContaining("removeAttribute('data-onechat-compact-active')"),
    );

    // captureActivePreviews returns base64 PNGs for visible non-sleeping active views
    tgView.webContents.capturePage.mockRejectedValueOnce(new Error('capture failed'));
    vmgr.hibernate('svc-teams-work');
    const previews = await vmgr.captureActivePreviews();
    expect(previews['svc-zalo-work']).toMatch(/^data:image\/png;base64,/);
    expect(previews['svc-telegram-work']).toBeUndefined();
    expect(previews['svc-teams-work']).toBeUndefined();

    // Locked/forceHidden returns empty preview map
    vmgr.setForceHidden(true);
    expect(await vmgr.captureActivePreviews()).toEqual({});

    vmgr.destroyAll();
  });

  it('focuses activated primary view and allows redirected recipe draft origins while blocking auth hosts', async () => {
    const config = createDefaultConfig();
    const teamsService = config.services.find((s) => s.recipeId === 'teams')!;
    teamsService.url = 'https://teams.cloud.microsoft/';

    const contentView = {
      addChildView: jest.fn(),
      removeChildView: jest.fn(),
    };
    const mainWindow = {
      isDestroyed: () => false,
      contentView,
    } as unknown as BrowserWindow;

    const vmgr = new ViewManager({
      mainWindow,
      servicePreloadPath: '/preload/service.js',
      getConfig: () => config,
      clipboardBridge: new ClipboardBridge(tmpDir),
      downloadsDir: tmpDir,
    });

    vmgr.setBounds({ x: 0, y: 0, width: 1000, height: 700 });
    vmgr.activate(teamsService.id);
    const [teamsView] = createdViews;
    expect(teamsView.webContents.focus).toHaveBeenCalledTimes(1);

    // Overlay active suppresses stealing focus from the shell modal
    teamsView.webContents.focus.mockClear();
    vmgr.setOverlayActive(true);
    vmgr.activate(teamsService.id);
    expect(teamsView.webContents.focus).not.toHaveBeenCalled();
    vmgr.setOverlayActive(false);

    // Redirected recipe host (teams.microsoft.com) is accepted for draft insertion
    teamsView.webContents.getURL.mockReturnValue('https://teams.microsoft.com/v2/');
    teamsView.webContents.executeJavaScript.mockResolvedValueOnce(true);
    expect(await vmgr.insertText(teamsService.id, 'Hello Teams')).toBe(true);

    // SSO login host (login.microsoftonline.com) is blocked even though it is in allowedAuthHosts
    teamsView.webContents.getURL.mockReturnValue('https://login.microsoftonline.com/common/oauth2');
    expect(await vmgr.insertText(teamsService.id, 'Do not type on SSO')).toBe(false);

    // Unrelated external host, invalid URL, and non-HTTP URL are blocked
    teamsView.webContents.getURL.mockReturnValue('https://untrusted.example.com/');
    expect(await vmgr.insertText(teamsService.id, 'Do not type external')).toBe(false);
    teamsView.webContents.getURL.mockReturnValue('data:text/html,<h1>Hi</h1>');
    expect(await vmgr.insertText(teamsService.id, 'Do not type data URL')).toBe(false);
    teamsView.webContents.getURL.mockReturnValue('not-a-valid-url');
    expect(await vmgr.insertText(teamsService.id, 'Do not type bad URL')).toBe(false);
    expect(await vmgr.insertShelfItem(teamsService.id, 'missing-item')).toBe(false);

    // getLoadedProcessIds reports live renderer PIDs
    expect(vmgr.getLoadedProcessIds()).toEqual({ [teamsService.id]: 4242 });

    // Context-menu photo actions invoke ClipboardBridge asynchronously
    const { Menu } = jest.requireMock('electron') as {
      Menu: { buildFromTemplate: jest.Mock };
    };
    const zaloService = config.services.find((s) => s.recipeId === 'zalo')!;
    vmgr.activate(teamsService.id, zaloService.id, 0.5);
    Menu.buildFromTemplate.mockClear();
    teamsView.webContents.emit(
      'context-menu',
      {},
      {
        mediaType: 'image',
        x: 24,
        y: 36,
        isEditable: false,
        selectionText: '',
        linkURL: '',
        misspelledWord: '',
        dictionarySuggestions: [],
        editFlags: {
          canCut: false,
          canCopy: false,
          canPaste: false,
          canSelectAll: false,
        },
      },
    );
    const template = Menu.buildFromTemplate.mock.calls[0]?.[0] as Array<{
      label?: string;
      click?: () => void;
    }>;
    expect(Array.isArray(template)).toBe(true);
    expect(template.length).toBeGreaterThanOrEqual(3);
    template[0]?.click?.();
    template[1]?.click?.();
    template[2]?.click?.();
    await new Promise((resolve) => {
      setTimeout(resolve, 20);
    });
    expect(teamsView.webContents.copyImageAt).toHaveBeenCalledWith(24, 36);
    expect(teamsView.webContents.copyImageAt).toHaveBeenCalledTimes(3);

    vmgr.destroyAll();
  });

  it('preserves bounds on minimize, recovers crashed panes on restore, repaints active views, and bounds crash loops', () => {
    jest.useFakeTimers();
    try {
      const config = createDefaultConfig();
      let minimized = false;
      let visible = true;
      const onServiceLoadFailureChanged = jest.fn();
      const contentView = {
        addChildView: jest.fn(),
        removeChildView: jest.fn(),
      };
      const mainWindow = {
        isDestroyed: () => false,
        isMinimized: () => minimized,
        isVisible: () => visible,
        contentView,
      } as unknown as BrowserWindow;

      const vmgr = new ViewManager({
        mainWindow,
        servicePreloadPath: '/preload/service.js',
        getConfig: () => config,
        clipboardBridge: new ClipboardBridge(tmpDir),
        downloadsDir: tmpDir,
        onServiceLoadFailureChanged,
      });

      vmgr.setBounds({ x: 68, y: 74, width: 1004, height: 700 });
      vmgr.activate('svc-teams-work', 'svc-zalo-work', 0.5);
      expect(createdViews).toHaveLength(2);
      const [teamsView, zaloView] = createdViews;
      expect(zaloView.bounds.width).toBe(500);

      // Minimizing emits 0x0 bounds: preserve valid bounds and do NOT detach views
      minimized = true;
      contentView.removeChildView.mockClear();
      vmgr.setBounds({ x: 0, y: 0, width: 0, height: 0 });
      expect(contentView.removeChildView).not.toHaveBeenCalled();
      expect(zaloView.bounds.width).toBe(500);

      // clean-exit is ignored; OOM crash on Zalo while minimized defers recovery until restore
      teamsView.webContents.emit('render-process-gone', {}, { reason: 'clean-exit' });
      zaloView.webContents.emit('render-process-gone', {}, { reason: 'oom' });
      expect(createdViews).toHaveLength(2);

      // Restoring window recovers crashed Zalo view and repaints + nudges both active views
      minimized = false;
      visible = true;
      vmgr.handleWindowRestored();
      expect(createdViews).toHaveLength(3);
      const recoveredZalo = createdViews[2];
      expect(teamsView.webContents.invalidate).toHaveBeenCalled();
      expect(recoveredZalo.webContents.invalidate).toHaveBeenCalled();

      recoveredZalo.setBounds.mockClear();
      jest.advanceTimersByTime(150);
      expect(recoveredZalo.setBounds).toHaveBeenCalledWith(expect.objectContaining({ width: 499 }));
      expect(recoveredZalo.setBounds).toHaveBeenLastCalledWith(
        expect.objectContaining({ width: 500 }),
      );

      // Second crash while visible auto-recovers (2/2 within 60s budget)
      recoveredZalo.webContents.emit('render-process-gone', {}, { reason: 'crashed' });
      expect(createdViews).toHaveLength(4);
      const recoveredZalo2 = createdViews[3];

      // Third crash within 60s trips the circuit breaker and surfaces load-failure card
      recoveredZalo2.webContents.emit('render-process-gone', {}, { reason: 'crashed' });
      expect(createdViews).toHaveLength(4);
      expect(onServiceLoadFailureChanged).toHaveBeenLastCalledWith(
        'svc-zalo-work',
        true,
        expect.objectContaining({ kind: 'crash' }),
      );

      // Manual reload resets crash budget and recreates a fresh view cleanly
      expect(vmgr.reload('svc-zalo-work')).toBe(true);
      expect(createdViews).toHaveLength(5);
      expect(onServiceLoadFailureChanged).toHaveBeenLastCalledWith('svc-zalo-work', false);

      // Crashing an inactive background service destroys it so next activation loads fresh
      const freshZalo = createdViews[4];
      vmgr.activate('svc-teams-work', null);
      freshZalo.webContents.emit('render-process-gone', {}, { reason: 'killed' });
      expect(vmgr.isLoaded('svc-zalo-work')).toBe(false);

      // Hibernating and waking ignores stale render-process-gone from the closed view
      vmgr.activate('svc-teams-work', 'svc-zalo-work', 0.5);
      const beforeSleepZalo = createdViews[createdViews.length - 1];
      expect(vmgr.hibernate('svc-zalo-work')).toBe(true);
      expect(vmgr.wake('svc-zalo-work')).toBe(true);
      const afterWakeZalo = createdViews[createdViews.length - 1];
      expect(afterWakeZalo).not.toBe(beforeSleepZalo);
      expect(afterWakeZalo.webContents.invalidate).toHaveBeenCalled();
      expect(afterWakeZalo.webContents.focus).toHaveBeenCalled();

      // Late abnormal exit on the old hibernated WebContents must NOT harm the woken view
      beforeSleepZalo.webContents.emit('render-process-gone', {}, { reason: 'killed' });
      expect(vmgr.isLoaded('svc-zalo-work')).toBe(true);
      expect(vmgr.getWebContents('svc-zalo-work')).toBe(afterWakeZalo.webContents);

      // did-finish-load and closing overlays invalidate active views to prevent blank frames
      afterWakeZalo.webContents.invalidate.mockClear();
      afterWakeZalo.webContents.emit('did-finish-load');
      expect(afterWakeZalo.webContents.invalidate).toHaveBeenCalledTimes(1);

      // Overlay active skips restore work cleanly; closing overlay invalidates active views
      afterWakeZalo.webContents.invalidate.mockClear();
      vmgr.setOverlayActive(true);
      vmgr.handleWindowRestored();
      vmgr.setOverlayActive(false);
      expect(afterWakeZalo.webContents.invalidate).toHaveBeenCalled();

      vmgr.destroyAll();
    } finally {
      jest.useRealTimers();
    }
  });

  it('preserves bounds on hide, deduplicates setBounds, emits loading states, and prefers JPEG previews', async () => {
    const config = createDefaultConfig();
    config.settings.theme = 'dark';
    const onServiceLoadingChanged = jest.fn();
    const contentView = {
      addChildView: jest.fn(),
      removeChildView: jest.fn(),
    };
    const fakeWindow = {
      isDestroyed: () => false,
      isMinimized: () => false,
      isVisible: () => true,
      contentView,
    } as unknown as BrowserWindow;

    const vmgr = new ViewManager({
      mainWindow: fakeWindow,
      servicePreloadPath: '/mock/preload/service.js',
      getConfig: () => config,
      clipboardBridge: new ClipboardBridge(tmpDir),
      downloadsDir: tmpDir,
      onServiceLoadingChanged,
    });

    vmgr.setBounds({ x: 200, y: 74, width: 1000, height: 700 });
    vmgr.activate('svc-zalo-work', null);

    const zaloView = createdViews[createdViews.length - 1];
    expect(zaloView.setBackgroundColor).toHaveBeenCalledWith('#0c1017');
    expect(onServiceLoadingChanged).toHaveBeenLastCalledWith('svc-zalo-work', true);

    zaloView.webContents.emit('dom-ready');
    expect(onServiceLoadingChanged).toHaveBeenLastCalledWith('svc-zalo-work', false);

    // Identical bounds updates do not redundantly invoke setBounds
    zaloView.setBounds.mockClear();
    vmgr.setBounds({ x: 200, y: 74, width: 1000, height: 700 });
    expect(zaloView.setBounds).not.toHaveBeenCalled();

    // Fast JPEG preview capture when toJPEG is available
    zaloView.webContents.capturePage.mockResolvedValueOnce({
      isEmpty: () => false,
      toJPEG: jest.fn(() => Buffer.from('mock-jpeg-bytes')),
      toPNG: jest.fn(() => Buffer.from('mock-png-bytes')),
    });
    const jpegPreviews = await vmgr.captureActivePreviews();
    expect(jpegPreviews['svc-zalo-work']).toMatch(/^data:image\/jpeg;base64,/);

    // Hiding via overlay or tab switch preserves last bounds instead of resetting to 0x0
    vmgr.setOverlayActive(true);
    expect(zaloView.visible).toBe(false);
    expect(zaloView.bounds).toEqual({ x: 200, y: 74, width: 1000, height: 700 });

    vmgr.setOverlayActive(false);
    vmgr.activate('svc-telegram-work', null);
    expect(zaloView.visible).toBe(false);
    expect(zaloView.bounds).toEqual({ x: 200, y: 74, width: 1000, height: 700 });

    // focusService focuses the target split pane while keeping both panes visible & invalidated
    vmgr.activate('svc-zalo-work', 'svc-telegram-work');
    const tgSplitView = createdViews[createdViews.length - 1];
    tgSplitView.webContents.focus.mockClear();
    zaloView.webContents.invalidate.mockClear();
    tgSplitView.webContents.invalidate.mockClear();
    vmgr.focusService('svc-telegram-work');
    expect(zaloView.visible).toBe(true);
    expect(tgSplitView.visible).toBe(true);
    expect(tgSplitView.webContents.focus).toHaveBeenCalledTimes(1);
    expect(zaloView.webContents.invalidate).toHaveBeenCalled();
    expect(tgSplitView.webContents.invalidate).toHaveBeenCalled();

    // Light and system theme sync updates WebContentsView surface background
    config.settings.theme = 'light';
    vmgr.syncWithConfig(config);
    expect(zaloView.setBackgroundColor).toHaveBeenLastCalledWith('#f4f6fa');

    config.settings.theme = 'system';
    vmgr.syncWithConfig(config);
    expect(zaloView.setBackgroundColor).toHaveBeenLastCalledWith('#f4f6fa');

    // Loading lifecycle events (start -> stop, start -> fail)
    zaloView.webContents.emit('did-start-loading');
    expect(onServiceLoadingChanged).toHaveBeenLastCalledWith('svc-zalo-work', true);
    zaloView.webContents.emit('did-stop-loading');
    expect(onServiceLoadingChanged).toHaveBeenLastCalledWith('svc-zalo-work', false);
    zaloView.webContents.emit('did-start-loading');
    zaloView.webContents.emit('did-fail-load', {}, -106, 'ERR_INTERNET_DISCONNECTED', '', true);
    expect(onServiceLoadingChanged).toHaveBeenLastCalledWith('svc-zalo-work', false);

    vmgr.destroyAll();
  });

  describe('UX polish: failure reasons, focus, favicons and auto-wake', () => {
    it('classifies Chromium and HTTP failures into user-facing kinds', () => {
      expect(classifyLoadFailure(-106, 'ERR_INTERNET_DISCONNECTED').kind).toBe('offline');
      expect(classifyLoadFailure(-105, 'ERR_NAME_NOT_RESOLVED').kind).toBe('dns');
      expect(classifyLoadFailure(-118, 'ERR_CONNECTION_TIMED_OUT').kind).toBe('timeout');
      expect(classifyLoadFailure(-20, 'ERR_BLOCKED_BY_CLIENT').kind).toBe('blocked');
      expect(classifyLoadFailure(-130, 'ERR_PROXY_CONNECTION_FAILED').kind).toBe('proxy');
      expect(classifyLoadFailure(-202, 'ERR_CERT_AUTHORITY_INVALID').kind).toBe('certificate');
      expect(classifyLoadFailure(503, 'HTTP 503').kind).toBe('http');
      expect(classifyLoadFailure(-999).kind).toBe('unknown');
      expect(classifyLoadFailure(-999).description).toBe('-999');
    });

    it('reports failures for every recipe, clears them after a clean reload, and emits focus/favicon/phase events', () => {
      const config = createDefaultConfig();
      const onServiceLoadFailureChanged = jest.fn();
      const onServiceLoadPhaseChanged = jest.fn();
      const onServiceFocused = jest.fn();
      const onServiceFaviconUpdated = jest.fn();
      const manager = new ViewManager({
        mainWindow: {
          isDestroyed: () => false,
          contentView: { addChildView: jest.fn(), removeChildView: jest.fn() },
        } as unknown as BrowserWindow,
        servicePreloadPath: '/preload/service.js',
        getConfig: () => config,
        clipboardBridge: new ClipboardBridge(tmpDir),
        onServiceLoadFailureChanged,
        onServiceLoadPhaseChanged,
        onServiceFocused,
        onServiceFaviconUpdated,
      });
      manager.setBounds({ x: 0, y: 0, width: 900, height: 700 });
      manager.activate('svc-zalo-work');
      const view = createdViews[createdViews.length - 1];
      const wc = view.webContents;

      wc.emit('did-start-loading');
      expect(onServiceLoadPhaseChanged).toHaveBeenLastCalledWith('svc-zalo-work', 'start');
      wc.emit('did-navigate', {}, 'https://chat.zalo.me', 200);
      expect(onServiceLoadPhaseChanged).toHaveBeenLastCalledWith('svc-zalo-work', 'navigated');
      wc.emit('did-fail-load', {}, -3, 'ERR_ABORTED', 'https://chat.zalo.me', true);
      expect(onServiceLoadFailureChanged).not.toHaveBeenCalled();
      wc.emit('did-fail-load', {}, -105, 'ERR_NAME_NOT_RESOLVED', 'https://chat.zalo.me', true);
      expect(onServiceLoadFailureChanged).toHaveBeenLastCalledWith(
        'svc-zalo-work',
        true,
        expect.objectContaining({ kind: 'dns', code: -105 }),
      );
      expect(view.visible).toBe(false);
      wc.emit('did-stop-loading');
      expect(onServiceLoadFailureChanged).toHaveBeenCalledTimes(1);

      expect(manager.reloadFailedServices()).toEqual(['svc-zalo-work']);
      wc.emit('did-start-loading');
      wc.emit('dom-ready');
      expect(onServiceLoadPhaseChanged).toHaveBeenLastCalledWith('svc-zalo-work', 'dom-ready');
      wc.emit('did-stop-loading');
      expect(onServiceLoadPhaseChanged).toHaveBeenLastCalledWith('svc-zalo-work', 'done');
      expect(onServiceLoadFailureChanged).toHaveBeenLastCalledWith('svc-zalo-work', false);
      expect(manager.reloadFailedServices()).toEqual([]);

      wc.emit('focus');
      expect(onServiceFocused).toHaveBeenCalledWith('svc-zalo-work');

      wc.emit('page-favicon-updated', {}, ['https://chat.zalo.me/favicon.png', 42]);
      expect(onServiceFaviconUpdated).toHaveBeenCalledWith(
        'svc-zalo-work',
        ['https://chat.zalo.me/favicon.png'],
        expect.stringContaining('persist:'),
      );
      manager.destroyAll();
    });

    it('wakes a sleeping app when it is newly placed into a visible pane but not when re-activated in place', () => {
      const config = createDefaultConfig();
      const messenger = config.services.find((svc) => svc.recipeId === 'messenger')!;
      messenger.workspaceId = 'ws-work';
      const onHibernationChanged = jest.fn();
      const manager = new ViewManager({
        mainWindow: {
          isDestroyed: () => false,
          contentView: { addChildView: jest.fn(), removeChildView: jest.fn() },
        } as unknown as BrowserWindow,
        servicePreloadPath: '/preload/service.js',
        getConfig: () => config,
        clipboardBridge: new ClipboardBridge(tmpDir),
        onHibernationChanged,
      });
      manager.setBounds({ x: 0, y: 0, width: 1200, height: 700 });
      manager.activate('svc-zalo-work');
      manager.activate('svc-messenger-personal');
      expect(manager.hibernate('svc-zalo-work')).toBe(true);
      expect(manager.getSleepingIds()).toContain('svc-zalo-work');

      manager.activate('svc-messenger-personal', 'svc-zalo-work');
      expect(manager.getSleepingIds()).not.toContain('svc-zalo-work');
      expect(manager.isLoaded('svc-zalo-work')).toBe(true);

      expect(manager.hibernate('svc-zalo-work')).toBe(true);
      manager.activate('svc-messenger-personal', 'svc-zalo-work');
      expect(manager.getSleepingIds()).toContain('svc-zalo-work');
      manager.destroyAll();
    });

    it('loads only the apps chosen by startupLoadMode and wakes the rest on demand', () => {
      const startWith = (mode?: 'visible' | 'main' | 'none') => {
        const config = createDefaultConfig();
        config.settings.startupLoadMode = mode;
        const ws = config.workspaces.find((item) => item.id === 'ws-work')!;
        ws.activeServiceId = 'svc-zalo-work';
        ws.splitServiceId = 'svc-telegram-work';
        ws.tileLayout = '2-col';
        const onHibernationChanged = jest.fn();
        const manager = new ViewManager({
          mainWindow: {
            isDestroyed: () => false,
            contentView: { addChildView: jest.fn(), removeChildView: jest.fn() },
          } as unknown as BrowserWindow,
          servicePreloadPath: '/preload/service.js',
          getConfig: () => config,
          clipboardBridge: new ClipboardBridge(tmpDir),
          onHibernationChanged,
        });
        manager.applyStartupLoadMode();
        manager.setBounds({ x: 0, y: 0, width: 1200, height: 700 });
        manager.activate('svc-zalo-work', 'svc-telegram-work');
        return { config, manager, onHibernationChanged };
      };

      const visible = startWith();
      expect(visible.manager.isLoaded('svc-zalo-work')).toBe(true);
      expect(visible.manager.isLoaded('svc-telegram-work')).toBe(true);
      expect(visible.manager.getSleepingIds()).toEqual([]);
      visible.manager.destroyAll();

      const main = startWith('main');
      expect(main.manager.isLoaded('svc-zalo-work')).toBe(true);
      expect(main.manager.isLoaded('svc-telegram-work')).toBe(false);
      expect(main.manager.getSleepingIds()).toHaveLength(main.config.services.length - 1);
      main.manager.destroyAll();

      const none = startWith('none');
      expect(none.manager.isLoaded('svc-zalo-work')).toBe(false);
      expect(none.manager.isLoaded('svc-telegram-work')).toBe(false);
      // The renderer learns about the sleeping apps on the first activation.
      expect(none.onHibernationChanged).toHaveBeenCalledTimes(1);
      expect(Object.keys(none.onHibernationChanged.mock.calls[0][0])).toHaveLength(
        none.config.services.length,
      );
      // Re-activating the same panes keeps them asleep; opening another app wakes only that one.
      none.manager.activate('svc-zalo-work', 'svc-telegram-work');
      expect(none.manager.isLoaded('svc-zalo-work')).toBe(false);
      none.manager.activate('svc-messenger-personal', 'svc-telegram-work');
      expect(none.manager.isLoaded('svc-messenger-personal')).toBe(true);
      expect(none.manager.isLoaded('svc-telegram-work')).toBe(false);
      expect(none.manager.wake('svc-telegram-work')).toBe(true);
      expect(none.manager.isLoaded('svc-telegram-work')).toBe(true);
      none.manager.destroyAll();
    });
  });
});
