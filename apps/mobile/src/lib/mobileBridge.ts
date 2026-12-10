import { Capacitor, registerPlugin } from '@capacitor/core';
import {
  AppConfigSchema,
  BackupPayloadSchema,
  createDefaultConfig,
  LanPairingPayloadSchema,
  type AppConfig,
  type BadgeMap,
  type HibernationMap,
  type LanPairingPayload,
  type LanRemoteShelfItem,
  type NotificationRecord,
  type ResolvedMobileDisplayMode,
  type ServiceInstance,
  type SharedShelfItem,
  type ViewportBounds,
} from '@onechat/shared';
import { createMobileId } from './mobileUtils';

/**
 * Runtime capabilities reported by the Android host application.
 */
export interface MobileRuntimeInfo {
  flavor: 'sideload' | 'playstore';
  multiProfileSupported: boolean;
  biometricAvailable: boolean;
  backgroundSyncEnabled: boolean;
}

/**
 * Security and lock screen status reported by the Android host application.
 */
export interface MobileLockStatus {
  locked: boolean;
  hasPin: boolean;
  biometricAvailable: boolean;
  privacyShield: boolean;
}

/**
 * Supported native event names emitted by `OneChatEngine`.
 */
export type OneChatEngineEventName =
  'badgesUpdated' | 'hibernationChanged' | 'notificationNew' | 'shelfUpdated' | 'imeInsetsChanged';

/**
 * Capacitor native plugin contract for `OneChatEngine`.
 */
export interface OneChatEnginePlugin {
  getRuntimeInfo(): Promise<MobileRuntimeInfo>;
  getConfig(): Promise<{ config: AppConfig }>;
  saveConfig(opts: { config: AppConfig }): Promise<{ config: AppConfig }>;
  exportBackupJson(): Promise<{ ok: boolean; json?: string; error?: string }>;
  importBackupJson(opts: {
    json: string;
  }): Promise<{ ok: boolean; config?: AppConfig; error?: string }>;
  activateViews(opts: {
    primaryServiceId: string | null;
    secondaryServiceId?: string | null;
    services: ServiceInstance[];
  }): Promise<{ ok: boolean }>;
  setViewportBounds(opts: {
    primary: ViewportBounds | null;
    secondary?: ViewportBounds | null;
    overlayActive: boolean;
  }): Promise<{ ok: boolean }>;
  setOverlayActive(opts: { active: boolean }): Promise<{ ok: boolean }>;
  setServiceDisplayMode(opts: {
    serviceId: string;
    mode: ResolvedMobileDisplayMode;
    showFocusChatList?: boolean;
  }): Promise<{ ok: boolean }>;
  reloadService(opts: { serviceId: string; hard?: boolean }): Promise<{ ok: boolean }>;
  resetServiceSession(opts: { serviceId: string }): Promise<{ ok: boolean }>;
  hibernateService(opts: { serviceId: string }): Promise<{ ok: boolean }>;
  wakeService(opts: { serviceId: string }): Promise<{ ok: boolean }>;
  insertText(opts: { serviceId: string; text: string }): Promise<{ ok: boolean }>;
  findInPage(opts: {
    serviceId: string;
    query: string;
    forward?: boolean;
  }): Promise<{ ok: boolean }>;
  clearFindInPage(opts: { serviceId: string }): Promise<{ ok: boolean }>;
  listShelf(): Promise<{ items: SharedShelfItem[]; armedItemId: string | null }>;
  pickFilesToShelf(): Promise<{ items: SharedShelfItem[]; armedItemId: string | null }>;
  armShelfItem(opts: {
    itemId: string | null;
  }): Promise<{ ok: boolean; armedItemId: string | null }>;
  copyShelfItem(opts: { itemId: string }): Promise<{ ok: boolean; error?: string }>;
  shareShelfItem(opts: { itemId: string }): Promise<{ ok: boolean; error?: string }>;
  removeShelfItem(opts: {
    itemId: string;
  }): Promise<{ items: SharedShelfItem[]; armedItemId: string | null }>;
  clearShelf(): Promise<{ ok: boolean }>;
  listNotifications(): Promise<{ notifications: NotificationRecord[] }>;
  markAllNotificationsRead(): Promise<{ notifications: NotificationRecord[] }>;
  clearNotifications(): Promise<{ ok: boolean }>;
  getLockStatus(): Promise<MobileLockStatus>;
  setPin(opts: { pin: string }): Promise<{ ok: boolean; error?: string }>;
  disablePin(opts: { currentPin: string }): Promise<{ ok: boolean; error?: string }>;
  unlockWithPin(opts: { pin: string }): Promise<{ ok: boolean; error?: string }>;
  unlockWithBiometrics(): Promise<{ ok: boolean; error?: string }>;
  lockNow(): Promise<{ ok: boolean }>;
  setPrivacyShield(opts: { enabled: boolean }): Promise<{ ok: boolean }>;
  setBackgroundSync(opts: { enabled: boolean }): Promise<{ ok: boolean; enabled: boolean }>;
  lanPing(opts: { pairing: LanPairingPayload }): Promise<{
    ok: boolean;
    deviceName?: string;
    shelfCount?: number;
    workspacesCount?: number;
    activeHost?: string;
    error?: string;
  }>;
  lanPullConfig(opts: {
    pairing: LanPairingPayload;
  }): Promise<{ ok: boolean; config?: AppConfig; error?: string }>;
  lanListRemoteShelf(opts: {
    pairing: LanPairingPayload;
  }): Promise<{ ok: boolean; items?: LanRemoteShelfItem[]; error?: string }>;
  lanPullShelfItem(opts: {
    pairing: LanPairingPayload;
    remoteItemId: string;
  }): Promise<{ ok: boolean; item?: SharedShelfItem; error?: string }>;
  lanPushShelfItem(opts: {
    pairing: LanPairingPayload;
    localItemId: string;
  }): Promise<{ ok: boolean; error?: string }>;
  addListener(
    eventName: OneChatEngineEventName,
    listenerFunc: (payload: unknown) => void,
  ): Promise<{ remove: () => Promise<void> }>;
}

