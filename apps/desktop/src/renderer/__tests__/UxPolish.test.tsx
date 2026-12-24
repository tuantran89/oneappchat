import '@testing-library/jest-dom';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createDefaultConfig, type AppConfig, type OneChatApi } from '@onechat/shared';
import { App } from '../App';
import { createMemoryBridge, resetFallbackBridge } from '../lib/bridge';
import {
  assignServiceToPane,
  getVisiblePaneIds,
  resolveTargetServiceId,
  snapSplitRatio,
} from '../lib/panes';
import { playNotificationSound } from '../lib/sounds';
import { resolveLoadProgress } from '../components/PaneChrome';
import { formatRatio } from '../components/ChatViewport';
import { formatHitTime, splitHighlight } from '../components/MessageSearchModal';
import { getActiveWorkspace, useAppStore } from '../stores/useAppStore';

function setup(mutate?: (config: AppConfig) => void, language: 'en' | 'vi' = 'en'): OneChatApi {
  const initial = createDefaultConfig();
  initial.settings.language = language;
  mutate?.(initial);
  const bridge = createMemoryBridge(initial);
  window.onechat = bridge;
  resetFallbackBridge(initial);
  useAppStore.setState({
    config: initial,
    initialized: false,
    badges: {},
    sleepingIds: [],
    loadingServiceIds: {},
    serviceLoadErrors: {},
    serviceLoadErrorReasons: {},
    serviceLoadPhases: {},
    focusedServiceId: null,
    draggingServiceId: null,
    isOffline: false,
    activeDrawer: null,
    activeModal: null,
    isToolbarMoreOpen: false,
    isSidebarMoreOpen: false,
    isLayoutPopoverOpen: false,
    contextMenuServiceId: null,
    workspacePopoverId: null,
    isAddWorkspaceOpen: false,
    toastMessage: null,
  });
  return bridge;
}

function twoPane(config: AppConfig): void {
  const ws = config.workspaces[0];
  const services = config.services.filter((svc) => svc.workspaceId === ws.id);
  ws.activeServiceId = services[0].id;
  ws.splitServiceId = services[1].id;
  ws.tileLayout = '2-col';
}

describe('pane helpers', () => {
  test('lists visible panes and resolves the toolbar target', () => {
    const config = createDefaultConfig();
    twoPane(config);
    const ws = getActiveWorkspace(config)!;
    expect(getVisiblePaneIds(ws)).toEqual([ws.activeServiceId, ws.splitServiceId]);
    expect(resolveTargetServiceId(config, ws.splitServiceId)).toBe(ws.splitServiceId);
    expect(resolveTargetServiceId(config, 'not-visible')).toBe(ws.activeServiceId);
    expect(resolveTargetServiceId(config, null)).toBe(ws.activeServiceId);
    expect(getVisiblePaneIds(null)).toEqual([]);
  });

  test('assigns a service to a pane by swapping and growing the layout', () => {
    const config = createDefaultConfig();
    const ws = config.workspaces[0];
    const ids = config.services.filter((svc) => svc.workspaceId === ws.id).map((svc) => svc.id);
    [ws.activeServiceId] = ids;
    ws.splitServiceId = null;
    ws.tileLayout = 'single';

    const split = assignServiceToPane(ws, ids[1], 'secondary');
    expect(split.tileLayout).toBe('2-col');
    expect(split.splitServiceId).toBe(ids[1]);

    const swapped = assignServiceToPane(split, ids[1], 'primary');
    expect(swapped.activeServiceId).toBe(ids[1]);
    expect(swapped.splitServiceId).toBe(ids[0]);

    expect(assignServiceToPane(swapped, ids[1], 'primary')).toBe(swapped);
  });

  test('snaps split ratios to thirds and halves and clamps extremes', () => {
    expect(snapSplitRatio(0.51)).toBe(0.5);
    expect(snapSplitRatio(0.34)).toBeCloseTo(1 / 3);
    expect(snapSplitRatio(0.42)).toBe(0.42);
    expect(snapSplitRatio(0.05)).toBe(0.2);
    expect(snapSplitRatio(Number.NaN)).toBe(0.5);
    expect(formatRatio(0.5)).toContain('50');
  });

  test('maps load phases to progress and keeps sounds silent without WebAudio', () => {
    expect(resolveLoadProgress(false, undefined)).toBeNull();
    expect(resolveLoadProgress(false, 'done')).toBeNull();
    const start = resolveLoadProgress(true, 'start') ?? 0;
    const ready = resolveLoadProgress(true, 'dom-ready') ?? 0;
    expect(ready).toBeGreaterThan(start);
    expect(playNotificationSound('default')).toBe(false);
    expect(playNotificationSound('none')).toBe(false);
    expect(playNotificationSound(undefined)).toBe(false);
  });
});

