import { create } from 'zustand';
import {
  createDefaultConfig,
  getRecipe,
  isAllowedNativeAuthDeepLink,
  LanPairingPayloadSchema,
  resolveEffectiveRecipe,
  resolveMobileDisplayMode,
  type AppConfig,
  type AppSettings,
  type BadgeMap,
  type HibernationMap,
  type InstalledNativeAppInfo,
  type LanPairingPayload,
  type LanRemoteShelfItem,
  type MobileDisplayMode,
  type NotificationRecord,
  type PhoneLinkActionOutcome,
  type RecipeId,
  type ResolvedMobileDisplayMode,
  type ServiceInstance,
  type SharedShelfItem,
  type Snippet,
  type Unsubscribe,
  type ViewportBounds,
  type Workspace,
} from '@onechat/shared';
import {
  getMobileEngine,
  isNativeMobilePlatform,
  type MobileRuntimeInfo,
} from '../lib/mobileBridge';
import {
  createMobileId,
  cycleMobileDisplayMode,
  decodeQrDataUrl,
  getDisplayModeLabel,
  hasQrDecoderOverride,
  parseLanPairingInput,
} from '../lib/mobileUtils';
import { detectMobileLanguage, translate, type MobileLanguage } from '../lib/i18nCore';

/**
 * Active bottom sheet or modal overlay identifier in the mobile shell.
 */
export type MobileSheetType =
  | 'none'
  | 'shelf'
  | 'lansync'
  | 'phonelink'
  | 'snippets'
  | 'notifications'
  | 'catalog'
  | 'settings'
  | 'workspaces'
  | 'help';

/**
 * Input payload for adding a new service instance on mobile.
 */
export interface AddMobileServiceInput {
  recipeId: RecipeId;
  name: string;
  url: string;
  hibernationMinutes?: number;
  mobileDisplayMode?: MobileDisplayMode;
  customCss?: string;
}

/**
 * Live PC ↔ Android LAN Sync pairing and remote shelf session state.
 */
export interface LanSessionState {
  pairing: LanPairingPayload | null;
  connected: boolean;
  busy: boolean;
  deviceName: string | null;
  activeHost: string | null;
  workspacesCount: number;
  remoteShelfItems: LanRemoteShelfItem[];
  error: string | null;
}

/**
 * Live login QR preview snapshot captured inside `PhoneLinkSheet` before leaving OneChatApp.
 */
export interface PhoneLinkQrPreview {
  serviceId: string;
  qrImageDataUrl: string | null;
  decodedQr: string | null;
  decodedValidDeepLink: boolean;
  authenticated: boolean;
  loading: boolean;
  error: string | null;
}

/**
 * Root mobile Zustand state and action contract.
 */
export interface MobileStoreState {
  config: AppConfig;
  initialized: boolean;
  runtimeInfo: MobileRuntimeInfo;
  badges: BadgeMap;
  hibernatedMap: HibernationMap;
  notifications: NotificationRecord[];
  shelfItems: SharedShelfItem[];
  armedShelfItemId: string | null;
  activeSheet: MobileSheetType;
  overflowMenuOpen: boolean;
  editingServiceId: string | null;
  showFocusChatList: boolean;
  findBarOpen: boolean;
  findQuery: string;
  isLocked: boolean;
  hasPin: boolean;
  privacyShield: boolean;
  imeBottomInset: number;
  lastPrimaryBounds: ViewportBounds | null;
  lastSecondaryBounds: ViewportBounds | null;
  lanSession: LanSessionState;
  installedApps: InstalledNativeAppInfo[];
  authenticatedMap: Record<string, boolean>;
  phoneLinkPreview: PhoneLinkQrPreview | null;
  phoneLinkBusy: boolean;
  lastPhoneLinkOutcome: PhoneLinkActionOutcome | null;
  lanRemoteServices: ServiceInstance[];
  toastMessage: string | null;
  language: MobileLanguage;

  init: () => Promise<Unsubscribe>;
  showToast: (message: string | null) => void;
  setLanguage: (language: MobileLanguage) => void;

  // Sheets & overlays
  openSheet: (
    sheet: Exclude<MobileSheetType, 'none'>,
    editingServiceId?: string | null,
  ) => Promise<void>;
  toggleSheet: (sheet: Exclude<MobileSheetType, 'none'>) => Promise<void>;
  closeSheet: () => Promise<void>;
  setOverflowMenuOpen: (open: boolean) => Promise<void>;

  // Workspaces
  switchWorkspace: (workspaceId: string) => Promise<void>;
  addWorkspace: (name: string, icon: string) => Promise<void>;
  deleteWorkspace: (workspaceId: string) => Promise<void>;
  toggleWorkspaceMute: (workspaceId: string) => Promise<void>;

  // Services, display modes & split view
  selectService: (serviceId: string, asSplitPane?: boolean) => Promise<void>;
  addService: (input: AddMobileServiceInput) => Promise<void>;
  updateService: (serviceId: string, patch: Partial<ServiceInstance>) => Promise<void>;
  deleteService: (serviceId: string) => Promise<void>;
  cycleActiveServiceDisplayMode: () => Promise<void>;
  setServiceDisplayMode: (serviceId: string, mode: ResolvedMobileDisplayMode) => Promise<void>;
  toggleFocusChatList: () => Promise<void>;
  toggleSplitView: () => Promise<void>;
  setSplitRatio: (ratio: number) => Promise<void>;
  reloadActiveService: (hard?: boolean) => Promise<void>;
  resetServiceSession: (serviceId: string) => Promise<void>;
  toggleServiceHibernation: (serviceId: string) => Promise<void>;
  wakeService: (serviceId: string) => Promise<void>;
  toggleServiceMute: (serviceId: string) => Promise<void>;

  // Find in page
  openFindBar: () => void;
  closeFindBar: () => Promise<void>;
  setFindQuery: (query: string) => Promise<void>;
  findNext: (forward?: boolean) => Promise<void>;

  // Shared Media Shelf
  pickFilesToShelf: () => Promise<void>;
  toggleArmShelfItem: (itemId: string) => Promise<void>;
  copyShelfItem: (itemId: string) => Promise<void>;
  shareShelfItem: (itemId: string) => Promise<void>;
  removeShelfItem: (itemId: string) => Promise<void>;
  clearShelf: () => Promise<void>;

  // PC LAN QR Sync
  connectLanPairing: (rawOrPayload: string | LanPairingPayload) => Promise<boolean>;
  disconnectLan: () => void;
  refreshLanRemoteShelf: () => Promise<void>;
  refreshLanRemoteServices: () => Promise<void>;
  syncConfigFromPc: () => Promise<boolean>;
  pullShelfItemFromPc: (remoteItemId: string) => Promise<boolean>;
  pushShelfItemToPc: (localItemId: string) => Promise<boolean>;

  // Same-Phone & Desktop-to-Phone Native Account Linking
  previewActiveServiceLoginQr: () => Promise<void>;
  submitWhatsAppPairingPhone: (phoneNumber: string) => Promise<PhoneLinkActionOutcome | null>;
  linkActiveServiceWithPhoneApp: (
    strategy?: 'auto' | 'qr-gallery' | 'phone-code' | 'split-screen',
  ) => Promise<PhoneLinkActionOutcome | null>;
  switchActiveServiceLoginMethod: (method: 'phone' | 'qr' | 'teams-com') => Promise<void>;
  openNativePhoneApp: (recipeId?: RecipeId, launchAdjacent?: boolean) => Promise<boolean>;
  approveDesktopLoginFromPhone: (
    remoteService: Pick<ServiceInstance, 'id' | 'recipeId' | 'name' | 'url'>,
  ) => Promise<PhoneLinkActionOutcome | null>;

  // Quick Snippets
  addSnippet: (title: string, content: string) => Promise<void>;
  deleteSnippet: (snippetId: string) => Promise<void>;
  insertSnippet: (content: string) => Promise<void>;

