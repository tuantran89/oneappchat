import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import { Notification } from 'electron';
import {
  NotificationSoundId,
  AppConfig,
  AppSettings,
  BadgeCount,
  NotificationRecord,
  NotificationRecordSchema,
  ServiceInstance,
  Workspace,
  isWorkspaceInQuietHours,
} from '@onechat/shared';

/** Maximum number of chronological notifications retained in memory and on disk. */
export const MAX_NOTIFICATION_HISTORY = 200;

/** Maximum serialized UTF-8 byte size (256 KB) persisted for notification history. */
export const MAX_NOTIFICATION_BYTES = 262_144;

/** Default debounce window (ms) for persisting notification history after new arrivals. */
export const DEFAULT_PERSIST_DEBOUNCE_MS = 300;

const NOTIFICATION_HISTORY_FILENAME = 'notifications-history.json';

/** Callbacks and persistence options for NotificationManager. */
export interface NotificationManagerOptions {
  userDataDir?: string;
  persistDebounceMs?: number;
  onBadgesUpdated?: (badges: Record<string, BadgeCount>) => void;
  onNotificationNew?: (record: NotificationRecord) => void;
  onFocusService?: (workspaceId: string, serviceId: string) => void;
  /** Asks the shell to play a synthesized per-app sound for a shown notification. */
  onPlaySound?: (soundId: NotificationSoundId) => void;
}

/** Input payload for recording an incoming service notification. */
export interface IncomingNotificationInput {
  serviceId: string;
  title: string;
  body: string;
}

/**
 * Checks whether native desktop toast notifications should be suppressed for a service
 * based on Global DND, timed `dndUntil`, Workspace Mute, or per-service Mute.
 *
 * @param service - Originating service instance.
 * @param workspace - Parent workspace of the service (if found).
 * @param settings - Current global application settings.
 * @param nowMs - Current timestamp in milliseconds.
 * @returns True if desktop toast alerts must be suppressed.
 */
export function isNotificationSuppressed(
  service: ServiceInstance,
  workspace: Workspace | undefined,
  settings: AppSettings,
  nowMs: number = Date.now(),
): boolean {
  if (settings.globalDnd) {
    return true;
  }

  if (settings.dndUntil) {
    const untilMs = Date.parse(settings.dndUntil);
    if (!Number.isNaN(untilMs) && untilMs > nowMs) {
      return true;
    }
  }

  if (workspace?.isMuted || service.isMuted) {
    return true;
  }

  if (
    workspace &&
    isWorkspaceInQuietHours(workspace, new Date(nowMs)) &&
    workspace.workSchedule?.suppressNotifications !== false
  ) {
    return true;
  }

  return false;
}

/**
 * Enforces `MAX_NOTIFICATION_HISTORY` count and `MAX_NOTIFICATION_BYTES` serialized JSON size
 * caps by trimming the oldest records from the tail.
 *
 * @param records - Chronological (newest-first) notification list.
 * @returns Trimmed array guaranteed to satisfy count and byte-size bounds.
 */
function trimNotificationHistory(records: NotificationRecord[]): NotificationRecord[] {
  const trimmed = records.slice(0, MAX_NOTIFICATION_HISTORY);
  while (
    trimmed.length > 0 &&
    Buffer.byteLength(JSON.stringify(trimmed), 'utf8') > MAX_NOTIFICATION_BYTES
  ) {
    trimmed.pop();
  }
  return trimmed;
}

/**
 * Aggregates per-service unread badges, maintains a persistent 200-item / 256 KB chronological
 * notification history, enforces Workspace/Service Mute and Global/Timed DND suppression, and
 * shows click-to-focus Electron desktop notifications.
 */
export class NotificationManager {
  private readonly historyFilePath: string | null;

  private readonly persistDebounceMs: number;

  private readonly onBadgesUpdated?: (badges: Record<string, BadgeCount>) => void;

  private readonly onNotificationNew?: (record: NotificationRecord) => void;

  private readonly onFocusService?: (workspaceId: string, serviceId: string) => void;

  private readonly onPlaySound?: (soundId: NotificationSoundId) => void;

  private readonly badges: Record<string, BadgeCount> = {};

