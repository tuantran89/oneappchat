import { createDefaultConfig } from '@onechat/shared';
import { HibernationManager, HibernationViewAdapter } from '../hibernation';

describe('HibernationManager', () => {
  afterEach(() => {
    jest.useRealTimers();
  });

  it('hibernates idle loaded background services while protecting active, audio, and disabled views', () => {
    const config = createDefaultConfig();
    // Ensure telegram (30 min), messenger (30 min), and zalo (0 min = never)
    config.services[0].hibernationMinutes = 0;
    const now = 10_000_000;
    const loaded = new Set(['svc-zalo-work', 'svc-telegram-work', 'svc-messenger-personal']);
    const active = ['svc-zalo-work'];
    const sleeping = new Set<string>();
    const audio = new Set<string>(['svc-messenger-personal']);
    const lastActive = new Map<string, number>([
      ['svc-zalo-work', now - 60 * 60_000],
      ['svc-telegram-work', now - 35 * 60_000], // > 30 min -> should hibernate!
      ['svc-messenger-personal', now - 45 * 60_000], // playing audio -> protected!
    ]);

    const hibernateMock = jest.fn((id: string) => {
      sleeping.add(id);
      loaded.delete(id);
      return true;
    });

    const adapter: HibernationViewAdapter = {
      isLoaded: (id) => loaded.has(id),
      getLastActiveAt: (id) => lastActive.get(id) ?? null,
      getActiveServiceIds: () => active,
      getSleepingIds: () => Array.from(sleeping),
      getActiveAudioIds: () => Array.from(audio),
      hibernate: hibernateMock,
    };

    const manager = new HibernationManager(() => config, adapter, 1000);
    const firstPass = manager.checkNow(now);

    expect(firstPass).toEqual(['svc-telegram-work']);
    expect(hibernateMock).toHaveBeenCalledTimes(1);
    expect(hibernateMock).toHaveBeenCalledWith('svc-telegram-work');

    // Stopping audio allows messenger to hibernate on next sweep
    audio.clear();
    const secondPass = manager.checkNow(now);
    expect(secondPass).toEqual(['svc-messenger-personal']);
  });

  it('starts and stops periodic timer cleanly', () => {
    jest.useFakeTimers();
    const config = createDefaultConfig();
    const adapter: HibernationViewAdapter = {
      isLoaded: () => false,
      getLastActiveAt: () => null,
      getActiveServiceIds: () => [],
      getSleepingIds: () => [],
      getActiveAudioIds: () => [],
      hibernate: jest.fn(() => true),
    };

    const manager = new HibernationManager(() => config, adapter, 5000);
    const spy = jest.spyOn(manager, 'checkNow');

    manager.start();
    manager.start(); // idempotent
    jest.advanceTimersByTime(11_000);
    expect(spy).toHaveBeenCalledTimes(2);

    manager.stop();
    jest.advanceTimersByTime(10_000);
    expect(spy).toHaveBeenCalledTimes(2);
  });

  it('enforces smartHibernation enabled toggle, recipe/service exemptions, and protectUnreadDirect', () => {
    const config = createDefaultConfig();
    const now = 20_000_000;
    const loaded = new Set([
      'svc-zalo-work',
      'svc-telegram-work',
      'svc-teams-work',
      'svc-messenger-personal',
    ]);
    const sleeping = new Set<string>();
    const lastActive = new Map<string, number>([
      ['svc-zalo-work', now - 40 * 60_000],
      ['svc-telegram-work', now - 40 * 60_000],
      ['svc-teams-work', now - 40 * 60_000],
      ['svc-messenger-personal', now - 40 * 60_000],
    ]);

    const adapter: HibernationViewAdapter = {
      isLoaded: (id) => loaded.has(id),
      getLastActiveAt: (id) => lastActive.get(id) ?? null,
      getActiveServiceIds: () => [],
      getSleepingIds: () => Array.from(sleeping),
      getActiveAudioIds: () => [],
      hibernate: jest.fn((id: string) => {
        sleeping.add(id);
        loaded.delete(id);
        return true;
      }),
    };

    const unreadCounts: Record<string, number> = {
      'svc-messenger-personal': 3,
    };

    // Global smartHibernation disabled -> nobody hibernates
    config.settings.smartHibernation = {
      enabled: false,
      defaultIdleMinutes: 30,
      exemptRecipeIds: [],
      exemptServiceIds: [],
      protectUnreadDirect: false,
    };
    const manager = new HibernationManager(
      () => config,
      adapter,
      1000,
      (id) => unreadCounts[id] ?? 0,
    );
    expect(manager.checkNow(now)).toEqual([]);

    // Re-enable with recipe exemption (zalo), service exemption (telegram), and unread protection
    config.settings.smartHibernation = {
      enabled: true,
      defaultIdleMinutes: 30,
      exemptRecipeIds: ['zalo'],
      exemptServiceIds: ['svc-telegram-work'],
      protectUnreadDirect: true,
    };
    expect(manager.checkNow(now)).toEqual(['svc-teams-work']);

    // Clearing unread count allows messenger to hibernate
    unreadCounts['svc-messenger-personal'] = 0;
    expect(manager.checkNow(now)).toEqual(['svc-messenger-personal']);
  });

  describe('RAM budget and tray sleep', () => {
    const NOW = 50_000_000;

    const setup = (smart: { memoryLimitMb?: number; sleepInTrayMinutes?: number }) => {
      const config = createDefaultConfig();
      config.services.forEach((service) => {
        Object.assign(service, { hibernationMinutes: 600 });
      });
      config.settings.smartHibernation = {
        enabled: true,
        defaultIdleMinutes: 30,
        exemptRecipeIds: [],
        exemptServiceIds: [],
        protectUnreadDirect: false,
        ...smart,
      };
      const [visible, oldest, older, recent] = config.services.map((service) => service.id);
      const loaded = new Set([visible, oldest, older, recent]);
      const sleeping = new Set<string>();
      const minutesAgo: Record<string, number> = {
        [visible]: 90,
        [oldest]: 60,
        [older]: 30,
        [recent]: 1,
      };
      const pids: Record<string, number> = { [visible]: 1, [oldest]: 2, [older]: 3, [recent]: 4 };
      const state = { hiddenSince: null as number | null };
      const wake = jest.fn((id: string) => sleeping.delete(id) && !!loaded.add(id));
      const manager = new HibernationManager(
        () => config,
        {
          isLoaded: (id) => loaded.has(id),
          getLastActiveAt: (id) => (loaded.has(id) ? NOW - minutesAgo[id] * 60_000 : null),
          getActiveServiceIds: () => [visible],
          getSleepingIds: () => Array.from(sleeping),
          getActiveAudioIds: () => [],
          hibernate: (id) => {
            sleeping.add(id);
            return loaded.delete(id);
          },
          wake,
        },
        1000,
        undefined,
        {
          getMetrics: () =>
            Object.fromEntries(
              Array.from(loaded).map((serviceId) => [
                serviceId,
                {
                  serviceId,
                  pid: pids[serviceId],
                  memoryMb: 300,
                  lastKnownMemoryMb: 300,
                  cpuPercent: 0,
                  sharedProcessCount: 1,
                },
              ]),
            ),
          getHiddenSince: () => state.hiddenSince,
        },
      );
      return { config, manager, state, wake, pids, visible, oldest, older, recent };
    };

    it('sleeps the least recently used apps until the budget fits', () => {
      const one = setup({ memoryLimitMb: 900 });
      expect(one.manager.checkNow(NOW)).toEqual([one.oldest]);
      expect(one.manager.checkNow(NOW)).toEqual([]);

      // Visible and just-used apps stay awake even when the budget cannot be met.
      const strict = setup({ memoryLimitMb: 100 });
      expect(strict.manager.checkNow(NOW)).toEqual([strict.oldest, strict.older]);

      const off = setup({ memoryLimitMb: 0 });
      expect(off.manager.checkNow(NOW)).toEqual([]);
    });

    it('respects never-sleep apps and counts a shared process once', () => {
      const keep = setup({ memoryLimitMb: 900 });
      keep.config.services.find((service) => service.id === keep.oldest)!.hibernationMinutes = 0;
      expect(keep.manager.checkNow(NOW)).toEqual([keep.older]);

      // Three processes (900 MB): sleeping one of two sharing apps frees nothing, so both go.
      const shared = setup({ memoryLimitMb: 700 });
      shared.pids[shared.older] = shared.pids[shared.oldest];
      expect(shared.manager.checkNow(NOW)).toEqual([shared.oldest, shared.older]);
    });

    it('sleeps every app after the tray delay and wakes only the panes on show', () => {
      const tray = setup({ sleepInTrayMinutes: 5 });
      tray.config.services.find((service) => service.id === tray.recent)!.hibernationMinutes = 0;
      expect(tray.manager.checkNow(NOW)).toEqual([]);
      tray.state.hiddenSince = NOW - 4 * 60_000;
      expect(tray.manager.checkNow(NOW)).toEqual([]);
      tray.state.hiddenSince = NOW - 5 * 60_000;
      expect(tray.manager.checkNow(NOW)).toEqual([tray.visible, tray.oldest, tray.older]);

      tray.manager.handleWindowShown();
      tray.manager.handleWindowShown();
      expect(tray.wake.mock.calls).toEqual([[tray.visible]]);
    });
  });
});