  // Notifications & DND
  markAllNotificationsRead: () => Promise<void>;
  clearNotifications: () => Promise<void>;
  jumpToNotification: (record: NotificationRecord) => Promise<void>;
  toggleGlobalDnd: () => Promise<void>;

  // Security, Settings & Backups
  updateSettings: (patch: Partial<AppSettings>) => Promise<void>;
  setPin: (pin: string) => Promise<{ ok: boolean; error?: string }>;
  disablePin: (currentPin: string) => Promise<{ ok: boolean; error?: string }>;
  unlockWithPin: (pin: string) => Promise<boolean>;
  unlockWithBiometrics: () => Promise<boolean>;
  lockNow: () => Promise<void>;
  setPrivacyShield: (enabled: boolean) => Promise<void>;
  setBackgroundSync: (enabled: boolean) => Promise<void>;
  exportBackupJson: () => Promise<{ ok: boolean; json?: string; error?: string }>;
  importBackupJson: (json: string) => Promise<{ ok: boolean; error?: string }>;

  // Native viewport bounds sync
  syncViewportBounds: (
    primary: ViewportBounds | null,
    secondary?: ViewportBounds | null,
  ) => Promise<void>;
  syncOverlayState: () => Promise<void>;
}

const DEFAULT_RUNTIME_INFO: MobileRuntimeInfo = {
  flavor: 'sideload',
  multiProfileSupported: true,
  biometricAvailable: true,
  backgroundSyncEnabled: false,
};

const INITIAL_LAN_SESSION: LanSessionState = {
  pairing: null,
  connected: false,
  busy: false,
  deviceName: null,
  activeHost: null,
  workspacesCount: 0,
  remoteShelfItems: [],
  error: null,
};

/**
 * Returns the active workspace from a given `AppConfig`.
 *
 * @param config - Persisted app configuration.
 * @returns Active workspace or first available workspace.
 */
export function getActiveMobileWorkspace(config: AppConfig): Workspace | undefined {
  return config.workspaces.find((ws) => ws.id === config.activeWorkspaceId) ?? config.workspaces[0];
}

/**
 * Returns ordered services belonging to the given workspace ID.
 *
 * @param config - Persisted app configuration.
 * @param workspaceId - Target workspace ID.
 * @returns Ordered service instances in the workspace.
 */
export function getMobileWorkspaceServices(
  config: AppConfig,
  workspaceId: string,
): ServiceInstance[] {
  return config.services
    .filter((svc) => svc.workspaceId === workspaceId)
    .sort((a, b) => a.order - b.order);
}

/**
 * Returns `true` whenever a UI overlay/sheet/menu/lock requires native WebView suspension.
 *
 * @param state - Slice of overlay-relevant store flags.
 * @returns `true` if native service WebViews should yield z-order to React overlays.
 */
export function isMobileOverlayOpen(
  state: Pick<MobileStoreState, 'activeSheet' | 'overflowMenuOpen' | 'isLocked'>,
): boolean {
  return state.isLocked || state.activeSheet !== 'none' || state.overflowMenuOpen;
}

/**
 * Primary mobile Zustand store coordinating workspaces, touch bottom sheets,
 * `MobileDisplayMode` adaptation, Shared Media Shelf arming, PC LAN Sync,
 * biometric/PIN lock, and native `OneChatEngine` WebView pooling.
 */
const MOBILE_LANGUAGE_STORAGE_KEY = 'onechat.mobile.language';

function readPersistedMobileLanguage(): MobileLanguage | null {
  try {
    const stored =
      typeof window !== 'undefined'
        ? window.localStorage?.getItem(MOBILE_LANGUAGE_STORAGE_KEY)
        : null;
    return stored === 'en' || stored === 'vi' ? stored : null;
  } catch {
    return null;
  }
}

function persistMobileLanguage(language: MobileLanguage): void {
  try {
    if (typeof window !== 'undefined') {
      window.localStorage?.setItem(MOBILE_LANGUAGE_STORAGE_KEY, language);
    }
  } catch {
    // Storage may be unavailable (private mode / quota); keep the in-memory choice.
  }
}

