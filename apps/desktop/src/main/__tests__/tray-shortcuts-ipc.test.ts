import { EventEmitter } from 'events';
import fs from 'fs';
import os from 'os';
import path from 'path';
import type { BrowserWindow, WebContents } from 'electron';
import { IPC_CHANNELS, createDefaultConfig } from '@onechat/shared';
import { ClipboardBridge } from '../clipboard-bridge';
import { ConfigStore } from '../config-store';
import { registerIpcHandlers } from '../ipc/register';
import { NotificationManager } from '../notifications';
import { attachShortcutListener, mapInputToShortcutCommand } from '../shortcuts';
import { TrayManager } from '../tray';
import type { ViewManager } from '../view-manager';

interface MockTrayHandle extends EventEmitter {
  setToolTip: jest.Mock;
  setContextMenu: jest.Mock;
  setImage: jest.Mock;
  destroy: jest.Mock;
}

const ipcHandlers = new Map<string, (...args: unknown[]) => unknown>();
const ipcEmitter = new EventEmitter();
const mockShowSaveDialog = jest.fn();
const mockShowOpenDialog = jest.fn();
const mockShowItemInFolder = jest.fn();
const mockOpenPath = jest.fn<Promise<string>, unknown[]>(() => Promise.resolve(''));
const mockSetLoginItemSettings = jest.fn();
let lastTrayMenuTemplate: Array<{ label?: string; click?: () => void }> = [];
const createdTrays: MockTrayHandle[] = [];

function MockTrayConstructor(): MockTrayHandle {
  const emitter = new EventEmitter();
  const handle = Object.assign(emitter, {
    setToolTip: jest.fn(),
    setContextMenu: jest.fn(),
    setImage: jest.fn(),
    destroy: jest.fn(),
  });
  createdTrays.push(handle);
  return handle;
}

function MockNotificationConstructor() {
  return Object.assign(new EventEmitter(), { show: jest.fn() });
}
(MockNotificationConstructor as unknown as { isSupported: () => boolean }).isSupported = () =>
  false;

jest.mock('electron', () => ({
  app: {
    setLoginItemSettings: (...args: unknown[]) => mockSetLoginItemSettings(...args),
  },
  Tray: jest.fn().mockImplementation(() => MockTrayConstructor()),
  Menu: {
    buildFromTemplate: jest.fn((template: Array<{ label?: string; click?: () => void }>) => {
      lastTrayMenuTemplate = template;
      return { popup: jest.fn() };
    }),
  },
  nativeImage: {
    createFromDataURL: jest.fn(() => ({ isEmpty: () => false })),
    createFromBuffer: jest.fn(() => ({ isEmpty: () => true })),
    createEmpty: jest.fn(() => ({ isEmpty: () => true })),
    createFromPath: jest.fn(() => ({
      isEmpty: () => false,
      toPNG: () => Buffer.from([0x89, 0x50, 0x4e, 0x47]),
      resize: () => ({ isEmpty: () => false, toDataURL: () => 'data:image/png;base64,AA==' }),
    })),
  },
  ClipboardItem: jest
    .fn()
    .mockImplementation((items: Record<string, Blob>) => ({
      items,
      types: Object.keys(items),
      getType: async (type: string) => items[type],
    })),
  clipboard: {
    write: jest.fn(async () => undefined),
    read: jest.fn(async () => []),
  },
  Notification: MockNotificationConstructor,
  dialog: {
    showSaveDialog: (...args: unknown[]) => mockShowSaveDialog(...args),
    showOpenDialog: (...args: unknown[]) => mockShowOpenDialog(...args),
  },
  shell: {
    showItemInFolder: (...args: unknown[]) => mockShowItemInFolder(...args),
    openPath: (...args: unknown[]) => mockOpenPath(...args),
    openExternal: jest.fn(() => Promise.resolve()),
  },
  ipcMain: {
    handle: (channel: string, fn: (...args: unknown[]) => unknown) => {
      ipcHandlers.set(channel, fn);
    },
    removeHandler: (channel: string) => {
      ipcHandlers.delete(channel);
    },
    on: (channel: string, fn: (...args: unknown[]) => void) => {
      ipcEmitter.on(channel, fn);
    },
    removeListener: (channel: string, fn: (...args: unknown[]) => void) => {
      ipcEmitter.removeListener(channel, fn);
    },
  },
}));