  private history: NotificationRecord[] = [];

  private persistTimer: NodeJS.Timeout | null = null;

  /**
   * Creates a new NotificationManager and loads persisted history when `userDataDir` is provided.
   *
   * @param options - Optional persistence directory, debounce interval, and event callbacks.
   */
  constructor(options: NotificationManagerOptions = {}) {
    this.historyFilePath = options.userDataDir
      ? path.join(options.userDataDir, NOTIFICATION_HISTORY_FILENAME)
      : null;
    this.persistDebounceMs = options.persistDebounceMs ?? DEFAULT_PERSIST_DEBOUNCE_MS;
    this.onBadgesUpdated = options.onBadgesUpdated;
    this.onNotificationNew = options.onNotificationNew;
    this.onFocusService = options.onFocusService;
    this.onPlaySound = options.onPlaySound;

    if (this.historyFilePath) {
      this.loadFromDisk();
    }
  }

  /**
   * Updates the unread badge counts for a single service and notifies listeners.
   *
   * @param serviceId - Service ID reporting badge counts.
   * @param badge - Direct and indirect unread counts.
   * @returns Snapshot of all service badges.
   */
  public updateBadge(serviceId: string, badge: BadgeCount): Record<string, BadgeCount> {
    const sanitized: BadgeCount = {
      direct: Math.max(0, Math.floor(badge.direct || 0)),
      indirect: Math.max(0, Math.floor(badge.indirect || 0)),
    };

    const previous = this.badges[serviceId];
    if (
      previous &&
      previous.direct === sanitized.direct &&
      previous.indirect === sanitized.indirect
    ) {
      return this.getBadges();
    }

    this.badges[serviceId] = sanitized;
    const snapshot = this.getBadges();
    this.onBadgesUpdated?.(snapshot);
    return snapshot;
  }

  /**
   * Removes badge state for a deleted service.
   *
   * @param serviceId - Deleted service ID.
   */
  public removeServiceBadge(serviceId: string): void {
    if (serviceId in this.badges) {
      delete this.badges[serviceId];
      this.onBadgesUpdated?.(this.getBadges());
    }
  }

  /**
   * Returns a shallow copy of the current badge map.
   *
   * @returns Map of service ID to BadgeCount.
   */
  public getBadges(): Record<string, BadgeCount> {
    const copy: Record<string, BadgeCount> = {};
    Object.keys(this.badges).forEach((id) => {
      copy[id] = { ...this.badges[id] };
    });
    return copy;
  }

  /**
   * Returns the direct unread count for a single service ID.
   *
   * @param serviceId - Target service ID.
   * @returns Direct unread count (0 if none recorded).
   */
  public getDirectUnreadCount(serviceId: string): number {
    return this.badges[serviceId]?.direct ?? 0;
  }

  /**
   * Computes total direct unread count across all configured services, excluding services
   * belonging to workspaces currently in quiet hours with `hideBadges` enabled.
   *
   * @param config - Current AppConfig.
   * @param nowMs - Optional timestamp override for deterministic quiet-hours evaluation.
   * @returns Sum of visible `direct` badge counts.
   */
  public getTotalDirectUnread(config: AppConfig, nowMs: number = Date.now()): number {
    const now = new Date(nowMs);
    const hiddenWorkspaceIds = new Set<string>();
    config.workspaces.forEach((ws) => {
      if (isWorkspaceInQuietHours(ws, now) && ws.workSchedule?.hideBadges !== false) {
        hiddenWorkspaceIds.add(ws.id);
      }
    });

    return config.services.reduce((sum, service) => {
      if (hiddenWorkspaceIds.has(service.workspaceId)) {
        return sum;
      }
      const badge = this.badges[service.id];
      return sum + (badge ? badge.direct : 0);
    }, 0);
  }

