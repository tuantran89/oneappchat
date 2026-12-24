import type { AppConfig, ServiceInstance, ServiceMetricsMap } from '@onechat/shared';

/** Minimal interface required by HibernationManager from ViewManager. */
export interface HibernationViewAdapter {
  isLoaded: (serviceId: string) => boolean;
  getLastActiveAt: (serviceId: string) => number | null;
  getActiveServiceIds: () => string[];
  getSleepingIds: () => string[];
  getActiveAudioIds: () => string[];
  hibernate: (serviceId: string) => boolean;
  wake?: (serviceId: string) => boolean;
}

/** Optional signals used by the RAM budget and tray sleep policies. */
export interface HibernationSignals {
  /** Samples current per-app memory. */
  getMetrics?: () => ServiceMetricsMap;
  /** Timestamp since when the window has been hidden in the tray, or null while visible. */
  getHiddenSince?: () => number | null;
}

/** The RAM budget leaves apps used this recently awake, so quick switching stays fast. */
export const MEMORY_LIMIT_GRACE_MS = 2 * 60_000;

/** Default interval (60 seconds) between idle-hibernation sweeps. */
export const DEFAULT_HIBERNATION_INTERVAL_MS = 60_000;

/**
 * Periodically sweeps loaded background services and hibernates any inactive view
 * whose idle duration exceeds its configured `hibernationMinutes`, while enforcing
 * global Smart Hibernation toggles, recipe/service exemptions, unread direct message
 * protection, visible pane protection, and active audio/call protection.
 *
 * Two opt-in policies follow the same protections: a RAM budget that sleeps the least recently
 * used apps, and tray sleep, which also covers visible panes and wakes them on return.
 */
export class HibernationManager {
  private readonly getConfig: () => AppConfig;

  private readonly viewManager: HibernationViewAdapter;

  private readonly intervalMs: number;

  private readonly getDirectUnreadCount?: (serviceId: string) => number;

  private readonly signals: HibernationSignals;

  private readonly traySleptIds = new Set<string>();

  private timer: NodeJS.Timeout | null = null;

  /**
   * Creates a new HibernationManager.
   *
   * @param getConfig - Callback returning the latest AppConfig.
   * @param viewManager - Adapter exposing view activity and hibernation controls.
   * @param intervalMs - Sweep interval in milliseconds (defaults to 60s).
   * @param getDirectUnreadCount - Optional callback returning direct unread count for a service.
   * @param signals - Optional memory and window signals for the RAM budget and tray sleep.
   */
  constructor(
    getConfig: () => AppConfig,
    viewManager: HibernationViewAdapter,
    intervalMs: number = DEFAULT_HIBERNATION_INTERVAL_MS,
    getDirectUnreadCount?: (serviceId: string) => number,
    signals: HibernationSignals = {},
  ) {
    this.getConfig = getConfig;
    this.viewManager = viewManager;
    this.intervalMs = intervalMs;
    this.getDirectUnreadCount = getDirectUnreadCount;
    this.signals = signals;
  }

  /** Starts the periodic idle-hibernation sweep timer. */
  public start(): void {
    if (this.timer) {
      return;
    }
    this.timer = setInterval(() => {
      this.checkNow();
    }, this.intervalMs);

    if (typeof this.timer.unref === 'function') {
      this.timer.unref();
    }
  }

  /** Stops the periodic idle-hibernation sweep timer. */
  public stop(): void {
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
  }

