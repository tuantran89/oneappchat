import {
  createDefaultConfig,
  resolveEffectiveRecipe,
  type ActionResult,
  type AppConfig,
  type BadgeMap,
  type BroadcastShelfResult,
  type ConnectorAuthStepInput,
  type DesktopLoginQrSnapshot,
  type DiscordConnectorConfigInput,
  type DownloadRecord,
  type ExportBackupResult,
  type FindInPageResult,
  type GoogleConnectorConfigInput,
  type HibernationMap,
  type ImportBackupResult,
  type InternalUrlRoutedPayload,
  type LanSyncStatus,
  type LocalSearchHit,
  type MediaStateMap,
  type MicrosoftGraphConnectorConfigInput,
  type NativeChatMessage,
  type NativeChatThread,
  type NativeConnectorId,
  type NativeConnectorStatus,
  type NotificationRecord,
  type OneChatApi,
  type OriginPermissionRecord,
  type ProxyConfig,
  type ProxyTestResult,
  type SensitivePermissionType,
  type ServiceMetricsMap,
  type SharedShelfItem,
  type ShortcutCommand,
  type SlackConnectorConfigInput,
  type TelegramConnectorConfigInput,
  type Unsubscribe,
  type UpdaterStatus,
  type ViewportBounds,
} from '@onechat/shared';
import { createId } from './utils';

