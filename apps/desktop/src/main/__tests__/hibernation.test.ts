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
});
