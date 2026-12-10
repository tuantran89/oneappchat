import {
  createDefaultConfig,
  type ActionResult,
  type AppConfig,
  type BadgeMap,
  type DownloadRecord,
  type ExportBackupResult,
  type FindInPageResult,
  type HibernationMap,
  type ImportBackupResult,
  type LanSyncStatus,
  type MediaStateMap,
  type NotificationRecord,
  type OneChatApi,
  type SharedShelfItem,
  type ShortcutCommand,
  type Unsubscribe,
} from '@onechat/shared';
import { createId } from './utils';

function cloneConfig(value: AppConfig): AppConfig {
  return JSON.parse(JSON.stringify(value)) as AppConfig;
}

/**
 * In-memory OneChatApi implementation used when running outside Electron
 * (such as Jest/RTL tests or standalone Vite preview).
 */
export function createMemoryBridge(initialConfig?: AppConfig): OneChatApi {
  let config: AppConfig = initialConfig ? cloneConfig(initialConfig) : createDefaultConfig();
  let hibernatedMap: HibernationMap = {};
  let shelfItems: SharedShelfItem[] = [];
  let notifications: NotificationRecord[] = [];
  const downloads: DownloadRecord[] = [];
  let pinSecret: string | null = null;
  let isLocked = false;
  let lastExportedBackup: AppConfig | null = null;
  let lanStatus: LanSyncStatus = {
    running: false,
    port: null,
    hosts: [],
    pairingPayload: null,
    qrSvg: null,
    pairedClientsCount: 0,
    expiresAt: null,
  };

  const badgeListeners = new Set<(badges: BadgeMap) => void>();
  const hibernationListeners = new Set<(hibernated: HibernationMap) => void>();
  const mediaListeners = new Set<(media: MediaStateMap) => void>();
  const notificationListeners = new Set<(record: NotificationRecord) => void>();
  const shelfListeners = new Set<(items: SharedShelfItem[]) => void>();
  const downloadListeners = new Set<(records: DownloadRecord[]) => void>();
  const shortcutListeners = new Set<(command: ShortcutCommand) => void>();
  const lanListeners = new Set<(status: LanSyncStatus) => void>();

  const cloneLanStatus = (): LanSyncStatus => ({
    ...lanStatus,
    hosts: [...lanStatus.hosts],
    pairingPayload: lanStatus.pairingPayload
      ? {
          ...lanStatus.pairingPayload,
          hosts: [...lanStatus.pairingPayload.hosts],
        }
      : null,
  });

  const emitLanStatus = (): void => {
    const snapshot = cloneLanStatus();
    lanListeners.forEach((cb) => cb(snapshot));
  };

  const emitHibernation = (): void => {
    const snapshot: HibernationMap = { ...hibernatedMap };
    hibernationListeners.forEach((cb) => cb(snapshot));
  };

  const emitShelf = (): void => {
    const snapshot = [...shelfItems];
    shelfListeners.forEach((cb) => cb(snapshot));
  };

  const api: OneChatApi = {
    config: {
      async get(): Promise<AppConfig> {
        return cloneConfig(config);
      },
      async save(nextConfig: AppConfig): Promise<AppConfig> {
        config = cloneConfig(nextConfig);
        return cloneConfig(config);
      },
      async exportBackup(): Promise<ExportBackupResult> {
        const safeConfig = cloneConfig(config);
        delete safeConfig.settings.lockHash;
        delete safeConfig.settings.lockSalt;
        lastExportedBackup = safeConfig;
        return {
          ok: true,
          filePath: 'onechat-backup.json',
        };
      },
      async importBackup(): Promise<ImportBackupResult> {
        if (!lastExportedBackup) {
          return {
            ok: false,
            error: 'No backup file selected.',
          };
        }
        config = {
          ...cloneConfig(lastExportedBackup),
          settings: {
            ...lastExportedBackup.settings,
            lockHash: config.settings.lockHash,
            lockSalt: config.settings.lockSalt,
          },
        };
        return {
          ok: true,
          config: cloneConfig(config),
        };
      },
    },
    views: {
      async setBounds(): Promise<void> {
        // No-op in memory adapter
      },
      async setOverlayActive(): Promise<void> {
        // No-op in memory adapter
      },
      async activate(): Promise<void> {
        // No-op in memory adapter
      },
      async reload(): Promise<void> {
        // No-op in memory adapter
      },
      async resetSession(): Promise<void> {
        // No-op in memory adapter
      },
      async hibernate(serviceId: string): Promise<void> {
        hibernatedMap = { ...hibernatedMap, [serviceId]: true };
        emitHibernation();
      },
      async wake(serviceId: string): Promise<void> {
        hibernatedMap = { ...hibernatedMap, [serviceId]: false };
        emitHibernation();
      },
      async setZoom(serviceId: string, zoomFactor: number): Promise<void> {
        config = {
          ...config,
          services: config.services.map((svc) =>
            svc.id === serviceId ? { ...svc, zoomFactor } : svc,
          ),
        };
      },
      async setAudioMuted(serviceId: string, muted: boolean): Promise<void> {
        config = {
          ...config,
          services: config.services.map((svc) =>
            svc.id === serviceId ? { ...svc, audioMuted: muted } : svc,
          ),
        };
      },
      async setCustomCss(serviceId: string, css: string): Promise<void> {
        config = {
          ...config,
          services: config.services.map((svc) =>
            svc.id === serviceId ? { ...svc, customCss: css } : svc,
          ),
        };
      },
      async findInPage(serviceId: string, query: string): Promise<FindInPageResult> {
        const hasMatch = Boolean(serviceId && query.trim());
        return {
          activeMatchOrdinal: hasMatch ? 1 : 0,
          matches: hasMatch ? 1 : 0,
        };
      },
      async stopFindInPage(): Promise<void> {
        // No-op in memory adapter
      },
      async insertText(serviceId: string, text: string): Promise<boolean> {
        return Boolean(serviceId) && text.length > 0;
      },
    },
    shelf: {
      async list(): Promise<SharedShelfItem[]> {
        return [...shelfItems];
      },
      async addLocalFiles(filePaths: string[] = []): Promise<SharedShelfItem[]> {
        const added: SharedShelfItem[] = filePaths.map((filePath) => {
          const segments = filePath.split(/[\\/]/);
          const fileName = segments[segments.length - 1] || 'file';
          const isImage = /\.(png|jpe?g|webp|gif|bmp)$/i.test(fileName);
          return {
            id: createId('shelf'),
            kind: isImage ? 'photo' : 'file',
            fileName,
            filePath,
            mimeType: isImage ? 'image/png' : 'application/octet-stream',
            sizeBytes: 1024,
            sourceServiceId: null,
            sourceName: 'Local File',
            createdAt: new Date().toISOString(),
          };
        });
        shelfItems = [...added, ...shelfItems];
        emitShelf();
        return [...shelfItems];
      },
      async copyToClipboard(itemId: string): Promise<ActionResult> {
        const exists = shelfItems.some((item) => item.id === itemId);
        return exists ? { ok: true } : { ok: false, error: 'Item not found' };
      },
      async pasteToService(itemId: string): Promise<ActionResult> {
        const exists = shelfItems.some((item) => item.id === itemId);
        return exists ? { ok: true } : { ok: false, error: 'Item not found' };
      },
      async removeItem(itemId: string): Promise<SharedShelfItem[]> {
        shelfItems = shelfItems.filter((item) => item.id !== itemId);
        emitShelf();
        return [...shelfItems];
      },
      async clear(): Promise<void> {
        shelfItems = [];
        emitShelf();
      },
      startDrag(): void {
        // Native OS drag handled by Electron main process
      },
    },
    notifications: {
      async list(): Promise<NotificationRecord[]> {
        return [...notifications];
      },
      async markAllRead(): Promise<NotificationRecord[]> {
        notifications = notifications.map((item) => ({ ...item, read: true }));
        return [...notifications];
      },
      async clear(): Promise<void> {
        notifications = [];
      },
    },
    downloads: {
      async list(): Promise<DownloadRecord[]> {
        return [...downloads];
      },
      async showInFolder(): Promise<void> {
        // No-op in memory adapter
      },
      async openFile(): Promise<void> {
        // No-op in memory adapter
      },
    },
    security: {
      async isLockRequired(): Promise<boolean> {
        return isLocked;
      },
      async setPin(pin: string): Promise<ActionResult> {
        if (pin.trim().length < 4) {
          return { ok: false, error: 'PIN must be at least 4 characters.' };
        }
        pinSecret = pin.trim();
        config = {
          ...config,
          settings: {
            ...config.settings,
            appLockEnabled: true,
          },
        };
        return { ok: true };
      },
      async disablePin(currentPin: string): Promise<ActionResult> {
        if (pinSecret !== null && currentPin !== pinSecret) {
          return { ok: false, error: 'Incorrect PIN.' };
        }
        pinSecret = null;
        isLocked = false;
        config = {
          ...config,
          settings: {
            ...config.settings,
            appLockEnabled: false,
          },
        };
        return { ok: true };
      },
      async unlock(pin: string): Promise<ActionResult> {
        if (pinSecret === null || pin === pinSecret) {
          isLocked = false;
          return { ok: true };
        }
        return { ok: false, error: 'Incorrect PIN.' };
      },
      async lockNow(): Promise<void> {
        if (config.settings.appLockEnabled) {
          isLocked = true;
        }
      },
    },
    lan: {
      async start(): Promise<LanSyncStatus> {
        const expiresAt = new Date(Date.now() + 30 * 60_000).toISOString();
        lanStatus = {
          running: true,
          port: 54321,
          hosts: ['192.168.1.100'],
          pairingPayload: {
            format: 'onechat-lan-pair',
            version: 1,
            host: '192.168.1.100',
            hosts: ['192.168.1.100'],
            port: 54321,
            token: 'a1b2c3d4e5f60718293a4b5c6d7e8f90a1b2c3d4e5f60718',
            certFingerprintSha256: '0123456789abcdef'.repeat(4),
            deviceName: 'OneChat-Desktop',
            expiresAt,
          },
          qrSvg:
            '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 180 180">' +
            '<rect width="180" height="180" fill="#ffffff"/></svg>',
          pairedClientsCount: 0,
          expiresAt,
        };
        emitLanStatus();
        return cloneLanStatus();
      },
      async stop(): Promise<LanSyncStatus> {
        lanStatus = {
          running: false,
          port: null,
          hosts: [],
          pairingPayload: null,
          qrSvg: null,
          pairedClientsCount: 0,
          expiresAt: null,
        };
        emitLanStatus();
        return cloneLanStatus();
      },
      async getStatus(): Promise<LanSyncStatus> {
        return cloneLanStatus();
      },
    },
    events: {
      onBadgesUpdated(cb): Unsubscribe {
        badgeListeners.add(cb);
        return () => badgeListeners.delete(cb);
      },
      onHibernationChanged(cb): Unsubscribe {
        hibernationListeners.add(cb);
        return () => hibernationListeners.delete(cb);
      },
      onMediaStateChanged(cb): Unsubscribe {
        mediaListeners.add(cb);
        return () => mediaListeners.delete(cb);
      },
      onNotificationNew(cb): Unsubscribe {
        notificationListeners.add(cb);
        return () => notificationListeners.delete(cb);
      },
      onShelfUpdated(cb): Unsubscribe {
        shelfListeners.add(cb);
        return () => shelfListeners.delete(cb);
      },
      onDownloadUpdated(cb): Unsubscribe {
        downloadListeners.add(cb);
        return () => downloadListeners.delete(cb);
      },
      onShortcutCommand(cb): Unsubscribe {
        shortcutListeners.add(cb);
        return () => shortcutListeners.delete(cb);
      },
      onLanStatusChanged(cb): Unsubscribe {
        lanListeners.add(cb);
        return () => lanListeners.delete(cb);
      },
    },
  };

  return api;
}

let cachedFallbackBridge: OneChatApi | null = null;

/**
 * Returns `window.onechat` when running inside Electron, or a singleton
 * in-memory fallback adapter when running in browser preview or tests.
 */
export function getBridge(): OneChatApi {
  if (typeof window !== 'undefined' && window.onechat) {
    return window.onechat;
  }
  if (!cachedFallbackBridge) {
    cachedFallbackBridge = createMemoryBridge();
  }
  return cachedFallbackBridge;
}

/**
 * Resets the fallback bridge singleton (intended for test isolation).
 */
export function resetFallbackBridge(initialConfig?: AppConfig): void {
  cachedFallbackBridge = initialConfig ? createMemoryBridge(initialConfig) : null;
}
