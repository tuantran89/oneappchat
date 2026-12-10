import '@testing-library/jest-dom';
import { createDefaultConfig } from '@onechat/shared';
import { createMemoryBridge, resetFallbackBridge } from '../lib/bridge';
import {
  computeDndUntil,
  computeWorkspaceBadges,
  createId,
  formatBytes,
  formatShortTime,
  fuzzyMatch,
  getNextZoomFactor,
  isDndCurrentlyActive,
} from '../lib/utils';
import { getActiveWorkspace, getWorkspaceServices, useAppStore } from '../stores/useAppStore';

describe('renderer utils', () => {
  test('formatBytes formats zero and scaled byte sizes', () => {
    expect(formatBytes(0)).toBe('0 B');
    expect(formatBytes(-5)).toBe('0 B');
    expect(formatBytes(512)).toBe('512 B');
    expect(formatBytes(1536)).toBe('1.5 KB');
    expect(formatBytes(2 * 1024 * 1024)).toBe('2.0 MB');
  });

  test('formatShortTime formats relative timestamps and invalid values', () => {
    expect(formatShortTime('not-a-date')).toBe('');
    expect(formatShortTime(new Date(Date.now() - 15 * 1000).toISOString())).toBe('Just now');
    expect(formatShortTime(new Date(Date.now() - 10 * 60 * 1000).toISOString())).toBe('10m ago');
    expect(formatShortTime(new Date(Date.now() - 3 * 3600 * 1000).toISOString())).toBe('3h ago');
    expect(formatShortTime(new Date(Date.now() - 5 * 86400 * 1000).toISOString())).toBeTruthy();
  });

  test('isDndCurrentlyActive checks boolean toggle and future expiry', () => {
    const base = createDefaultConfig().settings;
    expect(isDndCurrentlyActive({ ...base, globalDnd: false, dndUntil: null })).toBe(false);
    expect(isDndCurrentlyActive({ ...base, globalDnd: true, dndUntil: null })).toBe(true);
    const future = new Date(Date.now() + 60_000).toISOString();
    expect(isDndCurrentlyActive({ ...base, globalDnd: false, dndUntil: future })).toBe(true);
    const past = new Date(Date.now() - 60_000).toISOString();
    expect(isDndCurrentlyActive({ ...base, globalDnd: false, dndUntil: past })).toBe(false);
  });

  test('getNextZoomFactor cycles through zoom presets', () => {
    expect(getNextZoomFactor(0.9)).toBe(1);
    expect(getNextZoomFactor(1)).toBe(1.1);
    expect(getNextZoomFactor(1.1)).toBe(1.25);
    expect(getNextZoomFactor(1.25)).toBe(0.9);
    expect(getNextZoomFactor(1.75)).toBe(1);
  });

  test('computeWorkspaceBadges aggregates direct and indirect counts', () => {
    const cfg = createDefaultConfig();
    const wsId = cfg.workspaces[0].id;
    const wsServices = getWorkspaceServices(cfg, wsId);
    const badges = {
      [wsServices[0].id]: { direct: 3, indirect: 1 },
      [wsServices[1].id]: { direct: 2, indirect: 4 },
    };
    expect(computeWorkspaceBadges(wsId, cfg.services, badges)).toEqual({
      direct: 5,
      indirect: 5,
    });
  });

  test('fuzzyMatch matches substrings and ordered subsequences', () => {
    expect(fuzzyMatch('', 'Zalo')).toBe(true);
    expect(fuzzyMatch('zal', 'Zalo Personal')).toBe(true);
    expect(fuzzyMatch('zp', 'Zalo Personal')).toBe(true);
    expect(fuzzyMatch('xyz', 'Zalo Personal')).toBe(false);
  });

  test('computeDndUntil computes future ISO timestamps for presets', () => {
    const fixed = new Date('2026-01-10T10:00:00.000Z');
    expect(new Date(computeDndUntil('30m', fixed)).getTime() - fixed.getTime()).toBe(30 * 60_000);
    expect(new Date(computeDndUntil('1h', fixed)).getTime() - fixed.getTime()).toBe(60 * 60_000);
    const tomorrow = new Date(computeDndUntil('tomorrow', fixed));
    expect(tomorrow.getDate()).toBe(11);
    expect(tomorrow.getHours()).toBe(9);
  });

  test('createId prefixes unique IDs', () => {
    const first = createId('svc');
    const second = createId('svc');
    expect(first.startsWith('svc_')).toBe(true);
    expect(first).not.toBe(second);
  });
});

