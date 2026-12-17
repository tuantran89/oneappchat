import { contextBridge, ipcRenderer, webUtils } from 'electron';
import type { IpcRenderer, IpcRendererEvent } from 'electron';
import { IPC_CHANNELS } from '@onechat/shared/channels';
import type {
  AppConfig,
  BadgeMap,
  ConnectorAuthStepInput,
  DisplayMediaPickerRequest,
  DisplayMediaPickerResponse,
  DownloadRecord,
  FindInPageOptions,
  HibernationMap,
  InternalUrlRoutedPayload,
  LanSyncStatus,
  MediaStateMap,
  NativeChatMessage,
  NativeConnectorId,
  NativeConnectorStatus,
  NotificationRecord,
  OneChatApi,
  ProxyConfig,
  SensitivePermissionType,
  ServiceMetricsMap,
  SharedShelfItem,
  ShortcutCommand,
  TelegramConnectorConfigInput,
  Unsubscribe,
  UpdaterStatus,
  ViewportBounds,
} from '@onechat/shared';

type MinimalIpcRenderer = Pick<IpcRenderer, 'invoke' | 'send' | 'on' | 'removeListener'>;

/**
 * Subscribe to a main-to-renderer IPC event channel without exposing the raw IpcRendererEvent.
 *
 * @param ipc - Electron ipcRenderer instance.
 * @param channel - Whitelisted IPC channel name.
 * @param listener - Callback receiving only the event payload.
 * @returns Unsubscribe cleanup function.
 */
function subscribeChannel<T>(
  ipc: MinimalIpcRenderer,
  channel: string,
  listener: (payload: T) => void,
): Unsubscribe {
  const wrapped = (_event: IpcRendererEvent, payload: T): void => {
    listener(payload);
  };
  ipc.on(channel, wrapped);
  return () => {
    ipc.removeListener(channel, wrapped);
  };
}

/**
 * Construct the strictly typed OneChatApi bridge backed by whitelisted IPC channels.
 *
 * @param ipc - Electron ipcRenderer instance (injectable for unit testing).
 * @returns Clean OneChatApi object with zero raw ipcRenderer exposure.
 */
