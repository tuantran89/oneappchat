import { create } from 'zustand';
import {
  createDefaultConfig,
  focusServiceInWorkspace,
  getRecipe,
  type AppConfig,
  type AppSettings,
  type BadgeCount,
  type BroadcastShelfResult,
  type ConnectorAuthStepInput,
  type DesktopLoginQrSnapshot,
  type DisplayMediaPickerRequest,
  type DownloadRecord,
  type ExportBackupResult,
  type ImportBackupResult,
  type LanSyncStatus,
  type LocalSearchHit,
  type NativeChatMessage,
  type NativeChatThread,
  type NativeConnectorId,
  type NativeConnectorStatus,
  type NotificationRecord,
  type OriginPermissionRecord,
  type ProxyConfig,
  type ProxyTestResult,
  type RecipeId,
  type SensitivePermissionType,
  type ServiceInstance,
  type ServiceMetricsMap,
  type ServiceProfileMode,
  type SessionProfile,
  type SharedShelfItem,
  type ShortcutCommand,
  type Snippet,
  type TelegramConnectorConfigInput,
  type TileLayoutPreset,
  type UpdaterStatus,
  type ViewportBounds,
  type Workspace,
  type WorkspaceFocusOverride,
  type WorkspaceSchedule,
  type ServiceLoadFailureInfo,
  type ServiceLoadPhaseId,
} from '@onechat/shared';
import { getBridge } from '../lib/bridge';
import {
  assignServiceToPane,
  getVisiblePaneIds,
  resolveTargetServiceId,
  type PaneSlot,
} from '../lib/panes';
import { playNotificationSound } from '../lib/sounds';
import { translate, type TranslationKey } from '../lib/translations';
import { clampZoomFactor, computeDndUntil, createId, stepZoomFactor } from '../lib/utils';

export type DrawerType = 'shelf' | 'notifications' | 'snippets' | 'nativeInbox' | null;
export type ModalType =
  | 'quickSwitcher'
  | 'serviceCatalog'
  | 'settings'
  | 'help'
  | 'phoneLink'
  | 'broadcastMedia'
  | 'displayMediaPicker'
  | 'onboarding'
  | 'messageSearch'
  | null;
export type SettingsTabType = 'security' | 'general' | 'notifications' | 'backup';
export type RendererShortcutCommand =
  ShortcutCommand | 'toggle-privacy-blur' | `switch-service:${number}`;

/** Default stopped status for Desktop LAN QR Sync. */
export const DEFAULT_LAN_STATUS: LanSyncStatus = {
  running: false,
  port: null,
  hosts: [],
  pairingPayload: null,
  qrSvg: null,
  pairedClientsCount: 0,
  expiresAt: null,
};

export interface AddServiceInput {
  recipeId: RecipeId;
  name: string;
  url: string;
  hibernationMinutes: number;
  customCss: string;
  profileMode?: ServiceProfileMode;
  profileId?: string | null;
  proxy?: ProxyConfig;
  disableInternalRouting?: boolean;
}

export interface AppStoreState {
  config: AppConfig;
  initialized: boolean;
  badges: Record<string, BadgeCount>;
  sleepingIds: string[];
  activeAudioIds: string[];
  notifications: NotificationRecord[];
  shelfItems: SharedShelfItem[];
  downloads: DownloadRecord[];
  serviceMetrics: ServiceMetricsMap;
  serviceLoadErrors: Record<string, boolean>;
  /** Classified reason for each failed service load (shown on the pane error card). */
  serviceLoadErrorReasons: Record<string, ServiceLoadFailureInfo>;
  loadingServiceIds: Record<string, boolean>;
  /** Latest coarse page-load phase per service, driving the pane progress bar. */
  serviceLoadPhases: Record<string, ServiceLoadPhaseId>;
  /** Service id of the pane the user last clicked; toolbar actions target it while visible. */
  focusedServiceId: string | null;
  /** True while the shell reports no network connection. */
  isOffline: boolean;
  /** Service being dragged from the sidebar onto a pane drop zone. */
  draggingServiceId: string | null;
  /** Per-service time of the last direct unread increase (drives the sidebar nudge). */
  badgePulseAt: Record<string, number>;
  originPermissions: OriginPermissionRecord[];
  updaterStatus: UpdaterStatus | null;
  lanStatus: LanSyncStatus;
  loginQrSnapshot: DesktopLoginQrSnapshot | null;
  loginQrLoading: boolean;
  ftsHits: LocalSearchHit[];
  broadcastShelfItem: SharedShelfItem | null;
  displayMediaRequest: DisplayMediaPickerRequest | null;
  connectorStatuses: NativeConnectorStatus[];
  nativeThreads: NativeChatThread[];
  activeNativeChatId: string | null;
  activeNativeConnectorId: NativeConnectorId | null;
  nativeMessages: NativeChatMessage[];
  viewPreviews: Record<string, string>;
  isLocked: boolean;
  isPrivacyBlurred: boolean;
  activeDrawer: DrawerType;
  activeModal: ModalType;
  settingsTab: SettingsTabType;
  contextMenuServiceId: string | null;
  workspacePopoverId: string | null;
  isAddWorkspaceOpen: boolean;
  isLayoutPopoverOpen: boolean;
  isSidebarMoreOpen: boolean;
  isToolbarMoreOpen: boolean;
  editingServiceId: string | null;
  findBarOpen: boolean;
  findQuery: string;
  toastMessage: string | null;

  init: () => Promise<() => void>;
  showToast: (message: string | null) => void;

  // Pane focus, connectivity and layout helpers
  setFocusedPane: (serviceId: string | null) => void;
  setDraggingService: (serviceId: string | null) => void;
  getTargetServiceId: () => string | null;
  setOffline: (offline: boolean) => Promise<void>;
  assignServiceToPane: (serviceId: string, pane: PaneSlot) => Promise<void>;
  resetSplitRatio: (target: 'primary' | 'secondary') => Promise<void>;
  reorderWorkspaces: (orderedIds: string[]) => Promise<void>;
  completeOnboarding: (input: { language: 'en' | 'vi'; recipeIds: RecipeId[] }) => Promise<void>;

  // Workspace actions
  switchWorkspace: (workspaceId: string) => Promise<void>;
  addWorkspace: (name: string, icon: string) => Promise<void>;
  renameWorkspace: (workspaceId: string, name: string, icon?: string) => Promise<void>;
  deleteWorkspace: (workspaceId: string) => Promise<void>;
  toggleWorkspaceMute: (workspaceId: string) => Promise<void>;
  updateWorkspaceSchedule: (workspaceId: string, schedule: WorkspaceSchedule) => Promise<void>;
  setWorkspaceFocusOverride: (
    workspaceId: string,
    override: WorkspaceFocusOverride,
  ) => Promise<void>;

  // Session Profiles & Proxy
  addSessionProfile: (name: string, color?: string, proxy?: ProxyConfig) => Promise<void>;
  updateSessionProfile: (profileId: string, patch: Partial<SessionProfile>) => Promise<void>;
  deleteSessionProfile: (profileId: string) => Promise<void>;
  testProxy: (proxy: ProxyConfig, targetUrl?: string) => Promise<ProxyTestResult>;

  // Service & Split View / Tiling actions
  selectService: (serviceId: string, asSplitPane?: boolean) => Promise<void>;
  reorderWorkspaceServices: (workspaceId: string, orderedIds: string[]) => Promise<void>;
  addService: (input: AddServiceInput) => Promise<void>;
  updateService: (serviceId: string, patch: Partial<ServiceInstance>) => Promise<void>;
  /** Sets the idle time of every app, except the ones set to never sleep (0 minutes). */
  applyHibernationMinutesToAll: (minutes: number) => Promise<void>;
  deleteService: (serviceId: string) => Promise<void>;
  toggleSplitView: () => Promise<void>;
  setSplitService: (serviceId: string | null) => Promise<void>;
  previewSplitRatio: (ratio: number) => void;
  setSplitRatio: (ratio: number) => Promise<void>;
  swapSplitPanes: () => Promise<void>;
  setTileLayout: (layout: TileLayoutPreset, workspaceId?: string) => Promise<void>;
  setTertiaryService: (serviceId: string | null) => Promise<void>;
  previewSecondarySplitRatio: (ratio: number) => void;
  setSecondarySplitRatio: (ratio: number) => Promise<void>;
  toggleSidebarCollapsed: () => Promise<void>;
  dismissSplitHint: () => Promise<void>;
  reloadService: (serviceId: string, ignoreCache?: boolean) => Promise<void>;
  resetServiceSession: (serviceId: string) => Promise<void>;
  hibernateService: (serviceId: string) => Promise<void>;
  wakeService: (serviceId: string) => Promise<void>;
  setServiceZoom: (serviceId: string, factor: number) => Promise<void>;
  toggleServiceMute: (serviceId: string) => Promise<void>;

  // Find in page
  setFindBarOpen: (open: boolean) => void;
  setFindQuery: (query: string) => void;
  findNext: (forward?: boolean) => Promise<void>;
  stopFind: () => Promise<void>;

  // Drawers, Popovers & Modals
  toggleDrawer: (drawer: Exclude<DrawerType, null>) => void;
  setActiveDrawerTab: (drawer: DrawerType) => void;
  closeDrawer: () => void;
  openModal: (modal: Exclude<ModalType, null>, editingServiceId?: string | null) => void;
  openSettingsTab: (tab: SettingsTabType) => void;
  setSettingsTab: (tab: SettingsTabType) => void;
  closeModal: () => void;
  setContextMenuServiceId: (serviceId: string | null) => void;
  setWorkspacePopoverId: (workspaceId: string | null) => void;
  setAddWorkspaceOpen: (open: boolean) => void;
  setLayoutPopoverOpen: (open: boolean) => void;
  setSidebarMoreOpen: (open: boolean) => void;
  setToolbarMoreOpen: (open: boolean) => void;
  closeAllPopovers: () => void;

  // DND, Settings & Backup
  toggleGlobalDnd: () => Promise<void>;
  setTimedDnd: (preset: 'off' | '30m' | '1h' | 'tomorrow') => Promise<void>;
  updateSettings: (patch: Partial<AppSettings>) => Promise<void>;
  exportBackup: () => Promise<ExportBackupResult>;
  importBackup: () => Promise<ImportBackupResult>;

  // Security & Privacy
  togglePrivacyBlur: () => void;
  setPin: (pin: string) => Promise<boolean>;
  disablePin: (currentPin: string) => Promise<boolean>;
  unlockApp: (pin: string) => Promise<boolean>;
  lockApp: () => Promise<void>;
  revokeOriginPermission: (origin: string, permission: SensitivePermissionType) => Promise<void>;
  clearOriginPermissions: () => Promise<void>;

  // Auto-Updater
  checkForUpdates: () => Promise<void>;
  downloadUpdate: () => Promise<void>;
  installUpdate: () => Promise<void>;