describe('useAppStore and memory bridge', () => {
  beforeEach(async () => {
    delete window.onechat;
    const initial = createDefaultConfig();
    resetFallbackBridge(initial);
    useAppStore.setState({
      config: initial,
      initialized: false,
      badges: {},
      sleepingIds: [],
      activeAudioIds: [],
      notifications: [],
      shelfItems: [],
      downloads: [],
      isLocked: false,
      isPrivacyBlurred: false,
      activeDrawer: null,
      activeModal: null,
      editingServiceId: null,
      findBarOpen: false,
      findQuery: '',
      toastMessage: null,
    });
  });

  test('initializes from bridge and subscribes to events', async () => {
    const bridge = createMemoryBridge();
    window.onechat = bridge;

    const cleanup = await useAppStore.getState().init();
    expect(useAppStore.getState().initialized).toBe(true);

    const activeWs = getActiveWorkspace(useAppStore.getState().config);
    expect(activeWs).toBeDefined();

    if (activeWs?.activeServiceId) {
      await useAppStore.getState().hibernateService(activeWs.activeServiceId);
      expect(useAppStore.getState().sleepingIds).toContain(activeWs.activeServiceId);

      await useAppStore.getState().wakeService(activeWs.activeServiceId);
      expect(useAppStore.getState().sleepingIds).not.toContain(activeWs.activeServiceId);
    }

    cleanup();
  });

  test('supports workspace CRUD and mute toggle', async () => {
    await useAppStore.getState().init();
    const initialCount = useAppStore.getState().config.workspaces.length;

    await useAppStore.getState().addWorkspace('Side Hustle', '🚀');
    expect(useAppStore.getState().config.workspaces).toHaveLength(initialCount + 1);
    const created = useAppStore.getState().config.workspaces[initialCount];

    await useAppStore.getState().renameWorkspace(created.id, 'Renamed Lab', '🧪');
    const renamed = useAppStore.getState().config.workspaces.find((w) => w.id === created.id);
    expect(renamed?.name).toBe('Renamed Lab');
    expect(renamed?.icon).toBe('🧪');

    await useAppStore.getState().toggleWorkspaceMute(created.id);
    expect(useAppStore.getState().config.workspaces.find((w) => w.id === created.id)?.isMuted).toBe(
      true,
    );

    await useAppStore.getState().deleteWorkspace(created.id);
    expect(useAppStore.getState().config.workspaces).toHaveLength(initialCount);
  });

  test('supports service CRUD, split view, swap panes, zoom, mute, and find', async () => {
    await useAppStore.getState().init();
    const activeWs = getActiveWorkspace(useAppStore.getState().config);
    expect(activeWs).toBeDefined();

    await useAppStore.getState().addService({
      recipeId: 'discord',
      name: 'Discord Team',
      url: 'https://discord.com/app',
      hibernationMinutes: 20,
      customCss: 'body { opacity: 0.99; }',
    });

    const added = useAppStore.getState().config.services.find((s) => s.name === 'Discord Team');
    expect(added).toBeDefined();
    if (!added) return;

    await useAppStore.getState().updateService(added.id, { name: 'Discord Core' });
    expect(useAppStore.getState().config.services.find((s) => s.id === added.id)?.name).toBe(
      'Discord Core',
    );

    await useAppStore.getState().setServiceZoom(added.id, 1.25);
    expect(useAppStore.getState().config.services.find((s) => s.id === added.id)?.zoomFactor).toBe(
      1.25,
    );

    await useAppStore.getState().toggleServiceMute(added.id);
    expect(useAppStore.getState().config.services.find((s) => s.id === added.id)?.audioMuted).toBe(
      true,
    );

    await useAppStore.getState().toggleSplitView();
    const wsAfterSplit = getActiveWorkspace(useAppStore.getState().config);
    expect(wsAfterSplit?.splitServiceId).toBeTruthy();

    const prevPrimary = wsAfterSplit?.activeServiceId;
    const prevSplit = wsAfterSplit?.splitServiceId;
    await useAppStore.getState().swapSplitPanes();
    const wsAfterSwap = getActiveWorkspace(useAppStore.getState().config);
    expect(wsAfterSwap?.activeServiceId).toBe(prevSplit);
    expect(wsAfterSwap?.splitServiceId).toBe(prevPrimary);

    await useAppStore.getState().setSplitRatio(0.9);
    expect(getActiveWorkspace(useAppStore.getState().config)?.splitRatio).toBe(0.75);

    useAppStore.getState().setFindBarOpen(true);
    useAppStore.getState().setFindQuery('invoice');
    await useAppStore.getState().findNext(true);
    useAppStore.getState().setFindBarOpen(false);
    expect(useAppStore.getState().findQuery).toBe('');

    await useAppStore.getState().reloadService(added.id, true);
    await useAppStore.getState().resetServiceSession(added.id);
    expect(useAppStore.getState().toastMessage).toContain('Session cleared');

    await useAppStore.getState().deleteService(added.id);
    expect(useAppStore.getState().config.services.find((s) => s.id === added.id)).toBeUndefined();
  });

  test('supports shelf, snippets, PIN lock, timed DND, backup, and shortcut commands', async () => {
    await useAppStore.getState().init();

    await useAppStore.getState().addLocalFilesToShelf(['C:\\Users\\demo\\photo.png']);
    expect(useAppStore.getState().shelfItems).toHaveLength(1);
    const item = useAppStore.getState().shelfItems[0];
    expect(item.kind).toBe('photo');

    expect(await useAppStore.getState().copyShelfItem(item.id)).toBe(true);
    const activeServiceId = getActiveWorkspace(useAppStore.getState().config)?.activeServiceId;
    expect(await useAppStore.getState().pasteShelfItem(item.id, activeServiceId ?? '')).toBe(true);
    useAppStore.getState().startShelfDrag(item.id);

    await useAppStore.getState().removeShelfItem(item.id);
    expect(useAppStore.getState().shelfItems).toHaveLength(0);

    await useAppStore.getState().addSnippet('Greeting', 'Hello team!');
    const snip = useAppStore.getState().config.snippets.find((s) => s.title === 'Greeting');
    expect(snip).toBeDefined();
    if (snip) {
      await useAppStore.getState().insertSnippet(snip.content);
      await useAppStore.getState().deleteSnippet(snip.id);
    }

    await useAppStore.getState().setTimedDnd('30m');
    expect(useAppStore.getState().config.settings.globalDnd).toBe(true);
    await useAppStore.getState().setTimedDnd('off');
    expect(useAppStore.getState().config.settings.globalDnd).toBe(false);

    expect(await useAppStore.getState().setPin('1234')).toBe(true);
    await useAppStore.getState().lockApp();
    expect(useAppStore.getState().isLocked).toBe(true);
    expect(await useAppStore.getState().unlockApp('9999')).toBe(false);
    expect(await useAppStore.getState().unlockApp('1234')).toBe(true);
    expect(useAppStore.getState().isLocked).toBe(false);
    expect(await useAppStore.getState().disablePin('1234')).toBe(true);

    const exported = await useAppStore.getState().exportBackup();
    expect(exported.ok).toBe(true);
    const imported = await useAppStore.getState().importBackup();
    expect(imported.ok).toBe(true);

    await useAppStore.getState().handleShortcutCommand('toggle-shelf');
    expect(useAppStore.getState().activeDrawer).toBe('shelf');
    await useAppStore.getState().handleShortcutCommand('toggle-notifications');
    expect(useAppStore.getState().activeDrawer).toBe('notifications');
    await useAppStore.getState().handleShortcutCommand('toggle-snippets');
    expect(useAppStore.getState().activeDrawer).toBe('snippets');
    await useAppStore.getState().handleShortcutCommand('open-settings');
    expect(useAppStore.getState().activeModal).toBe('settings');
    await useAppStore.getState().handleShortcutCommand('next-service');
    await useAppStore.getState().handleShortcutCommand('prev-service');
    await useAppStore.getState().handleShortcutCommand('reload-service');
  });

  test('handles event callbacks from bridge and edge-case guards', async () => {
    const callbacks: Record<string, (...args: never[]) => void> = {};
    const baseBridge = createMemoryBridge();
    window.onechat = {
      ...baseBridge,
      events: {
        onBadgesUpdated: (cb) => {
          callbacks.badges = cb as (...args: never[]) => void;
          return () => {};
        },
        onHibernationChanged: (cb) => {
          callbacks.hibernation = cb as (...args: never[]) => void;
          return () => {};
        },
        onMediaStateChanged: (cb) => {
          callbacks.media = cb as (...args: never[]) => void;
          return () => {};
        },
        onNotificationNew: (cb) => {
          callbacks.notif = cb as (...args: never[]) => void;
          return () => {};
        },
        onShelfUpdated: (cb) => {
          callbacks.shelf = cb as (...args: never[]) => void;
          return () => {};
        },
        onDownloadUpdated: (cb) => {
          callbacks.downloads = cb as (...args: never[]) => void;
          return () => {};
        },
        onShortcutCommand: (cb) => {
          callbacks.shortcut = cb as (...args: never[]) => void;
          return () => {};
        },
      },
    };

    const cleanup = await useAppStore.getState().init();

    (callbacks.badges as (b: Record<string, { direct: number; indirect: number }>) => void)({
      s1: { direct: 4, indirect: 0 },
    });
    expect(useAppStore.getState().badges.s1.direct).toBe(4);

    (callbacks.hibernation as (h: Record<string, boolean>) => void)({ s1: true, s2: false });
    expect(useAppStore.getState().sleepingIds).toEqual(['s1']);

    (callbacks.media as (m: Record<string, { isAudible: boolean; isMuted: boolean }>) => void)({
      s1: { isAudible: true, isMuted: false },
      s2: { isAudible: false, isMuted: true },
    });
    expect(useAppStore.getState().activeAudioIds).toEqual(['s1']);

    (callbacks.notif as (n: Record<string, unknown>) => void)({
      id: 'evt-n1',
      serviceId: 's1',
      workspaceId: 'w1',
      serviceName: 'Zalo',
      title: 'Hi',
      body: 'Body',
      timestamp: new Date().toISOString(),
      read: false,
    });
    expect(useAppStore.getState().notifications).toHaveLength(1);

    (callbacks.shelf as (items: unknown[]) => void)([]);
    (callbacks.downloads as (items: unknown[]) => void)([]);
    (callbacks.shortcut as (cmd: string) => void)('quick-switcher');
    expect(useAppStore.getState().activeModal).toBe('quickSwitcher');

    // Guard branches: blank names, unknown IDs, empty find query
    await useAppStore.getState().switchWorkspace('nonexistent');
    await useAppStore.getState().addWorkspace('   ', '');
    await useAppStore.getState().renameWorkspace('nonexistent', '   ');
    await useAppStore.getState().selectService('nonexistent', false);
    await useAppStore.getState().deleteService('nonexistent');
    await useAppStore.getState().toggleServiceMute('nonexistent');
    useAppStore.getState().setFindQuery('');
    await useAppStore.getState().addSnippet('', '');
    await useAppStore.getState().openDownload('dl-1');
    await useAppStore.getState().showDownloadInFolder('dl-1');
    await useAppStore.getState().clearShelf();

    // Split/service guard branches
    const ws = getActiveWorkspace(useAppStore.getState().config);
    if (ws?.activeServiceId) {
      await useAppStore.getState().selectService(ws.activeServiceId, true);
      await useAppStore.getState().setSplitService(ws.activeServiceId);
      await useAppStore.getState().swapSplitPanes();
      await useAppStore.getState().setSplitRatio(0.1);
      expect(getActiveWorkspace(useAppStore.getState().config)?.splitRatio).toBe(0.25);
    }

    // Delete workspaces down to 1 and verify last workspace cannot be deleted
    const workspaces = [...useAppStore.getState().config.workspaces];
    for (let i = 1; i < workspaces.length; i += 1) {
      // eslint-disable-next-line no-await-in-loop
      await useAppStore.getState().deleteWorkspace(workspaces[i].id);
    }
    expect(useAppStore.getState().config.workspaces).toHaveLength(1);
    await useAppStore.getState().deleteWorkspace(useAppStore.getState().config.workspaces[0].id);
    expect(useAppStore.getState().config.workspaces).toHaveLength(1);

    // Delete all services in remaining workspace and verify empty guards
    const remainingSvcs = [...useAppStore.getState().config.services];
    for (let i = 0; i < remainingSvcs.length; i += 1) {
      // eslint-disable-next-line no-await-in-loop
      await useAppStore.getState().deleteService(remainingSvcs[i].id);
    }
    await useAppStore.getState().insertSnippet('ignored when no service');
    await useAppStore.getState().findNext(true);
    await useAppStore.getState().handleShortcutCommand('next-service');
    await useAppStore.getState().handleShortcutCommand('switch-service:1');

    cleanup();
  });
});