  /**
   * Evaluates all configured services and hibernates eligible idle background views.
   *
   * @param nowMs - Current timestamp in milliseconds (injectable for deterministic tests).
   * @returns Array of service IDs hibernated during this sweep.
   */
  public checkNow(nowMs: number = Date.now()): string[] {
    const config = this.getConfig();
    const smart = config.settings.smartHibernation;
    if (smart && smart.enabled === false) {
      return [];
    }

    const exemptRecipes = new Set(smart?.exemptRecipeIds ?? []);
    const exemptServices = new Set(smart?.exemptServiceIds ?? []);
    const protectUnreadDirect = Boolean(smart?.protectUnreadDirect);

    const hiddenSince = this.signals.getHiddenSince?.() ?? null;
    const trayMinutes = smart?.sleepInTrayMinutes ?? 0;
    const traySleepDue =
      trayMinutes > 0 && hiddenSince !== null && nowMs - hiddenSince >= trayMinutes * 60_000;

    const activeIds = new Set(this.viewManager.getActiveServiceIds());
    const sleepingIds = new Set(this.viewManager.getSleepingIds());
    const audioIds = new Set(this.viewManager.getActiveAudioIds());
    const hibernated: string[] = [];

    const maySleep = (service: ServiceInstance): boolean =>
      service.hibernationMinutes > 0 &&
      !exemptServices.has(service.id) &&
      !exemptRecipes.has(service.recipeId) &&
      !sleepingIds.has(service.id) &&
      !audioIds.has(service.id) &&
      !(protectUnreadDirect && (this.getDirectUnreadCount?.(service.id) ?? 0) > 0) &&
      this.viewManager.isLoaded(service.id);

    config.services.forEach((service) => {
      if (!maySleep(service)) {
        return;
      }
      if (traySleepDue) {
        if (this.viewManager.hibernate(service.id)) {
          hibernated.push(service.id);
          if (activeIds.has(service.id)) {
            this.traySleptIds.add(service.id);
          }
        }
        return;
      }
      if (activeIds.has(service.id)) {
        return;
      }

      const lastActiveAt = this.viewManager.getLastActiveAt(service.id);
      if (lastActiveAt === null) {
        return;
      }

      const thresholdMs = service.hibernationMinutes * 60_000;
      if (nowMs - lastActiveAt >= thresholdMs) {
        if (this.viewManager.hibernate(service.id)) {
          hibernated.push(service.id);
        }
      }
    });

    const limitMb = smart?.memoryLimitMb ?? 0;
    if (limitMb > 0 && this.signals.getMetrics) {
      const candidates = config.services.filter(
        (service) =>
          maySleep(service) && !activeIds.has(service.id) && !hibernated.includes(service.id),
      );
      hibernated.push(...this.enforceMemoryLimit(candidates, limitMb, nowMs));
    }

    return hibernated;
  }

  /** Wakes the panes that tray sleep put to sleep, once the window is shown again. */
  public handleWindowShown(): void {
    // Reverse order leaves keyboard focus on the main pane, which is woken last.
    [...this.viewManager.getActiveServiceIds()].reverse().forEach((serviceId) => {
      if (this.traySleptIds.has(serviceId)) {
        this.viewManager.wake?.(serviceId);
      }
    });
    this.traySleptIds.clear();
  }

  /** Sleeps the least recently used candidates until all chat apps fit in the RAM budget. */
  private enforceMemoryLimit(
    candidates: ServiceInstance[],
    limitMb: number,
    nowMs: number,
  ): string[] {
    const metrics = this.signals.getMetrics?.() ?? {};
    // Apps can share one process, whose memory is only freed when its last app sleeps.
    const processes = new Map<number, { memoryMb: number; serviceIds: Set<string> }>();
    Object.values(metrics).forEach(({ serviceId, pid, memoryMb }) => {
      if (pid === null) {
        return;
      }
      const entry = processes.get(pid) ?? { memoryMb, serviceIds: new Set<string>() };
      entry.serviceIds.add(serviceId);
      processes.set(pid, entry);
    });
    let totalMb = Array.from(processes.values()).reduce((sum, entry) => sum + entry.memoryMb, 0);

    const lastActiveOf = (id: string): number => this.viewManager.getLastActiveAt(id) ?? nowMs;
    const slept: string[] = [];
    candidates
      .filter((service) => nowMs - lastActiveOf(service.id) >= MEMORY_LIMIT_GRACE_MS)
      .sort((a, b) => lastActiveOf(a.id) - lastActiveOf(b.id))
      .forEach((service) => {
        if (totalMb <= limitMb || !this.viewManager.hibernate(service.id)) {
          return;
        }
        slept.push(service.id);
        const pid = metrics[service.id]?.pid ?? null;
        const entry = pid === null ? undefined : processes.get(pid);
        entry?.serviceIds.delete(service.id);
        if (entry && entry.serviceIds.size === 0) {
          totalMb -= entry.memoryMb;
        }
      });
    return slept;
  }
}
