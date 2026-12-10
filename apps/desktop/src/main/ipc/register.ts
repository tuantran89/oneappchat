import fs from 'fs';
import { BrowserWindow, IpcMainEvent, dialog, ipcMain, shell } from 'electron';
import { z } from 'zod';
import {
  ActionResult,
  AppConfigSchema,
  DownloadRecord,
  ExportBackupResult,
  IPC_CHANNELS,
  ImportBackupResult,
  LanSyncStatus,
  ViewportBoundsSchema,
} from '@onechat/shared';
import { ClipboardBridge } from '../clipboard-bridge';
import { ConfigStore } from '../config-store';
import type { LanSyncServer } from '../lan-sync';
import { NotificationManager } from '../notifications';
import { TrayManager } from '../tray';
import { ViewManager } from '../view-manager';

const NonEmptyIdSchema = z.string().min(1).max(128);
const ZoomFactorSchema = z.number().finite().min(0.5).max(2.5);
const CustomCssSchema = z.string().max(65_536);
const FindQuerySchema = z.string().max(500);
const FindOptionsSchema = z
  .object({
    forward: z.boolean().optional(),
    findNext: z.boolean().optional(),
    matchCase: z.boolean().optional(),
  })
  .optional();
const InsertTextSchema = z.string().max(10_000);
const FilePathListSchema = z.array(z.string().min(1)).max(100).optional();
const PinInputSchema = z.string().trim().min(1).max(32);
const ServiceBadgeSchema = z.object({
  serviceId: NonEmptyIdSchema,
  direct: z.number().finite().min(0).max(1_000_000),
  indirect: z.number().finite().min(0).max(1_000_000),
});
const ServiceNotificationSchema = z.object({
  serviceId: NonEmptyIdSchema,
  title: z.string().trim().min(1).max(200),
  body: z.string().max(500),
  tag: z.string().max(128).optional(),
});

/** Controller encapsulating runtime App Lock state synchronized with native view hiding. */
export interface LockStateController {
  isLocked: () => boolean;
  setLocked: (locked: boolean) => void;
}

/** Dependencies injected into `registerIpcHandlers`. */
export interface RegisterIpcDeps {
  mainWindow: BrowserWindow;
  configStore: ConfigStore;
  viewManager: ViewManager;
  clipboardBridge: ClipboardBridge;
  notificationManager: NotificationManager;
  lockController: LockStateController;
  getDownloads: () => DownloadRecord[];
  onUnreadCountChanged?: (totalDirectUnread: number) => void;
  lanSyncServer?: Pick<LanSyncServer, 'start' | 'stop' | 'getStatus'>;
}

/**
 * Registers Zod-validated Electron `ipcMain` handlers for every channel defined in
 * `IPC_CHANNELS` (both shell renderer `OneChatApi` calls and service preload telemetry).
 *
 * @param deps - Main-process services and controllers.
 * @returns Cleanup callback that unregisters all IPC handlers and listeners.
 */
