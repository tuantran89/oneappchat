import { Capacitor, registerPlugin } from '@capacitor/core';
import {
  AppConfigSchema,
  BackupPayloadSchema,
  createDefaultConfig,
  isAllowedNativeAuthDeepLink,
  LanPairingPayloadSchema,
  NATIVE_ANDROID_PACKAGES,
  resolveEffectiveRecipe,
  type AppConfig,
  type BadgeMap,
  type DesktopLoginQrSnapshot,
  type HibernationMap,
  type InstalledNativeAppInfo,
  type LanPairingPayload,
  type LanRemoteShelfItem,
  type NotificationRecord,
  type PhoneLinkActionOutcome,
  type RecipeId,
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
  | 'badgesUpdated'
  | 'hibernationChanged'
  | 'notificationNew'
  | 'shelfUpdated'
  | 'imeInsetsChanged'
  | 'serviceAuthChanged';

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
  detectInstalledApps(): Promise<{ apps: InstalledNativeAppInfo[] }>;
  captureServiceLoginQr(opts: {
    serviceId: string;
    modeHint?: 'auto' | 'qr' | 'phone-code';
  }): Promise<{
    ok: boolean;
    authenticated?: boolean;
    qrImageDataUrl?: string;
    fallbackQrImageDataUrl?: string;
    pairingCode?: string;
    pageUrl?: string;
    error?: string;
  }>;
  switchServiceLoginMethod(opts: {
    serviceId: string;
    method: 'phone' | 'qr' | 'teams-com';
  }): Promise<{ ok: boolean }>;
  submitPhonePairingNumber(opts: {
    serviceId: string;
    phoneNumber: string;
  }): Promise<{ ok: boolean; pairingCode?: string; error?: string }>;
  triggerNativeAppLink(opts: {
    recipeId: RecipeId;
    qrText?: string;
    qrImageDataUrl?: string;
    pairingCode?: string;
    launchAdjacent?: boolean;
    saveOnly?: boolean;
    autoCleanupMs?: number;
  }): Promise<PhoneLinkActionOutcome>;
  openInstalledNativeApp(opts: {
    recipeId: RecipeId;
    launchAdjacent?: boolean;
  }): Promise<{ ok: boolean; packageName?: string; error?: string }>;
  lanFetchLoginQr(opts: {
    pairing: LanPairingPayload;
    serviceId: string;
  }): Promise<DesktopLoginQrSnapshot>;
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
  installedApps?: InstalledNativeAppInfo[];
}

const MOCK_ZALO_QR_DATA_URL = [
  'data:image/png;base64,',
  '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',
  'SUVORK5CYII=',
].join('');

const MOCK_WHATSAPP_QR_DATA_URL = [
  'data:image/png;base64,',
  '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',
].join('');