/**
 * Extended memory engine interface allowing tests to simulate native events and inspect calls.
 */
export interface MemoryOneChatEngine extends OneChatEnginePlugin {
  emitEvent(eventName: OneChatEngineEventName, payload: unknown): void;
  getOverlayActive(): boolean;
  getViewportState(): {
    primary: ViewportBounds | null;
    secondary: ViewportBounds | null;
    overlayActive: boolean;
  };
}

/**
 * Configuration seed options for creating a deterministic in-memory `OneChatEngine`.
 */
export interface MemoryEngineOptions {
  initialConfig?: AppConfig;
  runtimeInfo?: Partial<MobileRuntimeInfo>;
  initialShelf?: SharedShelfItem[];
  initialNotifications?: NotificationRecord[];
  remoteConfig?: AppConfig;
  remoteShelf?: LanRemoteShelfItem[];
}

const NativeOneChatEngine = registerPlugin<OneChatEnginePlugin>('OneChatEngine');

function cloneValue<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

/**
 * Checks whether OneChatApp is currently executing on a native Capacitor platform.
 *
 * @returns `true` on native Android/iOS, `false` on web preview or Jest.
 */
export function isNativeMobilePlatform(): boolean {
  return Capacitor.isNativePlatform();
}

/**
 * Creates a complete deterministic in-memory `OneChatEnginePlugin` fallback used by
 * Vite dev preview (`pnpm mobile:dev`) and Jest unit/integration suites.
 *
 * @param options - Optional initial configuration and runtime overrides.
 * @returns Stateful `MemoryOneChatEngine` instance.
 */