export function registerIpcHandlers(deps: RegisterIpcDeps): () => void {
  const {
    mainWindow,
    configStore,
    viewManager,
    clipboardBridge,
    notificationManager,
    lockController,
    getDownloads,
    onUnreadCountChanged,
    lanSyncServer,
  } = deps;

  const registeredHandleChannels: string[] = [];
  const handle = (
    channel: string,
    listener: (event: Electron.IpcMainInvokeEvent, ...args: unknown[]) => unknown,
  ): void => {
    ipcMain.removeHandler(channel);
    ipcMain.handle(channel, listener);
    registeredHandleChannels.push(channel);
  };

  // --- Config domain ---
  handle(IPC_CHANNELS.CONFIG_GET, () => configStore.getSanitized());

  handle(IPC_CHANNELS.CONFIG_SAVE, (_event, rawConfig) => {
    const validated = AppConfigSchema.parse(rawConfig);
    const saved = configStore.save(validated);
    viewManager.syncWithConfig(saved);
    TrayManager.applyLaunchOnStartup(saved.settings.launchOnStartup);
    return saved;
  });

  handle(IPC_CHANNELS.CONFIG_EXPORT_BACKUP, async (): Promise<ExportBackupResult> => {
    try {
      const result = await dialog.showSaveDialog(mainWindow, {
        title: 'Export OneChatApp Backup',
        defaultPath: 'onechat-backup.json',
        filters: [{ name: 'JSON Files', extensions: ['json'] }],
      });
      if (result.canceled || !result.filePath) {
        return { ok: false, cancelled: true };
      }

      const payload = configStore.exportBackup();
      fs.writeFileSync(result.filePath, payload, 'utf8');
      return { ok: true, filePath: result.filePath };
    } catch (error) {
      return {
        ok: false,
        error: error instanceof Error ? error.message : 'Failed to export backup.',
      };
    }
  });

  handle(IPC_CHANNELS.CONFIG_IMPORT_BACKUP, async (): Promise<ImportBackupResult> => {
    try {
      const result = await dialog.showOpenDialog(mainWindow, {
        title: 'Import OneChatApp Backup',
        properties: ['openFile'],
        filters: [{ name: 'JSON Files', extensions: ['json'] }],
      });
      if (result.canceled || result.filePaths.length === 0) {
        return { ok: false, cancelled: true };
      }

      const rawJson = fs.readFileSync(result.filePaths[0], 'utf8');
      const imported = configStore.importBackup(rawJson);
      viewManager.syncWithConfig(imported);
      TrayManager.applyLaunchOnStartup(imported.settings.launchOnStartup);
      return { ok: true, config: imported };
    } catch (error) {
      return {
        ok: false,
        error: error instanceof Error ? error.message : 'Failed to import backup.',
      };
    }
  });

  // --- Views domain ---
  handle(IPC_CHANNELS.VIEWS_SET_BOUNDS, (_event, rawPrimary, rawSecondary) => {
    const primary = ViewportBoundsSchema.nullable().parse(rawPrimary ?? null);
    const secondary = ViewportBoundsSchema.nullable()
      .optional()
      .parse(rawSecondary ?? null);
    viewManager.setBounds(primary, secondary ?? null);
  });

  handle(IPC_CHANNELS.VIEWS_SET_OVERLAY_ACTIVE, (_event, rawActive) => {
    const active = z.boolean().parse(rawActive);
    viewManager.setOverlayActive(active);
  });

  handle(IPC_CHANNELS.VIEWS_ACTIVATE, (_event, rawPrimaryId, rawSecondaryId) => {
    const primaryId = NonEmptyIdSchema.nullable().parse(rawPrimaryId ?? null);
    const secondaryId = NonEmptyIdSchema.nullable()
      .optional()
      .parse(rawSecondaryId ?? null);
    viewManager.activate(primaryId, secondaryId ?? null);
  });

  handle(IPC_CHANNELS.VIEWS_RELOAD, (_event, rawServiceId, rawHard) => {
    const serviceId = NonEmptyIdSchema.parse(rawServiceId);
    const hard = z.boolean().optional().parse(rawHard) ?? false;
    viewManager.reload(serviceId, hard);
  });

  handle(IPC_CHANNELS.VIEWS_RESET_SESSION, async (_event, rawServiceId) => {
    const serviceId = NonEmptyIdSchema.parse(rawServiceId);
    await viewManager.resetSession(serviceId);
  });

  handle(IPC_CHANNELS.VIEWS_HIBERNATE, (_event, rawServiceId) => {
    const serviceId = NonEmptyIdSchema.parse(rawServiceId);
    viewManager.hibernate(serviceId);
  });

  handle(IPC_CHANNELS.VIEWS_WAKE, (_event, rawServiceId) => {
    const serviceId = NonEmptyIdSchema.parse(rawServiceId);
    viewManager.wake(serviceId);
  });

  handle(IPC_CHANNELS.VIEWS_SET_ZOOM, (_event, rawServiceId, rawZoom) => {
    const serviceId = NonEmptyIdSchema.parse(rawServiceId);
    const zoomFactor = ZoomFactorSchema.parse(rawZoom);
    viewManager.setZoom(serviceId, zoomFactor);
  });

  handle(IPC_CHANNELS.VIEWS_SET_AUDIO_MUTED, (_event, rawServiceId, rawMuted) => {
    const serviceId = NonEmptyIdSchema.parse(rawServiceId);
    const muted = z.boolean().parse(rawMuted);
    viewManager.setAudioMuted(serviceId, muted);
  });

  handle(IPC_CHANNELS.VIEWS_SET_CUSTOM_CSS, async (_event, rawServiceId, rawCss) => {
    const serviceId = NonEmptyIdSchema.parse(rawServiceId);
    const css = CustomCssSchema.parse(rawCss);
    await viewManager.setCustomCss(serviceId, css);
  });

  handle(IPC_CHANNELS.VIEWS_FIND_IN_PAGE, async (_event, rawServiceId, rawQuery, rawOptions) => {
    const serviceId = NonEmptyIdSchema.parse(rawServiceId);
    const query = FindQuerySchema.parse(rawQuery);
    const options = FindOptionsSchema.parse(rawOptions);
    return viewManager.findInPage(serviceId, query, options);
  });

  handle(IPC_CHANNELS.VIEWS_STOP_FIND_IN_PAGE, (_event, rawServiceId) => {
    const serviceId = NonEmptyIdSchema.parse(rawServiceId);
    viewManager.stopFindInPage(serviceId);
  });

  handle(IPC_CHANNELS.VIEWS_INSERT_TEXT, async (_event, rawServiceId, rawText) => {
    const serviceId = NonEmptyIdSchema.parse(rawServiceId);
    const text = InsertTextSchema.parse(rawText);
    return viewManager.insertText(serviceId, text);
  });

  // --- Shared Shelf domain ---
  handle(IPC_CHANNELS.SHELF_LIST, () => clipboardBridge.list());

  handle(IPC_CHANNELS.SHELF_ADD_LOCAL_FILES, async (_event, rawPaths) => {
    const parsedPaths = FilePathListSchema.parse(rawPaths);
    let targetPaths = parsedPaths ?? [];

    if (targetPaths.length === 0) {
      const picker = await dialog.showOpenDialog(mainWindow, {
        title: 'Add Files to Shared Shelf',
        properties: ['openFile', 'multiSelections'],
      });
      if (!picker.canceled) {
        targetPaths = picker.filePaths;
      }
    }

    if (targetPaths.length > 0) {
      clipboardBridge.addLocalFiles(targetPaths, { sourceName: 'Local File' });
    }
    return clipboardBridge.list();
  });

  handle(IPC_CHANNELS.SHELF_COPY_TO_CLIPBOARD, (_event, rawItemId): ActionResult => {
    const itemId = NonEmptyIdSchema.parse(rawItemId);
    const ok = clipboardBridge.copyItemToClipboard(itemId);
    return ok ? { ok: true } : { ok: false, error: 'Shelf item not found or file is missing.' };
  });

  handle(IPC_CHANNELS.SHELF_PASTE_TO_SERVICE, (_event, rawItemId, rawServiceId): ActionResult => {
    const itemId = NonEmptyIdSchema.parse(rawItemId);
    const serviceId = NonEmptyIdSchema.parse(rawServiceId);
    const targetWc = viewManager.getWebContents(serviceId);
    if (!targetWc) {
      return { ok: false, error: 'Target service is hibernating or not loaded.' };
    }
    const ok = clipboardBridge.pasteItemToWebContents(itemId, targetWc);
    return ok ? { ok: true } : { ok: false, error: 'Failed to paste item to target service.' };
  });

  handle(IPC_CHANNELS.SHELF_REMOVE_ITEM, (_event, rawItemId) => {
    const itemId = NonEmptyIdSchema.parse(rawItemId);
    clipboardBridge.removeItem(itemId);
    return clipboardBridge.list();
  });

  handle(IPC_CHANNELS.SHELF_CLEAR, () => {
    clipboardBridge.clear();
  });

  const onShelfStartDrag = (event: IpcMainEvent, rawItemId: unknown): void => {
    const parsed = NonEmptyIdSchema.safeParse(rawItemId);
    if (!parsed.success) {
      return;
    }
    clipboardBridge.startNativeDrag(event.sender, parsed.data);
  };
  ipcMain.on(IPC_CHANNELS.SHELF_START_DRAG, onShelfStartDrag);

  // --- Notifications domain ---
  handle(IPC_CHANNELS.NOTIFICATIONS_LIST, () => notificationManager.list());
  handle(IPC_CHANNELS.NOTIFICATIONS_MARK_ALL_READ, () => notificationManager.markAllRead());
  handle(IPC_CHANNELS.NOTIFICATIONS_CLEAR, () => {
    notificationManager.clear();
  });

  // --- Downloads domain ---
  handle(IPC_CHANNELS.DOWNLOADS_LIST, () => getDownloads());

  handle(IPC_CHANNELS.DOWNLOADS_SHOW_IN_FOLDER, (_event, rawDownloadId) => {
    const downloadId = NonEmptyIdSchema.parse(rawDownloadId);
    const record = getDownloads().find((item) => item.id === downloadId);
    if (record && record.filePath && fs.existsSync(record.filePath)) {
      shell.showItemInFolder(record.filePath);
    }
  });

  handle(IPC_CHANNELS.DOWNLOADS_OPEN_FILE, async (_event, rawDownloadId) => {
    const downloadId = NonEmptyIdSchema.parse(rawDownloadId);
    const record = getDownloads().find((item) => item.id === downloadId);
    if (record && record.filePath && fs.existsSync(record.filePath)) {
      await shell.openPath(record.filePath);
    }
  });

  // --- Security / App Lock domain ---
  handle(IPC_CHANNELS.SECURITY_IS_LOCK_REQUIRED, () => lockController.isLocked());

  handle(IPC_CHANNELS.SECURITY_SET_PIN, (_event, rawPin): ActionResult => {
    try {
      const pin = PinInputSchema.parse(rawPin);
      configStore.setPin(pin);
      return { ok: true };
    } catch (error) {
      return {
        ok: false,
        error: error instanceof Error ? error.message : 'Invalid PIN.',
      };
    }
  });

  handle(IPC_CHANNELS.SECURITY_DISABLE_PIN, (_event, rawCurrentPin): ActionResult => {
    const parsed = PinInputSchema.safeParse(rawCurrentPin);
    if (!parsed.success) {
      return { ok: false, error: 'Current PIN is required.' };
    }

    const disabled = configStore.disablePin(parsed.data);
    if (!disabled) {
      return { ok: false, error: 'Incorrect PIN.' };
    }

    lockController.setLocked(false);
    return { ok: true };
  });

  handle(IPC_CHANNELS.SECURITY_UNLOCK, (_event, rawPin): ActionResult => {
    const parsed = PinInputSchema.safeParse(rawPin);
    if (!parsed.success) {
      return { ok: false, error: 'PIN is required.' };
    }

    if (!configStore.verifyPin(parsed.data)) {
      return { ok: false, error: 'Incorrect PIN.' };
    }

    lockController.setLocked(false);
    return { ok: true };
  });

  handle(IPC_CHANNELS.SECURITY_LOCK_NOW, () => {
    if (configStore.isLockEnabled()) {
      lockController.setLocked(true);
    }
  });

  // --- LAN Sync domain ---
  const createStoppedLanStatus = (): LanSyncStatus => ({
    running: false,
    port: null,
    hosts: [],
    pairingPayload: null,
    qrSvg: null,
    pairedClientsCount: 0,
    expiresAt: null,
  });

  handle(IPC_CHANNELS.LAN_START, async () =>
    lanSyncServer ? lanSyncServer.start() : createStoppedLanStatus(),
  );
  handle(IPC_CHANNELS.LAN_STOP, async () =>
    lanSyncServer ? lanSyncServer.stop() : createStoppedLanStatus(),
  );
  handle(IPC_CHANNELS.LAN_STATUS, () =>
    lanSyncServer ? lanSyncServer.getStatus() : createStoppedLanStatus(),
  );

  // --- Service preload telemetry (validated against owning WebContents sender) ---
  const onServiceBadge = (event: IpcMainEvent, rawPayload: unknown): void => {
    const parsed = ServiceBadgeSchema.safeParse(rawPayload);
    if (!parsed.success) {
      return;
    }

    const { serviceId, direct, indirect } = parsed.data;
    if (!viewManager.isSenderForService(event.sender.id, serviceId)) {
      return;
    }

    notificationManager.updateBadge(serviceId, { direct, indirect });
    onUnreadCountChanged?.(notificationManager.getTotalDirectUnread(configStore.get()));
  };

  const onServiceNotification = (event: IpcMainEvent, rawPayload: unknown): void => {
    const parsed = ServiceNotificationSchema.safeParse(rawPayload);
    if (!parsed.success) {
      return;
    }

    const { serviceId, title, body } = parsed.data;
    if (!viewManager.isSenderForService(event.sender.id, serviceId)) {
      return;
    }

    notificationManager.recordNotification({ serviceId, title, body }, configStore.get());
  };

  ipcMain.on(IPC_CHANNELS.SERVICE_BADGE, onServiceBadge);
  ipcMain.on(IPC_CHANNELS.SERVICE_NOTIFICATION, onServiceNotification);

  return () => {
    registeredHandleChannels.forEach((channel) => {
      ipcMain.removeHandler(channel);
    });
    ipcMain.removeListener(IPC_CHANNELS.SHELF_START_DRAG, onShelfStartDrag);
    ipcMain.removeListener(IPC_CHANNELS.SERVICE_BADGE, onServiceBadge);
    ipcMain.removeListener(IPC_CHANNELS.SERVICE_NOTIFICATION, onServiceNotification);
  };
}