export function createShellApi(ipc: MinimalIpcRenderer = ipcRenderer): OneChatApi {
  return {
    config: {
      get: () => ipc.invoke(IPC_CHANNELS.CONFIG_GET),
      save: (config: AppConfig) => ipc.invoke(IPC_CHANNELS.CONFIG_SAVE, config),
      exportBackup: () => ipc.invoke(IPC_CHANNELS.CONFIG_EXPORT_BACKUP),
      importBackup: () => ipc.invoke(IPC_CHANNELS.CONFIG_IMPORT_BACKUP),
    },
    views: {
      setBounds: (
        primary: ViewportBounds | null,
        secondary?: ViewportBounds | null,
        tertiary?: ViewportBounds | null,
      ) => ipc.invoke(IPC_CHANNELS.VIEWS_SET_BOUNDS, primary, secondary ?? null, tertiary ?? null),
      setOverlayActive: (active: boolean) =>
        ipc.invoke(IPC_CHANNELS.VIEWS_SET_OVERLAY_ACTIVE, active),
      activate: (
        primaryServiceId: string | null,
        secondaryServiceId?: string | null,
        tertiaryServiceId?: string | null,
      ) =>
        ipc.invoke(
          IPC_CHANNELS.VIEWS_ACTIVATE,
          primaryServiceId,
          secondaryServiceId ?? null,
          tertiaryServiceId ?? null,
        ),
      reload: (serviceId: string, hard = false) =>
        ipc.invoke(IPC_CHANNELS.VIEWS_RELOAD, serviceId, hard),
      resetSession: (serviceId: string) => ipc.invoke(IPC_CHANNELS.VIEWS_RESET_SESSION, serviceId),
      hibernate: (serviceId: string) => ipc.invoke(IPC_CHANNELS.VIEWS_HIBERNATE, serviceId),
      wake: (serviceId: string) => ipc.invoke(IPC_CHANNELS.VIEWS_WAKE, serviceId),
      setZoom: (serviceId: string, zoomFactor: number) =>
        ipc.invoke(IPC_CHANNELS.VIEWS_SET_ZOOM, serviceId, zoomFactor),
      setAudioMuted: (serviceId: string, muted: boolean) =>
        ipc.invoke(IPC_CHANNELS.VIEWS_SET_AUDIO_MUTED, serviceId, muted),
      setCustomCss: (serviceId: string, css: string) =>
        ipc.invoke(IPC_CHANNELS.VIEWS_SET_CUSTOM_CSS, serviceId, css),
      findInPage: (serviceId: string, query: string, options?: FindInPageOptions) =>
        ipc.invoke(IPC_CHANNELS.VIEWS_FIND_IN_PAGE, serviceId, query, options),
      stopFindInPage: (serviceId: string) =>
        ipc.invoke(IPC_CHANNELS.VIEWS_STOP_FIND_IN_PAGE, serviceId),
      insertText: (serviceId: string, text: string) =>
        ipc.invoke(IPC_CHANNELS.VIEWS_INSERT_TEXT, serviceId, text),
      capturePreviews: () => ipc.invoke(IPC_CHANNELS.VIEWS_CAPTURE_PREVIEW),
      reloadFailed: () => ipc.invoke(IPC_CHANNELS.VIEWS_RELOAD_FAILED),
      openInBrowser: (serviceId: string) =>
        ipc.invoke(IPC_CHANNELS.VIEWS_OPEN_IN_BROWSER, serviceId),
    },
    shelf: {
      list: () => ipc.invoke(IPC_CHANNELS.SHELF_LIST),
      addLocalFiles: (filePaths?: string[]) =>
        ipc.invoke(IPC_CHANNELS.SHELF_ADD_LOCAL_FILES, filePaths),
      getPathForFile: (file: File) => {
        if (webUtils && typeof webUtils.getPathForFile === 'function') {
          try {
            return webUtils.getPathForFile(file);
          } catch {
            return '';
          }
        }
        return '';
      },
      copyToClipboard: (itemId: string) => ipc.invoke(IPC_CHANNELS.SHELF_COPY_TO_CLIPBOARD, itemId),
      pasteToService: (itemId: string, serviceId: string) =>
        ipc.invoke(IPC_CHANNELS.SHELF_PASTE_TO_SERVICE, itemId, serviceId),
      removeItem: (itemId: string) => ipc.invoke(IPC_CHANNELS.SHELF_REMOVE_ITEM, itemId),
      clear: () => ipc.invoke(IPC_CHANNELS.SHELF_CLEAR),
      startDrag: (itemId: string) => {
        ipc.send(IPC_CHANNELS.SHELF_START_DRAG, itemId);
      },
      captureClipboard: () => ipc.invoke(IPC_CHANNELS.SHELF_CAPTURE_CLIPBOARD),
      broadcastToServices: (itemId: string, serviceIds: string[]) =>
        ipc.invoke(IPC_CHANNELS.SHELF_BROADCAST, itemId, serviceIds),
    },
    search: {
      query: (q: string, limit?: number) => ipc.invoke(IPC_CHANNELS.SEARCH_QUERY, q, limit),
    },
    connectors: {
      getStatuses: () => ipc.invoke(IPC_CHANNELS.CONNECTORS_STATUS),
      connectTelegram: (input: TelegramConnectorConfigInput) =>
        ipc.invoke(IPC_CHANNELS.CONNECTORS_CONNECT_TELEGRAM, input),
      connect: (connectorId: NativeConnectorId, input: unknown) =>
        ipc.invoke(IPC_CHANNELS.CONNECTORS_CONNECT, connectorId, input),
      submitAuthStep: (connectorId: NativeConnectorId, input: ConnectorAuthStepInput) =>
        ipc.invoke(IPC_CHANNELS.CONNECTORS_AUTH_STEP, connectorId, input),
      disconnect: (connectorId: NativeConnectorId) =>
        ipc.invoke(IPC_CHANNELS.CONNECTORS_DISCONNECT, connectorId),
      listThreads: (connectorId?: NativeConnectorId) =>
        ipc.invoke(IPC_CHANNELS.CONNECTORS_THREADS, connectorId),
      listMessages: (connectorId: NativeConnectorId, chatId: string, limit?: number) =>
        ipc.invoke(IPC_CHANNELS.CONNECTORS_MESSAGES, connectorId, chatId, limit),
      sendMessage: (connectorId: NativeConnectorId, chatId: string, text: string) =>
        ipc.invoke(IPC_CHANNELS.CONNECTORS_SEND_MESSAGE, connectorId, chatId, text),
    },
    notifications: {
      list: () => ipc.invoke(IPC_CHANNELS.NOTIFICATIONS_LIST),
      markAllRead: () => ipc.invoke(IPC_CHANNELS.NOTIFICATIONS_MARK_ALL_READ),
      clear: () => ipc.invoke(IPC_CHANNELS.NOTIFICATIONS_CLEAR),
    },
    downloads: {
      list: () => ipc.invoke(IPC_CHANNELS.DOWNLOADS_LIST),
      showInFolder: (downloadId: string) =>
        ipc.invoke(IPC_CHANNELS.DOWNLOADS_SHOW_IN_FOLDER, downloadId),
      openFile: (downloadId: string) => ipc.invoke(IPC_CHANNELS.DOWNLOADS_OPEN_FILE, downloadId),
    },
    security: {
      isLockRequired: () => ipc.invoke(IPC_CHANNELS.SECURITY_IS_LOCK_REQUIRED),
      setPin: (pin: string) => ipc.invoke(IPC_CHANNELS.SECURITY_SET_PIN, pin),
      disablePin: (currentPin: string) => ipc.invoke(IPC_CHANNELS.SECURITY_DISABLE_PIN, currentPin),
      unlock: (pin: string) => ipc.invoke(IPC_CHANNELS.SECURITY_UNLOCK, pin),
      lockNow: () => ipc.invoke(IPC_CHANNELS.SECURITY_LOCK_NOW),
    },
    lan: {
      start: () => ipc.invoke(IPC_CHANNELS.LAN_START),
      stop: () => ipc.invoke(IPC_CHANNELS.LAN_STOP),
      getStatus: () => ipc.invoke(IPC_CHANNELS.LAN_STATUS),
      captureLoginQr: (serviceId: string) =>
        ipc.invoke(IPC_CHANNELS.LAN_CAPTURE_LOGIN_QR, serviceId),
    },
    metrics: {
      get: () => ipc.invoke(IPC_CHANNELS.METRICS_GET),
    },
    permissions: {
      list: () => ipc.invoke(IPC_CHANNELS.PERMISSIONS_LIST),
      revoke: (origin: string, permission: SensitivePermissionType) =>
        ipc.invoke(IPC_CHANNELS.PERMISSIONS_REVOKE, origin, permission),
      clear: () => ipc.invoke(IPC_CHANNELS.PERMISSIONS_CLEAR),
    },
    updater: {
      getStatus: () => ipc.invoke(IPC_CHANNELS.UPDATER_STATUS),
      check: () => ipc.invoke(IPC_CHANNELS.UPDATER_CHECK),
      download: () => ipc.invoke(IPC_CHANNELS.UPDATER_DOWNLOAD),
      install: () => ipc.invoke(IPC_CHANNELS.UPDATER_INSTALL),
    },
    proxy: {
      test: (proxy: ProxyConfig, targetUrl?: string) =>
        ipc.invoke(IPC_CHANNELS.PROXY_TEST, proxy, targetUrl),
    },
    displayMedia: {
      respond: (response: DisplayMediaPickerResponse) =>
        ipc.invoke(IPC_CHANNELS.DISPLAY_MEDIA_RESPOND, response),
    },
    events: {
      onBadgesUpdated: (listener: (badges: BadgeMap) => void) =>
        subscribeChannel(ipc, IPC_CHANNELS.EVENT_BADGES_UPDATED, listener),
      onHibernationChanged: (listener: (hibernated: HibernationMap) => void) =>
        subscribeChannel(ipc, IPC_CHANNELS.EVENT_HIBERNATION_CHANGED, listener),
      onMediaStateChanged: (listener: (media: MediaStateMap) => void) =>
        subscribeChannel(ipc, IPC_CHANNELS.EVENT_MEDIA_STATE_CHANGED, listener),
      onNotificationNew: (listener: (record: NotificationRecord) => void) =>
        subscribeChannel(ipc, IPC_CHANNELS.EVENT_NOTIFICATION_NEW, listener),
      onShelfUpdated: (listener: (items: SharedShelfItem[]) => void) =>
        subscribeChannel(ipc, IPC_CHANNELS.EVENT_SHELF_UPDATED, listener),
      onDownloadUpdated: (listener: (downloads: DownloadRecord[]) => void) =>
        subscribeChannel(ipc, IPC_CHANNELS.EVENT_DOWNLOAD_UPDATED, listener),
      onShortcutCommand: (listener: (command: ShortcutCommand) => void) =>
        subscribeChannel(ipc, IPC_CHANNELS.EVENT_SHORTCUT_COMMAND, listener),
      onLanStatusChanged: (listener: (status: LanSyncStatus) => void) =>
        subscribeChannel(ipc, IPC_CHANNELS.EVENT_LAN_STATUS_CHANGED, listener),
      onMetricsUpdated: (listener: (metrics: ServiceMetricsMap) => void) =>
        subscribeChannel(ipc, IPC_CHANNELS.EVENT_METRICS_UPDATED, listener),
      onUpdaterStatusChanged: (listener: (status: UpdaterStatus) => void) =>
        subscribeChannel(ipc, IPC_CHANNELS.EVENT_UPDATER_STATUS, listener),
      onInternalUrlRouted: (listener: (payload: InternalUrlRoutedPayload) => void) =>
        subscribeChannel(ipc, IPC_CHANNELS.EVENT_INTERNAL_URL_ROUTED, listener),
      onServiceLoadFailureChanged: (listener) =>
        subscribeChannel(ipc, IPC_CHANNELS.EVENT_SERVICE_LOAD_FAILURE_CHANGED, listener),
      onServiceLoadingChanged: (listener) =>
        subscribeChannel(ipc, IPC_CHANNELS.EVENT_SERVICE_LOADING_CHANGED, listener),
      onServiceFocused: (listener) =>
        subscribeChannel(ipc, IPC_CHANNELS.EVENT_SERVICE_FOCUSED, listener),
      onServiceLoadPhase: (listener) =>
        subscribeChannel(ipc, IPC_CHANNELS.EVENT_SERVICE_LOAD_PHASE, listener),
      onPaneFocused: (listener) => subscribeChannel(ipc, IPC_CHANNELS.EVENT_PANE_FOCUSED, listener),
      onPlaySound: (listener) => subscribeChannel(ipc, IPC_CHANNELS.EVENT_PLAY_SOUND, listener),
      onServiceIconUpdated: (listener) =>
        subscribeChannel(ipc, IPC_CHANNELS.EVENT_SERVICE_ICON_UPDATED, listener),
      onDisplayMediaPickerRequest: (listener: (payload: DisplayMediaPickerRequest) => void) =>
        subscribeChannel(ipc, IPC_CHANNELS.EVENT_DISPLAY_MEDIA_PICKER, listener),
      onBroadcastMediaPrompt: (listener: (item: SharedShelfItem) => void) =>
        subscribeChannel(ipc, IPC_CHANNELS.EVENT_BROADCAST_MEDIA_PROMPT, listener),
      onConnectorStatusChanged: (listener: (status: NativeConnectorStatus) => void) =>
        subscribeChannel(ipc, IPC_CHANNELS.EVENT_CONNECTOR_STATUS, listener),
      onConnectorMessageNew: (listener: (message: NativeChatMessage) => void) =>
        subscribeChannel(ipc, IPC_CHANNELS.EVENT_CONNECTOR_MESSAGE, listener),
    },
  };
}

if (contextBridge && typeof contextBridge.exposeInMainWorld === 'function') {
  contextBridge.exposeInMainWorld('onechat', createShellApi());
}