describe('UX polish flows', () => {
  afterEach(() => {
    delete window.onechat;
    jest.restoreAllMocks();
  });

  test('first run shows the welcome guide and adds the chosen apps', async () => {
    const user = userEvent.setup();
    setup((config) => {
      Object.assign(config.settings, { onboardingCompleted: false });
    });
    render(<App />);
    await waitFor(() => expect(screen.getByTestId('onboarding-modal')).toBeInTheDocument());

    await user.click(screen.getByTestId('onboarding-language-vi'));
    await waitFor(() => expect(useAppStore.getState().config.settings.language).toBe('vi'));
    await user.click(screen.getByTestId('onboarding-next'));
    expect(screen.getByTestId('onboarding-step-apps')).toBeInTheDocument();

    const before = useAppStore.getState().config.services.length;
    const choices = screen
      .getAllByTestId(/^onboarding-app-/)
      .filter((button) => !(button as HTMLButtonElement).disabled);
    await user.click(choices[0]);
    await user.click(screen.getByTestId('onboarding-next'));
    expect(screen.getByTestId('onboarding-step-tips')).toBeInTheDocument();
    await user.click(screen.getByTestId('onboarding-finish'));

    await waitFor(() =>
      expect(useAppStore.getState().config.settings.onboardingCompleted).toBe(true),
    );
    expect(useAppStore.getState().config.services.length).toBe(before + 1);
    await waitFor(() => expect(screen.queryByTestId('onboarding-modal')).not.toBeInTheDocument());
  });

  test('offline banner appears and reconnecting reloads failed apps', async () => {
    const bridge = setup();
    const reloadFailed = jest.fn(async () => ['svc-x']);
    bridge.views.reloadFailed = reloadFailed;
    render(<App />);
    await waitFor(() => expect(useAppStore.getState().initialized).toBe(true));

    await act(async () => {
      await useAppStore.getState().setOffline(true);
    });
    expect(screen.getByTestId('offline-banner')).toBeInTheDocument();

    await act(async () => {
      await useAppStore.getState().setOffline(false);
    });
    expect(reloadFailed).toHaveBeenCalled();
    await waitFor(() => expect(screen.queryByTestId('offline-banner')).not.toBeInTheDocument());
  });

  test('split panes get headers, the toolbar follows the focused pane, and errors explain why', async () => {
    const user = userEvent.setup();
    setup(twoPane);
    render(<App />);
    await waitFor(() => expect(useAppStore.getState().initialized).toBe(true));
    const ws = getActiveWorkspace(useAppStore.getState().config)!;
    const splitId = ws.splitServiceId!;

    expect(screen.getByTestId('pane-header-primary')).toBeInTheDocument();
    expect(screen.getByTestId('pane-header-secondary')).toBeInTheDocument();

    fireEvent.mouseDown(screen.getByTestId('pane-header-secondary'));
    expect(useAppStore.getState().focusedServiceId).toBe(splitId);
    expect(useAppStore.getState().getTargetServiceId()).toBe(splitId);
    expect(screen.getByTestId('toolbar-target-pane')).toHaveTextContent('Pane 2');

    await user.click(screen.getByTestId('btn-zoom-in'));
    const split = useAppStore.getState().config.services.find((svc) => svc.id === splitId)!;
    expect(split.zoomFactor).toBeGreaterThan(1);

    act(() => {
      useAppStore.setState({
        serviceLoadErrors: { [splitId]: true },
        serviceLoadErrorReasons: {
          [splitId]: { kind: 'dns', code: -105, description: 'ERR_NAME_NOT_RESOLVED' },
        },
      });
    });
    expect(screen.getByTestId(`service-load-error-reason-${splitId}`)).toHaveTextContent(
      'ERR_NAME_NOT_RESOLVED',
    );

    await user.click(screen.getByTestId('pane-make-main-secondary'));
    await waitFor(() =>
      expect(getActiveWorkspace(useAppStore.getState().config)?.activeServiceId).toBe(splitId),
    );
  });

  test('toolbar overflow keeps rare actions in the ⋯ menu', async () => {
    const user = userEvent.setup();
    setup();
    render(<App />);
    await waitFor(() => expect(useAppStore.getState().initialized).toBe(true));

    expect(screen.queryByTestId('btn-toolbar-remove-service')).not.toBeInTheDocument();
    await user.click(screen.getByTestId('btn-toolbar-more'));
    expect(screen.getByTestId('toolbar-more-menu')).toBeInTheDocument();
    expect(screen.getByTestId('btn-toolbar-remove-service')).toBeInTheDocument();
    fireEvent.click(document.body);
    await waitFor(() => expect(screen.queryByTestId('toolbar-more-menu')).not.toBeInTheDocument());
  });

  test('notification settings save per-app sound, color and taskbar options', async () => {
    const user = userEvent.setup();
    setup();
    render(<App />);
    await waitFor(() => expect(useAppStore.getState().initialized).toBe(true));
    await act(async () => {
      useAppStore.getState().openSettingsTab('notifications');
    });
    expect(screen.getByTestId('settings-notifications-panel')).toBeInTheDocument();

    await user.click(screen.getByTestId('setting-taskbar-badge'));
    await waitFor(() =>
      expect(useAppStore.getState().config.settings.taskbarBadgeEnabled).toBe(false),
    );

    const service = useAppStore.getState().config.services[0];
    await user.selectOptions(screen.getByTestId(`notif-sound-${service.id}`), 'chime');
    await waitFor(() =>
      expect(
        useAppStore.getState().config.services.find((svc) => svc.id === service.id)
          ?.notificationSound,
      ).toBe('chime'),
    );

    const row = screen.getByTestId(`notif-row-${service.id}`);
    await user.click(row.querySelector('[role="radio"]') as HTMLElement);
    await waitFor(() =>
      expect(
        useAppStore.getState().config.services.find((svc) => svc.id === service.id)?.accentColor,
      ).toMatch(/^#[0-9a-f]{6}$/),
    );
  });

  test('startup load mode is saved and clicking an app asleep in its pane wakes it', async () => {
    const user = userEvent.setup();
    const bridge = setup();
    render(<App />);
    await waitFor(() => expect(useAppStore.getState().initialized).toBe(true));
    await act(async () => {
      useAppStore.getState().openSettingsTab('general');
    });
    expect(screen.getByTestId('setting-startup-load')).toHaveValue('visible');
    await user.selectOptions(screen.getByTestId('setting-startup-load'), 'none');
    await waitFor(async () =>
      expect((await bridge.config.get()).settings.startupLoadMode).toBe('none'),
    );
    await act(async () => {
      useAppStore.getState().closeModal();
    });

    const activeId = getActiveWorkspace(useAppStore.getState().config)!.activeServiceId!;
    const wakeSpy = jest.spyOn(bridge.views, 'wake');
    act(() => useAppStore.setState({ sleepingIds: [activeId] }));
    await user.click(screen.getByTestId(`service-icon-${activeId}`));
    await waitFor(() => expect(wakeSpy).toHaveBeenCalledWith(activeId));
    expect(useAppStore.getState().sleepingIds).not.toContain(activeId);
  });

  test('RAM settings are saved and the idle time applies to all but never-sleep apps', async () => {
    const user = userEvent.setup();
    const bridge = setup();
    render(<App />);
    await waitFor(() => expect(useAppStore.getState().initialized).toBe(true));
    const [keptId, otherId] = useAppStore.getState().config.services.map((svc) => svc.id);
    await act(async () => {
      await useAppStore.getState().updateService(keptId, { hibernationMinutes: 0 });
      await useAppStore.getState().updateService(otherId, { hibernationMinutes: 45 });
      useAppStore.getState().openSettingsTab('general');
    });

    await user.selectOptions(screen.getByTestId('setting-memory-limit'), '800');
    await user.selectOptions(screen.getByTestId('setting-tray-sleep'), '15');
    await user.click(screen.getByTestId('btn-apply-hibernation-all'));
    await waitFor(async () => {
      const saved = await bridge.config.get();
      expect(saved.settings.smartHibernation).toMatchObject({
        memoryLimitMb: 800,
        sleepInTrayMinutes: 15,
      });
      const minutesOf = (id: string) =>
        saved.services.find((svc) => svc.id === id)?.hibernationMinutes;
      expect(minutesOf(keptId)).toBe(0);
      expect(minutesOf(otherId)).toBe(30);
    });
  });

  test('workspaces reorder by dragging tabs and via the store', async () => {
    setup();
    render(<App />);
    await waitFor(() => expect(useAppStore.getState().initialized).toBe(true));
    const [first, second] = [...useAppStore.getState().config.workspaces].sort(
      (a, b) => a.order - b.order,
    );

    const dataTransfer = { setData: jest.fn(), effectAllowed: '', dropEffect: '' };
    fireEvent.dragStart(screen.getByTestId(`workspace-btn-${second.id}`), { dataTransfer });
    const target = screen.getByTestId(`workspace-btn-${first.id}`).parentElement as HTMLElement;
    fireEvent.dragOver(target, { dataTransfer });
    fireEvent.drop(target, { dataTransfer });

    await waitFor(() => {
      const ordered = [...useAppStore.getState().config.workspaces].sort(
        (a, b) => a.order - b.order,
      );
      expect(ordered[0].id).toBe(second.id);
    });

    await act(async () => {
      await useAppStore.getState().reorderWorkspaces([first.id, second.id]);
    });
    const restored = [...useAppStore.getState().config.workspaces].sort(
      (a, b) => a.order - b.order,
    );
    expect(restored[0].id).toBe(first.id);
  });

  test('Ctrl+K rows show app icons with a single Shift+Enter hint footer', async () => {
    setup();
    render(<App />);
    await waitFor(() => expect(useAppStore.getState().initialized).toBe(true));
    await act(async () => {
      useAppStore.getState().openModal('quickSwitcher');
    });
    expect(screen.getByTestId('quick-switcher-hints')).toHaveTextContent('Shift+Enter');
    const service = useAppStore.getState().config.services[0];
    expect(screen.getByTestId(`switcher-item-svc:${service.id}`)).not.toHaveTextContent(
      'Shift+Enter: Split view',
    );
  });
});

describe('global message search', () => {
  afterEach(() => {
    delete window.onechat;
    jest.restoreAllMocks();
  });

  test('highlights matches ignoring Vietnamese diacritics and formats times', () => {
    expect(splitHighlight('Tin nhắn mới', 'nhan')).toEqual([
      { text: 'Tin ', match: false },
      { text: 'nhắn', match: true },
      { text: ' mới', match: false },
    ]);
    expect(splitHighlight('abc', '')).toEqual([{ text: 'abc', match: false }]);
    const now = new Date(2026, 11, 17, 15, 0);
    expect(formatHitTime(new Date(2026, 11, 17, 9, 5).toISOString(), now)).toBe('09:05');
    expect(formatHitTime(new Date(2026, 10, 3, 9, 5).toISOString(), now)).toBe('03/11 09:05');
    expect(formatHitTime('not a date', now)).toBe('');
  });

  test('Ctrl+Shift+F searches every app with type filters and opens the result', async () => {
    const user = userEvent.setup();
    const bridge = setup();
    const service = createDefaultConfig().services[1];
    const querySpy = jest.spyOn(bridge.search!, 'query').mockResolvedValue([
      {
        entityType: 'message',
        entityId: 'm1',
        serviceId: service.id,
        title: 'Anh Minh',
        preview: 'Gửi báo giá trước 5h nhé',
        sourceLabel: service.name,
        timestamp: new Date().toISOString(),
        score: 1,
      },
      {
        entityType: 'snippet',
        entityId: 's1',
        serviceId: null,
        title: 'Báo giá mẫu',
        preview: 'Gửi anh báo giá',
        sourceLabel: 'Snippet',
        timestamp: new Date().toISOString(),
        score: 0.5,
      },
    ]);
    render(<App />);
    await waitFor(() => expect(useAppStore.getState().initialized).toBe(true));

    fireEvent.keyDown(window, { key: 'F', ctrlKey: true, shiftKey: true });
    expect(screen.getByTestId('modal-message-search')).toBeInTheDocument();
    await user.type(screen.getByTestId('input-message-search'), 'bao gia');

    await waitFor(() => expect(querySpy).toHaveBeenCalledWith('bao gia', 100));
    expect(await screen.findByTestId('message-search-hit-message-m1')).toBeInTheDocument();
    expect(screen.getByTestId('message-search-hit-snippet-s1')).toBeInTheDocument();
    expect(
      screen.getByTestId('message-search-hit-message-m1').querySelector('mark'),
    ).toHaveTextContent('báo giá');

    await user.click(screen.getByTestId('message-search-type-snippet'));
    expect(screen.queryByTestId('message-search-hit-message-m1')).not.toBeInTheDocument();
    await user.click(screen.getByTestId('message-search-type-all'));

    await user.click(screen.getByTestId('message-search-hit-message-m1'));
    await waitFor(() =>
      expect(screen.queryByTestId('modal-message-search')).not.toBeInTheDocument(),
    );
    await waitFor(() =>
      expect(getActiveWorkspace(useAppStore.getState().config)?.activeServiceId).toBe(service.id),
    );
  });
});
