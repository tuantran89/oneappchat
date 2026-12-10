import { create } from 'zustand';
import {
  createDefaultConfig,
  getRecipe,
  type AppConfig,
  type AppSettings,
  type BadgeCount,
  type DownloadRecord,
  type ExportBackupResult,
  type ImportBackupResult,
  type LanSyncStatus,
  type NotificationRecord,
  type RecipeId,
  type ServiceInstance,
  type SharedShelfItem,
  type ShortcutCommand,
  type Snippet,
  type ViewportBounds,
  type Workspace,
} from '@onechat/shared';
import { getBridge } from '../lib/bridge';
import { computeDndUntil, createId } from '../lib/utils';

export type DrawerType = 'shelf' | 'notifications' | 'snippets' | null;
export type ModalType = 'quickSwitcher' | 'serviceCatalog' | 'settings' | 'help' | null;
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
  lanStatus: LanSyncStatus;
  isLocked: boolean;
  isPrivacyBlurred: boolean;
  activeDrawer: DrawerType;
  activeModal: ModalType;
  contextMenuServiceId: string | null;
  editingServiceId: string | null;
  findBarOpen: boolean;
  findQuery: string;
  toastMessage: string | null;

  init: () => Promise<() => void>;
  showToast: (message: string | null) => void;

  // Workspace actions
  switchWorkspace: (workspaceId: string) => Promise<void>;
  addWorkspace: (name: string, icon: string) => Promise<void>;
  renameWorkspace: (workspaceId: string, name: string, icon?: string) => Promise<void>;
  deleteWorkspace: (workspaceId: string) => Promise<void>;
  toggleWorkspaceMute: (workspaceId: string) => Promise<void>;

  // Service & Split View actions
  selectService: (serviceId: string, asSplitPane?: boolean) => Promise<void>;
  addService: (input: AddServiceInput) => Promise<void>;
  updateService: (serviceId: string, patch: Partial<ServiceInstance>) => Promise<void>;
  deleteService: (serviceId: string) => Promise<void>;
  toggleSplitView: () => Promise<void>;
  setSplitService: (serviceId: string | null) => Promise<void>;
  setSplitRatio: (ratio: number) => Promise<void>;
  swapSplitPanes: () => Promise<void>;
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

  // Drawers & Modals
  toggleDrawer: (drawer: Exclude<DrawerType, null>) => void;
  closeDrawer: () => void;
  openModal: (modal: Exclude<ModalType, null>, editingServiceId?: string | null) => void;
  closeModal: () => void;
  setContextMenuServiceId: (serviceId: string | null) => void;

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

  // Shared Files & Photos Shelf
  addLocalFilesToShelf: (filePaths?: string[]) => Promise<void>;
  copyShelfItem: (itemId: string) => Promise<boolean>;
  pasteShelfItem: (itemId: string, targetServiceId: string) => Promise<boolean>;
  removeShelfItem: (itemId: string) => Promise<void>;
  clearShelf: () => Promise<void>;
  startShelfDrag: (itemId: string) => void;

  // Android LAN QR Sync
  startLanSync: () => Promise<void>;
  stopLanSync: () => Promise<void>;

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

async function activateWorkspaceViews(config: AppConfig): Promise<void> {
  const ws = getActiveWorkspace(config);
  const bridge = getBridge();
  if (!ws) {
    await bridge.views.activate(null, null);
    return;
  }
  await bridge.views.activate(ws.activeServiceId, ws.splitServiceId);
}

/**
 * Primary Zustand store managing OneChatApp UI state, native WebContentsView
 * synchronization, drawers, modals, privacy overlays, and IPC actions.
 */