const MOCK_TELEGRAM_QR_DATA_URL = [
  'data:image/png;base64,',
  'iVBORw0KGgoAAAANSUhEUgAAAHgAAAB4CAYAAAA5ZDbSAAAAAklEQVR4AewaftIAAAR0SURBVO3BQW5cuYIAwUyi7n/l',
  'HG8IcMPS67LkryEYYX9wHWtwHW1wHW1wHW1wHW1wHW1wHW1wHe3FF1R+WsVKZap4SuVTFSuVqeJTKj+tYmdwHW1wHe3F',
  'f1DxXVR2KiaVdyqmiqdU3ql4QmVVsVPxXVSeGFxHG1xHG1xHe/EXVJ6qeErlO6isKqaKd1R2KqaKT6k8VfGJwXW0wXW0',
  'wXW0F79QxaTyjspOxY7KquIplZ2K32RwHW1wHe3F/zMVK5Wp4lMqOxUrlaniNxtcRxtcRxtcR3vxFyp+gsqOyo7KUxXv',
  'qOxUTCqriqcqftrgOtrgOtrgOtqL/0DlX6tYqawqJpVVxUplR2VVMamsKj6h8q8NrqMNrqO9+ELFv1bxHVRWFZPKUxUr',
  'lacq/pcG19EG19EG19FefEFlqliprCqeUtmpmFSeqlip7FSsVJ6qmFSeUllV7KisKlYqU8XO4Dra4Draix+i8k7FpLJS',
  '+Q4VOyqfUnlK5SmV7za4jja4jja4jvbiCxWTylMV76jsVEwqT6l8qmKlMlXsVLxTMamsVFYVOyqfGFxHG1xHG1xHe/EX',
  'KnZUVhWriknlqYqVylTxjspUsVJZVUwqq4pJ5VMVT1WsVJ4YXEcbXEd78QWVp1R2VHYqnlJ5SmVH5amKpypWKlPFOypT',
  'xUplVfHE4Dra4Dra4Draiy9UfKLiUypTxUrlX1P5Diqrih2Vd1Smip3BdbTBdbTBdTT7gzdUpoqnVFYVK5WdiqdUdip2',
  'VFYVT6lMFSuVVcV3UNmp2BlcRxtcR3vxhYpJ5amKlcqqYlJZqUwVn1JZVXyHiknlHZVPVHyHwXW0wXW0wXW0F19QmSqe',
  'UnlH5QmVdyp2VHYqViqrih2VnYqVylTxjspOxUrlicF1tMF1tMF1tBdfqJhUVhUrlalipbKq2FF5SmWnYkflHZWp4l9T',
  'WVV8YnAdbXAd7cUXVHZUnqpYqUwVOxUrlZ2KlcpTFSuVSeU7qKwqftrgOtrgOtrgOpr9wS+m8lTFOypPVUwqq4pJ5Z2K',
  'SeWpiu8wuI42uI724gsqOxUrlU9UrFSmipXKqmJHZadipbJTsVJ5SuUnqEwVO4PraIPraIPraPYHv4zKUxWTynepeEJl',
  'VfGUyneo2BlcRxtcRxtcR3vxBZWfVrFTsVJZqexU7Ki8ozJVfEplqnin4imVJwbX0QbX0V78BxXfRWWnYlJ5qmKlsqqY',
  'KlYqq4pJ5VMVT6lMFSuVTwyuow2uow2uo734CypPVXyHipXKJ1RWFTsVK5Udld9kcB1tcB1tcB3txS9XsVJZVUwqq4qn',
  'VFYVk8pOxUplVbGj8lTFSuWJwXW0wXW0F7+QylTxjspU8amKnYp/oWJH5ROD62iD62iD62gv/kLFT6iYVFYVK5UdlVXF',
  'jsqqYlL5lMpOxUplqlhVfGJwHW1wHW1wHe3Ff6DyL6hMFSuVVcVTKlPFOypTxUrlqYpJ5buoTBU7g+tog+to9gfXsQbX',
  '0QbX0QbX0QbX0QbX0QbX0f4PZ1wlTu0Ic4gAAAAASUVORK5CYII=',
].join('');

