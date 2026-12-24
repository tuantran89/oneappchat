import fs from 'fs';
import path from 'path';
import {
  BrowserWindow,
  Menu,
  NativeImage,
  Notification,
  app,
  nativeImage,
  powerMonitor,
  session,
  shell,
} from 'electron';
import {
  AppConfig,
  DownloadRecord,
  IPC_CHANNELS,
  ShortcutCommand,
  focusServiceInWorkspace,
  isSafeHttpUrl,
  resolveLanguageFromLocales,
  resolveServicePartition,
} from '@onechat/shared';
import { buildApplicationMenu } from './app-menu';
import { ClipboardBridge } from './clipboard-bridge';
import { ConfigStore } from './config-store';
import { CredentialVault } from './connectors/credential-vault';
import { ConnectorRegistry, createDefaultConnectorRegistry } from './connectors/registry';
import { DisplayMediaManager } from './display-media';
import { fetchFaviconDataUrl } from './favicon-cache';
import { GlobalCaptureManager } from './global-capture';
import { HibernationManager } from './hibernation';
import { registerIpcHandlers } from './ipc/register';
import { LanSyncServer } from './lan-sync';
import { ProcessMetricsMonitor } from './metrics';
import { NotificationManager } from './notifications';
import { PermissionStore } from './permission-store';
import { ProxyManager } from './proxy-manager';
import { SqliteSearchStore } from './search/sqlite-store';
import { createDefaultPermissionPrompt } from './security';
import { attachShortcutListener } from './shortcuts';
import { TaskbarBadge } from './taskbar-badge';
import { TrayManager } from './tray';
import { WindowStateStore } from './window-state';
import { UpdateManager } from './updater';
import { ViewManager } from './view-manager';

/** Maximum number of download entries kept in memory for the status bar. */
const MAX_DOWNLOAD_RECORDS = 50;

/** Interval (30 seconds) for checking OS idle time against `autoLockMinutes`. */
const AUTO_LOCK_CHECK_INTERVAL_MS = 30_000;

let mainWindow: BrowserWindow | null = null;
let activeLanSyncServer: LanSyncServer | null = null;
let activeNotificationManager: NotificationManager | null = null;
let activeMetricsMonitor: ProcessMetricsMonitor | null = null;
let activeUpdateManager: UpdateManager | null = null;
let activeSearchStore: SqliteSearchStore | null = null;
let activeGlobalCaptureManager: GlobalCaptureManager | null = null;
let activeConnectorRegistry: ConnectorRegistry | null = null;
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
 * Resolves the bundled OneChatApp desktop window icon across dev and packaged builds.
 *
 * @returns Loaded `NativeImage` if found, or `undefined` to fall back to OS default.
 */