export const useMobileStore = create<MobileStoreState>((set, get) => {
  const syncNativeViews = async (nextConfig: AppConfig): Promise<void> => {
    const engine = getMobileEngine();
    const ws = getActiveMobileWorkspace(nextConfig);
    await engine.activateViews({
      primaryServiceId: ws?.activeServiceId ?? null,
      secondaryServiceId: ws?.splitServiceId ?? null,
      services: nextConfig.services,
    });
  };

  const persistConfig = async (nextConfig: AppConfig, activate = false): Promise<void> => {
    set({ config: nextConfig });
    const engine = getMobileEngine();
    await engine.saveConfig({ config: nextConfig });
    if (activate) {
      await syncNativeViews(nextConfig);
    }
  };

  const pushOverlayFlag = async (): Promise<void> => {
    const state = get();
    const active = isMobileOverlayOpen(state);
    await getMobileEngine().setOverlayActive({ active });
  };

  return {
    config: createDefaultConfig(),
    initialized: false,
    runtimeInfo: DEFAULT_RUNTIME_INFO,
    badges: {},
    hibernatedMap: {},
    notifications: [],
    shelfItems: [],
    armedShelfItemId: null,
    activeSheet: 'none',
    overflowMenuOpen: false,
    editingServiceId: null,
    showFocusChatList: false,
    findBarOpen: false,
    findQuery: '',
    isLocked: false,
    hasPin: false,
    privacyShield: false,
    imeBottomInset: 0,
    lastPrimaryBounds: null,
    lastSecondaryBounds: null,
    lanSession: { ...INITIAL_LAN_SESSION },
    installedApps: [],
    authenticatedMap: {},
    phoneLinkPreview: null,
    phoneLinkBusy: false,
    lastPhoneLinkOutcome: null,
    lanRemoteServices: [],
    toastMessage: null,
    language: readPersistedMobileLanguage() ?? detectMobileLanguage(),

    showToast(message) {
      set({ toastMessage: message });
    },

    setLanguage(language) {
      persistMobileLanguage(language);
      set({ language });
    },

    async init() {
      const engine = getMobileEngine();
      const [runtimeInfo, configRes, shelfRes, notifRes, lockStatus, installedRes] =
        await Promise.all([
          engine.getRuntimeInfo(),
          engine.getConfig(),
          engine.listShelf(),
          engine.listNotifications(),
          engine.getLockStatus(),
          engine.detectInstalledApps().catch(() => ({ apps: [] as InstalledNativeAppInfo[] })),
        ]);

      set({
        runtimeInfo,
        config: configRes.config,
        shelfItems: shelfRes.items,
        armedShelfItemId: shelfRes.armedItemId,
        notifications: notifRes.notifications,
        isLocked: lockStatus.locked,
        hasPin: lockStatus.hasPin,
        privacyShield: lockStatus.privacyShield,
        installedApps: installedRes.apps ?? [],
        initialized: true,
      });

      await syncNativeViews(configRes.config);
      await pushOverlayFlag();

      const handles = await Promise.all([
        engine.addListener('badgesUpdated', (payload) => {
          if (!payload || typeof payload !== 'object') {
            return;
          }
          const obj = payload as Record<string, unknown>;
          const nextBadges =
            'badges' in obj && obj.badges && typeof obj.badges === 'object'
              ? (obj.badges as BadgeMap)
              : (obj as unknown as BadgeMap);
          set({ badges: nextBadges });
        }),
        engine.addListener('hibernationChanged', (payload) => {
          if (!payload || typeof payload !== 'object') {
            return;
          }
          const obj = payload as Record<string, unknown>;
          if ('hibernated' in obj && obj.hibernated && typeof obj.hibernated === 'object') {
            set({ hibernatedMap: obj.hibernated as HibernationMap });
            return;
          }
          if (typeof obj.serviceId === 'string' && typeof obj.hibernated === 'boolean') {
            set((prev) => ({
              hibernatedMap: {
                ...prev.hibernatedMap,
                [obj.serviceId as string]: obj.hibernated as boolean,
              },
            }));
            return;
          }
          set({ hibernatedMap: obj as unknown as HibernationMap });
        }),
        engine.addListener('notificationNew', (payload) => {
          if (!payload || typeof payload !== 'object') {
            return;
          }
          const obj = payload as Record<string, unknown>;
          const record =
            'notification' in obj && obj.notification && typeof obj.notification === 'object'
              ? (obj.notification as NotificationRecord)
              : (obj as unknown as NotificationRecord);
          if (typeof record.id === 'string') {
            set((prev) => ({ notifications: [record, ...prev.notifications] }));
          }
        }),
        engine.addListener('shelfUpdated', (payload) => {
          if (Array.isArray(payload)) {
            set({ shelfItems: payload as SharedShelfItem[] });
            return;
          }
          if (payload && typeof payload === 'object') {
            const obj = payload as Record<string, unknown>;
            if (Array.isArray(obj.items)) {
              set((prev) => ({
                shelfItems: obj.items as SharedShelfItem[],
                armedShelfItemId:
                  'armedItemId' in obj
                    ? ((obj.armedItemId as string | null) ?? null)
                    : prev.armedShelfItemId,
              }));
            }
          }
        }),
        engine.addListener('imeInsetsChanged', (payload) => {
          if (!payload || typeof payload !== 'object') {
            return;
          }
          const obj = payload as Record<string, unknown>;
          const raw = Number(obj.bottom ?? obj.bottomInset ?? obj.imeBottom ?? 0);
          set({ imeBottomInset: Number.isFinite(raw) && raw > 0 ? raw : 0 });
        }),
        engine.addListener('serviceAuthChanged', (payload) => {
          if (!payload || typeof payload !== 'object') {
            return;
          }
          const obj = payload as Record<string, unknown>;
          if (typeof obj.serviceId !== 'string' || typeof obj.authenticated !== 'boolean') {
            return;
          }
          const { serviceId, authenticated } = obj;
          const state = get();
          const activeWs = getActiveMobileWorkspace(state.config);
          const shouldAutoCloseSheet =
            authenticated &&
            state.activeSheet === 'phonelink' &&
            activeWs?.activeServiceId === serviceId;

          set((prev) => ({
            authenticatedMap: {
              ...prev.authenticatedMap,
              [serviceId]: authenticated,
            },
            phoneLinkPreview:
              prev.phoneLinkPreview?.serviceId === serviceId
                ? { ...prev.phoneLinkPreview, authenticated }
                : prev.phoneLinkPreview,
            ...(shouldAutoCloseSheet
              ? {
                  activeSheet: 'none' as MobileSheetType,
                  editingServiceId: null,
                  overflowMenuOpen: false,
                  toastMessage: '✓ Account linked and active inside OneChatApp!',
                }
              : {}),
          }));
          if (shouldAutoCloseSheet) {
            pushOverlayFlag().catch(() => {});
          }
        }),
      ]);

      return () => {
        handles.forEach((handle) => {
          handle.remove().catch(() => {});
        });
      };
    },

    async openSheet(sheet, editingServiceId = null) {
      set({
        activeSheet: sheet,
        editingServiceId,
        overflowMenuOpen: false,
      });
      await pushOverlayFlag();
    },

    async toggleSheet(sheet) {
      const current = get().activeSheet;
      const nextSheet: MobileSheetType = current === sheet ? 'none' : sheet;
      set({
        activeSheet: nextSheet,
        editingServiceId: null,
        overflowMenuOpen: false,
      });
      await pushOverlayFlag();
    },

    async closeSheet() {
      set({
        activeSheet: 'none',
        editingServiceId: null,
        overflowMenuOpen: false,
      });
      await pushOverlayFlag();
    },

    async setOverflowMenuOpen(open) {
      set({ overflowMenuOpen: open });
      await pushOverlayFlag();
    },

    async switchWorkspace(workspaceId) {
      const { config } = get();
      if (!config.workspaces.some((ws) => ws.id === workspaceId)) {
        return;
      }
      const nextConfig: AppConfig = {
        ...config,
        activeWorkspaceId: workspaceId,
      };
      set({ showFocusChatList: false, findBarOpen: false, findQuery: '' });
      await persistConfig(nextConfig, true);
      await get().closeSheet();
    },

    async addWorkspace(name, icon) {
      const trimmed = name.trim();
      if (!trimmed) {
        return;
      }
      const { config } = get();
      const newWs: Workspace = {
        id: createMobileId('ws'),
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
        activeWorkspaceId: newWs.id,
        workspaces: [...config.workspaces, newWs],
      };
      set({ showFocusChatList: false });
      await persistConfig(nextConfig, true);
      set({
        toastMessage: translate(get().language, 'Created workspace "{name}"', { name: newWs.name }),
      });
    },

    async deleteWorkspace(workspaceId) {
      const { config } = get();
      if (config.workspaces.length <= 1) {
        set({ toastMessage: 'At least one workspace is required.' });
        return;
      }
      const remaining = config.workspaces
        .filter((ws) => ws.id !== workspaceId)
        .map((ws, idx) => ({ ...ws, order: idx }));
      const nextActiveId =
        config.activeWorkspaceId === workspaceId ? remaining[0].id : config.activeWorkspaceId;
      const nextConfig: AppConfig = {
        ...config,
        activeWorkspaceId: nextActiveId,
        workspaces: remaining,
        services: config.services.filter((svc) => svc.workspaceId !== workspaceId),
      };
      await persistConfig(nextConfig, true);
      set({ toastMessage: 'Workspace removed' });
    },

    async toggleWorkspaceMute(workspaceId) {
      const { config } = get();
      const nextConfig: AppConfig = {
        ...config,
        workspaces: config.workspaces.map((ws) =>
          ws.id === workspaceId ? { ...ws, isMuted: !ws.isMuted } : ws,
        ),
      };
      await persistConfig(nextConfig, false);
    },

    async selectService(serviceId, asSplitPane = false) {
      const { config, hibernatedMap } = get();
      const activeWs = getActiveMobileWorkspace(config);
      if (!activeWs) {
        return;
      }
      const nextWorkspaces = config.workspaces.map((ws) => {
        if (ws.id !== activeWs.id) {
          return ws;
        }
        if (asSplitPane) {
          if (ws.activeServiceId === serviceId) {
            return ws;
          }
          return { ...ws, splitServiceId: serviceId };
        }
        const nextSplit = ws.splitServiceId === serviceId ? null : ws.splitServiceId;
        return { ...ws, activeServiceId: serviceId, splitServiceId: nextSplit };
      });

      if (hibernatedMap[serviceId]) {
        await getMobileEngine().wakeService({ serviceId });
      }
      set({ showFocusChatList: false });
      await persistConfig({ ...config, workspaces: nextWorkspaces }, true);
    },

    async addService(input) {
      const { config } = get();
      const activeWs = getActiveMobileWorkspace(config);
      if (!activeWs) {
        return;
      }
      const wsServices = getMobileWorkspaceServices(config, activeWs.id);
      const recipe = getRecipe(input.recipeId);
      const newService: ServiceInstance = {
        id: createMobileId('svc'),
        workspaceId: activeWs.id,
        recipeId: input.recipeId,
        name: input.name.trim() || recipe.name,
        url: input.url.trim() || recipe.defaultUrl,
        customCss: input.customCss ?? '',
        isMuted: false,
        audioMuted: false,
        zoomFactor: 1,
        hibernationMinutes: input.hibernationMinutes ?? recipe.defaultHibernationMinutes,
        mobileDisplayMode: input.mobileDisplayMode ?? 'auto',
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
      set({ showFocusChatList: false });
      await persistConfig(nextConfig, true);
      set({ toastMessage: translate(get().language, 'Added {name}', { name: newService.name }) });
    },

    async updateService(serviceId, patch) {
      const { config } = get();
      const nextConfig: AppConfig = {
        ...config,
        services: config.services.map((svc) => (svc.id === serviceId ? { ...svc, ...patch } : svc)),
      };
      await persistConfig(nextConfig, true);
      set({ toastMessage: 'Service updated' });
    },

    async deleteService(serviceId) {
      const { config } = get();
      const target = config.services.find((svc) => svc.id === serviceId);
      if (!target) {
        return;
      }
      const remaining = config.services.filter((svc) => svc.id !== serviceId);
      const wsRemaining = remaining
        .filter((svc) => svc.workspaceId === target.workspaceId)
        .sort((a, b) => a.order - b.order);

      const nextWorkspaces = config.workspaces.map((ws) => {
        if (ws.id !== target.workspaceId) {
          return ws;
        }
        const nextActive =
          ws.activeServiceId === serviceId ? (wsRemaining[0]?.id ?? null) : ws.activeServiceId;
        const nextSplit =
          ws.splitServiceId === serviceId || ws.splitServiceId === nextActive
            ? null
            : ws.splitServiceId;
        return { ...ws, activeServiceId: nextActive, splitServiceId: nextSplit };
      });
      await getMobileEngine()
        .resetServiceSession({ serviceId })
        .catch(() => {});
      await persistConfig(
        {
          ...config,
          workspaces: nextWorkspaces,
          services: remaining,
        },
        true,
      );
      set({ toastMessage: translate(get().language, 'Removed {name}', { name: target.name }) });
    },

    async cycleActiveServiceDisplayMode() {
      const { config } = get();
      const activeWs = getActiveMobileWorkspace(config);
      const activeSvc = config.services.find((svc) => svc.id === activeWs?.activeServiceId);
      if (!activeSvc) {
        return;
      }
      const currentResolved = resolveMobileDisplayMode(activeSvc);
      const nextMode = cycleMobileDisplayMode(currentResolved);
      await get().setServiceDisplayMode(activeSvc.id, nextMode);
    },

    async setServiceDisplayMode(serviceId, mode) {
      const { config } = get();
      const nextConfig: AppConfig = {
        ...config,
        services: config.services.map((svc) =>
          svc.id === serviceId ? { ...svc, mobileDisplayMode: mode } : svc,
        ),
      };
      set({ showFocusChatList: false });
      await persistConfig(nextConfig, false);
      await getMobileEngine().setServiceDisplayMode({
        serviceId,
        mode,
        showFocusChatList: false,
      });
      const { language } = get();
      set({
        toastMessage: translate(language, 'Mode: {mode}', {
          mode: translate(language, getDisplayModeLabel(mode)),
        }),
      });
    },

    async toggleFocusChatList() {
      const { config, showFocusChatList } = get();
      const activeWs = getActiveMobileWorkspace(config);
      const activeSvc = config.services.find((svc) => svc.id === activeWs?.activeServiceId);
      if (!activeSvc) {
        return;
      }
      const resolved = resolveMobileDisplayMode(activeSvc);
      if (resolved !== 'desktop-focus') {
        return;
      }
      const nextShow = !showFocusChatList;
      set({ showFocusChatList: nextShow });
      await getMobileEngine().setServiceDisplayMode({
        serviceId: activeSvc.id,
        mode: 'desktop-focus',
        showFocusChatList: nextShow,
      });
    },

    async toggleSplitView() {
      const { config } = get();
      const activeWs = getActiveMobileWorkspace(config);
      if (!activeWs) {
        return;
      }
      const wsServices = getMobileWorkspaceServices(config, activeWs.id);
      if (activeWs.splitServiceId) {
        const nextWorkspaces = config.workspaces.map((ws) =>
          ws.id === activeWs.id ? { ...ws, splitServiceId: null } : ws,
        );
        await persistConfig({ ...config, workspaces: nextWorkspaces }, true);
        set({ overflowMenuOpen: false });
        await pushOverlayFlag();
        return;
      }
      const candidate = wsServices.find((svc) => svc.id !== activeWs.activeServiceId);
      if (!candidate) {
        set({
          toastMessage: 'Add at least 2 services in this workspace for Split View.',
          overflowMenuOpen: false,
        });
        await pushOverlayFlag();
        return;
      }
      const nextWorkspaces = config.workspaces.map((ws) =>
        ws.id === activeWs.id ? { ...ws, splitServiceId: candidate.id } : ws,
      );
      await persistConfig({ ...config, workspaces: nextWorkspaces }, true);
      set({ overflowMenuOpen: false, toastMessage: 'Split View enabled' });
      await pushOverlayFlag();
    },

    async setSplitRatio(ratio) {
      const clamped = Math.min(0.75, Math.max(0.25, ratio));
      const { config } = get();
      const activeWs = getActiveMobileWorkspace(config);
      if (!activeWs) {
        return;
      }
      const nextWorkspaces = config.workspaces.map((ws) =>
        ws.id === activeWs.id ? { ...ws, splitRatio: clamped } : ws,
      );
      await persistConfig({ ...config, workspaces: nextWorkspaces }, false);
    },

    async reloadActiveService(hard = false) {
      const activeWs = getActiveMobileWorkspace(get().config);
      if (!activeWs?.activeServiceId) {
        return;
      }
      await getMobileEngine().reloadService({ serviceId: activeWs.activeServiceId, hard });
      set({ overflowMenuOpen: false, toastMessage: 'Reloading service...' });
      await pushOverlayFlag();
    },

    async resetServiceSession(serviceId) {
      await getMobileEngine().resetServiceSession({ serviceId });
      set((prev) => ({
        authenticatedMap: { ...prev.authenticatedMap, [serviceId]: false },
        toastMessage: 'Service session cleared',
      }));
    },

    async toggleServiceHibernation(serviceId) {
      const { hibernatedMap } = get();
      const isSleeping = Boolean(hibernatedMap[serviceId]);
      if (isSleeping) {
        await get().wakeService(serviceId);
      } else {
        await getMobileEngine().hibernateService({ serviceId });
        set((prev) => ({
          hibernatedMap: { ...prev.hibernatedMap, [serviceId]: true },
          overflowMenuOpen: false,
          toastMessage: 'Service hibernated to free RAM',
        }));
        await pushOverlayFlag();
      }
    },

    async wakeService(serviceId) {
      await getMobileEngine().wakeService({ serviceId });
      set((prev) => ({
        hibernatedMap: { ...prev.hibernatedMap, [serviceId]: false },
        overflowMenuOpen: false,
      }));
      await pushOverlayFlag();
    },

    async toggleServiceMute(serviceId) {
      const { config } = get();
      const target = config.services.find((svc) => svc.id === serviceId);
      if (!target) {
        return;
      }
      const nextMuted = !target.isMuted;
      const nextConfig: AppConfig = {
        ...config,
        services: config.services.map((svc) =>
          svc.id === serviceId ? { ...svc, isMuted: nextMuted, audioMuted: nextMuted } : svc,
        ),
      };
      await persistConfig(nextConfig, false);
      set({
        overflowMenuOpen: false,
        toastMessage: translate(get().language, nextMuted ? 'Muted {name}' : 'Unmuted {name}', {
          name: target.name,
        }),
      });
      await pushOverlayFlag();
    },

    openFindBar() {
      set({ findBarOpen: true, overflowMenuOpen: false });
      pushOverlayFlag().catch(() => {});
    },

    async closeFindBar() {
      const activeWs = getActiveMobileWorkspace(get().config);
      set({ findBarOpen: false, findQuery: '' });
      if (activeWs?.activeServiceId) {
        await getMobileEngine().clearFindInPage({ serviceId: activeWs.activeServiceId });
      }
    },

    async setFindQuery(query) {
      set({ findQuery: query });
      const activeWs = getActiveMobileWorkspace(get().config);
      if (!activeWs?.activeServiceId) {
        return;
      }
      if (!query.trim()) {
        await getMobileEngine().clearFindInPage({ serviceId: activeWs.activeServiceId });
        return;
      }
      await getMobileEngine().findInPage({
        serviceId: activeWs.activeServiceId,
        query: query.trim(),
        forward: true,
      });
    },

    async findNext(forward = true) {
      const { config, findQuery } = get();
      const activeWs = getActiveMobileWorkspace(config);
      if (!activeWs?.activeServiceId || !findQuery.trim()) {
        return;
      }
      await getMobileEngine().findInPage({
        serviceId: activeWs.activeServiceId,
        query: findQuery.trim(),
        forward,
      });
    },

    async pickFilesToShelf() {
      const res = await getMobileEngine().pickFilesToShelf();
      set({
        shelfItems: res.items,
        armedShelfItemId: res.armedItemId,
      });
    },

    async toggleArmShelfItem(itemId) {
      const currentArmed = get().armedShelfItemId;
      const nextTarget = currentArmed === itemId ? null : itemId;
      const res = await getMobileEngine().armShelfItem({ itemId: nextTarget });
      if (res.ok) {
        set({
          armedShelfItemId: res.armedItemId,
          toastMessage: res.armedItemId
            ? 'Armed: Tap 📎 inside any chat to attach immediately'
            : 'Shelf attachment disarmed',
        });
      }
    },

    async copyShelfItem(itemId) {
      const res = await getMobileEngine().copyShelfItem({ itemId });
      set({
        toastMessage: res.ok
          ? 'Copied to Android clipboard'
          : res.error || 'Unable to copy shelf item',
      });
    },

    async shareShelfItem(itemId) {
      const res = await getMobileEngine().shareShelfItem({ itemId });
      set({
        toastMessage: res.ok
          ? 'Opened Android Share Sheet'
          : res.error || 'Unable to share shelf item',
      });
    },

    async removeShelfItem(itemId) {
      const res = await getMobileEngine().removeShelfItem({ itemId });
      set({
        shelfItems: res.items,
        armedShelfItemId: res.armedItemId,
      });
    },

    async clearShelf() {
      await getMobileEngine().clearShelf();
      set({ shelfItems: [], armedShelfItemId: null });
    },

    async connectLanPairing(rawOrPayload) {
      let pairing: LanPairingPayload;
      if (typeof rawOrPayload === 'string') {
        const parsed = parseLanPairingInput(rawOrPayload);
        if (!parsed.ok) {
          set((prev) => ({
            lanSession: { ...prev.lanSession, error: parsed.error, connected: false, busy: false },
          }));
          return false;
        }
        pairing = parsed.payload;
      } else {
        const validated = LanPairingPayloadSchema.safeParse(rawOrPayload);
        if (!validated.success) {
          set((prev) => ({
            lanSession: {
              ...prev.lanSession,
              error: validated.error.issues[0]?.message || 'Invalid LAN pairing payload.',
              connected: false,
              busy: false,
            },
          }));
          return false;
        }
        pairing = validated.data;
      }

      set((prev) => ({
        lanSession: { ...prev.lanSession, busy: true, error: null },
      }));

      const engine = getMobileEngine();
      const pingRes = await engine.lanPing({ pairing });
      if (!pingRes.ok) {
        set({
          lanSession: {
            ...INITIAL_LAN_SESSION,
            error: pingRes.error || 'Could not reach Desktop over local Wi-Fi.',
          },
        });
        return false;
      }

      const [shelfRes, remoteCfgRes] = await Promise.all([
        engine.lanListRemoteShelf({ pairing }),
        engine.lanPullConfig({ pairing }).catch(() => ({ ok: false as const })),
      ]);
      const remoteServices =
        remoteCfgRes.ok && 'config' in remoteCfgRes && remoteCfgRes.config
          ? remoteCfgRes.config.services
          : [];
      set({
        lanSession: {
          pairing,
          connected: true,
          busy: false,
          deviceName: pingRes.deviceName ?? pairing.deviceName,
          activeHost: pingRes.activeHost ?? pairing.host,
          workspacesCount: pingRes.workspacesCount ?? 0,
          remoteShelfItems: shelfRes.ok && shelfRes.items ? shelfRes.items : [],
          error: null,
        },
        lanRemoteServices: remoteServices,
        toastMessage: translate(get().language, 'Connected to {name}', {
          name: pingRes.deviceName ?? pairing.deviceName,
        }),
      });
      return true;
    },

    disconnectLan() {
      set({
        lanSession: { ...INITIAL_LAN_SESSION },
        lanRemoteServices: [],
        toastMessage: 'Disconnected from PC LAN Sync',
      });
    },

    async refreshLanRemoteServices() {
      const { pairing } = get().lanSession;
      if (!pairing) {
        return;
      }
      set((prev) => ({ lanSession: { ...prev.lanSession, busy: true, error: null } }));
      const res = await getMobileEngine().lanPullConfig({ pairing });
      if (!res.ok || !res.config) {
        set((prev) => ({
          lanSession: {
            ...prev.lanSession,
            busy: false,
            error: res.error || 'Failed to load PC services.',
          },
        }));
        return;
      }
      set((prev) => ({
        lanRemoteServices: res.config?.services ?? [],
        lanSession: {
          ...prev.lanSession,
          busy: false,
          workspacesCount: res.config?.workspaces.length ?? prev.lanSession.workspacesCount,
          error: null,
        },
      }));
    },

    async refreshLanRemoteShelf() {
      const { pairing } = get().lanSession;
      if (!pairing) {
        return;
      }
      set((prev) => ({ lanSession: { ...prev.lanSession, busy: true, error: null } }));
      const res = await getMobileEngine().lanListRemoteShelf({ pairing });
      if (!res.ok) {
        set((prev) => ({
          lanSession: {
            ...prev.lanSession,
            busy: false,
            error: res.error || 'Failed to refresh PC shelf.',
          },
        }));
        return;
      }
      set((prev) => ({
        lanSession: {
          ...prev.lanSession,
          busy: false,
          remoteShelfItems: res.items ?? [],
          error: null,
        },
      }));
    },

    async syncConfigFromPc() {
      const { pairing } = get().lanSession;
      if (!pairing) {
        return false;
      }
      set((prev) => ({ lanSession: { ...prev.lanSession, busy: true, error: null } }));
      const engine = getMobileEngine();
      const res = await engine.lanPullConfig({ pairing });
      if (!res.ok || !res.config) {
        set((prev) => ({
          lanSession: {
            ...prev.lanSession,
            busy: false,
            error: res.error || 'Failed to sync workspaces from PC.',
          },
        }));
        return false;
      }
      await persistConfig(res.config, true);
      set((prev) => ({
        lanRemoteServices: res.config?.services ?? prev.lanRemoteServices,
        lanSession: {
          ...prev.lanSession,
          busy: false,
          workspacesCount: res.config?.workspaces.length ?? prev.lanSession.workspacesCount,
          error: null,
        },
        toastMessage: 'Synced workspaces & snippets from PC',
      }));
      return true;
    },

    async pullShelfItemFromPc(remoteItemId) {
      const { pairing } = get().lanSession;
      if (!pairing) {
        return false;
      }
      set((prev) => ({ lanSession: { ...prev.lanSession, busy: true, error: null } }));
      const engine = getMobileEngine();
      const res = await engine.lanPullShelfItem({ pairing, remoteItemId });
      if (!res.ok) {
        set((prev) => ({
          lanSession: {
            ...prev.lanSession,
            busy: false,
            error: res.error || 'Failed to pull file from PC.',
          },
        }));
        return false;
      }
      const localShelf = await engine.listShelf();
      set((prev) => ({
        shelfItems: localShelf.items,
        armedShelfItemId: localShelf.armedItemId,
        lanSession: { ...prev.lanSession, busy: false, error: null },
        toastMessage: translate(get().language, 'Pulled {name} to Phone Shelf', {
          name: res.item?.fileName ?? 'file',
        }),
      }));
      return true;
    },

    async pushShelfItemToPc(localItemId) {
      const { pairing } = get().lanSession;
      if (!pairing) {
        return false;
      }
      set((prev) => ({ lanSession: { ...prev.lanSession, busy: true, error: null } }));
      const engine = getMobileEngine();
      const res = await engine.lanPushShelfItem({ pairing, localItemId });
      if (!res.ok) {
        set((prev) => ({
          lanSession: {
            ...prev.lanSession,
            busy: false,
            error: res.error || 'Failed to send file to PC.',
          },
        }));
        return false;
      }
      const remoteShelf = await engine.lanListRemoteShelf({ pairing });
      set((prev) => ({
        lanSession: {
          ...prev.lanSession,
          busy: false,
          remoteShelfItems:
            remoteShelf.ok && remoteShelf.items
              ? remoteShelf.items
              : prev.lanSession.remoteShelfItems,
          error: null,
        },
        toastMessage: 'Sent item to PC Shared Shelf',
      }));
      return true;
    },

    async previewActiveServiceLoginQr() {
      const { config, authenticatedMap } = get();
      const activeWs = getActiveMobileWorkspace(config);
      const activeSvc = activeWs?.activeServiceId
        ? config.services.find((svc) => svc.id === activeWs.activeServiceId)
        : undefined;
      if (!activeSvc) {
        set({ phoneLinkPreview: null });
        return;
      }

      set({
        phoneLinkPreview: {
          serviceId: activeSvc.id,
          qrImageDataUrl: null,
          decodedQr: null,
          decodedValidDeepLink: false,
          authenticated: Boolean(authenticatedMap[activeSvc.id]),
          loading: true,
          error: null,
        },
      });

      try {
        const engine = getMobileEngine();
        const capture = await engine.captureServiceLoginQr({
          serviceId: activeSvc.id,
          modeHint: 'qr',
        });

        if (capture.authenticated) {
          set((prev) => ({
            authenticatedMap: { ...prev.authenticatedMap, [activeSvc.id]: true },
            phoneLinkPreview: {
              serviceId: activeSvc.id,
              qrImageDataUrl: null,
              decodedQr: null,
              decodedValidDeepLink: false,
              authenticated: true,
              loading: false,
              error: null,
            },
          }));
          return;
        }

        const primaryQrUrl = capture.qrImageDataUrl ?? capture.fallbackQrImageDataUrl;
        if (!capture.ok || !primaryQrUrl) {
          set({
            phoneLinkPreview: {
              serviceId: activeSvc.id,
              qrImageDataUrl: null,
              decodedQr: null,
              decodedValidDeepLink: false,
              authenticated: false,
              loading: false,
              error: capture.error || 'Waiting for login QR code to load in WebView.',
            },
          });
          return;
        }

        let decodedQr = capture.qrImageDataUrl
          ? await decodeQrDataUrl(capture.qrImageDataUrl)
          : null;
        if (!decodedQr && capture.fallbackQrImageDataUrl) {
          decodedQr = await decodeQrDataUrl(capture.fallbackQrImageDataUrl);
        }
        const decodedValidDeepLink = Boolean(decodedQr && isAllowedNativeAuthDeepLink(decodedQr));

        set({
          phoneLinkPreview: {
            serviceId: activeSvc.id,
            qrImageDataUrl: primaryQrUrl,
            decodedQr,
            decodedValidDeepLink,
            authenticated: false,
            loading: false,
            error: null,
          },
        });
      } catch {
        set({
          phoneLinkPreview: {
            serviceId: activeSvc.id,
            qrImageDataUrl: null,
            decodedQr: null,
            decodedValidDeepLink: false,
            authenticated: false,
            loading: false,
            error: 'Could not capture login QR from WebView.',
          },
        });
      }
    },

    async submitWhatsAppPairingPhone(phoneNumber) {
      const { config } = get();
      const activeWs = getActiveMobileWorkspace(config);
      const activeSvc = activeWs?.activeServiceId
        ? config.services.find((svc) => svc.id === activeWs.activeServiceId)
        : undefined;
      if (!activeSvc) {
        set({ toastMessage: 'Select a chat service first.' });
        return null;
      }

      const trimmed = phoneNumber.trim();
      const digits = trimmed.replace(/\D/g, '');
      if (digits.length < 7) {
        const invalidOutcome: PhoneLinkActionOutcome = {
          ok: false,
          actionTaken: 'failed',
          message: 'Enter a valid phone number with country code (e.g. +84 912 345 678).',
        };
        set({
          lastPhoneLinkOutcome: invalidOutcome,
          toastMessage: invalidOutcome.message,
        });
        return invalidOutcome;
      }

      set({ phoneLinkBusy: true });
      try {
        const engine = getMobileEngine();
        const res = await engine.submitPhonePairingNumber({
          serviceId: activeSvc.id,
          phoneNumber: trimmed,
        });

        if (res.ok && res.pairingCode) {
          if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
            navigator.clipboard.writeText(res.pairingCode).catch(() => {});
          }
          const outcome: PhoneLinkActionOutcome = {
            ok: true,
            actionTaken: 'code-copied',
            pairingCode: res.pairingCode,
            message:
              'Pairing code copied! Tap the WhatsApp notification or tap Open WhatsApp below to paste it.',
          };
          set({
            lastPhoneLinkOutcome: outcome,
            toastMessage: outcome.message,
            phoneLinkBusy: false,
          });
          return outcome;
        }

        const failedOutcome: PhoneLinkActionOutcome = {
          ok: false,
          actionTaken: 'failed',
          message: res.error || 'Could not generate WhatsApp 8-character pairing code.',
        };
        set({
          lastPhoneLinkOutcome: failedOutcome,
          toastMessage: failedOutcome.message,
          phoneLinkBusy: false,
        });
        return failedOutcome;
      } catch {
        const fallback: PhoneLinkActionOutcome = {
          ok: false,
          actionTaken: 'failed',
          message: 'Failed to request WhatsApp phone pairing code.',
        };
        set({
          lastPhoneLinkOutcome: fallback,
          toastMessage: fallback.message,
          phoneLinkBusy: false,
        });
        return fallback;
      }
    },

    async linkActiveServiceWithPhoneApp(strategy = 'auto') {
      const { config } = get();
      const activeWs = getActiveMobileWorkspace(config);
      const activeSvc = activeWs?.activeServiceId
        ? config.services.find((svc) => svc.id === activeWs.activeServiceId)
        : undefined;
      if (!activeSvc) {
        set({ toastMessage: 'Select a chat service first.' });
        return null;
      }

      const recipe = resolveEffectiveRecipe(activeSvc);
      let modeHint: 'auto' | 'qr' | 'phone-code' = 'auto';
      if (strategy === 'phone-code') {
        modeHint = 'phone-code';
      } else if (strategy === 'qr-gallery' || strategy === 'split-screen') {
        modeHint = 'qr';
      } else if (
        recipe.id === 'telegram' ||
        recipe.id === 'discord' ||
        recipe.id === 'zalo' ||
        recipe.id === 'whatsapp'
      ) {
        modeHint = 'qr';
      }

      set({ phoneLinkBusy: true });
      try {
        const engine = getMobileEngine();
        const capture = await engine.captureServiceLoginQr({
          serviceId: activeSvc.id,
          modeHint,
        });

        if (capture.authenticated) {
          const alreadySignedIn: PhoneLinkActionOutcome = {
            ok: true,
            actionTaken: 'captured-only',
            message: '✓ Account linked and active inside OneChatApp!',
          };
          set((prev) => ({
            authenticatedMap: { ...prev.authenticatedMap, [activeSvc.id]: true },
            phoneLinkPreview: {
              serviceId: activeSvc.id,
              qrImageDataUrl: null,
              decodedQr: null,
              decodedValidDeepLink: false,
              authenticated: true,
              loading: false,
              error: null,
            },
            lastPhoneLinkOutcome: alreadySignedIn,
            toastMessage: alreadySignedIn.message,
            phoneLinkBusy: false,
          }));
          return alreadySignedIn;
        }

        if (
          !capture.ok &&
          strategy !== 'split-screen' &&
          recipe.id !== 'teams' &&
          recipe.id !== 'messenger' &&
          recipe.id !== 'slack'
        ) {
          const failedOutcome: PhoneLinkActionOutcome = {
            ok: false,
            actionTaken: 'failed',
            message: capture.error || 'Could not capture login QR from the active service.',
          };
          set({
            lastPhoneLinkOutcome: failedOutcome,
            toastMessage: failedOutcome.message,
            phoneLinkBusy: false,
          });
          return failedOutcome;
        }

        const effectiveQrImageUrl = capture.qrImageDataUrl ?? capture.fallbackQrImageDataUrl;
        let decodedQr = capture.qrImageDataUrl
          ? await decodeQrDataUrl(capture.qrImageDataUrl)
          : null;
        if (!decodedQr && capture.fallbackQrImageDataUrl) {
          decodedQr = await decodeQrDataUrl(capture.fallbackQrImageDataUrl);
        }
        const validQrText =
          decodedQr && isAllowedNativeAuthDeepLink(decodedQr) ? decodedQr : undefined;

        if (
          (recipe.id === 'telegram' ||
            recipe.id === 'discord' ||
            (recipe.id === 'whatsapp' && strategy === 'auto')) &&
          strategy !== 'split-screen'
        ) {
          if (!validQrText) {
            const waitingMsg =
              recipe.id === 'whatsapp'
                ? 'Waiting for WhatsApp login QR code to load in WebView — tap Refresh QR or use 8-Char Phone Code below.'
                : 'Waiting for login QR code to load in WebView — tap Refresh QR and try again.';
            const blockedOutcome: PhoneLinkActionOutcome = {
              ok: false,
              actionTaken: 'failed',
              qrImageDataUrl: effectiveQrImageUrl,
              message: decodedQr
                ? 'Blocked untrusted QR link — refresh the login QR code inside OneChatApp and try again.'
                : waitingMsg,
            };
            set({
              phoneLinkPreview: {
                serviceId: activeSvc.id,
                qrImageDataUrl: effectiveQrImageUrl ?? null,
                decodedQr,
                decodedValidDeepLink: false,
                authenticated: false,
                loading: false,
                error: blockedOutcome.message,
              },
              lastPhoneLinkOutcome: blockedOutcome,
              toastMessage: blockedOutcome.message,
              phoneLinkBusy: false,
            });
            return blockedOutcome;
          }
        }

        if (recipe.id === 'zalo') {
          const mustVerifyQr = isNativeMobilePlatform() || hasQrDecoderOverride();
          if (!effectiveQrImageUrl || (mustVerifyQr && !decodedQr)) {
            const waitingOutcome: PhoneLinkActionOutcome = {
              ok: false,
              actionTaken: 'failed',
              qrImageDataUrl: effectiveQrImageUrl,
              message:
                'Waiting for login QR code to load in WebView — tap Refresh QR and try again.',
            };
            set({
              phoneLinkPreview: {
                serviceId: activeSvc.id,
                qrImageDataUrl: effectiveQrImageUrl ?? null,
                decodedQr: null,
                decodedValidDeepLink: false,
                authenticated: false,
                loading: false,
                error: waitingOutcome.message,
              },
              lastPhoneLinkOutcome: waitingOutcome,
              toastMessage: waitingOutcome.message,
              phoneLinkBusy: false,
            });
            return waitingOutcome;
          }
        }

        if (effectiveQrImageUrl) {
          set({
            phoneLinkPreview: {
              serviceId: activeSvc.id,
              qrImageDataUrl: effectiveQrImageUrl,
              decodedQr,
              decodedValidDeepLink: Boolean(validQrText),
              authenticated: false,
              loading: false,
              error: null,
            },
          });
        }

        const outcome = await engine.triggerNativeAppLink({
          recipeId: recipe.id,
          qrText: validQrText,
          qrImageDataUrl: effectiveQrImageUrl,
          pairingCode: capture.pairingCode,
          launchAdjacent: strategy === 'split-screen',
          autoCleanupMs: 120_000,
        });

        set({
          lastPhoneLinkOutcome: outcome,
          toastMessage: outcome.message,
          phoneLinkBusy: false,
        });
        return outcome;
      } catch {
        const fallback: PhoneLinkActionOutcome = {
          ok: false,
          actionTaken: 'failed',
          message: 'Failed to link with installed phone app.',
        };
        set({
          lastPhoneLinkOutcome: fallback,
          toastMessage: fallback.message,
          phoneLinkBusy: false,
        });
        return fallback;
      }
    },

    async switchActiveServiceLoginMethod(method) {
      const { config } = get();
      const activeWs = getActiveMobileWorkspace(config);
      const activeSvc = activeWs?.activeServiceId
        ? config.services.find((svc) => svc.id === activeWs.activeServiceId)
        : undefined;
      if (!activeSvc) {
        set({ toastMessage: 'Select a chat service first.' });
        return;
      }

      set({ phoneLinkBusy: true });
      try {
        const engine = getMobileEngine();
        if (method === 'teams-com') {
          const teamsComUrl = 'https://teams.microsoft.com/v2/';
          if (activeSvc.url !== teamsComUrl) {
            const nextConfig: AppConfig = {
              ...config,
              services: config.services.map((svc) =>
                svc.id === activeSvc.id ? { ...svc, url: teamsComUrl } : svc,
              ),
            };
            await persistConfig(nextConfig, false);
          }
        }

        const res = await engine.switchServiceLoginMethod({
          serviceId: activeSvc.id,
          method,
        });

        await get().closeSheet();

        let toastMessage = 'Switched login method.';
        if (!res.ok) {
          toastMessage = 'Could not switch login method — try reloading the chat.';
        } else if (method === 'phone') {
          toastMessage =
            'Switched Telegram to Phone Number login (5-digit code will arrive in your Telegram app notification)';
        } else if (method === 'teams-com') {
          toastMessage = 'Switched Microsoft Teams to teams.microsoft.com/v2/';
        } else {
          toastMessage = 'Switched to QR code login.';
        }

        set({
          phoneLinkBusy: false,
          toastMessage,
        });
      } catch {
        set({
          phoneLinkBusy: false,
          toastMessage: 'Could not switch login method — try reloading the chat.',
        });
      }
    },

    async openNativePhoneApp(recipeId, launchAdjacent = false) {
      const { config } = get();
      let targetRecipeId = recipeId;
      if (!targetRecipeId) {
        const activeWs = getActiveMobileWorkspace(config);
        const activeSvc = activeWs?.activeServiceId
          ? config.services.find((svc) => svc.id === activeWs.activeServiceId)
          : undefined;
        if (activeSvc) {
          targetRecipeId = resolveEffectiveRecipe(activeSvc).id;
        }
      }
      if (!targetRecipeId) {
        set({ toastMessage: 'Select a chat service first.' });
        return false;
      }

      const res = await getMobileEngine().openInstalledNativeApp({
        recipeId: targetRecipeId,
        launchAdjacent,
      });
      let message = res.error || 'Native app is not installed on this phone.';
      if (res.ok) {
        message = launchAdjacent
          ? 'Opened installed app in split-screen'
          : 'Opened installed native app';
      }
      set({ toastMessage: message });
      return res.ok;
    },

    async approveDesktopLoginFromPhone(remoteService) {
      const { pairing } = get().lanSession;
      if (!pairing) {
        set({ toastMessage: 'Connect to Desktop LAN Sync first.' });
        return null;
      }

      set({ phoneLinkBusy: true });
      try {
        const engine = getMobileEngine();
        const snap = await engine.lanFetchLoginQr({
          pairing,
          serviceId: remoteService.id,
        });
        if (!snap.ok) {
          const failedOutcome: PhoneLinkActionOutcome = {
            ok: false,
            actionTaken: 'failed',
            message: snap.error || 'Could not capture Desktop login QR.',
          };
          set({
            lastPhoneLinkOutcome: failedOutcome,
            toastMessage: failedOutcome.message,
            phoneLinkBusy: false,
          });
          return failedOutcome;
        }

        const decodedQr = snap.qrImageDataUrl ? await decodeQrDataUrl(snap.qrImageDataUrl) : null;
        const validQrText =
          decodedQr && isAllowedNativeAuthDeepLink(decodedQr) ? decodedQr : undefined;

        const outcome = await engine.triggerNativeAppLink({
          recipeId: resolveEffectiveRecipe(remoteService).id,
          qrText: validQrText,
          qrImageDataUrl: snap.qrImageDataUrl,
          pairingCode: snap.pairingCode,
          autoCleanupMs: 120_000,
        });

        set({
          lastPhoneLinkOutcome: outcome,
          toastMessage: outcome.message,
          phoneLinkBusy: false,
        });
        return outcome;
      } catch {
        const fallback: PhoneLinkActionOutcome = {
          ok: false,
          actionTaken: 'failed',
          message: 'Failed to relay Desktop login to phone app.',
        };
        set({
          lastPhoneLinkOutcome: fallback,
          toastMessage: fallback.message,
          phoneLinkBusy: false,
        });
        return fallback;
      }
    },

    async addSnippet(title, content) {
      const trimmedTitle = title.trim();
      const trimmedContent = content.trim();
      if (!trimmedTitle || !trimmedContent) {
        return;
      }
      const { config } = get();
      const snippet: Snippet = {
        id: createMobileId('snip'),
        title: trimmedTitle,
        content: trimmedContent,
        order: config.snippets.length,
      };
      await persistConfig({ ...config, snippets: [...config.snippets, snippet] }, false);
      set({ toastMessage: 'Snippet saved' });
    },

    async deleteSnippet(snippetId) {
      const { config } = get();
      const nextSnippets = config.snippets
        .filter((item) => item.id !== snippetId)
        .map((item, idx) => ({ ...item, order: idx }));
      await persistConfig({ ...config, snippets: nextSnippets }, false);
    },

    async insertSnippet(content) {
      const activeWs = getActiveMobileWorkspace(get().config);
      if (!activeWs?.activeServiceId) {
        set({ toastMessage: 'Select a chat service first.' });
        return;
      }
      const res = await getMobileEngine().insertText({
        serviceId: activeWs.activeServiceId,
        text: content,
      });
      await get().closeSheet();
      set({
        toastMessage: res.ok ? 'Inserted snippet into active chat' : 'Could not insert text',
      });
    },

    async markAllNotificationsRead() {
      const res = await getMobileEngine().markAllNotificationsRead();
      set({ notifications: res.notifications });
    },

    async clearNotifications() {
      await getMobileEngine().clearNotifications();
      set({ notifications: [] });
    },

    async jumpToNotification(record) {
      const { config } = get();
      const targetWs = config.workspaces.find((ws) => ws.id === record.workspaceId);
      if (!targetWs) {
        return;
      }
      const nextWorkspaces = config.workspaces.map((ws) =>
        ws.id === targetWs.id ? { ...ws, activeServiceId: record.serviceId } : ws,
      );
      await persistConfig(
        {
          ...config,
          activeWorkspaceId: targetWs.id,
          workspaces: nextWorkspaces,
        },
        true,
      );
      await get().closeSheet();
    },

    async toggleGlobalDnd() {
      const { config } = get();
      const nextDnd = !config.settings.globalDnd;
      await persistConfig(
        {
          ...config,
          settings: {
            ...config.settings,
            globalDnd: nextDnd,
            dndUntil: null,
          },
        },
        false,
      );
      set({ toastMessage: nextDnd ? 'Do Not Disturb enabled' : 'Do Not Disturb off' });
    },

    async updateSettings(patch) {
      const { config } = get();
      await persistConfig(
        {
          ...config,
          settings: { ...config.settings, ...patch },
        },
        false,
      );
    },

    async setPin(pin) {
      const res = await getMobileEngine().setPin({ pin });
      if (res.ok) {
        const { config } = get();
        set({ hasPin: true, toastMessage: 'App PIN lock enabled' });
        await persistConfig(
          {
            ...config,
            settings: { ...config.settings, appLockEnabled: true },
          },
          false,
        );
      }
      return res;
    },

    async disablePin(currentPin) {
      const res = await getMobileEngine().disablePin({ currentPin });
      if (res.ok) {
        const { config } = get();
        set({ hasPin: false, isLocked: false, toastMessage: 'App PIN lock disabled' });
        await persistConfig(
          {
            ...config,
            settings: { ...config.settings, appLockEnabled: false },
          },
          false,
        );
        await pushOverlayFlag();
      }
      return res;
    },

    async unlockWithPin(pin) {
      const res = await getMobileEngine().unlockWithPin({ pin });
      if (res.ok) {
        set({ isLocked: false });
        await pushOverlayFlag();
        return true;
      }
      return false;
    },

    async unlockWithBiometrics() {
      const res = await getMobileEngine().unlockWithBiometrics();
      if (res.ok) {
        set({ isLocked: false });
        await pushOverlayFlag();
        return true;
      }
      return false;
    },

    async lockNow() {
      const { hasPin, runtimeInfo } = get();
      if (!hasPin && !runtimeInfo.biometricAvailable) {
        set({ toastMessage: 'Configure a PIN in Settings before locking.' });
        return;
      }
      const res = await getMobileEngine().lockNow();
      if (res.ok) {
        set({ isLocked: true, activeSheet: 'none', overflowMenuOpen: false });
        await pushOverlayFlag();
      }
    },

    async setPrivacyShield(enabled) {
      const res = await getMobileEngine().setPrivacyShield({ enabled });
      if (res.ok) {
        set({
          privacyShield: enabled,
          toastMessage: enabled
            ? 'Privacy Shield (FLAG_SECURE) enabled'
            : 'Privacy Shield disabled',
        });
      }
    },

    async setBackgroundSync(enabled) {
      const res = await getMobileEngine().setBackgroundSync({ enabled });
      let toastMessage = 'Background sync is only available on the Sideload APK flavor.';
      if (res.ok) {
        toastMessage = res.enabled ? 'Background sync enabled' : 'Background sync disabled';
      }
      set((prev) => ({
        runtimeInfo: { ...prev.runtimeInfo, backgroundSyncEnabled: res.enabled },
        toastMessage,
      }));
    },

    async exportBackupJson() {
      const res = await getMobileEngine().exportBackupJson();
      if (res.ok) {
        set({ toastMessage: 'Backup JSON generated' });
      }
      return res;
    },

    async importBackupJson(json) {
      const res = await getMobileEngine().importBackupJson({ json });
      if (res.ok && res.config) {
        set({ config: res.config, toastMessage: 'Backup imported' });
        await syncNativeViews(res.config);
        return { ok: true };
      }
      return { ok: false, error: res.error || 'Backup import failed.' };
    },

    async syncViewportBounds(primary, secondary = null) {
      const state = get();
      set({ lastPrimaryBounds: primary, lastSecondaryBounds: secondary });
      await getMobileEngine().setViewportBounds({
        primary,
        secondary,
        overlayActive: isMobileOverlayOpen(state),
      });
    },

    async syncOverlayState() {
      await pushOverlayFlag();
    },
  };
});