const MOCK_DISCORD_QR_DATA_URL = [
  'data:image/png;base64,',
  'iVBORw0KGgoAAAANSUhEUgAAAHgAAAB4CAYAAAA5ZDbSAAAAAklEQVR4AewaftIAAARDSURBVO3BQW4rOwLAQFLw/a/M',
  'yaYBbeR0HPshX6Mq+8KxrcGxtcGxtcGxtcGxtcGxtcGxtcGxtQffUPm0ipnKpeJVKrOKV6jMKi4qs4qZyqdVrAyOrQ2O',
  'rT34gYp3UVmpeIXKrGKmcqmYqXxaxbuo3DE4tjY4tjY4tvbgF1TuqrhL5VLxKpW7KmYql4qZyjuo3FXxisGxtcGxtcGx',
  'tQd/UMVF5a6KmcqKyl0qs4r/isGxtcGxtQf/MRUzlZWKmcpKxUxlB4Nja4Nja4Njaw9+oeITVC4VM5VZxYrKSsVMZVZx',
  'UfmEik8bHFsbHFsbHFt78AMqf5nKrGKm8m4qs4oVlX9tcGxtcGzNvvB/QuWuihWVS8VfNji2Nji2Nji29uAbKpeKmcqs',
  '4i6VlYoVlVnFXRUXlVnFp6nMKlZUZhUzlUvFyuDY2uDY2oM3UlmpmFWsqFwqXqUyq1hRmVXcoTKrmKm8omKm8orBsbXB',
  'sbXBsbUHP6Ayq7hL5a6KlYoVlVnFTGWlYqZyqVipeKbiLpWVipnKHYNja4Nja4Nja/aFm1SeqXgHlUvFu6hcKmYqs4qL',
  'yjtUPKNyqXiHwbG1wbE1+8ITKpeKmcqs4i6VV1TMVFYqVlSeqbhDZVYxU1mpeJXKpWJlcGxtcGxtcGztwS9UzFRWKmYV',
  'F5WVipnKSsW7qFwqZiqXipnKJ6i8YnBsbXBsbXBs7cEPqMwqZhUrKp9QsaIyq1ipmKm8W8WrKmYqdwyOrQ2OrT34RsWK',
  'yqziroqLyqziLpWVipnKpeKZiovKrOKiMquYqXxCxR2DY2uDY2uDY2sPvqFyqZhV3FUxU1lRWamYqVwqnqlYUZlVXCr+',
  'GpVLxcrg2Nrg2Nrg2Jp94QNUnqm4Q+VdKi4qd1XMVFYqZiorFSsqd1WsDI6tDY6tPfiGyl0Vl4pnVFYq7qr4hIo7Ku6q',
  'mKmsVDyjcsfg2Nrg2Nrg2Jp94QNUZhV3qVwqZip3VayoPFNxUbmr4i6VWcW7DY6tDY6tPfiGyjuofELFispdFTOVS8WK',
  'ykzlVSqXipnKrOKOwbG1wbG1wbE1+8Ifo7JScZfKrOKi8qqKi8qs4i6VuypmKpeKlcGxtcGxtcGxtQffUPm0ipWKmcpd',
  'FXdVfILKpeKZincbHFsbHFt78AMV76KyUrFScZfKrOJSMVOZVVxUXlXxDiqzijsGx9YGx9YGx9Ye/ILKXRWvUJlVvIPK',
  'XRUzlRWVV6lcKt5hcGxtcGxtcGztwR9XMVOZVVxUZhXvoHJXxV0qKyqzipnKpWJlcGxtcGztwR+kcqmYVbxK5S6VV6jM',
  'Ku6qWFF5xeDY2uDY2uDY2oNfqPiEiovKrGKl4lUVr1B5RuVSMauYqVwqZhWvGBxbGxxbGxxbe/ADKv+Cyl0qd1VcVP6F',
  'ihWVV6lcKlYGx9YGx9bsC8e2BsfWBsfWBsfWBsfWBsfWBsfW/gfWtC3u/5jEBQAAAABJRU5ErkJggg==',
].join('');

function getMockQrForRecipe(recipeId: RecipeId): string {
  if (recipeId === 'telegram') {
    return MOCK_TELEGRAM_QR_DATA_URL;
  }
  if (recipeId === 'discord') {
    return MOCK_DISCORD_QR_DATA_URL;
  }
  if (recipeId === 'whatsapp') {
    return MOCK_WHATSAPP_QR_DATA_URL;
  }
  return MOCK_ZALO_QR_DATA_URL;
}

