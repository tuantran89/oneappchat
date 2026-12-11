import { EventEmitter } from 'events';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { createDefaultConfig } from '@onechat/shared';
import {
  MAX_NOTIFICATION_BYTES,
  MAX_NOTIFICATION_HISTORY,
  NotificationManager,
  isNotificationSuppressed,
} from '../notifications';

interface MockNotifInstance extends EventEmitter {
  options: { title: string; body: string };
  show: jest.Mock;
}

const createdToasts: MockNotifInstance[] = [];
const mockNotificationIsSupported = jest.fn(() => true);

function createMockNotification(options: { title: string; body: string }): MockNotifInstance {
  const instance = Object.assign(new EventEmitter(), {
    options,
    show: jest.fn(),
  });
  createdToasts.push(instance);
  return instance;
}

jest.mock('electron', () => {
  const NotificationMock = jest
    .fn()
    .mockImplementation((opts: { title: string; body: string }) => createMockNotification(opts));
  (NotificationMock as unknown as { isSupported: () => boolean }).isSupported = () =>
    mockNotificationIsSupported();
  return {
    Notification: NotificationMock,
  };
});

describe('NotificationManager', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    createdToasts.length = 0;
    mockNotificationIsSupported.mockReturnValue(true);
  });

  it('evaluates Global DND, timed dndUntil, Workspace Mute, and Service Mute suppression', () => {
    const config = createDefaultConfig();
    const [workWs] = config.workspaces;
    const [zalo] = config.services;
    const now = Date.parse('2026-06-01T10:00:00.000Z');

    expect(isNotificationSuppressed(zalo, workWs, config.settings, now)).toBe(false);

    expect(
      isNotificationSuppressed(zalo, workWs, { ...config.settings, globalDnd: true }, now),
    ).toBe(true);

    expect(
      isNotificationSuppressed(
        zalo,
        workWs,
        { ...config.settings, dndUntil: '2026-06-01T11:00:00.000Z' },
        now,
      ),
    ).toBe(true);

    expect(
      isNotificationSuppressed(
        zalo,
        workWs,
        { ...config.settings, dndUntil: '2026-06-01T09:00:00.000Z' },
        now,
      ),
    ).toBe(false);

    expect(isNotificationSuppressed(zalo, { ...workWs, isMuted: true }, config.settings, now)).toBe(
      true,
    );

    expect(isNotificationSuppressed({ ...zalo, isMuted: true }, workWs, config.settings, now)).toBe(
      true,
    );
  });

  it('aggregates badges, deduplicates unchanged updates, and computes total direct unread', () => {
    const config = createDefaultConfig();
    const onBadgesUpdated = jest.fn();
    const manager = new NotificationManager({ onBadgesUpdated });

    manager.updateBadge('svc-zalo-work', { direct: 4, indirect: 1 });
    manager.updateBadge('svc-zalo-work', { direct: 4, indirect: 1 });
    expect(onBadgesUpdated).toHaveBeenCalledTimes(1);

    manager.updateBadge('svc-telegram-work', { direct: 2, indirect: 0 });
    expect(manager.getDirectUnreadCount('svc-zalo-work')).toBe(4);
    expect(manager.getDirectUnreadCount('unknown-svc')).toBe(0);
    expect(manager.getTotalDirectUnread(config)).toBe(6);

    manager.removeServiceBadge('svc-telegram-work');
    manager.removeServiceBadge('unknown-service');
    expect(manager.getTotalDirectUnread(config)).toBe(4);
  });

  it('records 100-item history, fires click-to-focus toast, and suppresses toasts when muted', () => {
    const config = createDefaultConfig();
    const onNotificationNew = jest.fn();
    const onFocusService = jest.fn();
    const manager = new NotificationManager({ onNotificationNew, onFocusService });

    const rec = manager.recordNotification(
      { serviceId: 'svc-zalo-work', title: 'Minh', body: 'Sent a photo' },
      config,
    );
    expect(rec).not.toBeNull();
    expect(onNotificationNew).toHaveBeenCalledTimes(1);
    expect(createdToasts).toHaveLength(1);
    expect(createdToasts[0].show).toHaveBeenCalledTimes(1);

    createdToasts[0].emit('click');
    expect(onFocusService).toHaveBeenCalledWith('ws-work', 'svc-zalo-work');

    // Empty title falls back to service name
    const fallbackRec = manager.recordNotification(
      { serviceId: 'svc-zalo-work', title: '   ', body: 'Hello' },
      config,
    );
    expect(fallbackRec?.title).toBe('Zalo');

    // Unknown service returns null
    expect(
      manager.recordNotification({ serviceId: 'non-existent', title: 'X', body: 'Y' }, config),
    ).toBeNull();

    // Global DND suppresses OS toast while still storing history
    config.settings.globalDnd = true;
    for (let i = 0; i < MAX_NOTIFICATION_HISTORY + 15; i += 1) {
      manager.recordNotification(
        { serviceId: 'svc-zalo-work', title: `Msg ${i}`, body: 'Body' },
        config,
      );
    }
    expect(createdToasts).toHaveLength(2);
    expect(manager.list()).toHaveLength(MAX_NOTIFICATION_HISTORY);

    const marked = manager.markAllRead();
    expect(marked.every((item) => item.read)).toBe(true);

    manager.clear();
    expect(manager.list()).toHaveLength(0);
  });

  it('persists notification history atomically, reloads across restarts, and enforces 256 KB cap', () => {
    jest.useFakeTimers();
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'onechat-notif-persist-'));
    try {
      const config = createDefaultConfig();
      config.settings.globalDnd = true;
      const manager = new NotificationManager({ userDataDir: tmpDir, persistDebounceMs: 300 });

      manager.recordNotification(
        { serviceId: 'svc-zalo-work', title: 'First', body: 'Hello' },
        config,
      );

      const historyPath = path.join(tmpDir, 'notifications-history.json');
      expect(fs.existsSync(historyPath)).toBe(false);

      jest.advanceTimersByTime(300);
      expect(fs.existsSync(historyPath)).toBe(true);

      // Reload from disk in a fresh manager
      const reloaded = new NotificationManager({ userDataDir: tmpDir });
      expect(reloaded.list()).toHaveLength(1);
      expect(reloaded.list()[0].title).toBe('First');
      expect(reloaded.list()[0].read).toBe(false);

      // markAllRead flushes synchronously
      reloaded.markAllRead();
      const reloadedAfterRead = new NotificationManager({ userDataDir: tmpDir });
      expect(reloadedAfterRead.list()[0].read).toBe(true);

      // clear flushes synchronously
      reloadedAfterRead.clear();
      expect(new NotificationManager({ userDataDir: tmpDir }).list()).toHaveLength(0);

      // Enforce 256 KB byte limit even under 200 items (large body entries)
      const largeBody = 'X'.repeat(500);
      for (let i = 0; i < 450; i += 1) {
        reloadedAfterRead.recordNotification(
          { serviceId: 'svc-zalo-work', title: `Title-${i}-${'T'.repeat(150)}`, body: largeBody },
          config,
        );
      }
      reloadedAfterRead.flushSync();
      const rawBytes = Buffer.byteLength(fs.readFileSync(historyPath, 'utf8'), 'utf8');
      expect(reloadedAfterRead.list().length).toBeLessThanOrEqual(MAX_NOTIFICATION_HISTORY);
      expect(
        Buffer.byteLength(JSON.stringify(reloadedAfterRead.list()), 'utf8'),
      ).toBeLessThanOrEqual(MAX_NOTIFICATION_BYTES);
      expect(rawBytes).toBeGreaterThan(0);

      // Recovers cleanly from corrupted JSON on disk
      fs.writeFileSync(historyPath, '{not valid json', 'utf8');
      expect(new NotificationManager({ userDataDir: tmpDir }).list()).toEqual([]);
    } finally {
      jest.useRealTimers();
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it('suppresses notifications and hides badges during workspace quiet hours according to schedule flags', () => {
    const config = createDefaultConfig();
    const [workWs] = config.workspaces;
    const [zalo] = config.services;

    workWs.workSchedule = {
      enabled: true,
      days: [1, 2, 3, 4, 5],
      startTime: '09:00',
      endTime: '17:00',
      suppressNotifications: true,
      hideBadges: true,
    };

    const mondayNoon = new Date(2026, 5, 1, 12, 0).getTime();
    const mondayEvening = new Date(2026, 5, 1, 20, 0).getTime();

    // Active work hours -> not suppressed
    expect(isNotificationSuppressed(zalo, workWs, config.settings, mondayNoon)).toBe(false);
    // Quiet hours -> suppressed
    expect(isNotificationSuppressed(zalo, workWs, config.settings, mondayEvening)).toBe(true);
    // Quiet hours with suppressNotifications: false -> not suppressed
    expect(
      isNotificationSuppressed(
        zalo,
        {
          ...workWs,
          workSchedule: { ...workWs.workSchedule, suppressNotifications: false },
        },
        config.settings,
        mondayEvening,
      ),
    ).toBe(false);

    const manager = new NotificationManager();
    manager.updateBadge('svc-zalo-work', { direct: 5, indirect: 0 });
    manager.updateBadge('svc-messenger-personal', { direct: 3, indirect: 0 });

    // During work hours, both Work (5) and Personal (3) count -> 8
    expect(manager.getTotalDirectUnread(config, mondayNoon)).toBe(8);
    // During Work quiet hours with hideBadges: true, only Personal (3) counts
    expect(manager.getTotalDirectUnread(config, mondayEvening)).toBe(3);

    // When hideBadges is false, Work badges remain visible during quiet hours
    workWs.workSchedule.hideBadges = false;
    expect(manager.getTotalDirectUnread(config, mondayEvening)).toBe(8);

    // Force-active override restores both notifications and badges
    workWs.workSchedule.hideBadges = true;
    workWs.focusOverride = 'force-active';
    expect(isNotificationSuppressed(zalo, workWs, config.settings, mondayEvening)).toBe(false);
    expect(manager.getTotalDirectUnread(config, mondayEvening)).toBe(8);
  });
});
