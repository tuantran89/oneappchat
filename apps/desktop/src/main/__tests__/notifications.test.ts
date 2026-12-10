import { EventEmitter } from 'events';
import { createDefaultConfig } from '@onechat/shared';
import {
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
});