export function createMemoryMobileEngine(options: MemoryEngineOptions = {}): MemoryOneChatEngine {
  let config: AppConfig = options.initialConfig
    ? cloneValue(options.initialConfig)
    : createDefaultConfig();

  const runtime: MobileRuntimeInfo = {
    flavor: options.runtimeInfo?.flavor ?? 'sideload',
    multiProfileSupported: options.runtimeInfo?.multiProfileSupported ?? true,
    biometricAvailable: options.runtimeInfo?.biometricAvailable ?? true,
    backgroundSyncEnabled: options.runtimeInfo?.backgroundSyncEnabled ?? false,
  };

  let shelfItems: SharedShelfItem[] = options.initialShelf ? cloneValue(options.initialShelf) : [];
  let armedItemId: string | null = null;
  let notifications: NotificationRecord[] = options.initialNotifications
    ? cloneValue(options.initialNotifications)
    : [
        {
          id: 'notif-welcome',
          serviceId: 'svc-zalo-work',
          workspaceId: 'ws-work',
          serviceName: 'Zalo',
          title: 'Design Team',
          body: 'Shared updated foldable mockups in the channel.',
          timestamp: new Date().toISOString(),
          read: false,
        },
      ];

  let hibernatedMap: HibernationMap = {};
  let pinSecret: string | null = null;
  let locked = false;
  let privacyShield = false;
  let overlayActive = false;
  let viewportState: {
    primary: ViewportBounds | null;
    secondary: ViewportBounds | null;
    overlayActive: boolean;
  } = {
    primary: null,
    secondary: null,
    overlayActive: false,
  };
  let pickedCounter = 0;

  const remotePcConfig: AppConfig = options.remoteConfig
    ? cloneValue(options.remoteConfig)
    : (() => {
        const pcCfg = createDefaultConfig();
        pcCfg.snippets.push({
          id: 'snip-pc-sync',
          title: 'Synced from PC',
          content: 'Sent via OneChatApp LAN Sync!',
          order: pcCfg.snippets.length,
        });
        return pcCfg;
      })();

  let remoteShelfItems: LanRemoteShelfItem[] = options.remoteShelf
    ? cloneValue(options.remoteShelf)
    : [
        {
          id: 'remote-shelf-1',
          kind: 'photo',
          fileName: 'desktop-architecture.png',
          mimeType: 'image/png',
          sizeBytes: 245_760,
          sourceName: 'Desktop Snip',
          createdAt: new Date().toISOString(),
        },
      ];

  const listeners: Record<OneChatEngineEventName, Set<(payload: unknown) => void>> = {
    badgesUpdated: new Set(),
    hibernationChanged: new Set(),
    notificationNew: new Set(),
    shelfUpdated: new Set(),
    imeInsetsChanged: new Set(),
  };

  const emitEvent = (eventName: OneChatEngineEventName, payload: unknown): void => {
    listeners[eventName].forEach((cb) => cb(payload));
  };

  const validatePairing = (pairing: LanPairingPayload): string | null => {
    const parsed = LanPairingPayloadSchema.safeParse(pairing);
    if (!parsed.success) {
      return parsed.error.issues[0]?.message || 'Invalid LAN pairing payload.';
    }
    const expiresMs = new Date(parsed.data.expiresAt).getTime();
    if (Number.isNaN(expiresMs) || expiresMs <= Date.now()) {
      return 'Pairing QR code has expired. Generate a fresh QR code on Desktop.';
    }
    return null;
  };

  return {
    emitEvent,
    getOverlayActive: () => overlayActive,
    getViewportState: () => ({ ...viewportState }),

    async getRuntimeInfo() {
      return { ...runtime };
    },

    async getConfig() {
      return { config: cloneValue(config) };
    },

    async saveConfig({ config: nextConfig }) {
      const parsed = AppConfigSchema.safeParse(nextConfig);
      if (parsed.success) {
        config = cloneValue(parsed.data);
      } else {
        config = cloneValue(nextConfig);
      }
      return { config: cloneValue(config) };
    },

    async exportBackupJson() {
      const safeConfig = cloneValue(config);
      delete safeConfig.settings.lockHash;
      delete safeConfig.settings.lockSalt;
      const payload = {
        format: 'onechat-backup' as const,
        version: 1 as const,
        exportedAt: new Date().toISOString(),
        config: safeConfig,
      };
      return { ok: true, json: JSON.stringify(payload, null, 2) };
    },

    async importBackupJson({ json }) {
      let parsedJson: unknown;
      try {
        parsedJson = JSON.parse(json);
      } catch {
        return { ok: false, error: 'Backup JSON could not be parsed.' };
      }
      const validated = BackupPayloadSchema.safeParse(parsedJson);
      if (!validated.success) {
        return {
          ok: false,
          error: validated.error.issues[0]?.message || 'Invalid OneChatApp backup format.',
        };
      }
      config = {
        ...cloneValue(validated.data.config),
        settings: {
          ...validated.data.config.settings,
          appLockEnabled: Boolean(pinSecret),
        },
      };
      return { ok: true, config: cloneValue(config) };
    },

    async activateViews() {
      return { ok: true };
    },

    async setViewportBounds({ primary, secondary = null, overlayActive: nextOverlay }) {
      overlayActive = nextOverlay;
      viewportState = {
        primary: primary ? { ...primary } : null,
        secondary: secondary ? { ...secondary } : null,
        overlayActive: nextOverlay,
      };
      return { ok: true };
    },

    async setOverlayActive({ active }) {
      overlayActive = active;
      viewportState = { ...viewportState, overlayActive: active };
      return { ok: true };
    },

    async setServiceDisplayMode({ serviceId, mode }) {
      config = {
        ...config,
        services: config.services.map((svc) =>
          svc.id === serviceId ? { ...svc, mobileDisplayMode: mode } : svc,
        ),
      };
      return { ok: true };
    },

    async reloadService() {
      return { ok: true };
    },

    async resetServiceSession({ serviceId }) {
      const clearBadges: BadgeMap = { [serviceId]: { direct: 0, indirect: 0 } };
      emitEvent('badgesUpdated', { badges: clearBadges });
      return { ok: true };
    },

    async hibernateService({ serviceId }) {
      hibernatedMap = { ...hibernatedMap, [serviceId]: true };
      emitEvent('hibernationChanged', { hibernated: { ...hibernatedMap } });
      return { ok: true };
    },

    async wakeService({ serviceId }) {
      hibernatedMap = { ...hibernatedMap, [serviceId]: false };
      emitEvent('hibernationChanged', { hibernated: { ...hibernatedMap } });
      return { ok: true };
    },

    async insertText({ serviceId, text }) {
      return { ok: Boolean(serviceId && text.trim().length > 0) };
    },

    async findInPage({ serviceId, query }) {
      return { ok: Boolean(serviceId && query.trim().length > 0) };
    },

    async clearFindInPage() {
      return { ok: true };
    },

    async listShelf() {
      return { items: cloneValue(shelfItems), armedItemId };
    },

    async pickFilesToShelf() {
      pickedCounter += 1;
      const isPhoto = pickedCounter % 2 === 1;
      const newItem: SharedShelfItem = {
        id: createMobileId('shelf'),
        kind: isPhoto ? 'photo' : 'file',
        fileName: isPhoto ? `photo_${pickedCounter}.jpg` : `document_${pickedCounter}.pdf`,
        filePath: `/cache/shelf/item_${pickedCounter}`,
        mimeType: isPhoto ? 'image/jpeg' : 'application/pdf',
        sizeBytes: isPhoto ? 184_320 : 512_000,
        sourceServiceId: null,
        sourceName: 'Android Picker',
        createdAt: new Date().toISOString(),
      };
      shelfItems = [newItem, ...shelfItems];
      emitEvent('shelfUpdated', { items: cloneValue(shelfItems), armedItemId });
      return { items: cloneValue(shelfItems), armedItemId };
    },

    async armShelfItem({ itemId }) {
      if (itemId === null) {
        armedItemId = null;
        emitEvent('shelfUpdated', { items: cloneValue(shelfItems), armedItemId });
        return { ok: true, armedItemId: null };
      }
      const exists = shelfItems.some((item) => item.id === itemId);
      if (!exists) {
        return { ok: false, armedItemId };
      }
      armedItemId = itemId;
      emitEvent('shelfUpdated', { items: cloneValue(shelfItems), armedItemId });
      return { ok: true, armedItemId };
    },

    async copyShelfItem({ itemId }) {
      const exists = shelfItems.some((item) => item.id === itemId);
      return exists ? { ok: true } : { ok: false, error: 'Shelf item not found.' };
    },

    async shareShelfItem({ itemId }) {
      const exists = shelfItems.some((item) => item.id === itemId);
      return exists ? { ok: true } : { ok: false, error: 'Shelf item not found.' };
    },

    async removeShelfItem({ itemId }) {
      shelfItems = shelfItems.filter((item) => item.id !== itemId);
      if (armedItemId === itemId) {
        armedItemId = null;
      }
      emitEvent('shelfUpdated', { items: cloneValue(shelfItems), armedItemId });
      return { items: cloneValue(shelfItems), armedItemId };
    },

    async clearShelf() {
      shelfItems = [];
      armedItemId = null;
      emitEvent('shelfUpdated', { items: [], armedItemId: null });
      return { ok: true };
    },

    async listNotifications() {
      return { notifications: cloneValue(notifications) };
    },

    async markAllNotificationsRead() {
      notifications = notifications.map((item) => ({ ...item, read: true }));
      return { notifications: cloneValue(notifications) };
    },

    async clearNotifications() {
      notifications = [];
      return { ok: true };
    },

    async getLockStatus() {
      return {
        locked,
        hasPin: pinSecret !== null,
        biometricAvailable: runtime.biometricAvailable,
        privacyShield,
      };
    },

    async setPin({ pin }) {
      const trimmed = pin.trim();
      if (!/^\d{4,8}$/.test(trimmed)) {
        return { ok: false, error: 'PIN must be 4 to 8 digits.' };
      }
      pinSecret = trimmed;
      config = {
        ...config,
        settings: { ...config.settings, appLockEnabled: true },
      };
      return { ok: true };
    },

    async disablePin({ currentPin }) {
      if (!pinSecret || currentPin.trim() !== pinSecret) {
        return { ok: false, error: 'Current PIN is incorrect.' };
      }
      pinSecret = null;
      locked = false;
      config = {
        ...config,
        settings: { ...config.settings, appLockEnabled: false },
      };
      return { ok: true };
    },

    async unlockWithPin({ pin }) {
      if (!pinSecret || pin.trim() === pinSecret) {
        locked = false;
        return { ok: true };
      }
      return { ok: false, error: 'Incorrect PIN.' };
    },

    async unlockWithBiometrics() {
      if (!runtime.biometricAvailable) {
        return { ok: false, error: 'Biometric authentication is unavailable.' };
      }
      locked = false;
      return { ok: true };
    },

    async lockNow() {
      if (!pinSecret && !runtime.biometricAvailable) {
        return { ok: false };
      }
      locked = true;
      return { ok: true };
    },

    async setPrivacyShield({ enabled }) {
      privacyShield = enabled;
      return { ok: true };
    },

    async setBackgroundSync({ enabled }) {
      if (runtime.flavor !== 'sideload') {
        runtime.backgroundSyncEnabled = false;
        return { ok: false, enabled: false };
      }
      runtime.backgroundSyncEnabled = enabled;
      return { ok: true, enabled };
    },

    async lanPing({ pairing }) {
      const error = validatePairing(pairing);
      if (error) {
        return { ok: false, error };
      }
      return {
        ok: true,
        deviceName: pairing.deviceName,
        shelfCount: remoteShelfItems.length,
        workspacesCount: remotePcConfig.workspaces.length,
        activeHost: pairing.host,
      };
    },

    async lanPullConfig({ pairing }) {
      const error = validatePairing(pairing);
      if (error) {
        return { ok: false, error };
      }
      config = {
        ...cloneValue(remotePcConfig),
        settings: {
          ...remotePcConfig.settings,
          appLockEnabled: Boolean(pinSecret),
        },
      };
      return { ok: true, config: cloneValue(config) };
    },

    async lanListRemoteShelf({ pairing }) {
      const error = validatePairing(pairing);
      if (error) {
        return { ok: false, error };
      }
      return { ok: true, items: cloneValue(remoteShelfItems) };
    },

    async lanPullShelfItem({ pairing, remoteItemId }) {
      const error = validatePairing(pairing);
      if (error) {
        return { ok: false, error };
      }
      const found = remoteShelfItems.find((item) => item.id === remoteItemId);
      if (!found) {
        return { ok: false, error: 'Remote shelf item not found on PC.' };
      }
      const pulled: SharedShelfItem = {
        id: createMobileId('pulled'),
        kind: found.kind,
        fileName: found.fileName,
        filePath: `/cache/lan/${found.fileName}`,
        mimeType: found.mimeType,
        sizeBytes: found.sizeBytes,
        sourceServiceId: null,
        sourceName: `${pairing.deviceName} (LAN)`,
        thumbnailDataUrl: found.thumbnailDataUrl,
        createdAt: new Date().toISOString(),
      };
      shelfItems = [pulled, ...shelfItems];
      emitEvent('shelfUpdated', { items: cloneValue(shelfItems), armedItemId });
      return { ok: true, item: cloneValue(pulled) };
    },

    async lanPushShelfItem({ pairing, localItemId }) {
      const error = validatePairing(pairing);
      if (error) {
        return { ok: false, error };
      }
      const localItem = shelfItems.find((item) => item.id === localItemId);
      if (!localItem) {
        return { ok: false, error: 'Local shelf item not found.' };
      }
      const remoteCopy: LanRemoteShelfItem = {
        id: createMobileId('pc_item'),
        kind: localItem.kind,
        fileName: localItem.fileName,
        mimeType: localItem.mimeType,
        sizeBytes: localItem.sizeBytes,
        sourceName: 'Android Phone',
        thumbnailDataUrl: localItem.thumbnailDataUrl,
        createdAt: new Date().toISOString(),
      };
      remoteShelfItems = [remoteCopy, ...remoteShelfItems];
      return { ok: true };
    },

    async addListener(eventName, listenerFunc) {
      listeners[eventName].add(listenerFunc);
      return {
        async remove() {
          listeners[eventName].delete(listenerFunc);
        },
      };
    },
  };
}

