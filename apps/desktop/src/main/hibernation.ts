import { AppConfig } from '@onechat/shared';

/** Minimal interface required by HibernationManager from ViewManager. */
export interface HibernationViewAdapter {
  isLoaded: (serviceId: string) => boolean;
  getLastActiveAt: (serviceId: string) => number | null;
  getActiveServiceIds: () => string[];
  getSleepingIds: () => string[];
  getActiveAudioIds: () => string[];
  hibernate: (serviceId: string) => boolean;
}

/** Default interval (60 seconds) between idle-hibernation sweeps. */
export const DEFAULT_HIBERNATION_INTERVAL_MS = 60_000;

/**
 * Periodically sweeps loaded background services and hibernates any inactive view
 * whose idle duration exceeds its configured `hibernationMinutes`, while protecting
 * visible panes and services currently playing audio/calls.
 */
export class HibernationManager {
  private readonly getConfig: () => AppConfig;

  private readonly viewManager: HibernationViewAdapter;

  private readonly intervalMs: number;

  private timer: NodeJS.Timeout | null = null;

  /**
   * Creates a new HibernationManager.
   *
   * @param getConfig - Callback returning the latest AppConfig.
   * @param viewManager - Adapter exposing view activity and hibernation controls.
   * @param intervalMs - Sweep interval in milliseconds (defaults to 60s).
   */
  constructor(
    getConfig: () => AppConfig,
    viewManager: HibernationViewAdapter,
    intervalMs: number = DEFAULT_HIBERNATION_INTERVAL_MS,
  ) {
    this.getConfig = getConfig;
    this.viewManager = viewManager;
    this.intervalMs = intervalMs;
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
    const activeIds = new Set(this.viewManager.getActiveServiceIds());
    const sleepingIds = new Set(this.viewManager.getSleepingIds());
    const audioIds = new Set(this.viewManager.getActiveAudioIds());
    const hibernated: string[] = [];

    config.services.forEach((service) => {
      if (service.hibernationMinutes <= 0) {
        return;
      }
      if (activeIds.has(service.id) || sleepingIds.has(service.id) || audioIds.has(service.id)) {
        return;
      }
      if (!this.viewManager.isLoaded(service.id)) {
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

    return hibernated;
  }
}
