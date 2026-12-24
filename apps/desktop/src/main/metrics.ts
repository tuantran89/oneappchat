import { ProcessMetric, app } from 'electron';
import type { AppConfig, ServiceMetricsMap, ServiceProcessMetric } from '@onechat/shared';

/** Default interval (10 seconds) between OS process metric samples. */
export const DEFAULT_METRICS_INTERVAL_MS = 10_000;

/** Configuration options for ProcessMetricsMonitor. */
export interface ProcessMetricsMonitorOptions {
  getConfig: () => AppConfig;
  getLoadedProcessIds: () => Record<string, number>;
  getAppMetrics?: () => ProcessMetric[];
  isWindowHidden?: () => boolean;
  onMetricsUpdated?: (metrics: ServiceMetricsMap) => void;
  intervalMs?: number;
}

/**
 * RAM a process really costs. The working set also counts pages shared with the other app
 * processes, so prefer the private size (Windows only) when it is smaller.
 *
 * @param metric - Electron process metric (sizes in KB).
 * @returns Memory in MB, or 0 when unavailable.
 */
export function resolveProcessMemoryMb(metric: ProcessMetric): number {
  const sizes = [metric.memory?.workingSetSize, metric.memory?.privateBytes].filter(
    (kb): kb is number => typeof kb === 'number' && Number.isFinite(kb) && kb > 0,
  );
  return sizes.length > 0 ? Math.round(Math.min(...sizes) / 1024) : 0;
}

/**
 * Periodically samples Electron `app.getAppMetrics()` to compute per-service RAM (MB)
 * and CPU (%) utilization, caching `lastKnownMemoryMb` across hibernation so sleeping
 * services retain how much memory was reclaimed.
 */
export class ProcessMetricsMonitor {
  private readonly getConfig: () => AppConfig;

  private readonly getLoadedProcessIds: () => Record<string, number>;

  private readonly getAppMetrics: () => ProcessMetric[];

  private readonly isWindowHidden?: () => boolean;

  private readonly onMetricsUpdated?: (metrics: ServiceMetricsMap) => void;

  private readonly intervalMs: number;

  private readonly lastKnownMemoryMb = new Map<string, number>();

  private latestMetrics: ServiceMetricsMap = {};

  private hasSampled = false;

  private timer: NodeJS.Timeout | null = null;

  /**
   * Creates a new ProcessMetricsMonitor.
   *
   * @param options - Callbacks providing config, live service PIDs, and event dispatch.
   */
  constructor(options: ProcessMetricsMonitorOptions) {
    this.getConfig = options.getConfig;
    this.getLoadedProcessIds = options.getLoadedProcessIds;
    this.getAppMetrics = options.getAppMetrics ?? (() => app.getAppMetrics());
    this.isWindowHidden = options.isWindowHidden;
    this.onMetricsUpdated = options.onMetricsUpdated;
    this.intervalMs = options.intervalMs ?? DEFAULT_METRICS_INTERVAL_MS;
  }

  /** Starts periodic process metrics sampling (paused automatically when window is hidden). */
  public start(): void {
    if (this.timer) {
      return;
    }
    if (!this.isWindowHidden?.()) {
      this.sampleNow();
    }
    this.timer = setInterval(() => {
      if (this.isWindowHidden?.()) {
        return;
      }
      this.sampleNow();
    }, this.intervalMs);

    if (typeof this.timer.unref === 'function') {
      this.timer.unref();
    }
  }

  /** Stops the periodic metrics sampling timer. */
  public stop(): void {
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
  }

  /**
   * Samples current OS process metrics immediately, updates cached `lastKnownMemoryMb`,
   * and emits `onMetricsUpdated`.
   *
   * @returns Snapshot of per-service process metrics.
   */
  public sampleNow(): ServiceMetricsMap {
    const config = this.getConfig();
    const loadedPids = this.getLoadedProcessIds();

    let rawMetrics: ProcessMetric[] = [];
    try {
      rawMetrics = this.getAppMetrics();
    } catch {
      rawMetrics = [];
    }

    const metricsByPid = new Map<number, ProcessMetric>();
    rawMetrics.forEach((entry) => {
      if (typeof entry.pid === 'number' && Number.isFinite(entry.pid)) {
        metricsByPid.set(entry.pid, entry);
      }
    });

    const pidShareCount = new Map<number, number>();
    Object.values(loadedPids).forEach((pid) => {
      pidShareCount.set(pid, (pidShareCount.get(pid) ?? 0) + 1);
    });

    const allServiceIds = new Set<string>([
      ...config.services.map((service) => service.id),
      ...Object.keys(loadedPids),
    ]);

    Array.from(this.lastKnownMemoryMb.keys()).forEach((serviceId) => {
      if (!allServiceIds.has(serviceId)) {
        this.lastKnownMemoryMb.delete(serviceId);
      }
    });

    const nextMap: ServiceMetricsMap = {};
    allServiceIds.forEach((serviceId) => {
      const pid = Object.prototype.hasOwnProperty.call(loadedPids, serviceId)
        ? loadedPids[serviceId]
        : null;
      const metric = pid !== null ? metricsByPid.get(pid) : undefined;

      if (pid !== null && metric) {
        const memoryMb = resolveProcessMemoryMb(metric);
        const rawCpu = metric.cpu?.percentCPUUsage ?? 0;
        const cpuPercent = Number.isFinite(rawCpu) && rawCpu > 0 ? Math.round(rawCpu * 10) / 10 : 0;

        if (memoryMb > 0) {
          this.lastKnownMemoryMb.set(serviceId, memoryMb);
        }
        const cachedMemory = this.lastKnownMemoryMb.get(serviceId) ?? memoryMb;
        nextMap[serviceId] = {
          serviceId,
          pid,
          memoryMb,
          lastKnownMemoryMb: cachedMemory,
          cpuPercent,
          sharedProcessCount: pidShareCount.get(pid) ?? 1,
        };
      } else {
        const cachedMemory = this.lastKnownMemoryMb.get(serviceId) ?? 0;
        nextMap[serviceId] = {
          serviceId,
          pid,
          memoryMb: 0,
          lastKnownMemoryMb: cachedMemory,
          cpuPercent: 0,
          sharedProcessCount: pid !== null ? (pidShareCount.get(pid) ?? 1) : 0,
        };
      }
    });

    this.latestMetrics = nextMap;
    this.hasSampled = true;
    const snapshot = ProcessMetricsMonitor.cloneMetrics(nextMap);
    this.onMetricsUpdated?.(snapshot);
    return snapshot;
  }

  /**
   * Returns a cloned snapshot of the latest sampled metrics (sampling once if never sampled).
   *
   * @returns Map of service ID to `ServiceProcessMetric`.
   */
  public getSnapshot(): ServiceMetricsMap {
    if (!this.hasSampled) {
      return this.sampleNow();
    }
    return ProcessMetricsMonitor.cloneMetrics(this.latestMetrics);
  }

  /** Creates a detached shallow copy of every metric entry. */
  private static cloneMetrics(source: ServiceMetricsMap): ServiceMetricsMap {
    const copy: ServiceMetricsMap = {};
    Object.keys(source).forEach((serviceId) => {
      const item: ServiceProcessMetric = source[serviceId];
      copy[serviceId] = { ...item };
    });
    return copy;
  }
}
