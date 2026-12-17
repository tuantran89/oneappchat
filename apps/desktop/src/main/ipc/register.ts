import fs from 'fs';
import { BrowserWindow, IpcMainEvent, dialog, ipcMain, shell } from 'electron';
import { z } from 'zod';
import {
  ActionResult,
  AppConfigSchema,
  BroadcastShelfResult,
  ConnectorAuthStepInput,
  ConnectorAuthStepInputSchema,
  DiscordConnectorConfigInputSchema,
  DisplayMediaPickerResponseSchema,
  DownloadRecord,
  ExportBackupResult,
  GoogleConnectorConfigInputSchema,
  IPC_CHANNELS,
  ImportBackupResult,
  LanSyncStatus,
  MicrosoftGraphConnectorConfigInputSchema,
  NativeConnectorId,
  NativeConnectorIdSchema,
  NativeConnectorStatus,
  ProxyConfigSchema,
  ProxyTestResult,
  SensitivePermissionTypeSchema,
  SlackConnectorConfigInputSchema,
  TelegramConnectorConfigInput,
  TelegramConnectorConfigInputSchema,
  UpdaterStatus,
  ViewportBoundsSchema,
  isSafeHttpUrl,
} from '@onechat/shared';
import { ClipboardBridge } from '../clipboard-bridge';
import { ConfigStore } from '../config-store';
import type { ConnectorRegistry } from '../connectors/registry';
import type { DisplayMediaManager } from '../display-media';
import type { GlobalCaptureManager } from '../global-capture';
import type { LanSyncServer } from '../lan-sync';
import type { ProcessMetricsMonitor } from '../metrics';
import { NotificationManager } from '../notifications';
import type { PermissionStore } from '../permission-store';
import type { ProxyManager } from '../proxy-manager';
import type { SqliteSearchStore } from '../search/sqlite-store';
import { TrayManager } from '../tray';
import type { UpdateManager } from '../updater';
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
const BroadcastServiceIdsSchema = z.array(NonEmptyIdSchema).min(1).max(50);
const SearchQuerySchema = z.string().max(500);
const SearchLimitSchema = z.number().int().min(1).max(100).optional();
const NativeMessagesLimitSchema = z.number().int().min(1).max(200).optional();
const NativeMessageTextSchema = z.string().trim().min(1).max(10_000);
const PinInputSchema = z.string().trim().min(1).max(32);
const ServiceBadgeSchema = z.object({
  serviceId: NonEmptyIdSchema,
  direct: z.number().finite().min(0).max(1_000_000),
  indirect: z.number().finite().min(0).max(1_000_000),
});
const PermissionOriginSchema = z.string().refine(isSafeHttpUrl, {
  message: 'Origin must be a valid HTTP(S) URL',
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
  onLanguageChanged?: (language: 'en' | 'vi') => void;
  /** Invoked after every successful config save so main-process indicators can re-read settings. */
  onSettingsChanged?: () => void;
  lanSyncServer?: Pick<LanSyncServer, 'start' | 'stop' | 'getStatus'>;
  metricsMonitor?: Pick<ProcessMetricsMonitor, 'getSnapshot'>;
  permissionStore?: Pick<PermissionStore, 'list' | 'revoke' | 'clear'>;
  updateManager?: Pick<
    UpdateManager,
    'getStatus' | 'checkForUpdates' | 'downloadUpdate' | 'quitAndInstall'
  >;
  proxyManager?: Pick<ProxyManager, 'testConnection'>;
  displayMediaManager?: Pick<DisplayMediaManager, 'resolveRequest'>;
  searchStore?: Pick<SqliteSearchStore, 'search' | 'syncSnippets' | 'clearNotifications'>;
  globalCaptureManager?: Pick<GlobalCaptureManager, 'syncWithSettings'>;
  connectorRegistry?: Pick<
    ConnectorRegistry,
    | 'getStatuses'
    | 'connectTelegram'
    | 'disconnect'
    | 'listThreads'
    | 'listMessages'
    | 'sendMessage'
  > & {
    connect?: (connectorId: NativeConnectorId, input: unknown) => Promise<NativeConnectorStatus>;
    submitAuthStep?: (
      connectorId: NativeConnectorId,
      input: ConnectorAuthStepInput,
    ) => Promise<NativeConnectorStatus>;
  };
}

/**
 * Validates raw connector connection input using the connector-specific Zod schema.
 *
 * @param connectorId - Validated native connector identifier.
 * @param rawInput - Unvalidated IPC payload.
 * @returns Schema-validated connector configuration payload.
 */
function parseConnectorConfigInput(connectorId: NativeConnectorId, rawInput: unknown): unknown {
  switch (connectorId) {
    case 'telegram':
      return TelegramConnectorConfigInputSchema.parse(rawInput);
    case 'slack':
      return SlackConnectorConfigInputSchema.parse(rawInput);
    case 'discord':
      return DiscordConnectorConfigInputSchema.parse(rawInput);
    case 'microsoft-graph':
      return MicrosoftGraphConnectorConfigInputSchema.parse(rawInput);
    case 'google':
      return GoogleConnectorConfigInputSchema.parse(rawInput);
    default: {
      const exhaustiveCheck: never = connectorId;
      return exhaustiveCheck;
    }
  }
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
    onLanguageChanged,
    onSettingsChanged,
    lanSyncServer,
    metricsMonitor,
    permissionStore,
    updateManager,
    proxyManager,
    displayMediaManager,
    searchStore,
    globalCaptureManager,
    connectorRegistry,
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

  handle(IPC_CHANNELS.CONFIG_SAVE, async (_event, rawConfig) => {
    const validated = AppConfigSchema.parse(rawConfig);
    const previousLanguage = configStore.get().settings.language ?? 'en';
    const saved = configStore.save(validated);
    const language = saved.settings.language ?? 'en';
    if (language !== previousLanguage) {
      onLanguageChanged?.(language);
    }
    viewManager.syncWithConfig(saved);
    searchStore?.syncSnippets(saved.snippets);
    globalCaptureManager?.syncWithSettings(saved.settings);
    TrayManager.applyLaunchOnStartup(saved.settings.launchOnStartup);
    onSettingsChanged?.();
    if (saved.settings.lanSyncEnabled !== true && lanSyncServer?.getStatus().running) {
      await lanSyncServer.stop();
    }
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
      const previousLanguage = configStore.get().settings.language ?? 'en';
      const imported = configStore.importBackup(rawJson);
      const language = imported.settings.language ?? 'en';
      if (language !== previousLanguage) {
        onLanguageChanged?.(language);
      }
      viewManager.syncWithConfig(imported);
      searchStore?.syncSnippets(imported.snippets);
      globalCaptureManager?.syncWithSettings(imported.settings);
      TrayManager.applyLaunchOnStartup(imported.settings.launchOnStartup);
      if (imported.settings.lanSyncEnabled !== true && lanSyncServer?.getStatus().running) {
        await lanSyncServer.stop();
      }
      return { ok: true, config: imported };
    } catch (error) {
      return {
        ok: false,
        error: error instanceof Error ? error.message : 'Failed to import backup.',
      };
    }
  });

  // --- Views domain ---
  handle(IPC_CHANNELS.VIEWS_SET_BOUNDS, (_event, rawPrimary, rawSecondary, rawTertiary) => {
    const primary = ViewportBoundsSchema.nullable().parse(rawPrimary ?? null);
    const secondary = ViewportBoundsSchema.nullable()
      .optional()
      .parse(rawSecondary ?? null);
    const tertiary = ViewportBoundsSchema.nullable()
      .optional()
      .parse(rawTertiary ?? null);
    viewManager.setBounds(primary, secondary ?? null, tertiary ?? null);
  });

  handle(IPC_CHANNELS.VIEWS_SET_OVERLAY_ACTIVE, (_event, rawActive) => {
    const active = z.boolean().parse(rawActive);
    viewManager.setOverlayActive(active);
  });

  handle(IPC_CHANNELS.VIEWS_ACTIVATE, (_event, rawPrimaryId, rawSecondaryId, rawTertiaryId) => {
    const primaryId = NonEmptyIdSchema.nullable().parse(rawPrimaryId ?? null);
    const secondaryId = NonEmptyIdSchema.nullable()
      .optional()
      .parse(rawSecondaryId ?? null);
    const tertiaryId = NonEmptyIdSchema.nullable()
      .optional()
      .parse(rawTertiaryId ?? null);
    viewManager.activate(primaryId, secondaryId ?? null, tertiaryId ?? null);
  });

  handle(IPC_CHANNELS.VIEWS_RELOAD, (_event, rawServiceId, rawHard) => {
    const serviceId = NonEmptyIdSchema.parse(rawServiceId);
    const hard = z.boolean().optional().parse(rawHard) ?? false;
    viewManager.reload(serviceId, hard);
  });

  handle(IPC_CHANNELS.VIEWS_RELOAD_FAILED, () => viewManager.reloadFailedServices());

  handle(IPC_CHANNELS.VIEWS_OPEN_IN_BROWSER, async (_event, rawServiceId) => {
    const serviceId = NonEmptyIdSchema.parse(rawServiceId);
    const service = configStore.get().services.find((svc) => svc.id === serviceId);
    if (!service) {
      return false;
    }
    const wc = viewManager.getWebContents(serviceId);
    const currentUrl = wc && !wc.isDestroyed() ? wc.getURL() : '';
    const target = isSafeHttpUrl(currentUrl) ? currentUrl : service.url;
    if (!isSafeHttpUrl(target)) {
      return false;
    }
    await shell.openExternal(target);
    return true;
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

  handle(IPC_CHANNELS.VIEWS_CAPTURE_PREVIEW, () => viewManager.captureActivePreviews());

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

  handle(
    IPC_CHANNELS.SHELF_PASTE_TO_SERVICE,
    async (_event, rawItemId, rawServiceId): Promise<ActionResult> => {
      const itemId = NonEmptyIdSchema.parse(rawItemId);
      const serviceId = NonEmptyIdSchema.parse(rawServiceId);
      const ok = await viewManager.insertShelfItem(serviceId, itemId);
      return ok
        ? { ok: true }
        : {
            ok: false,
            error:
              'Check the draft. If the file is missing, use the conversation attachment button to select it.',
          };
    },
  );

  handle(IPC_CHANNELS.SHELF_REMOVE_ITEM, (_event, rawItemId) => {
    const itemId = NonEmptyIdSchema.parse(rawItemId);
    clipboardBridge.removeItem(itemId);
    return clipboardBridge.list();
  });

  handle(IPC_CHANNELS.SHELF_CLEAR, () => {
    clipboardBridge.clear();
  });

  handle(IPC_CHANNELS.SHELF_CAPTURE_CLIPBOARD, () =>
    clipboardBridge.captureClipboardMedia('Clipboard Capture'),
  );

  handle(
    IPC_CHANNELS.SHELF_BROADCAST,
    async (_event, rawItemId, rawServiceIds): Promise<BroadcastShelfResult> => {
      const itemId = NonEmptyIdSchema.parse(rawItemId);
      const serviceIds = [...new Set(BroadcastServiceIdsSchema.parse(rawServiceIds))];
      const deliveredServiceIds: string[] = [];
      const failedServiceIds: string[] = [];
      for (const serviceId of serviceIds) {
        // Focus and insertion must complete before the next pane is touched.
        // eslint-disable-next-line no-await-in-loop
        const ok = await viewManager.insertShelfItem(serviceId, itemId);
        (ok ? deliveredServiceIds : failedServiceIds).push(serviceId);
      }
      return {
        ok: deliveredServiceIds.length > 0,
        deliveredServiceIds,
        failedServiceIds,
        ...(failedServiceIds.length
          ? {
              error:
                'Could not confirm some attachments. Open those conversations and use their attachment buttons.',
            }
          : {}),
      };
    },
  );

  // --- Local SQLite FTS5 Search domain ---
  handle(IPC_CHANNELS.SEARCH_QUERY, (_event, rawQuery, rawLimit) => {
    const query = SearchQuerySchema.parse(rawQuery);
    const limit = SearchLimitSchema.parse(rawLimit);
    return searchStore ? searchStore.search(query, limit) : [];
  });

  // --- Native Connectors domain ---
  handle(IPC_CHANNELS.CONNECTORS_STATUS, () =>
    connectorRegistry ? connectorRegistry.getStatuses() : [],
  );

  handle(
    IPC_CHANNELS.CONNECTORS_CONNECT_TELEGRAM,
    async (_event, rawInput): Promise<NativeConnectorStatus> => {
      const input = TelegramConnectorConfigInputSchema.parse(rawInput);
      if (!connectorRegistry) {
        return {
          connectorId: 'telegram',
          state: 'error',
          accountLabel: null,
          username: null,
          linkedServiceId: null,
          lastSyncAt: null,
          error: 'Connector registry is not initialized.',
        };
      }
      return connectorRegistry.connectTelegram(input);
    },
  );

  handle(
    IPC_CHANNELS.CONNECTORS_CONNECT,
    async (_event, rawConnectorId, rawInput): Promise<NativeConnectorStatus> => {
      const connectorId = NativeConnectorIdSchema.parse(rawConnectorId);
      const validatedInput = parseConnectorConfigInput(connectorId, rawInput);
      if (!connectorRegistry) {
        return {
          connectorId,
          state: 'error',
          accountLabel: null,
          username: null,
          linkedServiceId: null,
          lastSyncAt: null,
          error: 'Connector registry is not initialized.',
        };
      }
      if (typeof connectorRegistry.connect === 'function') {
        return connectorRegistry.connect(connectorId, validatedInput);
      }
      if (connectorId === 'telegram') {
        return connectorRegistry.connectTelegram(validatedInput as TelegramConnectorConfigInput);
      }
      return {
        connectorId,
        state: 'error',
        accountLabel: null,
        username: null,
        linkedServiceId: null,
        lastSyncAt: null,
        error: `Connector ${connectorId} is not supported in this build.`,
      };
    },
  );

  handle(
    IPC_CHANNELS.CONNECTORS_AUTH_STEP,
    async (_event, rawConnectorId, rawStepInput): Promise<NativeConnectorStatus> => {
      const connectorId = NativeConnectorIdSchema.parse(rawConnectorId);
      const stepInput = ConnectorAuthStepInputSchema.parse(rawStepInput);
      if (!connectorRegistry) {
        return {
          connectorId,
          state: 'error',
          accountLabel: null,
          username: null,
          linkedServiceId: null,
          lastSyncAt: null,
          error: 'Connector registry is not initialized.',
        };
      }
      if (typeof connectorRegistry.submitAuthStep === 'function') {
        return connectorRegistry.submitAuthStep(connectorId, stepInput);
      }
      return {
        connectorId,
        state: 'error',
        accountLabel: null,
        username: null,
        linkedServiceId: null,
        lastSyncAt: null,
        error: `Interactive auth step is not supported for ${connectorId}.`,
      };
    },
  );

  handle(
    IPC_CHANNELS.CONNECTORS_DISCONNECT,
    async (_event, rawConnectorId): Promise<NativeConnectorStatus> => {
      const connectorId = NativeConnectorIdSchema.parse(rawConnectorId);
      if (!connectorRegistry) {
        return {
          connectorId,
          state: 'disconnected',
          accountLabel: null,
          username: null,
          linkedServiceId: null,
          lastSyncAt: null,
          error: null,
        };
      }
      return connectorRegistry.disconnect(connectorId);
    },
  );

  handle(IPC_CHANNELS.CONNECTORS_THREADS, (_event, rawConnectorId) => {
    const connectorId = NativeConnectorIdSchema.optional().parse(rawConnectorId);
    return connectorRegistry ? connectorRegistry.listThreads(connectorId) : [];
  });

  handle(IPC_CHANNELS.CONNECTORS_MESSAGES, (_event, rawConnectorId, rawChatId, rawLimit) => {
    const connectorId = NativeConnectorIdSchema.parse(rawConnectorId);
    const chatId = NonEmptyIdSchema.parse(rawChatId);
    const limit = NativeMessagesLimitSchema.parse(rawLimit);
    return connectorRegistry ? connectorRegistry.listMessages(connectorId, chatId, limit) : [];
  });

  handle(
    IPC_CHANNELS.CONNECTORS_SEND_MESSAGE,
    async (_event, rawConnectorId, rawChatId, rawText): Promise<ActionResult> => {
      const connectorId = NativeConnectorIdSchema.parse(rawConnectorId);
      const chatId = NonEmptyIdSchema.parse(rawChatId);
      const text = NativeMessageTextSchema.parse(rawText);
      if (!connectorRegistry) {
        return { ok: false, error: 'Connector registry is not initialized.' };
      }
      return connectorRegistry.sendMessage(connectorId, chatId, text);
    },
  );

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
    searchStore?.clearNotifications();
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

  handle(IPC_CHANNELS.LAN_START, async () => {
    if (configStore.get().settings.lanSyncEnabled !== true) {
      return lanSyncServer ? lanSyncServer.getStatus() : createStoppedLanStatus();
    }
    return lanSyncServer ? lanSyncServer.start() : createStoppedLanStatus();
  });
  handle(IPC_CHANNELS.LAN_STOP, async () =>
    lanSyncServer ? lanSyncServer.stop() : createStoppedLanStatus(),
  );
  handle(IPC_CHANNELS.LAN_STATUS, () =>
    lanSyncServer ? lanSyncServer.getStatus() : createStoppedLanStatus(),
  );
  handle(IPC_CHANNELS.LAN_CAPTURE_LOGIN_QR, async (_event, rawServiceId) => {
    const serviceId = NonEmptyIdSchema.parse(rawServiceId);
    return viewManager.captureServiceLoginQr(serviceId);
  });

  // --- Process Metrics domain ---
  handle(IPC_CHANNELS.METRICS_GET, () => metricsMonitor?.getSnapshot() ?? {});

  // --- Site Permissions domain ---
  handle(IPC_CHANNELS.PERMISSIONS_LIST, () => permissionStore?.list() ?? []);

  handle(IPC_CHANNELS.PERMISSIONS_REVOKE, (_event, rawOrigin, rawPermission) => {
    const origin = PermissionOriginSchema.parse(rawOrigin);
    const permission = SensitivePermissionTypeSchema.parse(rawPermission);
    return permissionStore ? permissionStore.revoke(origin, permission) : [];
  });

  handle(IPC_CHANNELS.PERMISSIONS_CLEAR, () => {
    permissionStore?.clear();
  });

  // --- Auto-Updater domain ---
  const createUnsupportedUpdaterStatus = (): UpdaterStatus => ({
    state: 'unsupported',
    currentVersion: '0.0.0',
    availableVersion: null,
    progressPercent: null,
    message: 'Auto-updater is not initialized.',
    checkedAt: null,
  });

  handle(IPC_CHANNELS.UPDATER_STATUS, () =>
    updateManager ? updateManager.getStatus() : createUnsupportedUpdaterStatus(),
  );

  handle(IPC_CHANNELS.UPDATER_CHECK, async () =>
    updateManager ? updateManager.checkForUpdates() : createUnsupportedUpdaterStatus(),
  );

  handle(IPC_CHANNELS.UPDATER_DOWNLOAD, async () =>
    updateManager ? updateManager.downloadUpdate() : createUnsupportedUpdaterStatus(),
  );

  handle(IPC_CHANNELS.UPDATER_INSTALL, () => {
    updateManager?.quitAndInstall();
  });

  // --- Proxy domain ---
  handle(
    IPC_CHANNELS.PROXY_TEST,
    async (_event, rawProxy, rawTargetUrl): Promise<ProxyTestResult> => {
      const proxy = ProxyConfigSchema.parse(rawProxy);
      const targetUrl = z
        .string()
        .refine(isSafeHttpUrl, { message: 'Target URL must be a valid HTTP(S) URL' })
        .optional()
        .parse(rawTargetUrl);
      if (!proxyManager) {
        return { ok: false, error: 'Proxy manager is not initialized.' };
      }
      return proxyManager.testConnection(proxy, targetUrl);
    },
  );

  handle(IPC_CHANNELS.DISPLAY_MEDIA_RESPOND, (_event, rawResponse): boolean => {
    const response = DisplayMediaPickerResponseSchema.parse(rawResponse);
    return displayMediaManager ? displayMediaManager.resolveRequest(response) : false;
  });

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