let memoryEngineSingleton: MemoryOneChatEngine | null = null;
let testEngineOverride: OneChatEnginePlugin | null = null;

/**
 * Overrides the mobile engine instance during automated tests.
 *
 * @param engine - Custom mock/memory engine or `null` to clear override.
 */
export function setMobileEngineForTests(engine: OneChatEnginePlugin | null): void {
  testEngineOverride = engine;
}

/**
 * Resets and returns a fresh in-memory `MemoryOneChatEngine` singleton.
 *
 * @param options - Optional initial state overrides.
 * @returns Freshly initialized `MemoryOneChatEngine`.
 */
export function resetMemoryMobileEngine(options?: MemoryEngineOptions): MemoryOneChatEngine {
  memoryEngineSingleton = createMemoryMobileEngine(options);
  return memoryEngineSingleton;
}

/**
 * Returns the active `OneChatEnginePlugin` — binding to the native Android Capacitor
 * plugin when `Capacitor.isNativePlatform()` is true, or the deterministic in-memory
 * fallback on web preview and Jest tests.
 *
 * @returns Active `OneChatEnginePlugin` instance.
 */
export function getMobileEngine(): OneChatEnginePlugin {
  if (testEngineOverride) {
    return testEngineOverride;
  }
  if (Capacitor.isNativePlatform()) {
    return NativeOneChatEngine;
  }
  if (!memoryEngineSingleton) {
    memoryEngineSingleton = createMemoryMobileEngine();
  }
  return memoryEngineSingleton;
}
