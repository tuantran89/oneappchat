import { EventEmitter } from 'events';
import fs from 'fs';
import os from 'os';
import path from 'path';
import vm from 'vm';
import type { BrowserWindow } from 'electron';
import { createDefaultConfig } from '@onechat/shared';
import { ClipboardBridge } from '../clipboard-bridge';
import {
  SPLIT_DIVIDER_PX,
  ViewManager,
  buildNotificationShimScript,
  calculatePaneBounds,
} from '../view-manager';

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
  close: jest.Mock;
  copyImageAt: jest.Mock;
  paste: jest.Mock;
}

interface MockWebContentsViewInstance {
  options: Record<string, unknown>;
  webContents: MockWebContents;
  bounds: { x: number; y: number; width: number; height: number };
  visible: boolean;
  setBounds: jest.Mock;
  setVisible: jest.Mock;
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
    close: jest.fn(() => {
      wc.destroyed = true;
    }),
    copyImageAt: jest.fn(),
    paste: jest.fn(),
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
    setVisible: jest.fn((v: boolean) => {
      instance.visible = v;
    }),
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
  clipboard: {
    writeImage: jest.fn(),
    writeBuffer: jest.fn(),
    writeText: jest.fn(),
    readImage: jest.fn(() => ({
      isEmpty: () => true,
      toPNG: () => Buffer.alloc(0),
      resize: () => ({ toDataURL: () => 'data:image/png;base64,' }),
    })),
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

    expect(await vmgr.insertText('svc-zalo-work', 'On my way!')).toBe(true);
    expect(zaloView.webContents.focus).toHaveBeenCalled();
    expect(zaloView.webContents.insertText).toHaveBeenCalledWith('On my way!');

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
});