const DEFAULT_MEMORY_INSTALLED_APPS: readonly InstalledNativeAppInfo[] = [
  {
    recipeId: 'zalo',
    packageName: NATIVE_ANDROID_PACKAGES.zalo[0],
    appName: 'Zalo',
    installed: true,
    supportsInstantQrDeepLink: false,
    supportsGalleryQrScan: true,
    supportsPhoneCodeLink: false,
  },
  {
    recipeId: 'telegram',
    packageName: NATIVE_ANDROID_PACKAGES.telegram[0],
    appName: 'Telegram',
    installed: true,
    supportsInstantQrDeepLink: true,
    supportsGalleryQrScan: false,
    supportsPhoneCodeLink: true,
  },
  {
    recipeId: 'whatsapp',
    packageName: NATIVE_ANDROID_PACKAGES.whatsapp[0],
    appName: 'WhatsApp',
    installed: true,
    supportsInstantQrDeepLink: false,
    supportsGalleryQrScan: false,
    supportsPhoneCodeLink: true,
  },
  {
    recipeId: 'teams',
    packageName: NATIVE_ANDROID_PACKAGES.teams[0],
    appName: 'Microsoft Teams',
    installed: true,
    supportsInstantQrDeepLink: true,
    supportsGalleryQrScan: false,
    supportsPhoneCodeLink: false,
  },
  {
    recipeId: 'messenger',
    packageName: NATIVE_ANDROID_PACKAGES.messenger[0],
    appName: 'Messenger',
    installed: false,
    supportsInstantQrDeepLink: true,
    supportsGalleryQrScan: false,
    supportsPhoneCodeLink: false,
  },
  {
    recipeId: 'discord',
    packageName: NATIVE_ANDROID_PACKAGES.discord[0],
    appName: 'Discord',
    installed: false,
    supportsInstantQrDeepLink: true,
    supportsGalleryQrScan: false,
    supportsPhoneCodeLink: false,
  },
  {
    recipeId: 'slack',
    packageName: NATIVE_ANDROID_PACKAGES.slack[0],
    appName: 'Slack',
    installed: false,
    supportsInstantQrDeepLink: true,
    supportsGalleryQrScan: false,
    supportsPhoneCodeLink: false,
  },
];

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

  const installedApps: InstalledNativeAppInfo[] = options.installedApps
    ? cloneValue(options.installedApps)
    : cloneValue([...DEFAULT_MEMORY_INSTALLED_APPS]);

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
    serviceAuthChanged: new Set(),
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
      const fetched: AppConfig = {
        ...cloneValue(remotePcConfig),
        settings: {
          ...remotePcConfig.settings,
          appLockEnabled: Boolean(pinSecret),
        },
      };
      return { ok: true, config: fetched };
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

    async detectInstalledApps() {
      return { apps: cloneValue(installedApps) };
    },

    async captureServiceLoginQr({ serviceId, modeHint = 'auto' }) {
      const svc = config.services.find((item) => item.id === serviceId);
      if (!svc) {
        return { ok: false, error: 'Active service not found.' };
      }
      const recipe = resolveEffectiveRecipe(svc);
      const qrImageDataUrl = getMockQrForRecipe(recipe.id);
      if (modeHint === 'phone-code' || (modeHint === 'auto' && recipe.id === 'whatsapp')) {
        return {
          ok: true,
          authenticated: false,
          pairingCode: 'K7M9-P2X4',
          qrImageDataUrl,
          pageUrl: svc.url,
        };
      }
      return {
        ok: true,
        authenticated: false,
        qrImageDataUrl,
        pageUrl: svc.url,
      };
    },

    async switchServiceLoginMethod({ serviceId, method }) {
      const idx = config.services.findIndex((item) => item.id === serviceId);
      if (idx === -1) {
        return { ok: false };
      }
      if (method === 'teams-com') {
        config = {
          ...config,
          services: config.services.map((item) =>
            item.id === serviceId ? { ...item, url: 'https://teams.microsoft.com/v2/' } : item,
          ),
        };
      }
      return { ok: true };
    },

    async submitPhonePairingNumber({ serviceId, phoneNumber }) {
      const svc = config.services.find((item) => item.id === serviceId);
      if (!svc) {
        return { ok: false, error: 'Active service not found.' };
      }
      const digits = phoneNumber.replace(/\D/g, '');
      if (digits.length < 7) {
        return {
          ok: false,
          error: 'Enter a valid phone number with country code (at least 7 digits).',
        };
      }
      return {
        ok: true,
        pairingCode: 'K7M9-P2X4',
      };
    },

    async triggerNativeAppLink({
      recipeId,
      qrText,
      qrImageDataUrl,
      pairingCode,
      launchAdjacent,
      saveOnly,
      autoCleanupMs,
    }) {
      const app = installedApps.find((item) => item.recipeId === recipeId);
      if (qrText && isAllowedNativeAuthDeepLink(qrText)) {
        const message =
          recipeId === 'zalo'
            ? 'Opened Zalo directly to confirm sign-in (QR also saved to Gallery as backup).'
            : `Opened ${app?.appName ?? recipeId} to confirm 1-tap login.`;
        return {
          ok: true,
          actionTaken: 'deep-link',
          qrText,
          qrImageDataUrl,
          message,
        };
      }
      if (pairingCode) {
        return {
          ok: true,
          actionTaken: 'code-copied',
          pairingCode,
          qrImageDataUrl,
          message: saveOnly
            ? `Copied ${pairingCode} to clipboard.`
            : `Copied ${pairingCode} & opened ${app?.appName ?? 'native app'} to link.`,
        };
      }
      if (qrImageDataUrl && recipeId === 'zalo') {
        const mins = Math.max(1, Math.round((autoCleanupMs ?? 120_000) / 60_000));
        return {
          ok: true,
          actionTaken: 'gallery-saved',
          qrImageDataUrl,
          message: saveOnly
            ? `Saved QR to Gallery (auto-deletes in ${mins}m).`
            : `Saved QR to Gallery (auto-deletes in ${mins}m) & opened ${app?.appName ?? 'Zalo'}.`,
        };
      }
      if (app?.installed) {
        return {
          ok: true,
          actionTaken: 'opened-app',
          qrImageDataUrl,
          message: launchAdjacent
            ? `Opened ${app.appName} in split-screen.`
            : `Opened ${app.appName} to approve login.`,
        };
      }
      if (qrImageDataUrl) {
        return {
          ok: true,
          actionTaken: 'captured-only',
          qrImageDataUrl,
          message: 'Captured login QR (native app not installed on this phone).',
        };
      }
      return {
        ok: false,
        actionTaken: 'failed',
        message: 'Unable to link with installed native app.',
      };
    },

    async openInstalledNativeApp({ recipeId, launchAdjacent }) {
      const app = installedApps.find((item) => item.recipeId === recipeId && item.installed);
      if (!app) {
        return { ok: false, error: 'Native app is not installed on this phone.' };
      }
      return {
        ok: true,
        packageName: launchAdjacent ? app.packageName : app.packageName,
      };
    },

    async lanFetchLoginQr({ pairing, serviceId }) {
      const error = validatePairing(pairing);
      const capturedAt = new Date().toISOString();
      if (error) {
        return {
          ok: false,
          serviceId,
          recipeId: 'custom',
          serviceName: 'Desktop Service',
          capturedAt,
          error,
        };
      }
      const svc =
        remotePcConfig.services.find((item) => item.id === serviceId) ??
        config.services.find((item) => item.id === serviceId);
      if (!svc) {
        return {
          ok: false,
          serviceId,
          recipeId: 'custom',
          serviceName: 'Unknown Service',
          capturedAt,
          error: 'Desktop service not found.',
        };
      }
      const recipe = resolveEffectiveRecipe(svc);
      return {
        ok: true,
        serviceId: svc.id,
        recipeId: recipe.id,
        serviceName: svc.name,
        qrImageDataUrl: getMockQrForRecipe(recipe.id),
        pairingCode: recipe.id === 'whatsapp' ? 'WXYZ-9876' : undefined,
        pageUrl: svc.url,
        capturedAt,
      };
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
