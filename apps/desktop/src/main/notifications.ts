import crypto from 'crypto';
import { Notification } from 'electron';
import {
  AppConfig,
  AppSettings,
  BadgeCount,
  NotificationRecord,
  ServiceInstance,
  Workspace,
} from '@onechat/shared';

/** Maximum number of chronological notifications kept in memory. */
export const MAX_NOTIFICATION_HISTORY = 100;

/** Callbacks invoked by NotificationManager when badges, history, or focus change. */
export interface NotificationManagerOptions {
  onBadgesUpdated?: (badges: Record<string, BadgeCount>) => void;
  onNotificationNew?: (record: NotificationRecord) => void;
  onFocusService?: (workspaceId: string, serviceId: string) => void;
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

  return false;
}

/**
 * Aggregates per-service unread badges, maintains a 100-item chronological notification
 * history, enforces Workspace/Service Mute and Global/Timed DND suppression, and shows
 * click-to-focus Electron desktop notifications.
 */
export class NotificationManager {
  private readonly onBadgesUpdated?: (badges: Record<string, BadgeCount>) => void;

  private readonly onNotificationNew?: (record: NotificationRecord) => void;

  private readonly onFocusService?: (workspaceId: string, serviceId: string) => void;

  private readonly badges: Record<string, BadgeCount> = {};

  private history: NotificationRecord[] = [];

  /**
   * Creates a new NotificationManager.
   *
   * @param options - Optional event emitter and click-to-focus callbacks.
   */
  constructor(options: NotificationManagerOptions = {}) {
    this.onBadgesUpdated = options.onBadgesUpdated;
    this.onNotificationNew = options.onNotificationNew;
    this.onFocusService = options.onFocusService;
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
   * Computes total direct unread count across all configured services.
   *
   * @param config - Current AppConfig.
   * @returns Sum of `direct` badge counts.
   */
  public getTotalDirectUnread(config: AppConfig): number {
    return config.services.reduce((sum, service) => {
      const badge = this.badges[service.id];
      return sum + (badge ? badge.direct : 0);
    }, 0);
  }

  /**
   * Records an incoming notification into the 100-item history and displays a native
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
    const title = input.title.trim() || service.name;
    const body = input.body.trim();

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

    this.history = [record, ...this.history].slice(0, MAX_NOTIFICATION_HISTORY);
    this.onNotificationNew?.({ ...record });

    const suppressed = isNotificationSuppressed(service, workspace, config.settings, nowMs);
    if (!suppressed && Notification.isSupported()) {
      const toast = new Notification({
        title: `${service.name} — ${title}`,
        body,
      });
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
   * Marks every notification in history as read.
   *
   * @returns Updated list of NotificationRecords.
   */
  public markAllRead(): NotificationRecord[] {
    this.history = this.history.map((item) => ({ ...item, read: true }));
    return this.list();
  }

  /** Clears all recorded notifications from history. */
  public clear(): void {
    this.history = [];
  }
}