export const useAppStore = create<AppStoreState>((set, get) => {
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
    lanStatus: DEFAULT_LAN_STATUS,
    isLocked: false,
    isPrivacyBlurred: false,
    activeDrawer: null,
    activeModal: null,
    contextMenuServiceId: null,
    editingServiceId: null,
    findBarOpen: false,
    findQuery: '',
    toastMessage: null,

    showToast(message) {
      set({ toastMessage: message });
    },

    async init() {
      const bridge = getBridge();
      const [config, notifications, shelfItems, downloads, lockRequired, lanStatus] =
        await Promise.all([
          bridge.config.get(),
          bridge.notifications.list(),
          bridge.shelf.list(),
          bridge.downloads.list(),
          bridge.security.isLockRequired(),
          bridge.lan ? bridge.lan.getStatus() : Promise.resolve(DEFAULT_LAN_STATUS),
        ]);

      set({
        config,
        notifications,
        shelfItems,
        downloads,
        lanStatus,
        isLocked: lockRequired,
        initialized: true,
      });

      await activateWorkspaceViews(config);
      await get().syncOverlayState();

      const unsubs = [
        bridge.events.onBadgesUpdated((badges) => set({ badges })),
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

      if (bridge.events.onLanStatusChanged) {
        unsubs.push(
          bridge.events.onLanStatusChanged((nextLanStatus) => {
            set({ lanStatus: nextLanStatus });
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
      await persistConfig(nextConfig, true);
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
        if (asSplitPane) {
          if (ws.activeServiceId === serviceId) {
            return ws;
          }
          return {
            ...ws,
            splitServiceId: ws.splitServiceId === serviceId ? null : serviceId,
          };
        }
        return {
          ...ws,
          activeServiceId: serviceId,
          splitServiceId: ws.splitServiceId === serviceId ? null : ws.splitServiceId,
        };
      });

      const nextConfig: AppConfig = {
        ...config,
        activeWorkspaceId: service.workspaceId,
        workspaces: nextWorkspaces,
      };
      await persistConfig(nextConfig, true);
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
        return {
          ...ws,
          activeServiceId: nextActive,
          splitServiceId: nextSplit,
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
        toastMessage: `Removed "${target.name}".`,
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
      if (activeWs.splitServiceId) {
        await get().setSplitService(null);
        return;
      }
      const wsServices = getWorkspaceServices(config, activeWs.id);
      const candidate = wsServices.find((svc) => svc.id !== activeWs.activeServiceId);
      if (!candidate) {
        set({ toastMessage: 'Add at least 2 services in this workspace to use Split View.' });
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
        workspaces: config.workspaces.map((ws) =>
          ws.id === activeWs.id ? { ...ws, splitServiceId: serviceId } : ws,
        ),
      };
      await persistConfig(nextConfig, true);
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
      set({ toastMessage: 'Session cleared. Please sign in again.' });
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
      await getBridge().views.wake(serviceId);
      set((state) => ({
        sleepingIds: state.sleepingIds.filter((id) => id !== serviceId),
      }));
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
      const activeWs = getActiveWorkspace(get().config);
      if (!activeWs?.activeServiceId) {
        return;
      }
      if (query.trim()) {
        getBridge().views.findInPage(activeWs.activeServiceId, query, {
          forward: true,
          findNext: false,
        });
      } else {
        getBridge().views.stopFindInPage(activeWs.activeServiceId);
      }
    },

    async findNext(forward = true) {
      const { config, findQuery } = get();
      const activeWs = getActiveWorkspace(config);
      if (!activeWs?.activeServiceId || !findQuery.trim()) {
        return;
      }
      await getBridge().views.findInPage(activeWs.activeServiceId, findQuery, {
        forward,
        findNext: true,
      });
    },

    async stopFind() {
      const activeWs = getActiveWorkspace(get().config);
      set({ findQuery: '' });
      if (activeWs?.activeServiceId) {
        await getBridge().views.stopFindInPage(activeWs.activeServiceId);
      }
    },

    toggleDrawer(drawer) {
      set((state) => ({
        activeDrawer: state.activeDrawer === drawer ? null : drawer,
      }));
    },

    closeDrawer() {
      set({ activeDrawer: null });
    },

    openModal(modal, editingServiceId = null) {
      set({ activeModal: modal, editingServiceId, contextMenuServiceId: null });
      get().syncOverlayState();
    },

    closeModal() {
      set({ activeModal: null, editingServiceId: null });
      get().syncOverlayState();
    },

    setContextMenuServiceId(serviceId) {
      set({ contextMenuServiceId: serviceId });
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
        set({ toastMessage: 'Backup exported safely (lock secrets omitted).' });
      }
      return result;
    },

    async importBackup() {
      const result = await getBridge().config.importBackup();
      if (result.ok && result.config) {
        set({ config: result.config, toastMessage: 'Backup imported successfully.' });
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
        set({ config: refreshed, toastMessage: 'App Lock PIN enabled.' });
      }
      return result.ok;
    },

    async disablePin(currentPin) {
      const result = await getBridge().security.disablePin(currentPin);
      if (result.ok) {
        const refreshed = await getBridge().config.get();
        set({ config: refreshed, isLocked: false, toastMessage: 'App Lock PIN disabled.' });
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
        set({ toastMessage: 'Set an App Lock PIN in Settings first.' });
        return;
      }
      await getBridge().security.lockNow();
      set({ isLocked: true });
      await get().syncOverlayState();
    },

    async addLocalFilesToShelf(filePaths) {
      const prevCount = get().shelfItems.length;
      const items = await getBridge().shelf.addLocalFiles(filePaths);
      const addedCount = Math.max(0, items.length - prevCount);
      set((state) => ({
        shelfItems: items,
        toastMessage:
          addedCount > 0
            ? `Staged ${addedCount} file${addedCount > 1 ? 's' : ''} on Shared Shelf.`
            : state.toastMessage,
      }));
    },

    async copyShelfItem(itemId) {
      const result = await getBridge().shelf.copyToClipboard(itemId);
      if (result.ok) {
        set({ toastMessage: 'Copied to clipboard — press Ctrl+V in any chat.' });
      }
      return result.ok;
    },

    async pasteShelfItem(itemId, targetServiceId) {
      const result = await getBridge().shelf.pasteToService(itemId, targetServiceId);
      if (result.ok) {
        set({ toastMessage: 'Pasted directly into target chat.' });
      }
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

    async markAllNotificationsRead() {
      const items = await getBridge().notifications.markAllRead();
      set({ notifications: items });
    },

    async clearNotifications() {
      await getBridge().notifications.clear();
      set({ notifications: [] });
    },

    async jumpToNotification(record) {
      await get().selectService(record.serviceId, false);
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
      const activeWs = getActiveWorkspace(get().config);
      if (!activeWs?.activeServiceId) {
        return;
      }
      await getBridge().views.insertText(activeWs.activeServiceId, content);
      set({ toastMessage: 'Snippet inserted into active chat.' });
    },

    async openDownload(downloadId) {
      await getBridge().downloads.openFile(downloadId);
    },

    async showDownloadInFolder(downloadId) {
      await getBridge().downloads.showInFolder(downloadId);
    },

    async syncViewportBounds(primary, secondary = null) {
      await getBridge().views.setBounds(primary, secondary);
    },

    async syncOverlayState() {
      const { activeModal, contextMenuServiceId, isLocked, isPrivacyBlurred } = get();
      const overlayActive =
        activeModal !== null || contextMenuServiceId !== null || isLocked || isPrivacyBlurred;
      await getBridge().views.setOverlayActive(overlayActive);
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
        state.toggleDrawer('notifications');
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
      if (command === 'reset-active-session') {
        const activeWs = getActiveWorkspace(state.config);
        if (activeWs?.activeServiceId) {
          await state.resetServiceSession(activeWs.activeServiceId);
        }
        return;
      }
      if (command === 'reload-service') {
        const activeWs = getActiveWorkspace(state.config);
        if (activeWs?.activeServiceId) {
          await state.reloadService(activeWs.activeServiceId, false);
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
      if (command.startsWith('switch-service:')) {
        const index = Number(command.split(':')[1]) - 1;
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