  // Shared Files & Photos Shelf
  addLocalFilesToShelf: (filePaths?: string[]) => Promise<void>;
  copyShelfItem: (itemId: string) => Promise<boolean>;
  pasteShelfItem: (itemId: string, targetServiceId: string) => Promise<boolean>;
  removeShelfItem: (itemId: string) => Promise<void>;
  clearShelf: () => Promise<void>;
  startShelfDrag: (itemId: string) => void;
  captureClipboardToShelf: () => Promise<void>;
  openBroadcastModal: (item: SharedShelfItem) => void;
  broadcastMediaToServices: (itemId: string, serviceIds: string[]) => Promise<BroadcastShelfResult>;

  // Screen & Window Sharing Picker
  respondDisplayMediaPicker: (sourceId: string | null, shareAudio: boolean) => Promise<void>;

  // SQLite FTS5 Search & Unified Native Connectors
  runLocalSearch: (query: string) => Promise<void>;
  connectTelegramNative: (input: TelegramConnectorConfigInput) => Promise<NativeConnectorStatus>;
  connectNativeConnector: (
    connectorId: NativeConnectorId,
    input: unknown,
  ) => Promise<NativeConnectorStatus>;
  submitConnectorAuthStep: (
    connectorId: NativeConnectorId,
    input: ConnectorAuthStepInput,
  ) => Promise<NativeConnectorStatus>;
  disconnectNativeConnector: (connectorId: NativeConnectorId) => Promise<void>;
  selectNativeThread: (chatId: string, connectorId?: NativeConnectorId) => Promise<void>;
  sendNativeReply: (
    chatId: string,
    text: string,
    connectorId?: NativeConnectorId,
  ) => Promise<boolean>;

  // Android LAN QR Sync & Phone Link Relay
  startLanSync: () => Promise<void>;
  stopLanSync: () => Promise<void>;
  captureActiveServiceLoginQr: () => Promise<void>;

  // Notifications
  markAllNotificationsRead: () => Promise<void>;
  clearNotifications: () => Promise<void>;
  jumpToNotification: (record: NotificationRecord) => Promise<void>;

  // Quick Snippets
  addSnippet: (title: string, content: string) => Promise<void>;
  deleteSnippet: (snippetId: string) => Promise<void>;
  insertSnippet: (content: string) => Promise<void>;

  // Downloads
  openDownload: (downloadId: string) => Promise<void>;
  showDownloadInFolder: (downloadId: string) => Promise<void>;

  // Native WebContentsView layout sync
  syncViewportBounds: (
    primary: ViewportBounds | null,
    secondary?: ViewportBounds | null,
    tertiary?: ViewportBounds | null,
  ) => Promise<void>;
  syncOverlayState: () => Promise<void>;
  handleShortcutCommand: (command: RendererShortcutCommand) => Promise<void>;
}

/**
 * Helper returning the active workspace from an AppConfig.
 */
export function getActiveWorkspace(config: AppConfig): Workspace | undefined {
  return config.workspaces.find((ws) => ws.id === config.activeWorkspaceId) ?? config.workspaces[0];
}

/**
 * Helper returning ordered services belonging to a workspace.
 */
export function getWorkspaceServices(config: AppConfig, workspaceId: string): ServiceInstance[] {
  return config.services
    .filter((svc) => svc.workspaceId === workspaceId)
    .sort((a, b) => a.order - b.order);
}

/**
 * Resolves the effective tile layout preset for a workspace, staying backward-compatible
 * with workspaces that only persisted `splitServiceId`.
 */
export function resolveEffectiveTileLayout(workspace: Workspace | undefined): TileLayoutPreset {
  if (!workspace) {
    return 'single';
  }
  return workspace.tileLayout ?? (workspace.splitServiceId ? '2-col' : 'single');
}

/**
 * Returns true when a tile layout preset requires three distinct panes.
 */
export function isThreePaneLayout(layout: TileLayoutPreset): boolean {
  return (
    layout === '3-col' ||
    layout === 'main-left-2' ||
    layout === 'main-right-2' ||
    layout === '2-top-1-bottom'
  );
}

async function activateWorkspaceViews(config: AppConfig): Promise<void> {
  const ws = getActiveWorkspace(config);
  const bridge = getBridge();
  if (!ws) {
    await bridge.views.activate(null, null, null);
    return;
  }
  const layout = resolveEffectiveTileLayout(ws);
  const secondaryId = layout === 'single' ? null : ws.splitServiceId;
  const tertiaryId = isThreePaneLayout(layout) ? (ws.tertiaryServiceId ?? null) : null;
  await bridge.views.activate(ws.activeServiceId, secondaryId, tertiaryId);
}

/**
 * Primary Zustand store managing OneChatApp UI state, native WebContentsView
 * synchronization, drawers, modals, privacy overlays, and IPC actions.
 */
