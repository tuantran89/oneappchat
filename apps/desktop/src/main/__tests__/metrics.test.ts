import type { ProcessMetric } from 'electron';
import { createDefaultConfig } from '@onechat/shared';
import {
  DEFAULT_METRICS_INTERVAL_MS,
  ProcessMetricsMonitor,
  resolveProcessMemoryMb,
} from '../metrics';

const mockGetAppMetrics = jest.fn<ProcessMetric[], []>(() => []);

jest.mock('electron', () => ({
  app: {
    getAppMetrics: () => mockGetAppMetrics(),
  },
}));

function makeMetric(pid: number, workingSetKb: number, cpuPercent: number): ProcessMetric {
  return {
    pid,
    type: 'Tab',
    creationTime: 0,
    cpu: {
      percentCPUUsage: cpuPercent,
      idleWakeupsPerSecond: 0,
    },
    memory: {
      workingSetSize: workingSetKb,
      peakWorkingSetSize: workingSetKb,
    },
    sandboxed: true,
    integrityLevel: 'low',
  } as ProcessMetric;
}

describe('ProcessMetricsMonitor', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockGetAppMetrics.mockReturnValue([]);
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  it('samples per-service RAM and CPU, tracks shared PIDs, and retains lastKnownMemoryMb after hibernation', () => {
    const config = createDefaultConfig();
    let loadedPids: Record<string, number> = {
      'svc-zalo-work': 1001,
      'svc-telegram-work': 1002,
      'svc-teams-work': 1002,
    };
    const updates: unknown[] = [];

    mockGetAppMetrics.mockReturnValue([
      makeMetric(1001, 204_800, 4.26), // 200 MB
      makeMetric(1002, 307_200, 1.54), // 300 MB shared by 2 views
    ]);

    const monitor = new ProcessMetricsMonitor({
      getConfig: () => config,
      getLoadedProcessIds: () => loadedPids,
      onMetricsUpdated: (snapshot) => updates.push(snapshot),
    });

    const first = monitor.getSnapshot();
    expect(updates).toHaveLength(1);
    expect(first['svc-zalo-work']).toEqual({
      serviceId: 'svc-zalo-work',
      pid: 1001,
      memoryMb: 200,
      lastKnownMemoryMb: 200,
      cpuPercent: 4.3,
      sharedProcessCount: 1,
    });
    expect(first['svc-telegram-work']).toEqual({
      serviceId: 'svc-telegram-work',
      pid: 1002,
      memoryMb: 300,
      lastKnownMemoryMb: 300,
      cpuPercent: 1.5,
      sharedProcessCount: 2,
    });
    expect(first['svc-messenger-personal']).toEqual({
      serviceId: 'svc-messenger-personal',
      pid: null,
      memoryMb: 0,
      lastKnownMemoryMb: 0,
      cpuPercent: 0,
      sharedProcessCount: 0,
    });

    // Hibernate Zalo -> memoryMb becomes 0, lastKnownMemoryMb stays 200 MB
    loadedPids = {
      'svc-telegram-work': 1002,
      'svc-teams-work': 1002,
    };
    const afterHibernate = monitor.sampleNow();
    expect(afterHibernate['svc-zalo-work']).toEqual({
      serviceId: 'svc-zalo-work',
      pid: null,
      memoryMb: 0,
      lastKnownMemoryMb: 200,
      cpuPercent: 0,
      sharedProcessCount: 0,
    });

    // Subsequent getSnapshot returns cloned cached metrics without re-sampling
    const cached = monitor.getSnapshot();
    cached['svc-zalo-work'].lastKnownMemoryMb = 9999;
    expect(monitor.getSnapshot()['svc-zalo-work'].lastKnownMemoryMb).toBe(200);
  });

  it('pauses periodic sampling while the main window is hidden and handles getAppMetrics failures', () => {
    jest.useFakeTimers();
    const config = createDefaultConfig();
    let hidden = true;
    const onMetricsUpdated = jest.fn();

    const monitor = new ProcessMetricsMonitor({
      getConfig: () => config,
      getLoadedProcessIds: () => ({ 'svc-zalo-work': 2001 }),
      getAppMetrics: () => {
        throw new Error('OS metrics unavailable');
      },
      isWindowHidden: () => hidden,
      onMetricsUpdated,
      intervalMs: DEFAULT_METRICS_INTERVAL_MS,
    });

    monitor.start();
    monitor.start(); // idempotent
    expect(onMetricsUpdated).not.toHaveBeenCalled();

    jest.advanceTimersByTime(DEFAULT_METRICS_INTERVAL_MS * 2);
    expect(onMetricsUpdated).not.toHaveBeenCalled();

    hidden = false;
    jest.advanceTimersByTime(DEFAULT_METRICS_INTERVAL_MS);
    expect(onMetricsUpdated).toHaveBeenCalledTimes(1);
    expect(monitor.getSnapshot()['svc-zalo-work'].memoryMb).toBe(0);

    monitor.stop();
    jest.advanceTimersByTime(DEFAULT_METRICS_INTERVAL_MS * 2);
    expect(onMetricsUpdated).toHaveBeenCalledTimes(1);
  });

  it('reports the private size when it is smaller than the working set', () => {
    const metric = makeMetric(1, 344_064, 0); // 336 MB working set
    metric.memory.privateBytes = 273_408; // 267 MB
    expect(resolveProcessMemoryMb(metric)).toBe(267);
    metric.memory.privateBytes = 409_600;
    expect(resolveProcessMemoryMb(metric)).toBe(336);
    expect(resolveProcessMemoryMb(makeMetric(1, 0, 0))).toBe(0);
  });
});
