import path from 'path';
import { BrowserWindow, Menu, app, powerMonitor, session, shell } from 'electron';
import { DownloadRecord, IPC_CHANNELS, ShortcutCommand, isSafeHttpUrl } from '@onechat/shared';
import { buildApplicationMenu } from './app-menu';
import { ClipboardBridge } from './clipboard-bridge';
import { ConfigStore } from './config-store';
import { HibernationManager } from './hibernation';
import { registerIpcHandlers } from './ipc/register';
import { LanSyncServer } from './lan-sync';
import { NotificationManager } from './notifications';
import { attachShortcutListener } from './shortcuts';
import { TrayManager } from './tray';
import { ViewManager } from './view-manager';

/** Maximum number of download entries kept in memory for the status bar. */
const MAX_DOWNLOAD_RECORDS = 50;

/** Interval (30 seconds) for checking OS idle time against `autoLockMinutes`. */
const AUTO_LOCK_CHECK_INTERVAL_MS = 30_000;

let mainWindow: BrowserWindow | null = null;
let activeLanSyncServer: LanSyncServer | null = null;
let isQuitting = false;

/**
 * Safely sends a main-to-renderer IPC event if the main BrowserWindow is alive.
 *
 * @param channel - Whitelisted event channel name.
 * @param payload - Event payload.
 */
function sendToRenderer(channel: string, payload: unknown): void {
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send(channel, payload);
  }
}

/**
 * Creates the main OneChatApp shell BrowserWindow and boots all core main-process
 * managers (ConfigStore, ClipboardBridge, NotificationManager, ViewManager,
 * HibernationManager, TrayManager, Shortcuts, and IPC handlers).
 */