describe('TrayManager, Shortcuts, and IPC register', () => {
  let tmpDir: string;

  beforeEach(() => {
    jest.clearAllMocks();
    ipcHandlers.clear();
    ipcEmitter.removeAllListeners();
    createdTrays.length = 0;
    lastTrayMenuTemplate = [];
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'onechat-ipc-test-'));
  });

  afterEach(() => {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it('initializes TrayManager, updates unread tooltip/icon, and handles menu actions', () => {
    const mainWindow = {
      isDestroyed: () => false,
      isMinimized: () => true,
      restore: jest.fn(),
      show: jest.fn(),
      focus: jest.fn(),
    } as unknown as BrowserWindow;

    const onToggleDnd = jest.fn();
    const onLockApp = jest.fn();
    const onQuit = jest.fn();

    const trayMgr = new TrayManager({
      mainWindow,
      onToggleDnd,
      onLockApp,
      onQuit,
    });

    // Updating unread count & language before init is safe
    trayMgr.updateUnreadCount(2);
    trayMgr.setLanguage(undefined);

    trayMgr.init();
    trayMgr.init(); // idempotent
    expect(createdTrays).toHaveLength(1);
    const [tray] = createdTrays;

    trayMgr.updateUnreadCount(5);
    expect(tray.setToolTip).toHaveBeenLastCalledWith('OneChatApp (5 unread)');
    expect(tray.setImage).toHaveBeenCalled();

    trayMgr.updateUnreadCount(0);
    expect(tray.setToolTip).toHaveBeenLastCalledWith('OneChatApp');

    tray.emit('click');
    expect(mainWindow.restore).toHaveBeenCalled();
    expect(mainWindow.show).toHaveBeenCalled();
    expect(mainWindow.focus).toHaveBeenCalled();

    lastTrayMenuTemplate.find((m) => m.label === 'Do not disturb')?.click?.();
    lastTrayMenuTemplate.find((m) => m.label === 'Lock OneChatApp')?.click?.();
    lastTrayMenuTemplate.find((m) => m.label === 'Quit OneChatApp')?.click?.();
    expect(onToggleDnd).toHaveBeenCalled();
    expect(onLockApp).toHaveBeenCalled();
    expect(onQuit).toHaveBeenCalled();

    trayMgr.setLanguage('vi');
    trayMgr.updateUnreadCount(5);
    expect(tray.setToolTip).toHaveBeenLastCalledWith('OneChatApp (5 tin chưa đọc)');
    expect(lastTrayMenuTemplate.some((m) => m.label === 'Không làm phiền')).toBe(true);

    TrayManager.applyLaunchOnStartup(true);
    expect(mockSetLoginItemSettings).toHaveBeenCalledWith({ openAtLogin: true });

    trayMgr.destroy();
    expect(tray.destroy).toHaveBeenCalled();
  });

  it('maps keyboard shortcuts accurately and detaches before-input-event cleanly', () => {
    const base = {
      type: 'keyDown',
      control: true,
      meta: false,
      shift: false,
      alt: false,
    };

    expect(mapInputToShortcutCommand({ ...base, key: 'k' })).toBe('quick-switcher');
    expect(mapInputToShortcutCommand({ ...base, key: 'f' })).toBe('find-in-page');
    expect(mapInputToShortcutCommand({ ...base, key: '\\' })).toBe('toggle-split-view');
    expect(mapInputToShortcutCommand({ ...base, key: ',' })).toBe('open-settings');
    expect(mapInputToShortcutCommand({ ...base, key: 'r' })).toBe('reload-service');
    expect(mapInputToShortcutCommand({ ...base, key: 'Tab' })).toBe('next-service');
    expect(mapInputToShortcutCommand({ ...base, shift: true, key: 'Tab' })).toBe('prev-service');
    expect(mapInputToShortcutCommand({ ...base, shift: true, key: 'M' })).toBe('toggle-dnd');
    expect(mapInputToShortcutCommand({ ...base, shift: true, key: 'L' })).toBe('lock-app');
    expect(mapInputToShortcutCommand({ ...base, shift: true, key: 'S' })).toBe('toggle-shelf');
    expect(mapInputToShortcutCommand({ ...base, shift: true, key: 'N' })).toBe(
      'toggle-notifications',
    );
    expect(mapInputToShortcutCommand({ ...base, shift: true, key: 'P' })).toBe('toggle-snippets');
    expect(mapInputToShortcutCommand({ ...base, shift: true, key: 'F' })).toBe('search-messages');
    expect(mapInputToShortcutCommand({ ...base, key: 'f' })).toBe('find-in-page');
    expect(mapInputToShortcutCommand({ ...base, shift: true, key: 'B' })).toBe(
      'toggle-privacy-blur',
    );
    expect(mapInputToShortcutCommand({ ...base, key: '=' })).toBe('zoom-in');
    expect(mapInputToShortcutCommand({ ...base, key: '+' })).toBe('zoom-in');
    expect(mapInputToShortcutCommand({ ...base, shift: true, key: '=' })).toBe('zoom-in');
    expect(mapInputToShortcutCommand({ ...base, shift: true, key: '+' })).toBe('zoom-in');
    expect(mapInputToShortcutCommand({ ...base, key: '-' })).toBe('zoom-out');
    expect(mapInputToShortcutCommand({ ...base, shift: true, key: '-' })).toBeNull();
    expect(mapInputToShortcutCommand({ ...base, key: '0' })).toBe('zoom-reset');
    expect(mapInputToShortcutCommand({ ...base, shift: true, key: '0' })).toBeNull();
    expect(mapInputToShortcutCommand({ ...base, key: '1' })).toBe('switch-service-1');
    expect(mapInputToShortcutCommand({ ...base, key: '5' })).toBe('switch-service-5');
    expect(mapInputToShortcutCommand({ ...base, key: '9' })).toBe('switch-service-9');
    expect(mapInputToShortcutCommand({ ...base, shift: true, key: '1' })).toBeNull();
    expect(mapInputToShortcutCommand({ ...base, control: false, key: 'F1' })).toBe('open-help');
    expect(mapInputToShortcutCommand({ ...base, key: '/' })).toBe('open-help');
    expect(mapInputToShortcutCommand({ ...base, shift: true, key: '?' })).toBe('open-help');
    expect(mapInputToShortcutCommand({ ...base, shift: true, key: 'Z' })).toBeNull();
    expect(mapInputToShortcutCommand({ ...base, key: 'z' })).toBeNull();
    expect(mapInputToShortcutCommand({ ...base, type: 'keyUp', key: 'k' })).toBeNull();
    expect(mapInputToShortcutCommand({ ...base, control: false, key: 'k' })).toBeNull();

    const emitter = new EventEmitter();
    const wc = Object.assign(emitter, { isDestroyed: () => false }) as unknown as WebContents;
    const onCommand = jest.fn();
    const detach = attachShortcutListener(wc, onCommand);

    const preventDefault = jest.fn();
    emitter.emit('before-input-event', { preventDefault }, { ...base, key: 'z' });
    expect(preventDefault).not.toHaveBeenCalled();

    emitter.emit('before-input-event', { preventDefault }, { ...base, key: 'k' });
    expect(preventDefault).toHaveBeenCalled();
    expect(onCommand).toHaveBeenCalledWith('quick-switcher');

    detach();
    expect(emitter.listenerCount('before-input-event')).toBe(0);
  });

  it('registers Zod-validated IPC handlers across all domains including error/cancel branches', async () => {
    const configStore = new ConfigStore(tmpDir);
    const clipboardBridge = new ClipboardBridge(tmpDir);
    const notificationManager = new NotificationManager();

    const mockTargetWc = {
      id: 42,
      focus: jest.fn(),
      paste: jest.fn(),
      startDrag: jest.fn(),
      isDestroyed: () => false,
    } as unknown as WebContents;

    const mockViewManager = {
      setBounds: jest.fn(),
      setOverlayActive: jest.fn(),
      activate: jest.fn(),
      reload: jest.fn(),
      resetSession: jest.fn(() => Promise.resolve(true)),
      hibernate: jest.fn(),
      wake: jest.fn(),
      setZoom: jest.fn(),
      setAudioMuted: jest.fn(),
      setCustomCss: jest.fn(() => Promise.resolve(true)),
      findInPage: jest.fn(() => Promise.resolve({ activeMatchOrdinal: 1, matches: 2 })),
      stopFindInPage: jest.fn(),
      insertText: jest.fn(() => Promise.resolve(true)),
      syncWithConfig: jest.fn(),
      captureServiceLoginQr: jest.fn((serviceId: string) =>
        Promise.resolve({
          ok: true,
          serviceId,
          recipeId: 'zalo' as const,
          serviceName: 'Zalo',
          qrImageDataUrl: 'data:image/png;base64,AA==',
          capturedAt: new Date().toISOString(),
        }),
      ),
      getWebContents: jest.fn((id: string) => (id === 'svc-zalo-work' ? mockTargetWc : null)),
      insertShelfItem: jest.fn(
        async (serviceId: string, itemId: string) =>
          serviceId === 'svc-zalo-work' &&
          clipboardBridge.list().some((item) => item.id === itemId),
      ),
      isSenderForService: jest.fn(
        (senderId: number, serviceId: string) => senderId === 42 && serviceId === 'svc-zalo-work',
      ),
    } as unknown as ViewManager;

    let locked = false;
    const sampleFile = path.join(tmpDir, 'doc.pdf');
    fs.writeFileSync(sampleFile, 'PDF-DATA');

    const downloads = [
      {
        id: 'dl-1',
        serviceId: 'svc-zalo-work',
        fileName: 'doc.pdf',
        filePath: sampleFile,
        receivedBytes: 8,
        totalBytes: 8,
        state: 'completed' as const,
        updatedAt: new Date().toISOString(),
      },
    ];
    const onUnreadCountChanged = jest.fn();

    const cleanup = registerIpcHandlers({
      mainWindow: {} as BrowserWindow,
      configStore,
      viewManager: mockViewManager,
      clipboardBridge,
      notificationManager,
      lockController: {
        isLocked: () => locked,
        setLocked: (next) => {
          locked = next;
        },
      },
      getDownloads: () => downloads,
      onUnreadCountChanged,
    });

    const invoke = (ch: string, ...args: unknown[]) => ipcHandlers.get(ch)?.({} as never, ...args);

    // Config get/save/export/import (including cancel & error branches)
    const cfg = await invoke(IPC_CHANNELS.CONFIG_GET);
    expect(cfg).toBeDefined();

    const nextCfg = createDefaultConfig();
    nextCfg.settings.theme = 'dark';
    await invoke(IPC_CHANNELS.CONFIG_SAVE, nextCfg);
    expect(mockViewManager.syncWithConfig).toHaveBeenCalled();

    const backupPath = path.join(tmpDir, 'exported.json');
    mockShowSaveDialog.mockResolvedValueOnce({ canceled: true });
    expect(await invoke(IPC_CHANNELS.CONFIG_EXPORT_BACKUP)).toEqual({
      ok: false,
      cancelled: true,
    });

    mockShowSaveDialog.mockRejectedValueOnce(new Error('disk full'));
    expect(await invoke(IPC_CHANNELS.CONFIG_EXPORT_BACKUP)).toEqual({
      ok: false,
      error: 'disk full',
    });

    mockShowSaveDialog.mockResolvedValueOnce({ canceled: false, filePath: backupPath });
    expect(await invoke(IPC_CHANNELS.CONFIG_EXPORT_BACKUP)).toEqual({
      ok: true,
      filePath: backupPath,
    });

    mockShowOpenDialog.mockResolvedValueOnce({ canceled: true, filePaths: [] });
    expect(await invoke(IPC_CHANNELS.CONFIG_IMPORT_BACKUP)).toEqual({
      ok: false,
      cancelled: true,
    });

    const badBackupPath = path.join(tmpDir, 'bad.json');
    fs.writeFileSync(badBackupPath, '{invalid', 'utf8');
    mockShowOpenDialog.mockResolvedValueOnce({ canceled: false, filePaths: [badBackupPath] });
    const badImport = (await invoke(IPC_CHANNELS.CONFIG_IMPORT_BACKUP)) as { ok: boolean };
    expect(badImport.ok).toBe(false);

    mockShowOpenDialog.mockResolvedValueOnce({ canceled: false, filePaths: [backupPath] });
    const importRes = (await invoke(IPC_CHANNELS.CONFIG_IMPORT_BACKUP)) as { ok: boolean };
    expect(importRes.ok).toBe(true);

    // Views
    await invoke(
      IPC_CHANNELS.VIEWS_SET_BOUNDS,
      {
        x: 68,
        y: 70,
        width: 800,
        height: 600,
      },
      null,
    );
    expect(mockViewManager.setBounds).toHaveBeenCalled();
    await invoke(IPC_CHANNELS.VIEWS_SET_OVERLAY_ACTIVE, true);
    await invoke(IPC_CHANNELS.VIEWS_ACTIVATE, 'svc-zalo-work', null);
    await invoke(IPC_CHANNELS.VIEWS_RELOAD, 'svc-zalo-work', true);
    await invoke(IPC_CHANNELS.VIEWS_RESET_SESSION, 'svc-zalo-work');
    await invoke(IPC_CHANNELS.VIEWS_HIBERNATE, 'svc-zalo-work');
    await invoke(IPC_CHANNELS.VIEWS_WAKE, 'svc-zalo-work');
    await invoke(IPC_CHANNELS.VIEWS_SET_ZOOM, 'svc-zalo-work', 1.1);
    await invoke(IPC_CHANNELS.VIEWS_SET_AUDIO_MUTED, 'svc-zalo-work', true);
    await invoke(IPC_CHANNELS.VIEWS_SET_CUSTOM_CSS, 'svc-zalo-work', 'body{}');
    expect(await invoke(IPC_CHANNELS.VIEWS_FIND_IN_PAGE, 'svc-zalo-work', 'hi')).toEqual({
      activeMatchOrdinal: 1,
      matches: 2,
    });
    await invoke(IPC_CHANNELS.VIEWS_STOP_FIND_IN_PAGE, 'svc-zalo-work');
    expect(await invoke(IPC_CHANNELS.VIEWS_INSERT_TEXT, 'svc-zalo-work', 'snippet')).toBe(true);

    // Shelf (both file picker and direct paths, plus error branches & startDrag)
    mockShowOpenDialog.mockResolvedValueOnce({ canceled: false, filePaths: [sampleFile] });
    const pickedItems = (await invoke(IPC_CHANNELS.SHELF_ADD_LOCAL_FILES, undefined)) as Array<{
      id: string;
    }>;
    expect(pickedItems).toHaveLength(1);
    const [shelfItem] = pickedItems;

    expect(await invoke(IPC_CHANNELS.SHELF_LIST)).toHaveLength(1);
    expect(await invoke(IPC_CHANNELS.SHELF_COPY_TO_CLIPBOARD, shelfItem.id)).toEqual({ ok: true });
    expect(
      ((await invoke(IPC_CHANNELS.SHELF_COPY_TO_CLIPBOARD, 'missing-item')) as { ok: boolean }).ok,
    ).toBe(false);

    expect(
      await invoke(IPC_CHANNELS.SHELF_PASTE_TO_SERVICE, shelfItem.id, 'svc-zalo-work'),
    ).toEqual({ ok: true });
    expect(
      (
        (await invoke(IPC_CHANNELS.SHELF_PASTE_TO_SERVICE, shelfItem.id, 'sleeping-svc')) as {
          ok: boolean;
        }
      ).ok,
    ).toBe(false);
    expect(
      (
        (await invoke(IPC_CHANNELS.SHELF_PASTE_TO_SERVICE, 'missing-item', 'svc-zalo-work')) as {
          ok: boolean;
        }
      ).ok,
    ).toBe(false);

    ipcEmitter.emit(IPC_CHANNELS.SHELF_START_DRAG, { sender: mockTargetWc }, '');
    ipcEmitter.emit(IPC_CHANNELS.SHELF_START_DRAG, { sender: mockTargetWc }, shelfItem.id);
    expect(mockTargetWc.startDrag).toHaveBeenCalled();

    expect(await invoke(IPC_CHANNELS.SHELF_REMOVE_ITEM, shelfItem.id)).toEqual([]);
    await invoke(IPC_CHANNELS.SHELF_CLEAR);

    // Downloads
    expect(await invoke(IPC_CHANNELS.DOWNLOADS_LIST)).toHaveLength(1);
    await invoke(IPC_CHANNELS.DOWNLOADS_SHOW_IN_FOLDER, 'dl-1');
    expect(mockShowItemInFolder).toHaveBeenCalledWith(sampleFile);
    await invoke(IPC_CHANNELS.DOWNLOADS_OPEN_FILE, 'dl-1');
    expect(mockOpenPath).toHaveBeenCalledWith(sampleFile);

    // Security / App Lock (including invalid PIN error branches)
    expect(await invoke(IPC_CHANNELS.SECURITY_IS_LOCK_REQUIRED)).toBe(false);
    expect(((await invoke(IPC_CHANNELS.SECURITY_SET_PIN, '12')) as { ok: boolean }).ok).toBe(false);
    expect(await invoke(IPC_CHANNELS.SECURITY_SET_PIN, '5678')).toEqual({ ok: true });
    await invoke(IPC_CHANNELS.SECURITY_LOCK_NOW);
    expect(await invoke(IPC_CHANNELS.SECURITY_IS_LOCK_REQUIRED)).toBe(true);
    expect(((await invoke(IPC_CHANNELS.SECURITY_UNLOCK, '')) as { ok: boolean }).ok).toBe(false);
    expect(await invoke(IPC_CHANNELS.SECURITY_UNLOCK, '0000')).toEqual({
      ok: false,
      error: 'Incorrect PIN.',
    });
    expect(await invoke(IPC_CHANNELS.SECURITY_UNLOCK, '5678')).toEqual({ ok: true });
    expect(await invoke(IPC_CHANNELS.SECURITY_IS_LOCK_REQUIRED)).toBe(false);
    expect(((await invoke(IPC_CHANNELS.SECURITY_DISABLE_PIN, '')) as { ok: boolean }).ok).toBe(
      false,
    );
    expect(((await invoke(IPC_CHANNELS.SECURITY_DISABLE_PIN, '0000')) as { ok: boolean }).ok).toBe(
      false,
    );
    expect(await invoke(IPC_CHANNELS.SECURITY_DISABLE_PIN, '5678')).toEqual({ ok: true });

    // Service telemetry: invalid payloads, spoofed senders, and authorized senders
    ipcEmitter.emit(IPC_CHANNELS.SERVICE_BADGE, { sender: { id: 42 } }, { bad: true });
    ipcEmitter.emit(
      IPC_CHANNELS.SERVICE_BADGE,
      { sender: { id: 999 } },
      { serviceId: 'svc-zalo-work', direct: 9, indirect: 0 },
    );
    expect(onUnreadCountChanged).not.toHaveBeenCalled();

    ipcEmitter.emit(
      IPC_CHANNELS.SERVICE_BADGE,
      { sender: { id: 42 } },
      { serviceId: 'svc-zalo-work', direct: 3, indirect: 1 },
    );
    expect(onUnreadCountChanged).toHaveBeenCalledWith(3);

    ipcEmitter.emit(IPC_CHANNELS.SERVICE_NOTIFICATION, { sender: { id: 42 } }, { bad: true });
    ipcEmitter.emit(
      IPC_CHANNELS.SERVICE_NOTIFICATION,
      { sender: { id: 999 } },
      { serviceId: 'svc-zalo-work', title: 'Spoof', body: 'Blocked' },
    );
    expect(await invoke(IPC_CHANNELS.NOTIFICATIONS_LIST)).toHaveLength(0);

    ipcEmitter.emit(
      IPC_CHANNELS.SERVICE_NOTIFICATION,
      { sender: { id: 42 } },
      { serviceId: 'svc-zalo-work', title: 'Team', body: 'Hello' },
    );
    expect(await invoke(IPC_CHANNELS.NOTIFICATIONS_LIST)).toHaveLength(1);
    await invoke(IPC_CHANNELS.NOTIFICATIONS_MARK_ALL_READ);
    await invoke(IPC_CHANNELS.NOTIFICATIONS_CLEAR);
    expect(await invoke(IPC_CHANNELS.NOTIFICATIONS_LIST)).toHaveLength(0);

    // LAN Sync default fallback when lanSyncServer is omitted
    expect(await invoke(IPC_CHANNELS.LAN_STATUS)).toEqual({
      running: false,
      port: null,
      hosts: [],
      pairingPayload: null,
      qrSvg: null,
      pairedClientsCount: 0,
      expiresAt: null,
    });
    expect((await invoke(IPC_CHANNELS.LAN_START)) as { running: boolean }).toMatchObject({
      running: false,
    });
    expect((await invoke(IPC_CHANNELS.LAN_STOP)) as { running: boolean }).toMatchObject({
      running: false,
    });

    cleanup();
    expect(ipcHandlers.size).toBe(0);

    // Verify LAN Sync gating & delegation when lanSyncServer is provided
    let lanRunning = false;
    const stoppedStatus = () => ({
      running: false,
      port: null,
      hosts: [] as string[],
      pairingPayload: null,
      qrSvg: null,
      pairedClientsCount: 0,
      expiresAt: null,
    });
    const runningStatus = () => ({
      running: true,
      port: 49152,
      hosts: ['127.0.0.1'],
      pairingPayload: null,
      qrSvg: '<svg/>',
      pairedClientsCount: 1,
      expiresAt: '2026-12-31T00:00:00.000Z',
    });

    const mockLanServer = {
      start: jest.fn(() => {
        lanRunning = true;
        return Promise.resolve(runningStatus());
      }),
      stop: jest.fn(() => {
        lanRunning = false;
        return Promise.resolve(stoppedStatus());
      }),
      getStatus: jest.fn(() => (lanRunning ? runningStatus() : stoppedStatus())),
    };

    const mockMetricsMonitor = {
      getSnapshot: jest.fn(() => ({
        'svc-zalo-work': {
          serviceId: 'svc-zalo-work',
          pid: 1234,
          memoryMb: 180,
          lastKnownMemoryMb: 180,
          cpuPercent: 2.1,
          sharedProcessCount: 1,
        },
      })),
    };
    const mockPermissionStore = {
      list: jest.fn(() => [
        {
          origin: 'https://chat.zalo.me',
          permission: 'media' as const,
          decision: 'allow' as const,
          updatedAt: '2026-06-01T10:00:00.000Z',
        },
      ]),
      revoke: jest.fn(() => []),
      clear: jest.fn(),
    };
    const mockUpdateManager = {
      getStatus: jest.fn(() => ({
        state: 'idle' as const,
        currentVersion: '1.1.2',
        availableVersion: null,
        progressPercent: null,
        message: null,
        checkedAt: null,
      })),
      checkForUpdates: jest.fn(() =>
        Promise.resolve({
          state: 'available' as const,
          currentVersion: '1.1.2',
          availableVersion: '1.2.0',
          progressPercent: null,
          message: 'Version 1.2.0 is available.',
          checkedAt: '2026-06-01T10:00:00.000Z',
        }),
      ),
      downloadUpdate: jest.fn(() =>
        Promise.resolve({
          state: 'downloaded' as const,
          currentVersion: '1.1.2',
          availableVersion: '1.2.0',
          progressPercent: 100,
          message: 'Ready',
          checkedAt: '2026-06-01T10:00:00.000Z',
        }),
      ),
      quitAndInstall: jest.fn(),
    };

    const mockProxyManager = {
      testConnection: jest.fn(() => Promise.resolve({ ok: true, latencyMs: 42, statusCode: 200 })),
    };

    const cleanupWithLan = registerIpcHandlers({
      mainWindow: {} as BrowserWindow,
      configStore,
      viewManager: mockViewManager,
      clipboardBridge,
      notificationManager,
      lockController: {
        isLocked: () => locked,
        setLocked: () => {},
      },
      getDownloads: () => downloads,
      lanSyncServer: mockLanServer,
      metricsMonitor: mockMetricsMonitor,
      permissionStore: mockPermissionStore,
      updateManager: mockUpdateManager,
      proxyManager: mockProxyManager,
    });

    // Blocked when lanSyncEnabled is false (default)
    const blockedFalse = (await invoke(IPC_CHANNELS.LAN_START)) as { running: boolean };
    expect(blockedFalse.running).toBe(false);
    expect(mockLanServer.start).not.toHaveBeenCalled();

    // Blocked when lanSyncEnabled is undefined (legacy config)
    const legacyCfg = createDefaultConfig();
    delete legacyCfg.settings.lanSyncEnabled;
    await invoke(IPC_CHANNELS.CONFIG_SAVE, legacyCfg);
    const blockedUndefined = (await invoke(IPC_CHANNELS.LAN_START)) as { running: boolean };
    expect(blockedUndefined.running).toBe(false);
    expect(mockLanServer.start).not.toHaveBeenCalled();

    // Enabled via settings allows LAN_START and reports running status
    const enabledCfg = createDefaultConfig();
    enabledCfg.settings.lanSyncEnabled = true;
    await invoke(IPC_CHANNELS.CONFIG_SAVE, enabledCfg);

    await invoke(IPC_CHANNELS.LAN_START);
    expect(mockLanServer.start).toHaveBeenCalledTimes(1);
    expect(await invoke(IPC_CHANNELS.LAN_STATUS)).toMatchObject({
      running: true,
      pairedClientsCount: 1,
    });

    // Turning lanSyncEnabled off via CONFIG_SAVE immediately stops the running server
    const disabledCfg = createDefaultConfig();
    disabledCfg.settings.lanSyncEnabled = false;
    await invoke(IPC_CHANNELS.CONFIG_SAVE, disabledCfg);
    expect(mockLanServer.stop).toHaveBeenCalledTimes(1);
    expect(await invoke(IPC_CHANNELS.LAN_STATUS)).toMatchObject({ running: false });

    // Re-enable, start, then import backup with lanSyncEnabled: false to verify stop on import
    await invoke(IPC_CHANNELS.CONFIG_SAVE, enabledCfg);
    await invoke(IPC_CHANNELS.LAN_START);
    expect(mockLanServer.start).toHaveBeenCalledTimes(2);
    mockShowOpenDialog.mockResolvedValueOnce({ canceled: false, filePaths: [backupPath] });
    const importedOff = (await invoke(IPC_CHANNELS.CONFIG_IMPORT_BACKUP)) as { ok: boolean };
    expect(importedOff.ok).toBe(true);
    expect(mockLanServer.stop).toHaveBeenCalledTimes(2);

    // Explicit LAN_STOP delegates to server
    await invoke(IPC_CHANNELS.LAN_STOP);
    expect(mockLanServer.stop).toHaveBeenCalledTimes(3);

    const qrSnapshot = await invoke(IPC_CHANNELS.LAN_CAPTURE_LOGIN_QR, 'svc-zalo-work');
    expect(mockViewManager.captureServiceLoginQr).toHaveBeenCalledWith('svc-zalo-work');
    expect(qrSnapshot).toMatchObject({ ok: true, serviceId: 'svc-zalo-work', recipeId: 'zalo' });

    // Metrics, Permissions, and Auto-Updater IPC handlers
    expect(await invoke(IPC_CHANNELS.METRICS_GET)).toMatchObject({
      'svc-zalo-work': { memoryMb: 180 },
    });
    expect(await invoke(IPC_CHANNELS.PERMISSIONS_LIST)).toHaveLength(1);
    expect(await invoke(IPC_CHANNELS.PERMISSIONS_REVOKE, 'https://chat.zalo.me', 'media')).toEqual(
      [],
    );
    expect(mockPermissionStore.revoke).toHaveBeenCalledWith('https://chat.zalo.me', 'media');
    await invoke(IPC_CHANNELS.PERMISSIONS_CLEAR);
    expect(mockPermissionStore.clear).toHaveBeenCalledTimes(1);

    expect(await invoke(IPC_CHANNELS.UPDATER_STATUS)).toMatchObject({ state: 'idle' });
    expect(await invoke(IPC_CHANNELS.UPDATER_CHECK)).toMatchObject({
      state: 'available',
      availableVersion: '1.2.0',
    });
    expect(await invoke(IPC_CHANNELS.UPDATER_DOWNLOAD)).toMatchObject({ state: 'downloaded' });
    await invoke(IPC_CHANNELS.UPDATER_INSTALL);
    expect(mockUpdateManager.quitAndInstall).toHaveBeenCalledTimes(1);

    // 3-pane views bounds & activate forwarding
    const rectA = { x: 0, y: 0, width: 300, height: 600 };
    const rectB = { x: 304, y: 0, width: 300, height: 600 };
    const rectC = { x: 608, y: 0, width: 300, height: 600 };
    await invoke(IPC_CHANNELS.VIEWS_SET_BOUNDS, rectA, rectB, rectC);
    expect(mockViewManager.setBounds).toHaveBeenCalledWith(rectA, rectB, rectC);
    await invoke(
      IPC_CHANNELS.VIEWS_ACTIVATE,
      'svc-zalo-work',
      'svc-telegram-work',
      'svc-teams-work',
    );
    expect(mockViewManager.activate).toHaveBeenCalledWith(
      'svc-zalo-work',
      'svc-telegram-work',
      'svc-teams-work',
    );

    // Proxy test IPC handler
    const sampleProxy = {
      mode: 'custom' as const,
      protocol: 'socks5' as const,
      host: '127.0.0.1',
      port: 1080,
    };
    const proxyRes = await invoke(IPC_CHANNELS.PROXY_TEST, sampleProxy, 'https://example.com');
    expect(proxyRes).toEqual({ ok: true, latencyMs: 42, statusCode: 200 });
    expect(mockProxyManager.testConnection).toHaveBeenCalledWith(
      sampleProxy,
      'https://example.com',
    );

    cleanupWithLan();
    expect(ipcHandlers.size).toBe(0);
  });

  it('routes Phase 3A search, broadcast, global-capture sync, and native connector IPC channels', async () => {
    const configStore = new ConfigStore(tmpDir);
    const clipboardBridge = new ClipboardBridge(tmpDir);
    const notificationManager = new NotificationManager();
    const mockMainWindow = { isDestroyed: () => false } as unknown as BrowserWindow;
    const mockTargetWc = {
      isDestroyed: () => false,
      focus: jest.fn(),
      paste: jest.fn(),
    } as unknown as WebContents;
    const mockViewManager = {
      syncWithConfig: jest.fn(),
      getWebContents: jest.fn((id: string) => (id === 'svc-zalo-work' ? mockTargetWc : null)),
      insertShelfItem: jest.fn(
        async (serviceId: string, itemId: string) =>
          serviceId === 'svc-zalo-work' &&
          clipboardBridge.list().some((item) => item.id === itemId),
      ),
      captureActivePreviews: jest.fn(() =>
        Promise.resolve({ 'svc-zalo-work': 'data:image/png;base64,AA==' }),
      ),
    } as unknown as ViewManager;

    const invoke = async (channel: string, ...args: unknown[]) => {
      const handler = ipcHandlers.get(channel);
      if (!handler) {
        throw new Error(`Missing handler for ${channel}`);
      }
      return handler({} as never, ...args);
    };

    // Uninitialized optional deps return safe fallbacks
    const cleanupFallback = registerIpcHandlers({
      mainWindow: mockMainWindow,
      configStore,
      viewManager: mockViewManager,
      clipboardBridge,
      notificationManager,
      lockController: { isLocked: () => false, setLocked: jest.fn() },
      getDownloads: () => [],
    });

    expect(await invoke(IPC_CHANNELS.SEARCH_QUERY, 'bao cao')).toEqual([]);
    expect(await invoke(IPC_CHANNELS.SHELF_CAPTURE_CLIPBOARD)).toBeNull();
    expect(await invoke(IPC_CHANNELS.CONNECTORS_STATUS)).toEqual([]);
    expect(
      await invoke(IPC_CHANNELS.CONNECTORS_CONNECT_TELEGRAM, { botToken: '1:a' }),
    ).toMatchObject({ connectorId: 'telegram', state: 'error' });
    expect(await invoke(IPC_CHANNELS.CONNECTORS_DISCONNECT, 'telegram')).toMatchObject({
      connectorId: 'telegram',
      state: 'disconnected',
    });
    expect(await invoke(IPC_CHANNELS.CONNECTORS_THREADS, 'telegram')).toEqual([]);
    expect(await invoke(IPC_CHANNELS.CONNECTORS_MESSAGES, 'telegram', '100', 20)).toEqual([]);
    expect(await invoke(IPC_CHANNELS.CONNECTORS_SEND_MESSAGE, 'telegram', '100', 'hi')).toEqual({
      ok: false,
      error: 'Connector registry is not initialized.',
    });
    expect(
      await invoke(IPC_CHANNELS.CONNECTORS_CONNECT, 'slack', { token: 'xoxb-123' }),
    ).toMatchObject({ connectorId: 'slack', state: 'error' });
    expect(
      await invoke(IPC_CHANNELS.CONNECTORS_AUTH_STEP, 'telegram', { code: '12345' }),
    ).toMatchObject({ connectorId: 'telegram', state: 'error' });
    expect(
      await invoke(IPC_CHANNELS.DISPLAY_MEDIA_RESPOND, {
        requestId: 'dm-1',
        sourceId: null,
        shareAudio: false,
      }),
    ).toBe(false);
    cleanupFallback();

    // Wired Phase 3A deps
    const mockSearchStore = {
      search: jest.fn(() => [
        {
          entityType: 'snippet' as const,
          entityId: 'snip-1',
          serviceId: null,
          title: 'Báo cáo',
          preview: 'Nội dung',
          sourceLabel: 'Snippet',
          timestamp: '2026-12-11T00:00:00.000Z',
          score: 1,
        },
      ]),
      syncSnippets: jest.fn(),
      clearNotifications: jest.fn(),
    };
    const mockGlobalCapture = { syncWithSettings: jest.fn(() => true) };
    const mockConnectorRegistry = {
      getStatuses: jest.fn(() => [
        {
          connectorId: 'telegram' as const,
          state: 'connected' as const,
          accountLabel: 'Bot',
          username: '@bot',
          linkedServiceId: null,
          lastSyncAt: '2026-12-11T00:00:00.000Z',
          error: null,
        },
      ]),
      connectTelegram: jest.fn(async () => ({
        connectorId: 'telegram' as const,
        state: 'connected' as const,
        accountLabel: 'Bot',
        username: '@bot',
        linkedServiceId: null,
        lastSyncAt: '2026-12-11T00:00:00.000Z',
        error: null,
      })),
      disconnect: jest.fn(async () => ({
        connectorId: 'telegram' as const,
        state: 'disconnected' as const,
        accountLabel: null,
        username: null,
        linkedServiceId: null,
        lastSyncAt: null,
        error: null,
      })),
      listThreads: jest.fn(() => []),
      listMessages: jest.fn(() => []),
      sendMessage: jest.fn(async () => ({ ok: true })),
    };

    const mockDisplayMediaManager = {
      resolveRequest: jest.fn(() => true),
    };

    const cleanupWired = registerIpcHandlers({
      mainWindow: mockMainWindow,
      configStore,
      viewManager: mockViewManager,
      clipboardBridge,
      notificationManager,
      lockController: { isLocked: () => false, setLocked: jest.fn() },
      getDownloads: () => [],
      searchStore: mockSearchStore,
      globalCaptureManager: mockGlobalCapture,
      connectorRegistry: mockConnectorRegistry,
      displayMediaManager: mockDisplayMediaManager as never,
    });

    const sampleFile = path.join(tmpDir, 'shot.png');
    fs.writeFileSync(sampleFile, Buffer.from([1, 2, 3]));
    const [shelfItem] = clipboardBridge.addLocalFiles([sampleFile]);

    const broadcastRes = await invoke(IPC_CHANNELS.SHELF_BROADCAST, shelfItem.id, [
      'svc-zalo-work',
      'svc-missing',
    ]);
    expect(broadcastRes).toEqual({
      ok: true,
      deliveredServiceIds: ['svc-zalo-work'],
      failedServiceIds: ['svc-missing'],
      error:
        'Could not confirm some attachments. Open those conversations and use their attachment buttons.',
    });

    expect(await invoke(IPC_CHANNELS.SEARCH_QUERY, 'bao cao', 10)).toHaveLength(1);
    expect(mockSearchStore.search).toHaveBeenCalledWith('bao cao', 10);

    await invoke(IPC_CHANNELS.NOTIFICATIONS_CLEAR);
    expect(mockSearchStore.clearNotifications).toHaveBeenCalledTimes(1);

    const cfg = createDefaultConfig();
    await invoke(IPC_CHANNELS.CONFIG_SAVE, {
      ...cfg,
      settings: { ...cfg.settings, globalCaptureEnabled: true },
    });
    expect(mockSearchStore.syncSnippets).toHaveBeenCalledWith(cfg.snippets);
    expect(mockGlobalCapture.syncWithSettings).toHaveBeenCalled();

    expect(await invoke(IPC_CHANNELS.CONNECTORS_STATUS)).toHaveLength(1);
    expect(
      await invoke(IPC_CHANNELS.CONNECTORS_CONNECT_TELEGRAM, { botToken: '123:abc' }),
    ).toMatchObject({ state: 'connected' });
    expect(await invoke(IPC_CHANNELS.CONNECTORS_THREADS, 'telegram')).toEqual([]);
    expect(await invoke(IPC_CHANNELS.CONNECTORS_MESSAGES, 'telegram', '42', 15)).toEqual([]);
    expect(await invoke(IPC_CHANNELS.CONNECTORS_SEND_MESSAGE, 'telegram', '42', 'Hi')).toEqual({
      ok: true,
    });
    expect(await invoke(IPC_CHANNELS.CONNECTORS_DISCONNECT, 'telegram')).toMatchObject({
      state: 'disconnected',
    });

    // Legacy registry without connect/submitAuthStep falls back for telegram and errors otherwise
    expect(
      await invoke(IPC_CHANNELS.CONNECTORS_CONNECT, 'telegram', { botToken: '123:abc' }),
    ).toMatchObject({ connectorId: 'telegram', state: 'connected' });
    expect(
      await invoke(IPC_CHANNELS.CONNECTORS_CONNECT, 'slack', { token: 'xoxb-123' }),
    ).toMatchObject({ connectorId: 'slack', state: 'error' });
    expect(
      await invoke(IPC_CHANNELS.CONNECTORS_AUTH_STEP, 'telegram', { code: '12345' }),
    ).toMatchObject({ connectorId: 'telegram', state: 'error' });
    expect(await invoke(IPC_CHANNELS.VIEWS_CAPTURE_PREVIEW)).toEqual({
      'svc-zalo-work': 'data:image/png;base64,AA==',
    });
    expect(
      await invoke(IPC_CHANNELS.DISPLAY_MEDIA_RESPOND, {
        requestId: 'dm-1',
        sourceId: 'screen:0:0',
        shareAudio: true,
      }),
    ).toBe(true);
    expect(mockDisplayMediaManager.resolveRequest).toHaveBeenCalledWith({
      requestId: 'dm-1',
      sourceId: 'screen:0:0',
      shareAudio: true,
    });

    cleanupWired();

    // Registry with full Wave 2 connect + submitAuthStep support
    const fullConnectorRegistry = {
      ...mockConnectorRegistry,
      connect: jest.fn(async (connectorId: string) => ({
        connectorId: connectorId as 'slack',
        state: 'connected' as const,
        accountLabel: 'Connected',
        username: null,
        linkedServiceId: null,
        lastSyncAt: '2026-12-11T00:00:00.000Z',
        error: null,
      })),
      submitAuthStep: jest.fn(async (connectorId: string) => ({
        connectorId: connectorId as 'telegram',
        state: 'connected' as const,
        accountLabel: 'Telegram User',
        username: '@user',
        linkedServiceId: null,
        lastSyncAt: '2026-12-11T00:00:00.000Z',
        error: null,
        authStep: 'none' as const,
      })),
    };
    const cleanupFull = registerIpcHandlers({
      mainWindow: mockMainWindow,
      configStore,
      viewManager: mockViewManager,
      clipboardBridge,
      notificationManager,
      lockController: { isLocked: () => false, setLocked: jest.fn() },
      getDownloads: () => [],
      connectorRegistry: fullConnectorRegistry,
    });

    await invoke(IPC_CHANNELS.CONNECTORS_CONNECT, 'slack', { token: 'xoxb-123' });
    await invoke(IPC_CHANNELS.CONNECTORS_CONNECT, 'discord', { botToken: 'bot-tok' });
    await invoke(IPC_CHANNELS.CONNECTORS_CONNECT, 'microsoft-graph', { clientId: 'ms-client' });
    await invoke(IPC_CHANNELS.CONNECTORS_CONNECT, 'google', { clientId: 'goog-client' });
    await invoke(IPC_CHANNELS.CONNECTORS_CONNECT, 'telegram', {
      mode: 'mtproto',
      phoneNumber: '+84901234567',
    });
    expect(fullConnectorRegistry.connect).toHaveBeenCalledTimes(5);
    await expect(invoke(IPC_CHANNELS.CONNECTORS_CONNECT, 'slack', {})).rejects.toThrow();

    const authRes = await invoke(IPC_CHANNELS.CONNECTORS_AUTH_STEP, 'telegram', {
      code: '99999',
    });
    expect(authRes).toMatchObject({
      connectorId: 'telegram',
      state: 'connected',
      authStep: 'none',
    });
    expect(fullConnectorRegistry.submitAuthStep).toHaveBeenCalledWith('telegram', {
      code: '99999',
    });

    cleanupFull();
  });
});