export const useAppStore = create<AppStoreState>((set, get) => {
  let overlaySyncVersion = 0;
  let lastOverlayActive: boolean | null = null;
  let lastOverlayBridge: ReturnType<typeof getBridge> | null = null;
  const localize = (key: TranslationKey): string => translate(get().config.settings.language, key);
  const persistConfig = async (nextConfig: AppConfig, activateViews = false): Promise<void> => {
    set({ config: nextConfig });
    const bridge = getBridge();
    await bridge.config.save(nextConfig);
    if (activateViews) {
      await activateWorkspaceViews(nextConfig);
    }
  };

  return {
    config: createDefaultConfig(),
    initialized: false,
    badges: {},
    sleepingIds: [],
    activeAudioIds: [],
    notifications: [],
    shelfItems: [],
    downloads: [],
    serviceMetrics: {},
    serviceLoadErrors: {},
    serviceLoadErrorReasons: {},
    loadingServiceIds: {},
    serviceLoadPhases: {},
    focusedServiceId: null,
    draggingServiceId: null,
    isOffline: typeof navigator !== 'undefined' && navigator.onLine === false,
    badgePulseAt: {},
    originPermissions: [],
    updaterStatus: null,
    lanStatus: DEFAULT_LAN_STATUS,
    loginQrSnapshot: null,
    loginQrLoading: false,
    ftsHits: [],
    broadcastShelfItem: null,
    displayMediaRequest: null,
    connectorStatuses: [],
    nativeThreads: [],
    activeNativeChatId: null,
    activeNativeConnectorId: null,
    nativeMessages: [],
    viewPreviews: {},
    isLocked: false,
    isPrivacyBlurred: false,
    activeDrawer: null,
    activeModal: null,
    settingsTab: 'security',
    contextMenuServiceId: null,
    workspacePopoverId: null,
    isAddWorkspaceOpen: false,
    isLayoutPopoverOpen: false,
    isSidebarMoreOpen: false,
    isToolbarMoreOpen: false,
    editingServiceId: null,
    findBarOpen: false,
    findQuery: '',
    toastMessage: null,

    showToast(message) {
      set({ toastMessage: message });
    },

    async init() {
      lastOverlayActive = null;
      lastOverlayBridge = null;
      const bridge = getBridge();
      const [
        config,
        notifications,
        shelfItems,
        downloads,
        lockRequired,
        lanStatus,
        serviceMetrics,
        originPermissions,
        updaterStatus,
        connectorStatuses,
        nativeThreads,
      ] = await Promise.all([
        bridge.config.get(),
        bridge.notifications.list(),
        bridge.shelf.list(),
        bridge.downloads.list(),
        bridge.security.isLockRequired(),
        bridge.lan ? bridge.lan.getStatus() : Promise.resolve(DEFAULT_LAN_STATUS),
        bridge.metrics ? bridge.metrics.get() : Promise.resolve({} as ServiceMetricsMap),
        bridge.permissions
          ? bridge.permissions.list()
          : Promise.resolve([] as OriginPermissionRecord[]),
        bridge.updater ? bridge.updater.getStatus() : Promise.resolve(null as UpdaterStatus | null),
        bridge.connectors
          ? bridge.connectors.getStatuses()
          : Promise.resolve([] as NativeConnectorStatus[]),
        bridge.connectors
          ? bridge.connectors.listThreads()
          : Promise.resolve([] as NativeChatThread[]),
      ]);

      set({
        config,
        notifications,
        shelfItems,
        downloads,
        lanStatus,
        serviceMetrics,
        originPermissions,
        updaterStatus,
        connectorStatuses,
        nativeThreads,
        isLocked: lockRequired,
        initialized: true,
      });

      const unsubs = [
        bridge.events.onBadgesUpdated((badges) =>
          set((state) => {
            const now = Date.now();
            let { badgePulseAt } = state;
            Object.entries(badges).forEach(([serviceId, count]) => {
              if (count.direct > (state.badges[serviceId]?.direct ?? 0)) {
                badgePulseAt = { ...badgePulseAt, [serviceId]: now };
              }
            });
            return { badges, badgePulseAt };
          }),
        ),
        bridge.events.onHibernationChanged((hibernatedMap) => {
          const ids = Object.entries(hibernatedMap)
            .filter(([, asleep]) => asleep)
            .map(([id]) => id);
          set({ sleepingIds: ids });
        }),
        bridge.events.onMediaStateChanged((mediaMap) => {
          const ids = Object.entries(mediaMap)
            .filter(([, media]) => media.isAudible)
            .map(([id]) => id);
          set({ activeAudioIds: ids });
        }),
        bridge.events.onNotificationNew((record) => {
          set((state) => ({
            notifications: [record, ...state.notifications].slice(0, 100),
          }));
        }),
        bridge.events.onShelfUpdated((items) => set({ shelfItems: items })),
        bridge.events.onDownloadUpdated((items) => set({ downloads: items })),
        bridge.events.onShortcutCommand((command) => {
          get().handleShortcutCommand(command);
        }),
      ];

      if (bridge.events.onServiceLoadFailureChanged) {
        unsubs.push(
          bridge.events.onServiceLoadFailureChanged(({ serviceId, failed, reason }) => {
            set((state) => {
              const serviceLoadErrors = { ...state.serviceLoadErrors };
              const serviceLoadErrorReasons = { ...state.serviceLoadErrorReasons };
              if (failed) {
                serviceLoadErrors[serviceId] = true;
                if (reason) {
                  serviceLoadErrorReasons[serviceId] = reason;
                }
              } else {
                delete serviceLoadErrors[serviceId];
                delete serviceLoadErrorReasons[serviceId];
              }
              return { serviceLoadErrors, serviceLoadErrorReasons };
            });
          }),
        );
      }

      if (bridge.events.onServiceLoadingChanged) {
        unsubs.push(
          bridge.events.onServiceLoadingChanged(({ serviceId, loading }) => {
            set((state) => {
              const current = Boolean(state.loadingServiceIds[serviceId]);
              if (current === loading) {
                return state;
              }
              const loadingServiceIds = { ...state.loadingServiceIds };
              if (loading) {
                loadingServiceIds[serviceId] = true;
              } else {
                delete loadingServiceIds[serviceId];
              }
              return { loadingServiceIds };
            });
          }),
        );
      }

      await activateWorkspaceViews(config);
      await get().syncOverlayState();

      if (bridge.events.onLanStatusChanged) {
        unsubs.push(
          bridge.events.onLanStatusChanged((nextLanStatus) => {
            set({ lanStatus: nextLanStatus });
          }),
        );
      }

      if (bridge.events.onMetricsUpdated) {
        unsubs.push(
          bridge.events.onMetricsUpdated((nextMetrics) => {
            set({ serviceMetrics: nextMetrics });
          }),
        );
      }

      if (bridge.events.onUpdaterStatusChanged) {
        unsubs.push(
          bridge.events.onUpdaterStatusChanged((nextUpdaterStatus) => {
            const prevState = get().updaterStatus?.state ?? null;
            let nextToast = get().toastMessage;
            if (get().activeModal !== 'settings') {
              if (nextUpdaterStatus.state === 'available' && prevState !== 'available') {
                nextToast = localize('A new update is available.');
              } else if (nextUpdaterStatus.state === 'downloaded' && prevState !== 'downloaded') {
                nextToast = localize('Update downloaded and ready to install.');
              }
            }
            set({ updaterStatus: nextUpdaterStatus, toastMessage: nextToast });
          }),
        );
      }

      if (bridge.events.onServiceLoadPhase) {
        unsubs.push(
          bridge.events.onServiceLoadPhase(({ serviceId, phase }) => {
            set((state) =>
              state.serviceLoadPhases[serviceId] === phase
                ? state
                : { serviceLoadPhases: { ...state.serviceLoadPhases, [serviceId]: phase } },
            );
          }),
        );
      }

      if (bridge.events.onPaneFocused) {
        unsubs.push(
          bridge.events.onPaneFocused(({ serviceId }) => {
            get().setFocusedPane(serviceId);
          }),
        );
      }

      if (bridge.events.onServiceIconUpdated) {
        unsubs.push(
          bridge.events.onServiceIconUpdated(({ serviceId, iconDataUrl }) => {
            set((state) => ({
              config: {
                ...state.config,
                services: state.config.services.map((svc) =>
                  svc.id === serviceId ? { ...svc, iconDataUrl } : svc,
                ),
              },
            }));
          }),
        );
      }

      if (bridge.events.onPlaySound) {
        unsubs.push(
          bridge.events.onPlaySound(({ soundId }) => {
            playNotificationSound(soundId);
          }),
        );
      }

      if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
        const handleOnline = (): void => {
          get().setOffline(false);
        };
        const handleOffline = (): void => {
          get().setOffline(true);
        };
        window.addEventListener('online', handleOnline);
        window.addEventListener('offline', handleOffline);
        unsubs.push(() => {
          window.removeEventListener('online', handleOnline);
          window.removeEventListener('offline', handleOffline);
        });
      }

      if (bridge.events.onServiceFocused) {
        unsubs.push(
          bridge.events.onServiceFocused(({ workspaceId, serviceId }) => {
            set((state) => {
              const targetWs = state.config.workspaces.find((ws) => ws.id === workspaceId);
              if (!targetWs) {
                return state;
              }
              const focused = focusServiceInWorkspace(targetWs, serviceId);
              if (
                state.config.activeWorkspaceId === workspaceId &&
                focused.workspace === targetWs
              ) {
                return state;
              }
              return {
                config: {
                  ...state.config,
                  activeWorkspaceId: workspaceId,
                  workspaces: state.config.workspaces.map((ws) =>
                    ws.id === workspaceId ? focused.workspace : ws,
                  ),
                },
              };
            });
          }),
        );
      }

      if (bridge.events.onInternalUrlRouted) {
        unsubs.push(
          bridge.events.onInternalUrlRouted((payload) => {
            bridge.config
              .get()
              .then((refreshed) => {
                const targetWs = refreshed.workspaces.find(
                  (ws) => ws.id === payload.targetWorkspaceId,
                );
                const nextConfig: AppConfig = targetWs
                  ? {
                      ...refreshed,
                      activeWorkspaceId: payload.targetWorkspaceId,
                      workspaces: refreshed.workspaces.map((ws) =>
                        ws.id === payload.targetWorkspaceId
                          ? focusServiceInWorkspace(ws, payload.targetServiceId).workspace
                          : ws,
                      ),
                    }
                  : refreshed;
                set({
                  config: nextConfig,
                  toastMessage: localize('Opened link in OneChatApp.'),
                });
              })
              .catch(() => {
                set({ toastMessage: localize('Opened link in OneChatApp.') });
              });
          }),
        );
      }

      if (bridge.events.onDisplayMediaPickerRequest) {
        unsubs.push(
          bridge.events.onDisplayMediaPickerRequest((payload) => {
            set({
              displayMediaRequest: payload,
              activeModal: 'displayMediaPicker',
              contextMenuServiceId: null,
              workspacePopoverId: null,
              isAddWorkspaceOpen: false,
              isLayoutPopoverOpen: false,
              isSidebarMoreOpen: false,
              isToolbarMoreOpen: false,
            });
            get().syncOverlayState();
          }),
        );
      }

      if (bridge.events.onBroadcastMediaPrompt) {
        unsubs.push(
          bridge.events.onBroadcastMediaPrompt((item) => {
            set((state) => ({
              shelfItems: state.shelfItems.some((existing) => existing.id === item.id)
                ? state.shelfItems
                : [item, ...state.shelfItems],
              broadcastShelfItem: item,
              activeModal: 'broadcastMedia',
              contextMenuServiceId: null,
            }));
            get().syncOverlayState();
          }),
        );
      }

      if (bridge.events.onConnectorStatusChanged) {
        unsubs.push(
          bridge.events.onConnectorStatusChanged((nextStatus) => {
            set((state) => {
              const exists = state.connectorStatuses.some(
                (entry) => entry.connectorId === nextStatus.connectorId,
              );
              const nextStatuses = exists
                ? state.connectorStatuses.map((entry) =>
                    entry.connectorId === nextStatus.connectorId ? nextStatus : entry,
                  )
                : [...state.connectorStatuses, nextStatus];
              return { connectorStatuses: nextStatuses };
            });
            if (nextStatus.state === 'connected' && bridge.connectors) {
              bridge.connectors
                .listThreads()
                .then((threads) => set({ nativeThreads: threads }))
                .catch(() => undefined);
            }
          }),
        );
      }

      if (bridge.events.onConnectorMessageNew) {
        unsubs.push(
          bridge.events.onConnectorMessageNew((msg) => {
            set((state) => {
              const isSelected = state.activeNativeChatId === msg.chatId;
              const alreadyPresent = state.nativeMessages.some((entry) => entry.id === msg.id);
              return {
                nativeMessages:
                  isSelected && !alreadyPresent
                    ? [...state.nativeMessages, msg]
                    : state.nativeMessages,
              };
            });
            if (bridge.connectors) {
              bridge.connectors
                .listThreads()
                .then((threads) => set({ nativeThreads: threads }))
                .catch(() => undefined);
            }
          }),
        );
      }

      return () => {
        unsubs.forEach((unsub) => unsub());
      };
    },

    async switchWorkspace(workspaceId) {
      const { config } = get();
      if (config.activeWorkspaceId === workspaceId) {
        return;
      }
      const target = config.workspaces.find((ws) => ws.id === workspaceId);
      if (!target) {
        return;
      }
      const nextConfig: AppConfig = {
        ...config,
        activeWorkspaceId: workspaceId,
      };
      set({ focusedServiceId: null });
      await persistConfig(nextConfig, true);
    },

    setFocusedPane(serviceId) {
      if (get().focusedServiceId !== serviceId) {
        set({ focusedServiceId: serviceId });
      }
    },

    setDraggingService(serviceId) {
      if (get().draggingServiceId !== serviceId) {
        set({ draggingServiceId: serviceId });
      }
    },

    getTargetServiceId() {
      const { config, focusedServiceId } = get();
      return resolveTargetServiceId(config, focusedServiceId);
    },

    async setOffline(offline) {
      const wasOffline = get().isOffline;
      if (wasOffline === offline) {
        return;
      }
      set({ isOffline: offline });
      if (!offline && get().config.settings.autoReloadOnReconnect !== false) {
        const reloaded = (await getBridge().views.reloadFailed?.()) ?? [];
        if (reloaded.length > 0) {
          set({ toastMessage: localize('Back online. Reloading apps that failed to load.') });
        }
      }
    },

    async assignServiceToPane(serviceId, pane) {
      const { config } = get();
      const activeWs = getActiveWorkspace(config);
      const service = config.services.find((svc) => svc.id === serviceId);
      if (!activeWs || !service || service.workspaceId !== activeWs.id) {
        return;
      }
      const updated = assignServiceToPane(activeWs, serviceId, pane);
      if (updated === activeWs) {
        return;
      }
      set({ focusedServiceId: serviceId });
      await persistConfig(
        {
          ...config,
          settings: config.settings.splitHintDismissed
            ? config.settings
            : { ...config.settings, splitHintDismissed: true },
          workspaces: config.workspaces.map((ws) => (ws.id === activeWs.id ? updated : ws)),
        },
        true,
      );
    },

    async resetSplitRatio(target) {
      if (target === 'primary') {
        await get().setSplitRatio(0.5);
      } else {
        await get().setSecondarySplitRatio(0.5);
      }
    },

    async reorderWorkspaces(orderedIds) {
      const { config } = get();
      const rank = new Map<string, number>();
      orderedIds.forEach((id, idx) => rank.set(id, idx));
      const sorted = [...config.workspaces].sort((a, b) => {
        const ra = rank.get(a.id) ?? Number.MAX_SAFE_INTEGER;
        const rb = rank.get(b.id) ?? Number.MAX_SAFE_INTEGER;
        return ra !== rb ? ra - rb : a.order - b.order;
      });
      const changed = sorted.some((ws, idx) => ws.order !== idx);
      if (!changed) {
        return;
      }
      const orderMap = new Map(sorted.map((ws, idx) => [ws.id, idx]));
      await persistConfig({
        ...config,
        workspaces: config.workspaces.map((ws) => ({
          ...ws,
          order: orderMap.get(ws.id) ?? ws.order,
        })),
      });
    },

    async completeOnboarding({ language, recipeIds }) {
      const { config } = get();
      const activeWs = getActiveWorkspace(config) ?? config.workspaces[0];
      const now = new Date().toISOString();
      const existingRecipeIds = new Set(
        config.services
          .filter((svc) => svc.workspaceId === activeWs?.id)
          .map((svc) => svc.recipeId),
      );
      const wsServiceCount = config.services.filter(
        (svc) => svc.workspaceId === activeWs?.id,
      ).length;
      const added: ServiceInstance[] = activeWs
        ? recipeIds
            .filter((recipeId) => !existingRecipeIds.has(recipeId))
            .map((recipeId, index) => {
              const recipe = getRecipe(recipeId);
              return {
                id: createId('svc'),
                workspaceId: activeWs.id,
                recipeId,
                name: recipe.name,
                url: recipe.defaultUrl,
                customCss: '',
                isMuted: false,
                audioMuted: false,
                zoomFactor: 1,
                hibernationMinutes: recipe.defaultHibernationMinutes,
                order: wsServiceCount + index,
                createdAt: now,
              };
            })
        : [];
      const services = [...config.services, ...added];
      const workspaces = config.workspaces.map((ws) =>
        ws.id === activeWs?.id && !ws.activeServiceId && added[0]
          ? { ...ws, activeServiceId: added[0].id }
          : ws,
      );
      await persistConfig(
        {
          ...config,
          services,
          workspaces,
          settings: { ...config.settings, language, onboardingCompleted: true },
        },
        true,
      );
    },

    async addWorkspace(name, icon) {
      const trimmed = name.trim();
      if (!trimmed) {
        return;
      }
      const { config } = get();
      const newWorkspace: Workspace = {
        id: createId('ws'),
        name: trimmed,
        icon: icon.trim() || '💬',
        isMuted: false,
        order: config.workspaces.length,
        activeServiceId: null,
        splitServiceId: null,
        splitRatio: 0.5,
      };
      const nextConfig: AppConfig = {
        ...config,
        activeWorkspaceId: newWorkspace.id,
        workspaces: [...config.workspaces, newWorkspace],
      };
      await persistConfig(nextConfig, true);
    },

    async renameWorkspace(workspaceId, name, icon) {
      const trimmed = name.trim();
      if (!trimmed) {
        return;
      }
      const { config } = get();
      const nextConfig: AppConfig = {
        ...config,
        workspaces: config.workspaces.map((ws) =>
          ws.id === workspaceId ? { ...ws, name: trimmed, icon: icon ?? ws.icon } : ws,
        ),
      };
      await persistConfig(nextConfig);
    },

    async deleteWorkspace(workspaceId) {
      const { config } = get();
      if (config.workspaces.length <= 1) {
        return;
      }
      const remainingWorkspaces = config.workspaces.filter((ws) => ws.id !== workspaceId);
      const remainingServices = config.services.filter((svc) => svc.workspaceId !== workspaceId);
      const nextActiveId =
        config.activeWorkspaceId === workspaceId
          ? remainingWorkspaces[0].id
          : config.activeWorkspaceId;

      const nextConfig: AppConfig = {
        ...config,
        activeWorkspaceId: nextActiveId,
        workspaces: remainingWorkspaces,
        services: remainingServices,
      };
      await persistConfig(nextConfig, true);
    },

    async toggleWorkspaceMute(workspaceId) {
      const { config } = get();
      const nextConfig: AppConfig = {
        ...config,
        workspaces: config.workspaces.map((ws) =>
          ws.id === workspaceId ? { ...ws, isMuted: !ws.isMuted } : ws,
        ),
      };
      await persistConfig(nextConfig);
    },

    async updateWorkspaceSchedule(workspaceId, schedule) {
      const { config } = get();
      const nextConfig: AppConfig = {
        ...config,
        workspaces: config.workspaces.map((ws) =>
          ws.id === workspaceId ? { ...ws, workSchedule: schedule } : ws,
        ),
      };
      await persistConfig(nextConfig);
    },

    async setWorkspaceFocusOverride(workspaceId, override) {
      const { config } = get();
      const nextConfig: AppConfig = {
        ...config,
        workspaces: config.workspaces.map((ws) =>
          ws.id === workspaceId ? { ...ws, focusOverride: override } : ws,
        ),
      };
      await persistConfig(nextConfig);
    },

    async addSessionProfile(name, color, proxy) {
      const trimmed = name.trim();
      if (!trimmed) {
        return;
      }
      const { config } = get();
      const newProfile: SessionProfile = {
        id: createId('prof'),
        name: trimmed,
        color: color?.trim() || '#2563EB',
        ...(proxy ? { proxy } : {}),
      };
      const nextConfig: AppConfig = {
        ...config,
        profiles: [...(config.profiles ?? []), newProfile],
      };
      await persistConfig(nextConfig);
    },

    async updateSessionProfile(profileId, patch) {
      const { config } = get();
      const existingProfiles = config.profiles ?? [];
      if (!existingProfiles.some((profile) => profile.id === profileId)) {
        return;
      }
      const nextConfig: AppConfig = {
        ...config,
        profiles: existingProfiles.map((profile) =>
          profile.id === profileId ? { ...profile, ...patch } : profile,
        ),
      };
      await persistConfig(nextConfig, true);
    },

    async deleteSessionProfile(profileId) {
      const { config } = get();
      const existingProfiles = config.profiles ?? [];
      const nextConfig: AppConfig = {
        ...config,
        profiles: existingProfiles.filter((profile) => profile.id !== profileId),
        services: config.services.map((svc) =>
          svc.profileId === profileId ? { ...svc, profileMode: 'private', profileId: null } : svc,
        ),
      };
      await persistConfig(nextConfig, true);
    },

    async testProxy(proxy, targetUrl) {
      const bridge = getBridge();
      if (!bridge.proxy) {
        return { ok: false, error: 'Proxy testing is unavailable in this environment.' };
      }
      return bridge.proxy.test(proxy, targetUrl);
    },

    async selectService(serviceId, asSplitPane = false) {
      const { config } = get();
      const service = config.services.find((svc) => svc.id === serviceId);
      if (!service) {
        return;
      }
      const nextWorkspaces = config.workspaces.map((ws) => {
        if (ws.id !== service.workspaceId) {
          return ws;
        }
        const currentLayout = resolveEffectiveTileLayout(ws);
        if (asSplitPane) {
          if (ws.activeServiceId === serviceId) {
            return ws;
          }
          if (ws.splitServiceId === serviceId) {
            return {
              ...ws,
              splitServiceId: null,
              tertiaryServiceId: null,
              tileLayout: 'single' as TileLayoutPreset,
            };
          }
          const nextTertiary = ws.tertiaryServiceId === serviceId ? null : ws.tertiaryServiceId;
          let nextLayout: TileLayoutPreset = currentLayout;
          if (currentLayout === 'single') {
            nextLayout = '2-col';
          } else if (isThreePaneLayout(currentLayout) && !nextTertiary) {
            nextLayout = '2-col';
          }
          return {
            ...ws,
            splitServiceId: serviceId,
            tertiaryServiceId: nextTertiary ?? null,
            tileLayout: nextLayout,
          };
        }
        const nextSplit = ws.splitServiceId === serviceId ? null : ws.splitServiceId;
        const nextTertiary =
          !nextSplit || ws.tertiaryServiceId === serviceId ? null : (ws.tertiaryServiceId ?? null);
        let nextLayout: TileLayoutPreset = currentLayout;
        if (!nextSplit) {
          nextLayout = 'single';
        } else if (isThreePaneLayout(currentLayout) && !nextTertiary) {
          nextLayout = '2-col';
        }
        return {
          ...ws,
          activeServiceId: serviceId,
          splitServiceId: nextSplit,
          tertiaryServiceId: nextTertiary,
          tileLayout: nextLayout,
        };
      });

      const activatedSplit = nextWorkspaces.some(
        (ws) =>
          ws.id === service.workspaceId &&
          (Boolean(ws.splitServiceId) || resolveEffectiveTileLayout(ws) !== 'single'),
      );
      const nextConfig: AppConfig = {
        ...config,
        activeWorkspaceId: service.workspaceId,
        workspaces: nextWorkspaces,
        settings:
          activatedSplit && !config.settings.splitHintDismissed
            ? { ...config.settings, splitHintDismissed: true }
            : config.settings,
      };
      await persistConfig(nextConfig, true);
      // Main only auto-wakes apps that are new to a pane; picking one asleep in its pane wakes it.
      if (
        get().sleepingIds.includes(serviceId) &&
        getVisiblePaneIds(getActiveWorkspace(nextConfig)).includes(serviceId)
      ) {
        await get().wakeService(serviceId);
      }
    },

    async reorderWorkspaceServices(workspaceId, orderedIds) {
      const { config } = get();
      const wsServices = getWorkspaceServices(config, workspaceId);
      if (wsServices.length <= 1) {
        return;
      }
      const rank = new Map<string, number>();
      orderedIds.forEach((id, idx) => rank.set(id, idx));
      const sorted = [...wsServices].sort((a, b) => {
        const ra = rank.get(a.id) ?? Number.MAX_SAFE_INTEGER;
        const rb = rank.get(b.id) ?? Number.MAX_SAFE_INTEGER;
        return ra !== rb ? ra - rb : a.order - b.order;
      });
      const orderMap = new Map<string, number>();
      sorted.forEach((svc, idx) => orderMap.set(svc.id, idx));

      const nextConfig: AppConfig = {
        ...config,
        services: config.services.map((svc) =>
          svc.workspaceId === workspaceId && orderMap.has(svc.id)
            ? { ...svc, order: orderMap.get(svc.id) ?? svc.order }
            : svc,
        ),
      };
      await persistConfig(nextConfig);
    },

    async addService(input) {
      const { config } = get();
      const activeWs = getActiveWorkspace(config);
      if (!activeWs) {
        return;
      }
      const recipe = getRecipe(input.recipeId);
      const wsServices = getWorkspaceServices(config, activeWs.id);
      const newService: ServiceInstance = {
        id: createId('svc'),
        workspaceId: activeWs.id,
        recipeId: input.recipeId,
        name: input.name.trim() || recipe.name,
        url: input.url.trim() || recipe.defaultUrl,
        customCss: input.customCss,
        isMuted: false,
        audioMuted: false,
        zoomFactor: 1,
        hibernationMinutes: input.hibernationMinutes,
        ...(input.profileMode ? { profileMode: input.profileMode } : {}),
        ...(input.profileId !== undefined ? { profileId: input.profileId } : {}),
        ...(input.proxy ? { proxy: input.proxy } : {}),
        ...(typeof input.disableInternalRouting === 'boolean'
          ? { disableInternalRouting: input.disableInternalRouting }
          : {}),
        order: wsServices.length,
        createdAt: new Date().toISOString(),
      };

      const nextWorkspaces = config.workspaces.map((ws) =>
        ws.id === activeWs.id ? { ...ws, activeServiceId: newService.id } : ws,
      );

      const nextConfig: AppConfig = {
        ...config,
        workspaces: nextWorkspaces,
        services: [...config.services, newService],
      };
      await persistConfig(nextConfig, true);
      if (newService.customCss.trim()) {
        await getBridge().views.setCustomCss(newService.id, newService.customCss);
      }
    },

    async updateService(serviceId, patch) {
      const { config } = get();
      const nextConfig: AppConfig = {
        ...config,
        services: config.services.map((svc) => (svc.id === serviceId ? { ...svc, ...patch } : svc)),
      };
      await persistConfig(nextConfig);
      if (typeof patch.customCss === 'string') {
        await getBridge().views.setCustomCss(serviceId, patch.customCss);
      }
    },

    async applyHibernationMinutesToAll(minutes) {
      const { config } = get();
      const targets = config.services.filter((svc) => svc.hibernationMinutes > 0);
      const keptCount = config.services.length - targets.length;
      await persistConfig({
        ...config,
        services: config.services.map((svc) =>
          svc.hibernationMinutes > 0 ? { ...svc, hibernationMinutes: minutes } : svc,
        ),
      });
      set({
        toastMessage: localize(
          'Set {count} apps to sleep after {minutes} minutes. Kept awake: {kept}.',
        )
          .replace('{count}', String(targets.length))
          .replace('{minutes}', String(minutes))
          .replace('{kept}', String(keptCount)),
      });
    },

    async deleteService(serviceId) {
      const { config } = get();
      const target = config.services.find((svc) => svc.id === serviceId);
      if (!target) {
        return;
      }
      const remainingServices = config.services.filter((svc) => svc.id !== serviceId);
      const nextWorkspaces = config.workspaces.map((ws) => {
        if (ws.id !== target.workspaceId) {
          return ws;
        }
        const wsServices = remainingServices
          .filter((svc) => svc.workspaceId === ws.id)
          .sort((a, b) => a.order - b.order);
        const nextActive =
          ws.activeServiceId === serviceId ? (wsServices[0]?.id ?? null) : ws.activeServiceId;
        const nextSplit =
          ws.splitServiceId === serviceId || ws.splitServiceId === nextActive
            ? null
            : ws.splitServiceId;
        const nextTertiary =
          !nextSplit ||
          ws.tertiaryServiceId === serviceId ||
          ws.tertiaryServiceId === nextActive ||
          ws.tertiaryServiceId === nextSplit
            ? null
            : (ws.tertiaryServiceId ?? null);
        const currentLayout = resolveEffectiveTileLayout(ws);
        let nextLayout: TileLayoutPreset = currentLayout;
        if (!nextSplit) {
          nextLayout = 'single';
        } else if (isThreePaneLayout(currentLayout) && !nextTertiary) {
          nextLayout = '2-col';
        }
        return {
          ...ws,
          activeServiceId: nextActive,
          splitServiceId: nextSplit,
          tertiaryServiceId: nextTertiary,
          tileLayout: nextLayout,
        };
      });

      const nextConfig: AppConfig = {
        ...config,
        workspaces: nextWorkspaces,
        services: remainingServices,
      };
      set((state) => ({
        contextMenuServiceId:
          state.contextMenuServiceId === serviceId ? null : state.contextMenuServiceId,
        toastMessage: localize('Deleted "{name}".').replace('{name}', () => target.name),
      }));
      await persistConfig(nextConfig, true);
      await get().syncOverlayState();
    },

    async toggleSplitView() {
      const { config } = get();
      const activeWs = getActiveWorkspace(config);
      if (!activeWs) {
        return;
      }
      if (activeWs.splitServiceId || resolveEffectiveTileLayout(activeWs) !== 'single') {
        await get().setTileLayout('single');
        return;
      }
      const wsServices = getWorkspaceServices(config, activeWs.id);
      const candidate = wsServices.find((svc) => svc.id !== activeWs.activeServiceId);
      if (!candidate) {
        set({
          toastMessage: localize('Add at least two apps to this workspace to use split view.'),
        });
        return;
      }
      await get().setSplitService(candidate.id);
    },

    async setSplitService(serviceId) {
      const { config } = get();
      const activeWs = getActiveWorkspace(config);
      if (!activeWs) {
        return;
      }
      if (serviceId && serviceId === activeWs.activeServiceId) {
        return;
      }
      const nextConfig: AppConfig = {
        ...config,
        settings:
          serviceId && !config.settings.splitHintDismissed
            ? { ...config.settings, splitHintDismissed: true }
            : config.settings,
        workspaces: config.workspaces.map((ws) => {
          if (ws.id !== activeWs.id) {
            return ws;
          }
          if (!serviceId) {
            return {
              ...ws,
              splitServiceId: null,
              tertiaryServiceId: null,
              tileLayout: 'single' as TileLayoutPreset,
            };
          }
          const currentLayout = resolveEffectiveTileLayout(ws);
          let nextTertiary = ws.tertiaryServiceId ?? null;
          if (nextTertiary === serviceId) {
            nextTertiary = ws.splitServiceId ?? null;
          }
          let nextLayout: TileLayoutPreset = currentLayout;
          if (currentLayout === 'single') {
            nextLayout = '2-col';
          } else if (isThreePaneLayout(currentLayout) && !nextTertiary) {
            nextLayout = '2-col';
          }
          return {
            ...ws,
            splitServiceId: serviceId,
            tertiaryServiceId: nextTertiary,
            tileLayout: nextLayout,
          };
        }),
      };
      await persistConfig(nextConfig, true);
    },

    previewSplitRatio(ratio) {
      const clamped = Math.min(0.75, Math.max(0.25, Number(ratio.toFixed(3))));
      const { config } = get();
      const activeWs = getActiveWorkspace(config);
      if (!activeWs || activeWs.splitRatio === clamped) {
        return;
      }
      set({
        config: {
          ...config,
          workspaces: config.workspaces.map((ws) =>
            ws.id === activeWs.id ? { ...ws, splitRatio: clamped } : ws,
          ),
        },
      });
    },

    async setSplitRatio(ratio) {
      const clamped = Math.min(0.75, Math.max(0.25, Number(ratio.toFixed(3))));
      const { config } = get();
      const activeWs = getActiveWorkspace(config);
      if (!activeWs) {
        return;
      }
      const nextConfig: AppConfig = {
        ...config,
        workspaces: config.workspaces.map((ws) =>
          ws.id === activeWs.id ? { ...ws, splitRatio: clamped } : ws,
        ),
      };
      await persistConfig(nextConfig);
    },

    previewSecondarySplitRatio(ratio) {
      const clamped = Math.min(0.75, Math.max(0.25, Number(ratio.toFixed(3))));
      const { config } = get();
      const activeWs = getActiveWorkspace(config);
      if (!activeWs || (activeWs.secondarySplitRatio ?? 0.5) === clamped) {
        return;
      }
      set({
        config: {
          ...config,
          workspaces: config.workspaces.map((ws) =>
            ws.id === activeWs.id ? { ...ws, secondarySplitRatio: clamped } : ws,
          ),
        },
      });
    },

    async setSecondarySplitRatio(ratio) {
      const clamped = Math.min(0.75, Math.max(0.25, Number(ratio.toFixed(3))));
      const { config } = get();
      const activeWs = getActiveWorkspace(config);
      if (!activeWs) {
        return;
      }
      const nextConfig: AppConfig = {
        ...config,
        workspaces: config.workspaces.map((ws) =>
          ws.id === activeWs.id ? { ...ws, secondarySplitRatio: clamped } : ws,
        ),
      };
      await persistConfig(nextConfig);
    },

    async setTileLayout(layout, workspaceId) {
      const { config } = get();
      const activeWs = workspaceId
        ? config.workspaces.find((ws) => ws.id === workspaceId)
        : getActiveWorkspace(config);
      if (!activeWs) {
        return;
      }
      if (layout === 'single') {
        const nextConfig: AppConfig = {
          ...config,
          workspaces: config.workspaces.map((ws) =>
            ws.id === activeWs.id
              ? {
                  ...ws,
                  tileLayout: 'single',
                  splitServiceId: null,
                  tertiaryServiceId: null,
                }
              : ws,
          ),
        };
        await persistConfig(nextConfig, activeWs.id === config.activeWorkspaceId);
        return;
      }

      const wsServices = getWorkspaceServices(config, activeWs.id);
      const primaryId = activeWs.activeServiceId ?? wsServices[0]?.id ?? null;
      const validIds = new Set(wsServices.map((svc) => svc.id));

      const existingSecondary =
        activeWs.splitServiceId &&
        validIds.has(activeWs.splitServiceId) &&
        activeWs.splitServiceId !== primaryId
          ? activeWs.splitServiceId
          : null;
      const nextSecondary =
        existingSecondary ?? wsServices.find((svc) => svc.id !== primaryId)?.id ?? null;

      if (!primaryId || !nextSecondary) {
        set({
          toastMessage: localize('Add at least two apps to this workspace for a two-pane layout.'),
        });
        return;
      }

      if (!isThreePaneLayout(layout)) {
        const nextConfig: AppConfig = {
          ...config,
          settings: !config.settings.splitHintDismissed
            ? { ...config.settings, splitHintDismissed: true }
            : config.settings,
          workspaces: config.workspaces.map((ws) =>
            ws.id === activeWs.id
              ? {
                  ...ws,
                  activeServiceId: primaryId,
                  splitServiceId: nextSecondary,
                  tertiaryServiceId: null,
                  tileLayout: layout,
                }
              : ws,
          ),
        };
        await persistConfig(nextConfig, activeWs.id === config.activeWorkspaceId);
        return;
      }

      const existingTertiary =
        activeWs.tertiaryServiceId &&
        validIds.has(activeWs.tertiaryServiceId) &&
        activeWs.tertiaryServiceId !== primaryId &&
        activeWs.tertiaryServiceId !== nextSecondary
          ? activeWs.tertiaryServiceId
          : null;
      const nextTertiary =
        existingTertiary ??
        wsServices.find((svc) => svc.id !== primaryId && svc.id !== nextSecondary)?.id ??
        null;

      if (!nextTertiary) {
        set({
          toastMessage: localize(
            'Add at least three apps to this workspace for a three-pane layout.',
          ),
        });
        return;
      }

      const nextConfig: AppConfig = {
        ...config,
        settings: !config.settings.splitHintDismissed
          ? { ...config.settings, splitHintDismissed: true }
          : config.settings,
        workspaces: config.workspaces.map((ws) =>
          ws.id === activeWs.id
            ? {
                ...ws,
                activeServiceId: primaryId,
                splitServiceId: nextSecondary,
                tertiaryServiceId: nextTertiary,
                tileLayout: layout,
                secondarySplitRatio: ws.secondarySplitRatio ?? 0.5,
              }
            : ws,
        ),
      };
      await persistConfig(nextConfig, activeWs.id === config.activeWorkspaceId);
    },

    async toggleSidebarCollapsed() {
      const { config } = get();
      await get().updateSettings({ sidebarCollapsed: !config.settings.sidebarCollapsed });
    },

    async dismissSplitHint() {
      await get().updateSettings({ splitHintDismissed: true });
    },

    async setTertiaryService(serviceId) {
      const { config } = get();
      const activeWs = getActiveWorkspace(config);
      if (!activeWs) {
        return;
      }
      if (
        serviceId &&
        (serviceId === activeWs.activeServiceId || serviceId === activeWs.splitServiceId)
      ) {
        return;
      }
      const nextConfig: AppConfig = {
        ...config,
        workspaces: config.workspaces.map((ws) => {
          if (ws.id !== activeWs.id) {
            return ws;
          }
          const currentLayout = resolveEffectiveTileLayout(ws);
          let nextLayout: TileLayoutPreset = currentLayout;
          if (!serviceId && isThreePaneLayout(currentLayout)) {
            nextLayout = ws.splitServiceId ? '2-col' : 'single';
          }
          return {
            ...ws,
            tertiaryServiceId: serviceId,
            tileLayout: nextLayout,
          };
        }),
      };
      await persistConfig(nextConfig, true);
    },

    async swapSplitPanes() {
      const { config } = get();
      const activeWs = getActiveWorkspace(config);
      if (!activeWs || !activeWs.activeServiceId || !activeWs.splitServiceId) {
        return;
      }
      const nextConfig: AppConfig = {
        ...config,
        workspaces: config.workspaces.map((ws) =>
          ws.id === activeWs.id
            ? {
                ...ws,
                activeServiceId: ws.splitServiceId,
                splitServiceId: ws.activeServiceId,
              }
            : ws,
        ),
      };
      await persistConfig(nextConfig, true);
    },

    async reloadService(serviceId, ignoreCache = false) {
      await getBridge().views.reload(serviceId, ignoreCache);
    },

    async resetServiceSession(serviceId) {
      await getBridge().views.resetSession(serviceId);
      set({ toastMessage: localize('Session cleared. Please sign in again.') });
    },

    async hibernateService(serviceId) {
      await getBridge().views.hibernate(serviceId);
      set((state) => ({
        sleepingIds: state.sleepingIds.includes(serviceId)
          ? state.sleepingIds
          : [...state.sleepingIds, serviceId],
      }));
    },

    async wakeService(serviceId) {
      if (get().contextMenuServiceId !== null) {
        set({ contextMenuServiceId: null });
        await get().syncOverlayState();
      }
      await getBridge().views.wake(serviceId);
      set((state) => {
        const serviceLoadErrors = { ...state.serviceLoadErrors };
        delete serviceLoadErrors[serviceId];
        return {
          sleepingIds: state.sleepingIds.filter((id) => id !== serviceId),
          serviceLoadErrors,
        };
      });
    },

    async setServiceZoom(serviceId, factor) {
      const { config } = get();
      await getBridge().views.setZoom(serviceId, factor);
      const nextConfig: AppConfig = {
        ...config,
        services: config.services.map((svc) =>
          svc.id === serviceId ? { ...svc, zoomFactor: factor } : svc,
        ),
      };
      await persistConfig(nextConfig);
    },

    async toggleServiceMute(serviceId) {
      const { config } = get();
      const target = config.services.find((svc) => svc.id === serviceId);
      if (!target) {
        return;
      }
      const nextMuted = !(target.isMuted || target.audioMuted);
      await getBridge().views.setAudioMuted(serviceId, nextMuted);
      const nextConfig: AppConfig = {
        ...config,
        services: config.services.map((svc) =>
          svc.id === serviceId ? { ...svc, isMuted: nextMuted, audioMuted: nextMuted } : svc,
        ),
      };
      await persistConfig(nextConfig);
    },

    setFindBarOpen(open) {
      set({ findBarOpen: open });
      if (!open) {
        get().stopFind();
      }
    },

    setFindQuery(query) {
      set({ findQuery: query });
      const targetId = get().getTargetServiceId();
      if (!targetId) {
        return;
      }
      if (query.trim()) {
        getBridge().views.findInPage(targetId, query, {
          forward: true,
          findNext: false,
        });
      } else {
        getBridge().views.stopFindInPage(targetId);
      }
    },

    async findNext(forward = true) {
      const { findQuery } = get();
      const targetId = get().getTargetServiceId();
      if (!targetId || !findQuery.trim()) {
        return;
      }
      await getBridge().views.findInPage(targetId, findQuery, {
        forward,
        findNext: true,
      });
    },

    async stopFind() {
      const targetId = get().getTargetServiceId();
      set({ findQuery: '' });
      if (targetId) {
        await getBridge().views.stopFindInPage(targetId);
      }
    },

    toggleDrawer(drawer) {
      set((state) => ({
        activeDrawer: state.activeDrawer === drawer ? null : drawer,
        contextMenuServiceId: null,
        workspacePopoverId: null,
        isAddWorkspaceOpen: false,
        isLayoutPopoverOpen: false,
        isSidebarMoreOpen: false,
        isToolbarMoreOpen: false,
      }));
      get().syncOverlayState();
    },

    setActiveDrawerTab(drawer) {
      set({
        activeDrawer: drawer,
        contextMenuServiceId: null,
        workspacePopoverId: null,
        isAddWorkspaceOpen: false,
        isLayoutPopoverOpen: false,
        isSidebarMoreOpen: false,
        isToolbarMoreOpen: false,
      });
      get().syncOverlayState();
    },

    closeDrawer() {
      set({ activeDrawer: null });
      get().syncOverlayState();
    },

    openModal(modal, editingServiceId = null) {
      set((state) => ({
        activeModal: modal,
        settingsTab: modal === 'settings' ? 'security' : state.settingsTab,
        editingServiceId,
        contextMenuServiceId: null,
        workspacePopoverId: null,
        isAddWorkspaceOpen: false,
        isLayoutPopoverOpen: false,
        isSidebarMoreOpen: false,
        isToolbarMoreOpen: false,
      }));
      get().syncOverlayState();
    },

    openSettingsTab(tab) {
      set({
        activeModal: 'settings',
        settingsTab: tab,
        editingServiceId: null,
        contextMenuServiceId: null,
        workspacePopoverId: null,
        isAddWorkspaceOpen: false,
        isLayoutPopoverOpen: false,
        isSidebarMoreOpen: false,
        isToolbarMoreOpen: false,
      });
      get().syncOverlayState();
    },

    setSettingsTab(tab) {
      set({ settingsTab: tab });
    },

    closeModal() {
      const pendingDisplay = get().displayMediaRequest;
      if (pendingDisplay) {
        getBridge()
          .displayMedia?.respond({
            requestId: pendingDisplay.requestId,
            sourceId: null,
            shareAudio: false,
          })
          .catch(() => {});
      }
      set({
        activeModal: null,
        editingServiceId: null,
        broadcastShelfItem: null,
        displayMediaRequest: null,
        ftsHits: [],
      });
      get().syncOverlayState();
    },

    async respondDisplayMediaPicker(sourceId, shareAudio) {
      const pendingDisplay = get().displayMediaRequest;
      set({
        displayMediaRequest: null,
        activeModal: get().activeModal === 'displayMediaPicker' ? null : get().activeModal,
      });
      get().syncOverlayState();
      if (pendingDisplay) {
        await getBridge().displayMedia?.respond({
          requestId: pendingDisplay.requestId,
          sourceId,
          shareAudio,
        });
      }
    },

    setContextMenuServiceId(serviceId) {
      set({
        contextMenuServiceId: serviceId,
        workspacePopoverId: null,
        isAddWorkspaceOpen: false,
        isLayoutPopoverOpen: false,
        isSidebarMoreOpen: false,
        isToolbarMoreOpen: false,
      });
      get().syncOverlayState();
    },

    setWorkspacePopoverId(workspaceId) {
      set({
        workspacePopoverId: workspaceId,
        isAddWorkspaceOpen: false,
        isLayoutPopoverOpen: false,
        isSidebarMoreOpen: false,
        isToolbarMoreOpen: false,
        contextMenuServiceId: null,
      });
      get().syncOverlayState();
    },

    setAddWorkspaceOpen(open) {
      set({
        isAddWorkspaceOpen: open,
        workspacePopoverId: null,
        isLayoutPopoverOpen: false,
        isSidebarMoreOpen: false,
        isToolbarMoreOpen: false,
        contextMenuServiceId: null,
      });
      get().syncOverlayState();
    },

    setLayoutPopoverOpen(open) {
      set({
        isLayoutPopoverOpen: open,
        workspacePopoverId: null,
        isAddWorkspaceOpen: false,
        isSidebarMoreOpen: false,
        isToolbarMoreOpen: false,
        contextMenuServiceId: null,
      });
      get().syncOverlayState();
    },

    setSidebarMoreOpen(open) {
      set({
        isSidebarMoreOpen: open,
        workspacePopoverId: null,
        isAddWorkspaceOpen: false,
        isLayoutPopoverOpen: false,
        contextMenuServiceId: null,
        isToolbarMoreOpen: false,
      });
      get().syncOverlayState();
    },

    setToolbarMoreOpen(open) {
      set({
        isToolbarMoreOpen: open,
        isSidebarMoreOpen: false,
        workspacePopoverId: null,
        isAddWorkspaceOpen: false,
        isLayoutPopoverOpen: false,
        contextMenuServiceId: null,
      });
      get().syncOverlayState();
    },

    closeAllPopovers() {
      set({
        contextMenuServiceId: null,
        workspacePopoverId: null,
        isAddWorkspaceOpen: false,
        isLayoutPopoverOpen: false,
        isSidebarMoreOpen: false,
        isToolbarMoreOpen: false,
      });
      get().syncOverlayState();
    },

    async toggleGlobalDnd() {
      const { config } = get();
      const currentlyOn = config.settings.globalDnd || Boolean(config.settings.dndUntil);
      await get().updateSettings({
        globalDnd: !currentlyOn,
        dndUntil: null,
      });
    },

    async setTimedDnd(preset) {
      if (preset === 'off') {
        await get().updateSettings({ globalDnd: false, dndUntil: null });
        return;
      }
      await get().updateSettings({
        globalDnd: true,
        dndUntil: computeDndUntil(preset),
      });
    },

    async updateSettings(patch) {
      const { config } = get();
      const nextConfig: AppConfig = {
        ...config,
        settings: {
          ...config.settings,
          ...patch,
        },
      };
      await persistConfig(nextConfig);
    },

    async exportBackup() {
      const result = await getBridge().config.exportBackup();
      if (result.ok) {
        set({ toastMessage: localize('Backup exported securely. The PIN was excluded.') });
      }
      return result;
    },

    async importBackup() {
      const result = await getBridge().config.importBackup();
      if (result.ok && result.config) {
        set({
          config: result.config,
          toastMessage: translate(result.config.settings.language, 'Backup restored successfully.'),
        });
        await activateWorkspaceViews(result.config);
      }
      return result;
    },

    togglePrivacyBlur() {
      set((state) => ({ isPrivacyBlurred: !state.isPrivacyBlurred }));
      get().syncOverlayState();
    },

    async setPin(pin) {
      const result = await getBridge().security.setPin(pin);
      if (result.ok) {
        const refreshed = await getBridge().config.get();
        set({ config: refreshed, toastMessage: localize('App lock PIN enabled.') });
      }
      return result.ok;
    },

    async disablePin(currentPin) {
      const result = await getBridge().security.disablePin(currentPin);
      if (result.ok) {
        const refreshed = await getBridge().config.get();
        set({
          config: refreshed,
          isLocked: false,
          toastMessage: localize('App lock PIN disabled.'),
        });
        await get().syncOverlayState();
      }
      return result.ok;
    },

    async unlockApp(pin) {
      const result = await getBridge().security.unlock(pin);
      if (result.ok) {
        set({ isLocked: false });
        await get().syncOverlayState();
      }
      return result.ok;
    },

    async lockApp() {
      const { config } = get();
      if (!config.settings.appLockEnabled) {
        get().openModal('settings');
        set({ toastMessage: localize('Set an app lock PIN in Settings first.') });
        return;
      }
      await getBridge().security.lockNow();
      set({ isLocked: true });
      await get().syncOverlayState();
    },

    async revokeOriginPermission(origin, permission) {
      const bridge = getBridge();
      if (!bridge.permissions) {
        return;
      }
      const updated = await bridge.permissions.revoke(origin, permission);
      set({
        originPermissions: updated,
        toastMessage: localize('Revoked {permission} for {origin}.')
          .replace('{permission}', permission)
          .replace('{origin}', () => origin),
      });
    },

    async clearOriginPermissions() {
      const bridge = getBridge();
      if (!bridge.permissions) {
        return;
      }
      await bridge.permissions.clear();
      set({
        originPermissions: [],
        toastMessage: localize('Cleared all saved site permissions.'),
      });
    },

    async checkForUpdates() {
      const bridge = getBridge();
      if (!bridge.updater) {
        return;
      }
      const nextStatus = await bridge.updater.check();
      set({ updaterStatus: nextStatus });
    },

    async downloadUpdate() {
      const bridge = getBridge();
      if (!bridge.updater) {
        return;
      }
      const nextStatus = await bridge.updater.download();
      set({ updaterStatus: nextStatus });
    },

    async installUpdate() {
      const bridge = getBridge();
      if (!bridge.updater) {
        return;
      }
      await bridge.updater.install();
    },

    async addLocalFilesToShelf(filePaths) {
      const prevCount = get().shelfItems.length;
      const items = await getBridge().shelf.addLocalFiles(filePaths);
      const addedCount = Math.max(0, items.length - prevCount);
      let { toastMessage } = get();
      if (addedCount === 1) {
        toastMessage = localize('Added a file to the shelf.');
      } else if (addedCount > 1) {
        toastMessage = localize('Added {count} files to the shelf.').replace(
          '{count}',
          String(addedCount),
        );
      }
      set({ shelfItems: items, toastMessage });
    },

    async copyShelfItem(itemId) {
      const result = await getBridge().shelf.copyToClipboard(itemId);
      if (result.ok) {
        set({ toastMessage: localize('Copied to the clipboard. Press Ctrl+V to paste.') });
      }
      return result.ok;
    },

    async pasteShelfItem(itemId, targetServiceId) {
      set((state) => ({
        activeDrawer: state.activeDrawer === 'shelf' ? 'shelf' : null,
        activeModal: null,
      }));
      await get().syncOverlayState();
      const result = await getBridge().shelf.pasteToService(itemId, targetServiceId);
      set({
        toastMessage: result.ok
          ? translate(get().config.settings.language, 'File added to the conversation draft.')
          : translate(
              get().config.settings.language,
              'Check the draft. If the file is missing, use the conversation attachment button to select it.',
            ),
      });
      return result.ok;
    },

    async removeShelfItem(itemId) {
      const items = await getBridge().shelf.removeItem(itemId);
      set({ shelfItems: items });
    },

    async clearShelf() {
      await getBridge().shelf.clear();
      set({ shelfItems: [] });
    },

    startShelfDrag(itemId) {
      getBridge().shelf.startDrag(itemId);
    },

    async captureClipboardToShelf() {
      const bridge = getBridge();
      const captured = await bridge.shelf.captureClipboard?.();
      if (!captured) {
        set({ toastMessage: localize('No image found on the clipboard.') });
        return;
      }
      set((state) => ({
        shelfItems: state.shelfItems.some((item) => item.id === captured.id)
          ? state.shelfItems
          : [captured, ...state.shelfItems],
        broadcastShelfItem: captured,
        activeModal: 'broadcastMedia',
        contextMenuServiceId: null,
      }));
      await get().syncOverlayState();
    },

    openBroadcastModal(item) {
      set({
        broadcastShelfItem: item,
        activeModal: 'broadcastMedia',
        contextMenuServiceId: null,
      });
      get().syncOverlayState();
    },

    async broadcastMediaToServices(itemId, serviceIds) {
      const bridge = getBridge();
      if (!bridge.shelf.broadcastToServices) {
        const fallback: BroadcastShelfResult = {
          ok: false,
          deliveredServiceIds: [],
          failedServiceIds: [...serviceIds],
          error: localize('Adding a file to multiple drafts is unavailable.'),
        };
        set({
          toastMessage: fallback.error ?? localize('Could not add the file to multiple drafts.'),
        });
        return fallback;
      }
      set({ activeDrawer: null, activeModal: null, broadcastShelfItem: null });
      await get().syncOverlayState();
      const result = await bridge.shelf.broadcastToServices(itemId, serviceIds);
      const names = (ids: string[]): string =>
        ids
          .map((id) => get().config.services.find((service) => service.id === id)?.name ?? id)
          .join(', ');
      set({
        toastMessage: [
          result.deliveredServiceIds.length
            ? `${translate(get().config.settings.language, 'Added to drafts:')} ${names(result.deliveredServiceIds)}.`
            : '',
          result.failedServiceIds.length
            ? `${translate(get().config.settings.language, 'Could not confirm:')} ${names(result.failedServiceIds)}. ${translate(get().config.settings.language, 'Check the draft. If the file is missing, use the conversation attachment button to select it.')}`
            : '',
        ]
          .filter(Boolean)
          .join(' '),
      });
      return result;
    },

    async runLocalSearch(query) {
      const trimmed = query.trim();
      if (trimmed.length < 2) {
        set({ ftsHits: [] });
        return;
      }
      const bridge = getBridge();
      if (!bridge.search) {
        set({ ftsHits: [] });
        return;
      }
      try {
        const hits = await bridge.search.query(trimmed, 20);
        set({ ftsHits: hits });
      } catch {
        set({ ftsHits: [] });
      }
    },

    async connectTelegramNative(input) {
      return get().connectNativeConnector('telegram', input);
    },

    async connectNativeConnector(connectorId, input) {
      const bridge = getBridge();
      if (!bridge.connectors) {
        const unavailable: NativeConnectorStatus = {
          connectorId,
          state: 'error',
          accountLabel: null,
          username: null,
          linkedServiceId: null,
          lastSyncAt: null,
          error: localize('API connectors are unavailable.'),
          authStep: 'none',
        };
        return unavailable;
      }
      const status =
        connectorId === 'telegram' && !bridge.connectors.connect
          ? await bridge.connectors.connectTelegram(input as TelegramConnectorConfigInput)
          : await (bridge.connectors.connect
              ? bridge.connectors.connect(connectorId, input)
              : bridge.connectors.connectTelegram(input as TelegramConnectorConfigInput));

      const threads = await bridge.connectors.listThreads();
      set((state) => {
        const exists = state.connectorStatuses.some(
          (entry) => entry.connectorId === status.connectorId,
        );
        const nextStatuses = exists
          ? state.connectorStatuses.map((entry) =>
              entry.connectorId === status.connectorId ? status : entry,
            )
          : [...state.connectorStatuses, status];
        return {
          connectorStatuses: nextStatuses,
          nativeThreads: threads,
          toastMessage:
            status.state === 'connected'
              ? localize('Connected to {connector}.').replace('{connector}', connectorId)
              : (status.error ??
                (status.authStep && status.authStep !== 'none'
                  ? localize('Complete the authentication step.')
                  : localize('Could not connect to {connector}.').replace(
                      '{connector}',
                      connectorId,
                    ))),
        };
      });
      if (status.state === 'connected' && threads.length > 0 && !get().activeNativeChatId) {
        await get().selectNativeThread(threads[0].chatId, threads[0].connectorId);
      }
      return status;
    },

    async submitConnectorAuthStep(connectorId, input) {
      const bridge = getBridge();
      if (!bridge.connectors?.submitAuthStep) {
        return {
          connectorId,
          state: 'error',
          accountLabel: null,
          username: null,
          linkedServiceId: null,
          lastSyncAt: null,
          error: localize('Multi-step authentication is unavailable.'),
          authStep: 'none',
        };
      }
      const status = await bridge.connectors.submitAuthStep(connectorId, input);
      const threads = await bridge.connectors.listThreads();
      set((state) => {
        const exists = state.connectorStatuses.some(
          (entry) => entry.connectorId === status.connectorId,
        );
        const nextStatuses = exists
          ? state.connectorStatuses.map((entry) =>
              entry.connectorId === status.connectorId ? status : entry,
            )
          : [...state.connectorStatuses, status];
        return {
          connectorStatuses: nextStatuses,
          nativeThreads: threads,
          toastMessage:
            status.state === 'connected'
              ? localize('Connected to {connector}.').replace('{connector}', connectorId)
              : (status.error ?? undefined),
        };
      });
      if (status.state === 'connected' && threads.length > 0 && !get().activeNativeChatId) {
        await get().selectNativeThread(threads[0].chatId, threads[0].connectorId);
      }
      return status;
    },

    async disconnectNativeConnector(connectorId) {
      const bridge = getBridge();
      if (!bridge.connectors) {
        return;
      }
      const status = await bridge.connectors.disconnect(connectorId);
      const threads = await bridge.connectors.listThreads();
      set((state) => {
        const exists = state.connectorStatuses.some(
          (entry) => entry.connectorId === status.connectorId,
        );
        const nextStatuses = exists
          ? state.connectorStatuses.map((entry) =>
              entry.connectorId === status.connectorId ? status : entry,
            )
          : [...state.connectorStatuses, status];
        const clearingActive = state.activeNativeConnectorId === connectorId;
        return {
          connectorStatuses: nextStatuses,
          nativeThreads: threads,
          activeNativeChatId: clearingActive ? null : state.activeNativeChatId,
          activeNativeConnectorId: clearingActive ? null : state.activeNativeConnectorId,
          nativeMessages: clearingActive ? [] : state.nativeMessages,
          toastMessage: localize('Disconnected from {connector}.').replace(
            '{connector}',
            connectorId,
          ),
        };
      });
    },

    async selectNativeThread(chatId, connectorId) {
      const state = get();
      const matched = state.nativeThreads.find(
        (t) => t.chatId === chatId && (!connectorId || t.connectorId === connectorId),
      );
      const resolvedConnectorId: NativeConnectorId =
        connectorId ?? matched?.connectorId ?? 'telegram';
      set({
        activeNativeChatId: chatId,
        activeNativeConnectorId: resolvedConnectorId,
      });
      const bridge = getBridge();
      if (!bridge.connectors) {
        set({ nativeMessages: [] });
        return;
      }
      const messages = await bridge.connectors.listMessages(resolvedConnectorId, chatId, 50);
      set({ nativeMessages: messages });
    },

    async sendNativeReply(chatId, text, connectorId) {
      const trimmed = text.trim();
      const bridge = getBridge();
      if (!trimmed || !bridge.connectors) {
        return false;
      }
      const state = get();
      const matched = state.nativeThreads.find(
        (t) => t.chatId === chatId && (!connectorId || t.connectorId === connectorId),
      );
      const resolvedConnectorId: NativeConnectorId =
        connectorId ?? matched?.connectorId ?? state.activeNativeConnectorId ?? 'telegram';
      const result = await bridge.connectors.sendMessage(resolvedConnectorId, chatId, trimmed);
      if (result.ok) {
        const [threads, messages] = await Promise.all([
          bridge.connectors.listThreads(),
          bridge.connectors.listMessages(resolvedConnectorId, chatId, 50),
        ]);
        set({
          nativeThreads: threads,
          nativeMessages: messages,
        });
      } else {
        set({ toastMessage: result.error ?? localize('Could not send the message.') });
      }
      return result.ok;
    },

    async startLanSync() {
      const bridge = getBridge();
      if (!bridge.lan) {
        return;
      }
      const nextStatus = await bridge.lan.start();
      set({ lanStatus: nextStatus });
    },

    async stopLanSync() {
      const bridge = getBridge();
      if (!bridge.lan) {
        return;
      }
      const nextStatus = await bridge.lan.stop();
      set({ lanStatus: nextStatus });
    },

    async captureActiveServiceLoginQr() {
      const { config } = get();
      const activeWs = getActiveWorkspace(config);
      const serviceId = activeWs?.activeServiceId ?? null;
      if (!serviceId) {
        set({ loginQrSnapshot: null, loginQrLoading: false });
        return;
      }

      const bridge = getBridge();
      if (!bridge.lan?.captureLoginQr) {
        set({
          loginQrLoading: false,
          loginQrSnapshot: {
            ok: false,
            serviceId,
            recipeId: 'custom',
            serviceName: 'Active Service',
            capturedAt: new Date().toISOString(),
            error: 'Login QR capture is unavailable in this environment.',
          },
        });
        return;
      }

      set({ loginQrLoading: true });
      try {
        const snapshot = await bridge.lan.captureLoginQr(serviceId);
        set({ loginQrSnapshot: snapshot });
      } catch (error) {
        set({
          loginQrSnapshot: {
            ok: false,
            serviceId,
            recipeId: 'custom',
            serviceName: 'Active Service',
            capturedAt: new Date().toISOString(),
            error: error instanceof Error ? error.message : 'Failed to capture login QR.',
          },
        });
      } finally {
        set({ loginQrLoading: false });
      }
    },

    async markAllNotificationsRead() {
      const items = await getBridge().notifications.markAllRead();
      set({ notifications: items });
    },

    async clearNotifications() {
      await getBridge().notifications.clear();
      set({ notifications: [] });
    },

    async jumpToNotification(record) {
      const { config } = get();
      const targetWs = config.workspaces.find((ws) => ws.id === record.workspaceId);
      if (targetWs) {
        const focused = focusServiceInWorkspace(targetWs, record.serviceId);
        const nextConfig: AppConfig = {
          ...config,
          activeWorkspaceId: targetWs.id,
          workspaces: config.workspaces.map((ws) =>
            ws.id === targetWs.id ? focused.workspace : ws,
          ),
        };
        await persistConfig(nextConfig, true);
      } else {
        await get().selectService(record.serviceId, false);
      }
      set((state) => ({
        notifications: state.notifications.map((item) =>
          item.id === record.id ? { ...item, read: true } : item,
        ),
      }));
    },

    async addSnippet(title, content) {
      const trimmedTitle = title.trim();
      const trimmedContent = content.trim();
      if (!trimmedTitle || !trimmedContent) {
        return;
      }
      const { config } = get();
      const nextSnippet: Snippet = {
        id: createId('snip'),
        title: trimmedTitle,
        content: trimmedContent,
        order: config.snippets.length,
      };
      const nextConfig: AppConfig = {
        ...config,
        snippets: [...config.snippets, nextSnippet],
      };
      await persistConfig(nextConfig);
    },

    async deleteSnippet(snippetId) {
      const { config } = get();
      const nextConfig: AppConfig = {
        ...config,
        snippets: config.snippets.filter((item) => item.id !== snippetId),
      };
      await persistConfig(nextConfig);
    },

    async insertSnippet(content) {
      const serviceId = get().getTargetServiceId();
      if (!serviceId) return;
      set({ activeDrawer: null, activeModal: null });
      await get().syncOverlayState();
      const ok = await getBridge().views.insertText(serviceId, content);
      set({
        toastMessage: ok
          ? translate(get().config.settings.language, 'Snippet added to the conversation draft.')
          : translate(
              get().config.settings.language,
              'Could not confirm the snippet was added to the draft. Open the conversation and try again.',
            ),
      });
    },

    async openDownload(downloadId) {
      await getBridge().downloads.openFile(downloadId);
    },

    async showDownloadInFolder(downloadId) {
      await getBridge().downloads.showInFolder(downloadId);
    },

    async syncViewportBounds(primary, secondary = null, tertiary = null) {
      await getBridge().views.setBounds(primary, secondary, tertiary);
    },

    async syncOverlayState() {
      const {
        activeModal,
        contextMenuServiceId,
        workspacePopoverId,
        isAddWorkspaceOpen,
        isLayoutPopoverOpen,
        isSidebarMoreOpen,
        isToolbarMoreOpen,
        isLocked,
        isPrivacyBlurred,
        draggingServiceId,
      } = get();
      const overlayActive =
        draggingServiceId !== null ||
        activeModal !== null ||
        contextMenuServiceId !== null ||
        workspacePopoverId !== null ||
        isAddWorkspaceOpen ||
        isLayoutPopoverOpen ||
        isSidebarMoreOpen ||
        isToolbarMoreOpen ||
        isLocked ||
        isPrivacyBlurred;

      const bridge = getBridge();
      if (lastOverlayBridge === bridge && lastOverlayActive === overlayActive) {
        return;
      }

      overlaySyncVersion += 1;
      const version = overlaySyncVersion;
      lastOverlayBridge = bridge;
      lastOverlayActive = overlayActive;

      if (overlayActive) {
        let previews: Record<string, string> = {};
        if (bridge.views.capturePreviews) {
          try {
            previews = await bridge.views.capturePreviews();
          } catch {
            previews = {};
          }
        }
        if (version !== overlaySyncVersion) return;
        set({ viewPreviews: previews });
        await bridge.views.setOverlayActive(true);
      } else {
        await bridge.views.setOverlayActive(false);
        if (version !== overlaySyncVersion) return;
        if (Object.keys(get().viewPreviews).length > 0) {
          set({ viewPreviews: {} });
        }
      }
    },

    async handleShortcutCommand(command) {
      const state = get();
      if (command === 'quick-switcher') {
        if (state.activeModal === 'quickSwitcher') {
          state.closeModal();
        } else {
          state.openModal('quickSwitcher');
        }
        return;
      }
      if (command === 'find-in-page') {
        state.setFindBarOpen(!state.findBarOpen);
        return;
      }
      if (command === 'toggle-shelf') {
        state.toggleDrawer('shelf');
        return;
      }
      if (command === 'toggle-notifications') {
        if (state.activeDrawer === 'notifications' || state.activeDrawer === 'nativeInbox') {
          state.closeDrawer();
        } else {
          state.toggleDrawer('notifications');
        }
        return;
      }
      if (command === 'toggle-snippets') {
        state.toggleDrawer('snippets');
        return;
      }
      if (command === 'toggle-split-view') {
        await state.toggleSplitView();
        return;
      }
      if (command === 'toggle-privacy-blur') {
        state.togglePrivacyBlur();
        return;
      }
      if (command === 'toggle-dnd') {
        await state.toggleGlobalDnd();
        return;
      }
      if (command === 'lock-app') {
        await state.lockApp();
        return;
      }
      if (command === 'open-settings') {
        state.openModal('settings');
        return;
      }
      if (command === 'open-updates') {
        state.openSettingsTab('general');
        return;
      }
      if (command === 'set-language-en' || command === 'set-language-vi') {
        const language = command === 'set-language-vi' ? 'vi' : 'en';
        if ((state.config.settings.language ?? 'en') !== language) {
          await state.updateSettings({ language });
        }
        return;
      }
      if (command === 'search-messages') {
        if (state.activeModal === 'messageSearch') {
          state.closeModal();
        } else {
          state.openModal('messageSearch');
        }
        return;
      }
      if (command === 'open-help') {
        if (state.activeModal === 'help') {
          state.closeModal();
        } else {
          state.openModal('help');
        }
        return;
      }
      if (command === 'add-service') {
        state.openModal('serviceCatalog', null);
        return;
      }
      if (command === 'zoom-in' || command === 'zoom-out' || command === 'zoom-reset') {
        const targetId = state.getTargetServiceId();
        const activeService = targetId
          ? state.config.services.find((svc) => svc.id === targetId)
          : null;
        if (!activeService) {
          return;
        }
        let nextZoom = 1;
        if (command === 'zoom-in') {
          nextZoom = stepZoomFactor(activeService.zoomFactor, 'in');
        } else if (command === 'zoom-out') {
          nextZoom = stepZoomFactor(activeService.zoomFactor, 'out');
        } else {
          nextZoom = clampZoomFactor(1);
        }
        await state.setServiceZoom(activeService.id, nextZoom);
        return;
      }
      if (command === 'reset-active-session') {
        const activeWs = getActiveWorkspace(state.config);
        if (activeWs?.activeServiceId) {
          await state.resetServiceSession(activeWs.activeServiceId);
        }
        return;
      }
      if (command === 'reload-service') {
        const targetId = state.getTargetServiceId();
        if (targetId) {
          await state.reloadService(targetId, false);
        }
        return;
      }
      if (command === 'next-service' || command === 'prev-service') {
        const activeWs = getActiveWorkspace(state.config);
        if (!activeWs) {
          return;
        }
        const wsServices = getWorkspaceServices(state.config, activeWs.id);
        if (wsServices.length <= 1) {
          return;
        }
        const currentIdx = wsServices.findIndex((svc) => svc.id === activeWs.activeServiceId);
        const delta = command === 'next-service' ? 1 : -1;
        const nextIdx = (Math.max(0, currentIdx) + delta + wsServices.length) % wsServices.length;
        await state.selectService(wsServices[nextIdx].id, false);
        return;
      }
      if (command.startsWith('switch-service:') || command.startsWith('switch-service-')) {
        const sep = command.includes(':') ? ':' : '-';
        const parts = command.split(sep);
        const index = Number(parts[parts.length - 1]) - 1;
        const activeWs = getActiveWorkspace(state.config);
        if (!activeWs || Number.isNaN(index) || index < 0) {
          return;
        }
        const wsServices = getWorkspaceServices(state.config, activeWs.id);
        const target = wsServices[index];
        if (target) {
          await state.selectService(target.id, false);
        }
      }
    },
  };
});