function resolveWindowIcon(): NativeImage | undefined {
  const candidates =
    process.platform === 'win32'
      ? [
          path.join(process.resourcesPath ?? '', 'icon.ico'),
          path.join(__dirname, '../../build/icon.ico'),
          path.join(__dirname, '../../build/icon.png'),
          path.join(process.resourcesPath ?? '', 'build/icon.png'),
        ]
      : [
          path.join(__dirname, '../../build/icon.png'),
          path.join(__dirname, '../../build/icon.ico'),
          path.join(process.resourcesPath ?? '', 'build/icon.png'),
        ];
  for (const candidate of candidates) {
    if (candidate && fs.existsSync(candidate)) {
      const img = nativeImage.createFromPath(candidate);
      if (!img.isEmpty()) {
        return img;
      }
    }
  }
  return undefined;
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

  const preferredLocales =
    typeof app.getPreferredSystemLanguages === 'function' ? app.getPreferredSystemLanguages() : [];
  const configStore = new ConfigStore(userDataDir, {
    defaultLanguage: resolveLanguageFromLocales([...preferredLocales, app.getLocale?.()]),
  });
  const windowState = new WindowStateStore(userDataDir);
  const savedBounds = windowState.load();
  const initialConfig = configStore.get();
  TrayManager.applyLaunchOnStartup(initialConfig.settings.launchOnStartup);

  mainWindow = new BrowserWindow({
    width: savedBounds?.width ?? 1360,
    height: savedBounds?.height ?? 860,
    ...(savedBounds && savedBounds.x !== undefined && savedBounds.y !== undefined
      ? { x: savedBounds.x, y: savedBounds.y }
      : {}),
    minWidth: 960,
    minHeight: 620,
    title: 'OneChatApp',
    icon: resolveWindowIcon(),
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

  windowState.track(mainWindow);
  mainWindow.once('ready-to-show', () => {
    if (savedBounds?.isMaximized) {
      mainWindow?.maximize();
    }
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

  const searchStore = new SqliteSearchStore(userDataDir);
  activeSearchStore = searchStore;
  searchStore.syncSnippets(initialConfig.snippets);

  const clipboardBridge = new ClipboardBridge(userDataDir, (items) => {
    searchStore.syncShelfItems(items);
    sendToRenderer(IPC_CHANNELS.EVENT_SHELF_UPDATED, items);
  });
  searchStore.syncShelfItems(clipboardBridge.list());

  const restoreMainWindow = (): void => {
    if (mainWindow && !mainWindow.isDestroyed()) {
      if (mainWindow.isMinimized()) {
        mainWindow.restore();
      }
      mainWindow.show();
      mainWindow.focus();
    }
  };

  const globalCaptureManager = new GlobalCaptureManager({
    clipboardBridge,
    restoreWindow: restoreMainWindow,
    onCaptured: (item) => {
      sendToRenderer(IPC_CHANNELS.EVENT_BROADCAST_MEDIA_PROMPT, item);
    },
  });
  activeGlobalCaptureManager = globalCaptureManager;
  globalCaptureManager.syncWithSettings(initialConfig.settings);

  let trayManager: TrayManager | null = null;
  const faviconFetchedIds = new Set<string>();
  const taskbarBadge = new TaskbarBadge(() => mainWindow, {
    badgeEnabled: () => configStore.get().settings.taskbarBadgeEnabled !== false,
    flashEnabled: () => configStore.get().settings.flashOnNewMessage !== false,
    language: () => configStore.get().settings.language,
  });
  const updateUnreadIndicators = (total: number): void => {
    trayManager?.updateUnreadCount(total);
    taskbarBadge.update(total);
  };
  mainWindow.on('focus', () => mainWindow?.flashFrame(false));
  let viewManager: ViewManager | null = null;
  let isLocked = configStore.isLockEnabled();

  const setLocked = (locked: boolean): void => {
    isLocked = locked;
    viewManager?.setForceHidden(locked);
  };

  const emitShortcutCommand = (command: ShortcutCommand): void => {
    sendToRenderer(IPC_CHANNELS.EVENT_SHORTCUT_COMMAND, command);
  };

  const permissionStore = new PermissionStore(userDataDir);
  const proxyManager = new ProxyManager();

  const notificationManager = new NotificationManager({
    userDataDir,
    onBadgesUpdated: (badges) => {
      sendToRenderer(IPC_CHANNELS.EVENT_BADGES_UPDATED, badges);
      updateUnreadIndicators(notificationManager.getTotalDirectUnread(configStore.get()));
    },
    onPlaySound: (soundId) => {
      sendToRenderer(IPC_CHANNELS.EVENT_PLAY_SOUND, { soundId });
    },
    onNotificationNew: (record) => {
      searchStore.upsertNotification(record);
      sendToRenderer(IPC_CHANNELS.EVENT_NOTIFICATION_NEW, record);
    },
    onFocusService: (workspaceId, serviceId) => {
      restoreMainWindow();
      const current = configStore.get();
      const targetWs = current.workspaces.find((ws) => ws.id === workspaceId);
      if (!targetWs) {
        viewManager?.activate(serviceId, null, null);
        viewManager?.focusService(serviceId);
        return;
      }
      const focused = focusServiceInWorkspace(targetWs, serviceId);
      const changed = current.activeWorkspaceId !== workspaceId || focused.workspace !== targetWs;
      if (changed) {
        const updatedWorkspaces = current.workspaces.map((ws) =>
          ws.id === workspaceId ? focused.workspace : ws,
        );
        configStore.save({
          ...current,
          activeWorkspaceId: workspaceId,
          workspaces: updatedWorkspaces,
        });
      }
      viewManager?.activate(focused.primaryId, focused.secondaryId, focused.tertiaryId);
      viewManager?.focusService(serviceId);
      sendToRenderer(IPC_CHANNELS.EVENT_SERVICE_FOCUSED, { workspaceId, serviceId });
    },
  });
  activeNotificationManager = notificationManager;
  searchStore.syncNotifications(notificationManager.list());

  const credentialVault = new CredentialVault(userDataDir);
  const connectorLabels: Record<string, string> = {
    telegram: 'Telegram',
    slack: 'Slack',
    discord: 'Discord',
    'microsoft-graph': 'Microsoft 365',
    google: 'Google',
  };
  const connectorRecipeMatch: Record<string, readonly string[]> = {
    telegram: ['telegram'],
    slack: ['slack'],
    discord: ['discord'],
    'microsoft-graph': ['teams', 'outlook'],
    google: ['gmail'],
  };
  const connectorRegistry = createDefaultConnectorRegistry({
    vault: credentialVault,
    searchStore,
    openExternalUrl: async (targetUrl: string) => {
      if (isSafeHttpUrl(targetUrl)) {
        await shell.openExternal(targetUrl);
      }
    },
    callbacks: {
      onStatusChanged: (status) => {
        sendToRenderer(IPC_CHANNELS.EVENT_CONNECTOR_STATUS, status);
      },
      onMessage: (message, linkedServiceId) => {
        sendToRenderer(IPC_CHANNELS.EVENT_CONNECTOR_MESSAGE, message);
        if (message.outgoing) {
          return;
        }
        const cfg = configStore.get();
        const candidateRecipes = connectorRecipeMatch[message.connectorId] ?? [];
        const targetServiceId =
          linkedServiceId ??
          cfg.services.find((svc) => candidateRecipes.includes(svc.recipeId))?.id ??
          null;
        if (targetServiceId) {
          notificationManager.recordNotification(
            {
              serviceId: targetServiceId,
              title: `${message.chatTitle} (${message.senderName})`,
              body: message.text,
            },
            cfg,
          );
        } else if (!cfg.settings.globalDnd && Notification.isSupported()) {
          const providerLabel = connectorLabels[message.connectorId] ?? message.connectorId;
          const toast = new Notification({
            title: `${providerLabel} — ${message.chatTitle}`,
            body: `${message.senderName}: ${message.text}`,
          });
          toast.on('click', () => {
            restoreMainWindow();
          });
          toast.show();
        }
      },
    },
  });
  activeConnectorRegistry = connectorRegistry;
  connectorRegistry.reconnectAllFromVault().catch(() => {});

  const displayMediaManager = new DisplayMediaManager({
    onPickerRequest: (payload) => {
      restoreMainWindow();
      sendToRenderer(IPC_CHANNELS.EVENT_DISPLAY_MEDIA_PICKER, payload);
    },
  });

  viewManager = new ViewManager({
    mainWindow,
    servicePreloadPath,
    getConfig: () => configStore.get(),
    clipboardBridge,
    downloadsDir,
    permissionStore,
    proxyManager,
    promptPermission: createDefaultPermissionPrompt(
      () => mainWindow,
      () => configStore.get().settings.language ?? 'en',
    ),
    onDisplayMediaRequest: (request) => displayMediaManager.requestSource(request),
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
    onServiceLoadFailureChanged: (serviceId, failed, reason) => {
      sendToRenderer(IPC_CHANNELS.EVENT_SERVICE_LOAD_FAILURE_CHANGED, {
        serviceId,
        failed,
        reason,
      });
    },
    onServiceLoadPhaseChanged: (serviceId, phase) => {
      sendToRenderer(IPC_CHANNELS.EVENT_SERVICE_LOAD_PHASE, { serviceId, phase });
    },
    onServiceFocused: (serviceId) => {
      sendToRenderer(IPC_CHANNELS.EVENT_PANE_FOCUSED, { serviceId });
    },
    onServiceFaviconUpdated: (serviceId, faviconUrls, partition) => {
      if (faviconFetchedIds.has(serviceId)) {
        return;
      }
      faviconFetchedIds.add(serviceId);
      const partitionSession = session.fromPartition(partition);
      const fetcher = (url: string) =>
        typeof partitionSession.fetch === 'function' ? partitionSession.fetch(url) : fetch(url);
      fetchFaviconDataUrl(faviconUrls, fetcher)
        .then((iconDataUrl) => {
          if (!iconDataUrl) {
            faviconFetchedIds.delete(serviceId);
            return;
          }
          const current = configStore.get();
          const target = current.services.find((svc) => svc.id === serviceId);
          if (!target || target.iconDataUrl === iconDataUrl) {
            return;
          }
          configStore.save({
            ...current,
            services: current.services.map((svc) =>
              svc.id === serviceId ? { ...svc, iconDataUrl } : svc,
            ),
          });
          sendToRenderer(IPC_CHANNELS.EVENT_SERVICE_ICON_UPDATED, { serviceId, iconDataUrl });
        })
        .catch(() => {
          faviconFetchedIds.delete(serviceId);
        });
    },
    onServiceLoadingChanged: (serviceId, loading) => {
      sendToRenderer(IPC_CHANNELS.EVENT_SERVICE_LOADING_CHANGED, { serviceId, loading });
    },
    onInternalUrlRouted: (payload) => {
      const current = configStore.get();
      const targetWs = current.workspaces.find((ws) => ws.id === payload.targetWorkspaceId);
      if (targetWs) {
        const focused = focusServiceInWorkspace(targetWs, payload.targetServiceId);
        const updatedWorkspaces = current.workspaces.map((ws) =>
          ws.id === payload.targetWorkspaceId ? focused.workspace : ws,
        );
        configStore.save({
          ...current,
          activeWorkspaceId: payload.targetWorkspaceId,
          workspaces: updatedWorkspaces,
        });
        viewManager?.activate(focused.primaryId, focused.secondaryId, focused.tertiaryId);
        viewManager?.focusService(payload.targetServiceId);
      }
      sendToRenderer(IPC_CHANNELS.EVENT_INTERNAL_URL_ROUTED, payload);
    },
  });

  viewManager.applyStartupLoadMode();

  if (isLocked) {
    viewManager.setForceHidden(true);
  }

  const activeViewManager = viewManager;
  const lanSyncServer = new LanSyncServer({
    userDataDir,
    configStore,
    clipboardBridge,
    captureLoginQr: (serviceId) => activeViewManager.captureServiceLoginQr(serviceId),
    onStatusChanged: (status) => {
      sendToRenderer(IPC_CHANNELS.EVENT_LAN_STATUS_CHANGED, status);
    },
  });
  activeLanSyncServer = lanSyncServer;

  const detachMainShortcuts = attachShortcutListener(mainWindow.webContents, emitShortcutCommand);

  let windowHiddenSince: number | null = null;
  const hibernationManager = new HibernationManager(
    () => configStore.get(),
    viewManager,
    undefined,
    (serviceId) => notificationManager.getDirectUnreadCount(serviceId),
    {
      getMetrics: () => activeMetricsMonitor?.sampleNow() ?? {},
      getHiddenSince: () => windowHiddenSince,
    },
  );
  hibernationManager.start();

  const metricsMonitor = new ProcessMetricsMonitor({
    getConfig: () => configStore.get(),
    getLoadedProcessIds: () => activeViewManager.getLoadedProcessIds(),
    isWindowHidden: () => !mainWindow || mainWindow.isDestroyed() || !mainWindow.isVisible(),
    onMetricsUpdated: (metrics) => {
      sendToRenderer(IPC_CHANNELS.EVENT_METRICS_UPDATED, metrics);
    },
  });
  activeMetricsMonitor = metricsMonitor;
  metricsMonitor.start();

  const updateManager = new UpdateManager({
    onStatusChanged: (status) => {
      sendToRenderer(IPC_CHANNELS.EVENT_UPDATER_STATUS, status);
    },
  });
  activeUpdateManager = updateManager;
  updateManager
    .maybeCheckOnStartup(initialConfig.settings.autoCheckUpdates === true)
    .catch(() => {});

  trayManager = new TrayManager({
    mainWindow,
    language: initialConfig.settings.language,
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

  const refreshApplicationMenu = (language: AppConfig['settings']['language']): void => {
    const appMenu = buildApplicationMenu({
      language,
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
          const targetService = cfg.services.find((svc) => svc.id === targetId);
          const partition = targetService
            ? resolveServicePartition(targetService)
            : `persist:service_${targetId}`;
          const svcSession = session.fromPartition(partition);
          await svcSession.clearStorageData({ storages: ['serviceworkers', 'cachestorage'] });
          if (typeof svcSession.clearCache === 'function') {
            await svcSession.clearCache();
          }
        } catch {
          // Proceed with hard reload even if storage clear partially fails.
        }
        viewManager?.reload(targetId, true);
      },
      onCheckForUpdates: async () => {
        emitShortcutCommand('open-updates');
        await updateManager.checkForUpdates();
      },
      onQuit: () => {
        isQuitting = true;
        app.quit();
      },
    });
    Menu.setApplicationMenu(appMenu);
  };
  refreshApplicationMenu(initialConfig.settings.language);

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
    onUnreadCountChanged: (total) => updateUnreadIndicators(total),
    onSettingsChanged: () => taskbarBadge.refresh(),
    onLanguageChanged: (language) => {
      trayManager?.setLanguage(language);
      refreshApplicationMenu(language);
    },
    lanSyncServer,
    metricsMonitor,
    permissionStore,
    updateManager,
    proxyManager,
    displayMediaManager,
    searchStore,
    globalCaptureManager,
    connectorRegistry,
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

  const handleWindowRestored = (): void => {
    viewManager?.handleWindowRestored();
  };
  const handleChildProcessGone = (_event: Electron.Event, details: Electron.Details): void => {
    if (details.type === 'GPU') {
      viewManager?.handleWindowRestored();
    }
  };
  mainWindow.on('restore', handleWindowRestored);
  mainWindow.on('show', handleWindowRestored);
  mainWindow.on('hide', () => {
    windowHiddenSince = Date.now();
  });
  mainWindow.on('show', () => {
    windowHiddenSince = null;
    hibernationManager.handleWindowShown();
  });
  powerMonitor.on('resume', handleWindowRestored);
  powerMonitor.on('unlock-screen', handleWindowRestored);
  app.on('child-process-gone', handleChildProcessGone);

  mainWindow.on('close', (event) => {
    if (!isQuitting && configStore.get().settings.minimizeToTray) {
      event.preventDefault();
      mainWindow?.hide();
    }
  });

  mainWindow.on('closed', () => {
    powerMonitor.removeListener('resume', handleWindowRestored);
    powerMonitor.removeListener('unlock-screen', handleWindowRestored);
    app.removeListener('child-process-gone', handleChildProcessGone);
    clearInterval(autoLockTimer);
    hibernationManager.stop();
    metricsMonitor.stop();
    updateManager.dispose();
    proxyManager.dispose();
    displayMediaManager.cancelPending();
    globalCaptureManager.dispose();
    connectorRegistry.disposeAll().catch(() => {});
    searchStore.close();
    notificationManager.flushSync();
    detachMainShortcuts();
    cleanupIpc();
    lanSyncServer.stop().catch(() => {});
    if (activeLanSyncServer === lanSyncServer) {
      activeLanSyncServer = null;
    }
    if (activeNotificationManager === notificationManager) {
      activeNotificationManager = null;
    }
    if (activeMetricsMonitor === metricsMonitor) {
      activeMetricsMonitor = null;
    }
    if (activeUpdateManager === updateManager) {
      activeUpdateManager = null;
    }
    if (activeGlobalCaptureManager === globalCaptureManager) {
      activeGlobalCaptureManager = null;
    }
    if (activeConnectorRegistry === connectorRegistry) {
      activeConnectorRegistry = null;
    }
    if (activeSearchStore === searchStore) {
      activeSearchStore = null;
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

if (process.platform === 'win32' && typeof app.setAppUserModelId === 'function') {
  app.setAppUserModelId('com.onechatapp.desktop');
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
    activeNotificationManager?.flushSync();
    activeMetricsMonitor?.stop();
    activeUpdateManager?.dispose();
    activeGlobalCaptureManager?.dispose();
    activeConnectorRegistry?.disposeAll().catch(() => {});
    activeSearchStore?.close();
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
