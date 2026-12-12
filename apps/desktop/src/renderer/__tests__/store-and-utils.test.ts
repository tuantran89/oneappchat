import '@testing-library/jest-dom';
import { createDefaultConfig } from '@onechat/shared';
import { createMemoryBridge, resetFallbackBridge } from '../lib/bridge';
import {
  clampZoomFactor,
  computeDndUntil,
  computeWorkspaceBadges,
  createId,
  formatBytes,
  formatShortTime,
  fuzzyMatch,
  getNextZoomFactor,
  isDndCurrentlyActive,
  normalizeSearchText,
  stepZoomFactor,
} from '../lib/utils';
import { getActiveWorkspace, getWorkspaceServices, useAppStore } from '../stores/useAppStore';
import { computeTileBounds } from '../components/ChatViewport';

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
    expect(formatShortTime(new Date(Date.now() - 15 * 1000).toISOString())).toBe('Vừa xong');
    expect(formatShortTime(new Date(Date.now() - 10 * 60 * 1000).toISOString())).toBe(
      '10 phút trước',
    );
    expect(formatShortTime(new Date(Date.now() - 3 * 3600 * 1000).toISOString())).toBe(
      '3 giờ trước',
    );
    expect(formatShortTime(new Date(Date.now() - 5 * 86400 * 1000).toISOString())).toBeTruthy();
  });

  test('normalizeSearchText, clampZoomFactor, and stepZoomFactor handle Vietnamese & zoom bounds', () => {
    expect(normalizeSearchText('Nhắn tin · Tiếng Việt ĐẶC BIỆT')).toBe(
      'nhan tin · tieng viet dac biet',
    );
    expect(clampZoomFactor(0.2)).toBe(0.5);
    expect(clampZoomFactor(3.1)).toBe(2.5);
    expect(clampZoomFactor(Number.NaN)).toBe(1);
    expect(stepZoomFactor(1, 'in')).toBe(1.1);
    expect(stepZoomFactor(1, 'out')).toBe(0.9);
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

  test('fuzzyMatch matches substrings, Vietnamese diacritic-insensitively, and ordered subsequences', () => {
    expect(fuzzyMatch('', 'Zalo')).toBe(true);
    expect(fuzzyMatch('zal', 'Zalo Personal')).toBe(true);
    expect(fuzzyMatch('zp', 'Zalo Personal')).toBe(true);
    expect(fuzzyMatch('lich hop', 'Lịch họp công việc')).toBe(true);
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
    expect(useAppStore.getState().toastMessage).toBe('Session cleared. Please sign in again.');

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
    await useAppStore.getState().handleShortcutCommand('zoom-in');
    await useAppStore.getState().handleShortcutCommand('zoom-out');
    await useAppStore.getState().handleShortcutCommand('zoom-reset');
    await useAppStore.getState().handleShortcutCommand('switch-service-1');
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

  test('supports Phase 2 profiles, proxy test, work hours, 3-pane tiling & internal URL routed event', async () => {
    const routedRef: {
      cb:
        | ((payload: { targetServiceId: string; targetWorkspaceId: string; url: string }) => void)
        | null;
    } = { cb: null };
    const baseBridge = createMemoryBridge();
    window.onechat = {
      ...baseBridge,
      events: {
        ...baseBridge.events,
        onInternalUrlRouted: (cb) => {
          routedRef.cb = cb;
          return () => {
            routedRef.cb = null;
          };
        },
      },
    };

    const cleanup = await useAppStore.getState().init();

    // Session profile CRUD + cascade reset on delete
    await useAppStore.getState().addSessionProfile('Engineering SSO', '#10B981');
    const prof = (useAppStore.getState().config.profiles ?? [])[0];
    expect(prof.name).toBe('Engineering SSO');

    await useAppStore.getState().updateSessionProfile(prof.id, { name: 'Eng Global SSO' });
    expect((useAppStore.getState().config.profiles ?? [])[0].name).toBe('Eng Global SSO');

    const svcId = useAppStore.getState().config.services[0].id;
    await useAppStore
      .getState()
      .updateService(svcId, { profileMode: 'custom-profile', profileId: prof.id });
    await useAppStore.getState().deleteSessionProfile(prof.id);
    expect(useAppStore.getState().config.profiles ?? []).toHaveLength(0);
    expect(useAppStore.getState().config.services.find((s) => s.id === svcId)?.profileMode).toBe(
      'private',
    );

    // Proxy test via memory bridge
    const directRes = await useAppStore.getState().testProxy({
      mode: 'direct',
      protocol: 'http',
      host: '',
      port: 0,
    });
    expect(directRes).toEqual({ ok: true, latencyMs: 38, statusCode: 200 });

    const invalidRes = await useAppStore.getState().testProxy({
      mode: 'custom',
      protocol: 'socks5',
      host: '',
      port: 0,
    });
    expect(invalidRes.ok).toBe(false);

    // 3-pane tile layout on Work workspace (3 services) & <2/<3 guards on Personal (1 service)
    await useAppStore.getState().setTileLayout('3-col');
    const ws3 = getActiveWorkspace(useAppStore.getState().config);
    expect(ws3?.tileLayout).toBe('3-col');
    expect(ws3?.splitServiceId).toBeTruthy();
    expect(ws3?.tertiaryServiceId).toBeTruthy();

    await useAppStore.getState().setSecondarySplitRatio(0.95);
    expect(getActiveWorkspace(useAppStore.getState().config)?.secondarySplitRatio).toBe(0.75);

    await useAppStore.getState().setTertiaryService(null);
    expect(getActiveWorkspace(useAppStore.getState().config)?.tileLayout).toBe('2-col');

    // Switch to Personal (1 service) -> 2-pane & 3-pane show helpful toasts
    await useAppStore.getState().switchWorkspace('ws-personal');
    await useAppStore.getState().setTileLayout('2-col');
    expect(useAppStore.getState().toastMessage).toBe(
      'Add at least two apps to this workspace for a two-pane layout.',
    );

    // Trigger onInternalUrlRouted event -> switches active service & shows toast
    expect(routedRef.cb).toBeTruthy();
    routedRef.cb?.({
      targetWorkspaceId: 'ws-work',
      targetServiceId: 'svc-teams-work',
      url: 'https://teams.cloud.microsoft/l/chat/123',
    });
    await new Promise((resolve) => {
      setTimeout(resolve, 10);
    });
    expect(useAppStore.getState().config.activeWorkspaceId).toBe('ws-work');
    expect(getActiveWorkspace(useAppStore.getState().config)?.activeServiceId).toBe(
      'svc-teams-work',
    );
    expect(useAppStore.getState().toastMessage).toBe('Opened link in OneChatApp.');

    // computeTileBounds geometry checks across all presets including 2-top-1-bottom
    const rect = { x: 0, y: 0, width: 1000, height: 600 };
    expect(computeTileBounds(rect, 'single', true, false, false, 0.5, 0.5).primary).toEqual(rect);
    expect(computeTileBounds(rect, '2-row', true, true, false, 0.5, 0.5).secondary?.y).toBe(302);
    const col3 = computeTileBounds(rect, '3-col', true, true, true, 0.5, 0.5);
    expect(col3.primary?.width).toBeGreaterThan(0);
    expect(col3.secondary?.width).toBeGreaterThan(0);
    expect(col3.tertiary?.width).toBeGreaterThan(0);
    const ml2 = computeTileBounds(rect, 'main-left-2', true, true, true, 0.5, 0.5);
    expect(ml2.primary?.height).toBe(600);
    expect(ml2.tertiary?.y).toBe(302);
    const mr2 = computeTileBounds(rect, 'main-right-2', true, true, true, 0.5, 0.5);
    expect(mr2.primary?.x).toBe(502);
    expect(mr2.secondary?.x).toBe(0);
    const top2bot1 = computeTileBounds(rect, '2-top-1-bottom', true, true, true, 0.5, 0.5);
    expect(top2bot1.primary).toEqual({ x: 0, y: 0, width: 498, height: 298 });
    expect(top2bot1.secondary).toEqual({ x: 502, y: 0, width: 498, height: 298 });
    expect(top2bot1.tertiary).toEqual({ x: 0, y: 302, width: 1000, height: 298 });

    cleanup();
  });
});