/** Deterministic 1x1 PNG data URI returned by `createMemoryBridge().lan.captureLoginQr`. */
const MEMORY_QR_PNG_DATA_URL =
  'data:image/png;base64,' +
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkWPjfDwAEfQHzbpFsPDAAAAAElFTkSuQmCC';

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
  let serviceMetrics: ServiceMetricsMap = {};
  let originPermissions: OriginPermissionRecord[] = [];
  let updaterStatus: UpdaterStatus = {
    state: 'idle',
    currentVersion: '0.1.0',
    availableVersion: null,
    progressPercent: null,
    message: null,
    checkedAt: null,
  };
  let connectorStatuses: NativeConnectorStatus[] = (
    ['telegram', 'slack', 'discord', 'microsoft-graph', 'google'] as const
  ).map((connectorId) => ({
    connectorId,
    state: 'disconnected',
    accountLabel: null,
    username: null,
    linkedServiceId: null,
    lastSyncAt: null,
    error: null,
    authStep: 'none',
  }));
  let nativeMessages: NativeChatMessage[] = [];

  const badgeListeners = new Set<(badges: BadgeMap) => void>();
  const hibernationListeners = new Set<(hibernated: HibernationMap) => void>();
  const mediaListeners = new Set<(media: MediaStateMap) => void>();
  const notificationListeners = new Set<(record: NotificationRecord) => void>();
  const shelfListeners = new Set<(items: SharedShelfItem[]) => void>();
  const downloadListeners = new Set<(records: DownloadRecord[]) => void>();
  const shortcutListeners = new Set<(command: ShortcutCommand) => void>();
  const lanListeners = new Set<(status: LanSyncStatus) => void>();
  const metricsListeners = new Set<(metrics: ServiceMetricsMap) => void>();
  const updaterListeners = new Set<(status: UpdaterStatus) => void>();
  const internalUrlRoutedListeners = new Set<(payload: InternalUrlRoutedPayload) => void>();
  const broadcastMediaListeners = new Set<(item: SharedShelfItem) => void>();
  const connectorStatusListeners = new Set<(status: NativeConnectorStatus) => void>();
  const connectorMessageListeners = new Set<(message: NativeChatMessage) => void>();

  const emitConnectorStatus = (status: NativeConnectorStatus): void => {
    const snapshot: NativeConnectorStatus = { ...status };
    connectorStatusListeners.forEach((cb) => cb(snapshot));
  };

  const emitConnectorMessage = (message: NativeChatMessage): void => {
    const snapshot: NativeChatMessage = { ...message };
    connectorMessageListeners.forEach((cb) => cb(snapshot));
  };

  const buildNativeThreads = (connectorId?: NativeConnectorId): NativeChatThread[] => {
    const filtered = connectorId
      ? nativeMessages.filter((msg) => msg.connectorId === connectorId)
      : nativeMessages;
    const sorted = [...filtered].sort((a, b) => b.timestamp.localeCompare(a.timestamp));
    const map = new Map<string, NativeChatThread>();
    sorted.forEach((msg) => {
      const key = `${msg.connectorId}:${msg.chatId}`;
      const existing = map.get(key);
      if (!existing) {
        map.set(key, {
          chatId: msg.chatId,
          connectorId: msg.connectorId,
          title: msg.chatTitle,
          unreadCount: msg.outgoing ? 0 : 1,
          lastMessagePreview: msg.text.slice(0, 160),
          lastTimestamp: msg.timestamp,
        });
      } else if (!msg.outgoing) {
        existing.unreadCount += 1;
      }
    });
    return Array.from(map.values()).sort((a, b) => b.lastTimestamp.localeCompare(a.lastTimestamp));
  };

  const cloneMetrics = (): ServiceMetricsMap => {
    const snapshot: ServiceMetricsMap = {};
    Object.entries(serviceMetrics).forEach(([id, entry]) => {
      snapshot[id] = { ...entry };
    });
    return snapshot;
  };

  const emitMetrics = (): void => {
    const snapshot = cloneMetrics();
    metricsListeners.forEach((cb) => cb(snapshot));
  };

  const emitUpdaterStatus = (): void => {
    const snapshot: UpdaterStatus = { ...updaterStatus };
    updaterListeners.forEach((cb) => cb(snapshot));
  };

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

  const resetLanStatus = (): void => {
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
        if (config.settings.lanSyncEnabled !== true && lanStatus.running) {
          resetLanStatus();
        }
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
        if (config.settings.lanSyncEnabled !== true && lanStatus.running) {
          resetLanStatus();
        }
        return {
          ok: true,
          config: cloneConfig(config),
        };
      },
    },
    views: {
      async setBounds(
        primary: ViewportBounds | null,
        secondary: ViewportBounds | null = null,
        tertiary: ViewportBounds | null = null,
      ): Promise<void> {
        if (primary || secondary || tertiary) {
          // No-op in memory adapter
        }
      },
      async setOverlayActive(): Promise<void> {
        // No-op in memory adapter
      },
      async activate(
        primaryServiceId: string | null,
        secondaryServiceId: string | null = null,
        tertiaryServiceId: string | null = null,
      ): Promise<void> {
        if (primaryServiceId || secondaryServiceId || tertiaryServiceId) {
          // No-op in memory adapter
        }
      },
      async reload(): Promise<void> {
        // No-op in memory adapter
      },
      async resetSession(): Promise<void> {
        // No-op in memory adapter
      },
      async hibernate(serviceId: string): Promise<void> {
        hibernatedMap = { ...hibernatedMap, [serviceId]: true };
        const existing = serviceMetrics[serviceId];
        if (existing) {
          serviceMetrics = {
            ...serviceMetrics,
            [serviceId]: {
              ...existing,
              pid: null,
              lastKnownMemoryMb: Math.max(existing.lastKnownMemoryMb, existing.memoryMb),
              memoryMb: 0,
              cpuPercent: 0,
            },
          };
          emitMetrics();
        }
        emitHibernation();
      },
      async wake(serviceId: string): Promise<void> {
        hibernatedMap = { ...hibernatedMap, [serviceId]: false };
        const existing = serviceMetrics[serviceId];
        if (existing && existing.lastKnownMemoryMb > 0) {
          serviceMetrics = {
            ...serviceMetrics,
            [serviceId]: {
              ...existing,
              memoryMb: existing.lastKnownMemoryMb,
            },
          };
          emitMetrics();
        }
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
      async capturePreviews(): Promise<Record<string, string>> {
        return {};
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
      async captureClipboard(): Promise<SharedShelfItem | null> {
        const captured: SharedShelfItem = {
          id: createId('shelf'),
          kind: 'photo',
          fileName: 'clipboard-capture.png',
          filePath: 'clipboard-capture.png',
          mimeType: 'image/png',
          sizeBytes: 2048,
          sourceServiceId: null,
          sourceName: 'Clipboard',
          thumbnailDataUrl: MEMORY_QR_PNG_DATA_URL,
          createdAt: new Date().toISOString(),
        };
        shelfItems = [captured, ...shelfItems];
        emitShelf();
        return { ...captured };
      },
      async broadcastToServices(
        itemId: string,
        serviceIds: string[],
      ): Promise<BroadcastShelfResult> {
        const exists = shelfItems.some((item) => item.id === itemId);
        if (!exists) {
          return {
            ok: false,
            deliveredServiceIds: [],
            failedServiceIds: [...serviceIds],
            error: 'Shelf item not found.',
          };
        }
        const knownIds = new Set(config.services.map((svc) => svc.id));
        const deliveredServiceIds: string[] = [];
        const failedServiceIds: string[] = [];
        serviceIds.forEach((id) => {
          if (knownIds.has(id)) {
            deliveredServiceIds.push(id);
          } else {
            failedServiceIds.push(id);
          }
        });
        return {
          ok: deliveredServiceIds.length > 0,
          deliveredServiceIds,
          failedServiceIds,
          error:
            deliveredServiceIds.length === 0 ? 'No valid target services selected.' : undefined,
        };
      },
    },
    search: {
      async query(q: string, limit = 20): Promise<LocalSearchHit[]> {
        const needle = q.trim().toLowerCase();
        if (!needle) {
          return [];
        }
        const matches = (value: string): boolean => value.toLowerCase().includes(needle);
        const hits: LocalSearchHit[] = [];

        notifications.forEach((record) => {
          if (matches(record.title) || matches(record.body) || matches(record.serviceName)) {
            hits.push({
              entityType: 'notification',
              entityId: record.id,
              serviceId: record.serviceId,
              title: record.title,
              preview: record.body,
              sourceLabel: record.serviceName,
              timestamp: record.timestamp,
              score: 1,
            });
          }
        });

        config.snippets.forEach((snip) => {
          if (matches(snip.title) || matches(snip.content)) {
            hits.push({
              entityType: 'snippet',
              entityId: snip.id,
              serviceId: null,
              title: snip.title,
              preview: snip.content,
              sourceLabel: 'Snippet',
              timestamp: new Date(0).toISOString(),
              score: 0.9,
            });
          }
        });

        shelfItems.forEach((item) => {
          if (matches(item.fileName) || matches(item.sourceName)) {
            hits.push({
              entityType: 'shelf',
              entityId: item.id,
              serviceId: item.sourceServiceId,
              title: item.fileName,
              preview: `${item.kind} · ${item.sourceName}`,
              sourceLabel: item.sourceName,
              timestamp: item.createdAt,
              score: 0.85,
            });
          }
        });

        const telegramSvcId =
          config.services.find((svc) => svc.recipeId === 'telegram')?.id ?? null;
        nativeMessages.forEach((msg) => {
          if (matches(msg.chatTitle) || matches(msg.senderName) || matches(msg.text)) {
            hits.push({
              entityType: 'message',
              entityId: msg.id,
              serviceId: telegramSvcId,
              title: msg.chatTitle,
              preview: `${msg.senderName}: ${msg.text}`,
              sourceLabel: `${msg.connectorId} · ${msg.senderName}`,
              timestamp: msg.timestamp,
              score: 1.1,
            });
          }
        });

        return hits.slice(0, Math.max(1, limit));
      },
    },
    connectors: {
      async getStatuses(): Promise<NativeConnectorStatus[]> {
        return connectorStatuses.map((entry) => ({ ...entry }));
      },
      async connectTelegram(input: TelegramConnectorConfigInput): Promise<NativeConnectorStatus> {
        const updateStatus = (next: NativeConnectorStatus): NativeConnectorStatus => {
          connectorStatuses = connectorStatuses.map((entry) =>
            entry.connectorId === 'telegram' ? next : entry,
          );
          emitConnectorStatus(next);
          return { ...next };
        };

        const linkedServiceId =
          input.linkedServiceId ??
          config.services.find((svc) => svc.recipeId === 'telegram')?.id ??
          null;

        if (input.mode === 'mtproto') {
          if (!input.apiId || !input.apiHash?.trim() || !input.phoneNumber?.trim()) {
            return updateStatus({
              connectorId: 'telegram',
              state: 'error',
              accountLabel: null,
              username: null,
              linkedServiceId,
              lastSyncAt: null,
              error: 'API ID, API Hash, and phone number are required for MTProto.',
              authStep: 'none',
            });
          }
          if (!input.phoneCode?.trim() && !input.sessionString?.trim()) {
            return updateStatus({
              connectorId: 'telegram',
              state: 'connecting',
              accountLabel: input.phoneNumber.trim(),
              username: null,
              linkedServiceId,
              lastSyncAt: null,
              error: null,
              authStep: 'telegram-code',
            });
          }
          const connectedUser: NativeConnectorStatus = {
            connectorId: 'telegram',
            state: 'connected',
            accountLabel: `Telegram (${input.phoneNumber.trim()})`,
            username: 'mtproto_user',
            linkedServiceId,
            lastSyncAt: new Date().toISOString(),
            error: null,
            authStep: 'none',
          };
          if (!nativeMessages.some((m) => m.connectorId === 'telegram')) {
            const msg: NativeChatMessage = {
              id: createId('tg-msg'),
              connectorId: 'telegram',
              chatId: 'tg-chat-1001',
              chatTitle: 'Product Team',
              senderName: 'Alex',
              text: 'Telegram MTProto connected and ready.',
              timestamp: new Date().toISOString(),
              outgoing: false,
            };
            nativeMessages = [...nativeMessages, msg];
            emitConnectorMessage(msg);
          }
          return updateStatus(connectedUser);
        }

        const token = input.botToken?.trim() ?? '';
        const session = input.sessionString?.trim() ?? '';
        if (!token && !session) {
          return updateStatus({
            connectorId: 'telegram',
            state: 'error',
            accountLabel: null,
            username: null,
            linkedServiceId,
            lastSyncAt: null,
            error: 'Telegram Bot token is required.',
            authStep: 'none',
          });
        }
        const connected: NativeConnectorStatus = {
          connectorId: 'telegram',
          state: 'connected',
          accountLabel: 'Telegram Bot (@onechat_bot)',
          username: 'onechat_bot',
          linkedServiceId,
          lastSyncAt: new Date().toISOString(),
          error: null,
          authStep: 'none',
        };
        if (!nativeMessages.some((m) => m.connectorId === 'telegram')) {
          const welcomeMsg: NativeChatMessage = {
            id: createId('tg-msg'),
            connectorId: 'telegram',
            chatId: 'tg-chat-1001',
            chatTitle: 'Product Team',
            senderName: 'Alex',
            text: 'Telegram Hybrid Inbox connected and ready.',
            timestamp: new Date().toISOString(),
            outgoing: false,
          };
          nativeMessages = [...nativeMessages, welcomeMsg];
          emitConnectorMessage(welcomeMsg);
        }
        return updateStatus(connected);
      },
      async connect(
        connectorId: NativeConnectorId,
        input: unknown,
      ): Promise<NativeConnectorStatus> {
        if (connectorId === 'telegram') {
          return api.connectors!.connectTelegram(input as TelegramConnectorConfigInput);
        }
        const setConnector = (
          next: NativeConnectorStatus,
          seedChat?: { chatId: string; chatTitle: string; senderName: string; text: string },
        ): NativeConnectorStatus => {
          connectorStatuses = connectorStatuses.map((entry) =>
            entry.connectorId === connectorId ? next : entry,
          );
          if (seedChat && !nativeMessages.some((m) => m.connectorId === connectorId)) {
            const msg: NativeChatMessage = {
              id: createId(connectorId),
              connectorId,
              chatId: seedChat.chatId,
              chatTitle: seedChat.chatTitle,
              senderName: seedChat.senderName,
              text: seedChat.text,
              timestamp: new Date().toISOString(),
              outgoing: false,
            };
            nativeMessages = [...nativeMessages, msg];
            emitConnectorMessage(msg);
          }
          emitConnectorStatus(next);
          return { ...next };
        };

        if (connectorId === 'slack') {
          const cfg = (input ?? {}) as SlackConnectorConfigInput;
          const token = cfg.token?.trim() ?? '';
          const linkedServiceId =
            cfg.linkedServiceId ?? config.services.find((s) => s.recipeId === 'slack')?.id ?? null;
          if (!token) {
            return setConnector({
              connectorId,
              state: 'error',
              accountLabel: null,
              username: null,
              linkedServiceId,
              lastSyncAt: null,
              error: 'Slack token is required.',
              authStep: 'none',
            });
          }
          return setConnector(
            {
              connectorId,
              state: 'connected',
              accountLabel: 'Slack Workspace',
              username: 'slack_user',
              linkedServiceId,
              lastSyncAt: new Date().toISOString(),
              error: null,
              authStep: 'none',
            },
            {
              chatId: 'sl-general',
              chatTitle: '#general',
              senderName: 'Minh',
              text: 'Slack connector ready.',
            },
          );
        }

        if (connectorId === 'discord') {
          const cfg = (input ?? {}) as DiscordConnectorConfigInput;
          const botToken = cfg.botToken?.trim() ?? '';
          const linkedServiceId =
            cfg.linkedServiceId ??
            config.services.find((s) => s.recipeId === 'discord')?.id ??
            null;
          if (!botToken) {
            return setConnector({
              connectorId,
              state: 'error',
              accountLabel: null,
              username: null,
              linkedServiceId,
              lastSyncAt: null,
              error: 'Discord Bot token is required.',
              authStep: 'none',
            });
          }
          return setConnector(
            {
              connectorId,
              state: 'connected',
              accountLabel: 'Discord Bot',
              username: 'discord_bot',
              linkedServiceId,
              lastSyncAt: new Date().toISOString(),
              error: null,
              authStep: 'none',
            },
            {
              chatId: 'dc-lobby',
              chatTitle: '#lobby',
              senderName: 'Linh',
              text: 'Discord connector ready.',
            },
          );
        }

        if (connectorId === 'microsoft-graph') {
          const cfg = (input ?? {}) as MicrosoftGraphConnectorConfigInput;
          const linkedServiceId =
            cfg.linkedServiceId ??
            config.services.find((s) => s.recipeId === 'teams' || s.recipeId === 'outlook')?.id ??
            null;
          return setConnector(
            {
              connectorId,
              state: 'connected',
              accountLabel: 'Microsoft 365 (Teams & Outlook)',
              username: 'm365@company.com',
              linkedServiceId,
              lastSyncAt: new Date().toISOString(),
              error: null,
              authStep: 'none',
            },
            {
              chatId: 'ms-teams-1',
              chatTitle: 'Teams Standup',
              senderName: 'Hoa',
              text: 'Microsoft Graph sync active.',
            },
          );
        }

        const cfg = (input ?? {}) as GoogleConnectorConfigInput;
        const linkedServiceId =
          cfg.linkedServiceId ?? config.services.find((s) => s.recipeId === 'gmail')?.id ?? null;
        return setConnector(
          {
            connectorId: 'google',
            state: 'connected',
            accountLabel: 'Google (Gmail & Chat)',
            username: 'user@gmail.com',
            linkedServiceId,
            lastSyncAt: new Date().toISOString(),
            error: null,
            authStep: 'none',
          },
          {
            chatId: 'gg-inbox-1',
            chatTitle: 'Gmail Priority',
            senderName: 'An',
            text: 'Google connector active.',
          },
        );
      },
      async submitAuthStep(
        connectorId: NativeConnectorId,
        input: ConnectorAuthStepInput,
      ): Promise<NativeConnectorStatus> {
        const current = connectorStatuses.find((entry) => entry.connectorId === connectorId);
        if (current?.authStep === 'telegram-code' && input.code?.trim() === '2fa') {
          const next: NativeConnectorStatus = {
            ...current,
            state: 'connecting',
            authStep: 'telegram-password',
            error: null,
          };
          connectorStatuses = connectorStatuses.map((entry) =>
            entry.connectorId === connectorId ? next : entry,
          );
          emitConnectorStatus(next);
          return { ...next };
        }
        const connected: NativeConnectorStatus = {
          connectorId,
          state: 'connected',
          accountLabel: current?.accountLabel ?? 'Telegram User',
          username: 'mtproto_user',
          linkedServiceId: current?.linkedServiceId ?? null,
          lastSyncAt: new Date().toISOString(),
          error: null,
          authStep: 'none',
        };
        connectorStatuses = connectorStatuses.map((entry) =>
          entry.connectorId === connectorId ? connected : entry,
        );
        if (!nativeMessages.some((m) => m.connectorId === connectorId)) {
          const msg: NativeChatMessage = {
            id: createId('tg-msg'),
            connectorId,
            chatId: 'tg-chat-1001',
            chatTitle: 'Product Team',
            senderName: 'Alex',
            text: 'Telegram MTProto connected and ready.',
            timestamp: new Date().toISOString(),
            outgoing: false,
          };
          nativeMessages = [...nativeMessages, msg];
          emitConnectorMessage(msg);
        }
        emitConnectorStatus(connected);
        return { ...connected };
      },
      async disconnect(connectorId: NativeConnectorId): Promise<NativeConnectorStatus> {
        const disconnected: NativeConnectorStatus = {
          connectorId,
          state: 'disconnected',
          accountLabel: null,
          username: null,
          linkedServiceId: null,
          lastSyncAt: null,
          error: null,
          authStep: 'none',
        };
        connectorStatuses = connectorStatuses.map((entry) =>
          entry.connectorId === connectorId ? disconnected : entry,
        );
        emitConnectorStatus(disconnected);
        return { ...disconnected };
      },
      async listThreads(connectorId?: NativeConnectorId): Promise<NativeChatThread[]> {
        return buildNativeThreads(connectorId);
      },
      async listMessages(
        connectorId: NativeConnectorId,
        chatId: string,
        limit = 50,
      ): Promise<NativeChatMessage[]> {
        return nativeMessages
          .filter((msg) => msg.connectorId === connectorId && msg.chatId === chatId)
          .slice(-Math.max(1, limit))
          .map((msg) => ({ ...msg }));
      },
      async sendMessage(
        connectorId: NativeConnectorId,
        chatId: string,
        text: string,
      ): Promise<ActionResult> {
        const trimmed = text.trim();
        const status = connectorStatuses.find((entry) => entry.connectorId === connectorId);
        if (!status || status.state !== 'connected') {
          return { ok: false, error: 'Connector is not connected.' };
        }
        if (!trimmed) {
          return { ok: false, error: 'Message text cannot be empty.' };
        }
        const existingThread = nativeMessages.find((msg) => msg.chatId === chatId);
        const outgoing: NativeChatMessage = {
          id: createId('tg-msg'),
          connectorId,
          chatId,
          chatTitle: existingThread?.chatTitle ?? `Chat ${chatId}`,
          senderName: status.accountLabel ?? 'You',
          text: trimmed,
          timestamp: new Date().toISOString(),
          outgoing: true,
        };
        nativeMessages = [...nativeMessages, outgoing];
        emitConnectorMessage(outgoing);
        return { ok: true };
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
        if (config.settings.lanSyncEnabled !== true) {
          return cloneLanStatus();
        }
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
        resetLanStatus();
        return cloneLanStatus();
      },
      async getStatus(): Promise<LanSyncStatus> {
        return cloneLanStatus();
      },
      async captureLoginQr(serviceId: string): Promise<DesktopLoginQrSnapshot> {
        const capturedAt = new Date().toISOString();
        const service = config.services.find((svc) => svc.id === serviceId);
        if (!service) {
          return {
            ok: false,
            serviceId,
            recipeId: 'custom',
            serviceName: 'Unknown',
            capturedAt,
            error: 'Service not found.',
          };
        }
        return {
          ok: true,
          serviceId: service.id,
          recipeId: resolveEffectiveRecipe(service).id,
          serviceName: service.name,
          qrImageDataUrl: MEMORY_QR_PNG_DATA_URL,
          pageUrl: service.url,
          capturedAt,
        };
      },
    },
    metrics: {
      async get(): Promise<ServiceMetricsMap> {
        return cloneMetrics();
      },
    },
    permissions: {
      async list(): Promise<OriginPermissionRecord[]> {
        return originPermissions.map((record) => ({ ...record }));
      },
      async revoke(
        origin: string,
        permission: SensitivePermissionType,
      ): Promise<OriginPermissionRecord[]> {
        originPermissions = originPermissions.filter(
          (record) => !(record.origin === origin && record.permission === permission),
        );
        return originPermissions.map((record) => ({ ...record }));
      },
      async clear(): Promise<void> {
        originPermissions = [];
      },
    },
    updater: {
      async getStatus(): Promise<UpdaterStatus> {
        return { ...updaterStatus };
      },
      async check(): Promise<UpdaterStatus> {
        updaterStatus = {
          ...updaterStatus,
          state: 'not-available',
          availableVersion: null,
          progressPercent: null,
          message: 'You are on the latest version.',
          checkedAt: new Date().toISOString(),
        };
        emitUpdaterStatus();
        return { ...updaterStatus };
      },
      async download(): Promise<UpdaterStatus> {
        if (updaterStatus.state !== 'available') {
          return { ...updaterStatus };
        }
        updaterStatus = {
          ...updaterStatus,
          state: 'downloaded',
          progressPercent: 100,
          message: 'Update downloaded and ready to install.',
        };
        emitUpdaterStatus();
        return { ...updaterStatus };
      },
      async install(): Promise<void> {
        if (updaterStatus.state === 'downloaded') {
          updaterStatus = {
            ...updaterStatus,
            state: 'idle',
            message: 'Restarting to install update...',
          };
          emitUpdaterStatus();
        }
      },
    },
    proxy: {
      async test(proxy: ProxyConfig): Promise<ProxyTestResult> {
        if (proxy.mode === 'direct' || (proxy.host.trim().length > 0 && proxy.port > 0)) {
          return { ok: true, latencyMs: 38, statusCode: 200 };
        }
        return { ok: false, error: 'Invalid proxy host or port' };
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
      onMetricsUpdated(cb): Unsubscribe {
        metricsListeners.add(cb);
        return () => metricsListeners.delete(cb);
      },
      onUpdaterStatusChanged(cb): Unsubscribe {
        updaterListeners.add(cb);
        return () => updaterListeners.delete(cb);
      },
      onInternalUrlRouted(cb): Unsubscribe {
        internalUrlRoutedListeners.add(cb);
        return () => internalUrlRoutedListeners.delete(cb);
      },
      onBroadcastMediaPrompt(cb): Unsubscribe {
        broadcastMediaListeners.add(cb);
        return () => broadcastMediaListeners.delete(cb);
      },
      onConnectorStatusChanged(cb): Unsubscribe {
        connectorStatusListeners.add(cb);
        return () => connectorStatusListeners.delete(cb);
      },
      onConnectorMessageNew(cb): Unsubscribe {
        connectorMessageListeners.add(cb);
        return () => connectorMessageListeners.delete(cb);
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