  /**
   * Records an incoming notification into the persistent history and displays a native
   * click-to-focus desktop Notification unless suppressed by Mute or DND.
   *
   * @param input - Incoming notification payload.
   * @param config - Current AppConfig.
   * @param nowMs - Optional timestamp override for deterministic tests.
   * @returns Recorded NotificationRecord, or null if the service ID is unknown.
   */
  public recordNotification(
    input: IncomingNotificationInput,
    config: AppConfig,
    nowMs: number = Date.now(),
  ): NotificationRecord | null {
    const service = config.services.find((s) => s.id === input.serviceId);
    if (!service) {
      return null;
    }

    const workspace = config.workspaces.find((w) => w.id === service.workspaceId);
    const title = (input.title.trim() || service.name).slice(0, 200);
    const body = input.body.trim().slice(0, 500);

    const record: NotificationRecord = {
      id: crypto.randomUUID(),
      serviceId: service.id,
      workspaceId: service.workspaceId,
      serviceName: service.name,
      title,
      body,
      timestamp: new Date(nowMs).toISOString(),
      read: false,
    };

    this.history = trimNotificationHistory([record, ...this.history]);
    this.schedulePersist();
    this.onNotificationNew?.({ ...record });

    const suppressed = isNotificationSuppressed(service, workspace, config.settings, nowMs);
    if (!suppressed && Notification.isSupported()) {
      const soundId = service.notificationSound ?? 'default';
      const toast = new Notification({
        title: `${service.name} — ${title}`,
        body,
        // A custom per-app sound replaces the Windows toast chime; "none" mutes it entirely.
        silent: soundId !== 'default',
      });
      if (soundId !== 'default' && soundId !== 'none') {
        this.onPlaySound?.(soundId);
      }
      toast.on('click', () => {
        this.onFocusService?.(service.workspaceId, service.id);
      });
      toast.show();
    }

    return { ...record };
  }

  /**
   * Lists all recorded notifications, newest first.
   *
   * @returns Array of NotificationRecords.
   */
  public list(): NotificationRecord[] {
    return this.history.map((item) => ({ ...item }));
  }

  /**
   * Marks every notification in history as read and immediately flushes to disk.
   *
   * @returns Updated list of NotificationRecords.
   */
  public markAllRead(): NotificationRecord[] {
    this.history = this.history.map((item) => ({ ...item, read: true }));
    this.flushSync();
    return this.list();
  }

  /** Clears all recorded notifications from history and immediately flushes to disk. */
  public clear(): void {
    this.history = [];
    this.flushSync();
  }

  /**
   * Cancels any pending debounced write and atomically persists history via `.tmp` + rename.
   */
  public flushSync(): void {
    if (this.persistTimer) {
      clearTimeout(this.persistTimer);
      this.persistTimer = null;
    }
    if (!this.historyFilePath) {
      return;
    }

    try {
      const dir = path.dirname(this.historyFilePath);
      fs.mkdirSync(dir, { recursive: true });
      const tmpPath = `${this.historyFilePath}.tmp`;
      const payload = JSON.stringify(trimNotificationHistory(this.history), null, 2);
      fs.writeFileSync(tmpPath, payload, 'utf8');
      fs.renameSync(tmpPath, this.historyFilePath);
    } catch {
      // Non-fatal: retain in-memory history even if disk write fails.
    }
  }

  /** Schedules a debounced disk write when persistence is enabled. */
  private schedulePersist(): void {
    if (!this.historyFilePath) {
      return;
    }
    if (this.persistDebounceMs <= 0) {
      this.flushSync();
      return;
    }
    if (this.persistTimer) {
      clearTimeout(this.persistTimer);
    }
    this.persistTimer = setTimeout(() => {
      this.persistTimer = null;
      this.flushSync();
    }, this.persistDebounceMs);
    if (typeof this.persistTimer.unref === 'function') {
      this.persistTimer.unref();
    }
  }

  /** Loads and validates persisted notification records from disk on startup. */
  private loadFromDisk(): void {
    if (!this.historyFilePath || !fs.existsSync(this.historyFilePath)) {
      return;
    }
    try {
      const raw = fs.readFileSync(this.historyFilePath, 'utf8');
      const parsed: unknown = JSON.parse(raw);
      if (!Array.isArray(parsed)) {
        return;
      }
      const valid: NotificationRecord[] = [];
      parsed.forEach((entry) => {
        const result = NotificationRecordSchema.safeParse(entry);
        if (result.success) {
          valid.push(result.data);
        }
      });
      this.history = trimNotificationHistory(valid);
    } catch {
      this.history = [];
    }
  }
}