function createMainWindow(): void {
  const userDataDir = app.getPath('userData');
  const downloadsDir = app.getPath('downloads');
  const shellPreloadPath = path.join(__dirname, '../preload/shell.js');
  const servicePreloadPath = path.join(__dirname, '../preload/service.js');

  const configStore = new ConfigStore(userDataDir);
  const initialConfig = configStore.get();
  TrayManager.applyLaunchOnStartup(initialConfig.settings.launchOnStartup);

  mainWindow = new BrowserWindow({
    width: 1360,
    height: 860,
    minWidth: 960,
    minHeight: 620,
    title: 'OneChatApp',
    backgroundColor: '#0F172A',
    show: false,
    webPreferences: {
      preload: shellPreloadPath,
      sandbox: true,
      contextIsolation: true,
      nodeIntegration: false,
      spellcheck: initialConfig.settings.spellcheckEnabled,
    },
  });

  mainWindow.once('ready-to-show', () => {
    mainWindow?.show();
  });

  // Prevent arbitrary navigation or popup creation inside the shell renderer itself.
  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (isSafeHttpUrl(url)) {
      shell.openExternal(url).catch(() => {});
    }
    return { action: 'deny' };
  });

  const downloadsMap = new Map<string, DownloadRecord>();
  const getDownloadsList = (): DownloadRecord[] =>
    Array.from(downloadsMap.values()).sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));

  const clipboardBridge = new ClipboardBridge(userDataDir, (items) => {
    sendToRenderer(IPC_CHANNELS.EVENT_SHELF_UPDATED, items);
  });

  const lanSyncServer = new LanSyncServer({
    userDataDir,
    configStore,
    clipboardBridge,
    onStatusChanged: (status) => {
      sendToRenderer(IPC_CHANNELS.EVENT_LAN_STATUS_CHANGED, status);
    },
  });
  activeLanSyncServer = lanSyncServer;

  let trayManager: TrayManager | null = null;
  let viewManager: ViewManager | null = null;
  let isLocked = configStore.isLockEnabled();

  const setLocked = (locked: boolean): void => {
    isLocked = locked;
    viewManager?.setForceHidden(locked);
  };

  const emitShortcutCommand = (command: ShortcutCommand): void => {
    sendToRenderer(IPC_CHANNELS.EVENT_SHORTCUT_COMMAND, command);
  };

  const notificationManager = new NotificationManager({
    onBadgesUpdated: (badges) => {
      sendToRenderer(IPC_CHANNELS.EVENT_BADGES_UPDATED, badges);
      trayManager?.updateUnreadCount(notificationManager.getTotalDirectUnread(configStore.get()));
    },
    onNotificationNew: (record) => {
      sendToRenderer(IPC_CHANNELS.EVENT_NOTIFICATION_NEW, record);
    },
    onFocusService: (workspaceId, serviceId) => {
      if (mainWindow && !mainWindow.isDestroyed()) {
        if (mainWindow.isMinimized()) {
          mainWindow.restore();
        }
        mainWindow.show();
        mainWindow.focus();
      }
      const current = configStore.get();
      const updatedWorkspaces = current.workspaces.map((ws) =>
        ws.id === workspaceId ? { ...ws, activeServiceId: serviceId } : ws,
      );
      configStore.save({
        ...current,
        activeWorkspaceId: workspaceId,
        workspaces: updatedWorkspaces,
      });
      viewManager?.activate(serviceId, null);
    },
  });

  viewManager = new ViewManager({
    mainWindow,
    servicePreloadPath,
    getConfig: () => configStore.get(),
    clipboardBridge,
    downloadsDir,
    onHibernationChanged: (hibernated) => {
      sendToRenderer(IPC_CHANNELS.EVENT_HIBERNATION_CHANGED, hibernated);
    },
    onMediaStateChanged: (media) => {
      sendToRenderer(IPC_CHANNELS.EVENT_MEDIA_STATE_CHANGED, media);
    },
    onDownloadUpdated: (record) => {
      downloadsMap.set(record.id, record);
      if (downloadsMap.size > MAX_DOWNLOAD_RECORDS) {
        const oldestKey = downloadsMap.keys().next().value;
        if (oldestKey) {
          downloadsMap.delete(oldestKey);
        }
      }
      sendToRenderer(IPC_CHANNELS.EVENT_DOWNLOAD_UPDATED, getDownloadsList());
    },
    onShortcutCommand: emitShortcutCommand,
  });

  if (isLocked) {
    viewManager.setForceHidden(true);
  }

  const detachMainShortcuts = attachShortcutListener(mainWindow.webContents, emitShortcutCommand);

  const hibernationManager = new HibernationManager(() => configStore.get(), viewManager);
  hibernationManager.start();

  trayManager = new TrayManager({
    mainWindow,
    onToggleDnd: () => emitShortcutCommand('toggle-dnd'),
    onLockApp: () => {
      if (configStore.isLockEnabled()) {
        setLocked(true);
      }
      emitShortcutCommand('lock-app');
    },
    onQuit: () => {
      isQuitting = true;
      app.quit();
    },
  });
  trayManager.init();

  const appMenu = buildApplicationMenu({
    getMainWindow: () => mainWindow,
    emitCommand: emitShortcutCommand,
    onRepairActiveServiceCache: async () => {
      const cfg = configStore.get();
      const activeWs =
        cfg.workspaces.find((ws) => ws.id === cfg.activeWorkspaceId) ?? cfg.workspaces[0];
      const targetId = activeWs?.activeServiceId;
      if (!targetId) {
        return;
      }
      try {
        const svcSession = session.fromPartition(`persist:service_${targetId}`);
        await svcSession.clearStorageData({ storages: ['serviceworkers', 'cachestorage'] });
        if (typeof svcSession.clearCache === 'function') {
          await svcSession.clearCache();
        }
      } catch {
        // Proceed with hard reload even if storage clear partially fails.
      }
      viewManager?.reload(targetId, true);
    },
    onQuit: () => {
      isQuitting = true;
      app.quit();
    },
  });
  Menu.setApplicationMenu(appMenu);

  const cleanupIpc = registerIpcHandlers({
    mainWindow,
    configStore,
    viewManager,
    clipboardBridge,
    notificationManager,
    lockController: {
      isLocked: () => isLocked,
      setLocked,
    },
    getDownloads: getDownloadsList,
    onUnreadCountChanged: (total) => trayManager?.updateUnreadCount(total),
    lanSyncServer,
  });

  const autoLockTimer = setInterval(() => {
    const cfg = configStore.get();
    if (!configStore.isLockEnabled() || isLocked || cfg.settings.autoLockMinutes <= 0) {
      return;
    }
    const idleSeconds = powerMonitor.getSystemIdleTime();
    if (idleSeconds >= cfg.settings.autoLockMinutes * 60) {
      setLocked(true);
      emitShortcutCommand('lock-app');
    }
  }, AUTO_LOCK_CHECK_INTERVAL_MS);
  if (typeof autoLockTimer.unref === 'function') {
    autoLockTimer.unref();
  }

  mainWindow.on('close', (event) => {
    if (!isQuitting && configStore.get().settings.minimizeToTray) {
      event.preventDefault();
      mainWindow?.hide();
    }
  });

  mainWindow.on('closed', () => {
    clearInterval(autoLockTimer);
    hibernationManager.stop();
    detachMainShortcuts();
    cleanupIpc();
    lanSyncServer.stop().catch(() => {});
    if (activeLanSyncServer === lanSyncServer) {
      activeLanSyncServer = null;
    }
    viewManager?.destroyAll();
    trayManager?.destroy();
    mainWindow = null;
  });

  const rendererUrl = process.env.ELECTRON_RENDERER_URL;
  if (rendererUrl && isSafeHttpUrl(rendererUrl)) {
    mainWindow.loadURL(rendererUrl).catch(() => {});
  } else {
    mainWindow.loadFile(path.join(__dirname, '../renderer/index.html')).catch(() => {});
  }
}

const gotSingleInstanceLock = app.requestSingleInstanceLock();
if (!gotSingleInstanceLock) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (mainWindow && !mainWindow.isDestroyed()) {
      if (mainWindow.isMinimized()) {
        mainWindow.restore();
      }
      mainWindow.show();
      mainWindow.focus();
    }
  });

  app.on('before-quit', () => {
    isQuitting = true;
    activeLanSyncServer?.stop().catch(() => {});
  });

  app.whenReady().then(() => {
    createMainWindow();
    app.on('activate', () => {
      if (BrowserWindow.getAllWindows().length === 0) {
        createMainWindow();
      } else {
        mainWindow?.show();
      }
    });
  });

  app.on('window-all-closed', () => {
    if (process.platform !== 'darwin') {
      app.quit();
    }
  });
}
