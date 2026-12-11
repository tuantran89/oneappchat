import '@testing-library/jest-dom';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createDefaultConfig, type OneChatApi } from '@onechat/shared';
import { App } from '../App';
import { createMemoryBridge, resetFallbackBridge } from '../lib/bridge';
import { getActiveWorkspace, getWorkspaceServices, useAppStore } from '../stores/useAppStore';

function setupBridgeWithSpies(): {
  bridge: OneChatApi;
  setBoundsSpy: jest.SpyInstance;
  setOverlaySpy: jest.SpyInstance;
  openFileSpy: jest.SpyInstance;
  showInFolderSpy: jest.SpyInstance;
  reloadSpy: jest.SpyInstance;
  resetSessionSpy: jest.SpyInstance;
} {
  const initial = createDefaultConfig();
  const bridge = createMemoryBridge(initial);
  const setBoundsSpy = jest.spyOn(bridge.views, 'setBounds');
  const setOverlaySpy = jest.spyOn(bridge.views, 'setOverlayActive');
  const openFileSpy = jest.spyOn(bridge.downloads, 'openFile');
  const showInFolderSpy = jest.spyOn(bridge.downloads, 'showInFolder');
  const reloadSpy = jest.spyOn(bridge.views, 'reload');
  const resetSessionSpy = jest.spyOn(bridge.views, 'resetSession');

  window.onechat = bridge;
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
    serviceMetrics: {},
    originPermissions: [],
    updaterStatus: null,
    ftsHits: [],
    broadcastShelfItem: null,
    connectorStatuses: [],
    nativeThreads: [],
    activeNativeChatId: null,
    nativeMessages: [],
    isLocked: false,
    isPrivacyBlurred: false,
    activeDrawer: null,
    activeModal: null,
    contextMenuServiceId: null,
    editingServiceId: null,
    findBarOpen: false,
    findQuery: '',
    toastMessage: null,
  });

  return {
    bridge,
    setBoundsSpy,
    setOverlaySpy,
    openFileSpy,
    showInFolderSpy,
    reloadSpy,
    resetSessionSpy,
  };
}

describe('AppShell, Sidebar, ContextToolbar, ChatViewport & DownloadStatusBar', () => {
  afterEach(() => {
    delete window.onechat;
    jest.restoreAllMocks();
  });

  test('renders titlebar, workspaces, services, split view & divider drag', async () => {
    const user = userEvent.setup();
    const { setBoundsSpy } = setupBridgeWithSpies();

    render(<App />);

    await waitFor(() => {
      expect(useAppStore.getState().initialized).toBe(true);
    });

    expect(screen.getByTestId('app-titlebar')).toBeInTheDocument();
    expect(screen.getByTestId('app-sidebar')).toBeInTheDocument();
    expect(screen.getByTestId('chat-viewport')).toBeInTheDocument();
    expect(screen.getByTestId('ram-saved-counter')).toHaveTextContent('0 MB saved');
    expect(setBoundsSpy).toHaveBeenCalled();

    // Switch to Work workspace (1 service) -> split toggle shows helpful toast
    const personalWs = useAppStore.getState().config.workspaces[0];
    const workWs = useAppStore.getState().config.workspaces[1];
    await user.click(screen.getByTestId(`workspace-btn-${workWs.id}`));
    expect(screen.getByTestId('active-workspace-pill')).toHaveTextContent(workWs.name);

    await user.click(screen.getByTestId('btn-toggle-split'));
    expect(screen.getByTestId('app-toast')).toHaveTextContent('Add at least 2 services');

    // Toggle workspace mute on Work
    await user.click(screen.getByTestId('btn-workspace-mute'));
    expect(getActiveWorkspace(useAppStore.getState().config)?.isMuted).toBe(true);

    // Switch back to Personal workspace (has >= 2 services) for Split View
    await user.click(screen.getByTestId(`workspace-btn-${personalWs.id}`));
    const wsServices = getWorkspaceServices(useAppStore.getState().config, personalWs.id);
    expect(wsServices.length).toBeGreaterThanOrEqual(2);

    await user.click(screen.getByTestId('btn-toggle-split'));
    expect(screen.getByTestId('split-view-divider')).toBeInTheDocument();
    expect(screen.getByTestId('select-split-service')).toBeInTheDocument();

    // Mouse drag on SplitViewDivider
    const viewport = screen.getByTestId('chat-viewport');
    jest.spyOn(viewport, 'getBoundingClientRect').mockReturnValue({
      x: 0,
      y: 0,
      left: 0,
      top: 0,
      right: 1000,
      bottom: 600,
      width: 1000,
      height: 600,
      toJSON: () => ({}),
    });
    const divider = screen.getByTestId('split-view-divider');
    fireEvent.mouseDown(divider, { clientX: 500 });
    fireEvent.mouseMove(window, { clientX: 600 });
    fireEvent.mouseUp(window);
    expect(getActiveWorkspace(useAppStore.getState().config)?.splitRatio).toBeCloseTo(0.6, 2);

    // Keyboard resize on SplitViewDivider
    fireEvent.keyDown(divider, { key: 'ArrowLeft' });
    expect(getActiveWorkspace(useAppStore.getState().config)?.splitRatio).toBeCloseTo(0.55, 2);
    fireEvent.keyDown(divider, { key: 'ArrowRight' });
    expect(getActiveWorkspace(useAppStore.getState().config)?.splitRatio).toBeCloseTo(0.6, 2);

    // Hibernating right split pane renders HibernationCard in split pane
    const currentSplitId = getActiveWorkspace(useAppStore.getState().config)?.splitServiceId;
    if (currentSplitId) {
      await act(async () => {
        await useAppStore.getState().hibernateService(currentSplitId);
      });
      expect(screen.getByTestId(`hibernation-card-${currentSplitId}`)).toBeInTheDocument();
      await user.click(screen.getByTestId(`btn-wake-${currentSplitId}`));
      expect(screen.queryByTestId(`hibernation-card-${currentSplitId}`)).not.toBeInTheDocument();
    }

    // Change split service selector & swap panes
    if (wsServices.length >= 3) {
      fireEvent.change(screen.getByTestId('select-split-service'), {
        target: { value: wsServices[2].id },
      });
      expect(getActiveWorkspace(useAppStore.getState().config)?.splitServiceId).toBe(
        wsServices[2].id,
      );
    }

    const beforePrimary = getActiveWorkspace(useAppStore.getState().config)?.activeServiceId;
    await user.click(screen.getByTestId('btn-swap-panes'));
    expect(getActiveWorkspace(useAppStore.getState().config)?.splitServiceId).toBe(beforePrimary);

    // Shift+Click right split service closes split pane
    const splitId = getActiveWorkspace(useAppStore.getState().config)?.splitServiceId;
    if (splitId) {
      fireEvent.click(screen.getByTestId(`service-icon-${splitId}`), { shiftKey: true });
      await waitFor(() => {
        expect(getActiveWorkspace(useAppStore.getState().config)?.splitServiceId).toBeNull();
      });
    }
  });

  test('covers badges, audio pulse, context menu actions, hibernation, and downloads bar', async () => {
    const user = userEvent.setup();
    const { openFileSpy, showInFolderSpy, reloadSpy, resetSessionSpy } = setupBridgeWithSpies();

    render(<App />);
    await waitFor(() => expect(useAppStore.getState().initialized).toBe(true));

    const activeWs = getActiveWorkspace(useAppStore.getState().config);
    expect(activeWs).toBeDefined();
    if (!activeWs) return;
    const services = getWorkspaceServices(useAppStore.getState().config, activeWs.id);
    const primary = services[0];
    const secondary = services[1];

    // Push badges, active audio, and completed download into store
    act(() => {
      useAppStore.setState({
        badges: {
          [primary.id]: { direct: 105, indirect: 0 },
          [secondary.id]: { direct: 0, indirect: 2 },
        },
        activeAudioIds: [primary.id],
        downloads: [
          {
            id: 'dl-1',
            serviceId: primary.id,
            fileName: 'report.pdf',
            filePath: 'C:\\Downloads\\report.pdf',
            receivedBytes: 2048,
            totalBytes: 2048,
            state: 'completed',
            updatedAt: new Date().toISOString(),
          },
        ],
      });
    });

    expect(screen.getByTestId('partition-label')).toHaveTextContent(
      `persist:service_${primary.id}`,
    );
    expect(screen.getByTestId('latest-download-info')).toHaveTextContent('report.pdf');

    await user.click(screen.getByRole('button', { name: 'Open' }));
    expect(openFileSpy).toHaveBeenCalledWith('dl-1');

    await user.click(screen.getByRole('button', { name: 'Show in Folder' }));
    expect(showInFolderSpy).toHaveBeenCalledWith('dl-1');

    // Progressing download display
    act(() => {
      useAppStore.setState({
        downloads: [
          {
            id: 'dl-2',
            serviceId: primary.id,
            fileName: 'video.mp4',
            filePath: 'C:\\Downloads\\video.mp4',
            receivedBytes: 500,
            totalBytes: 1000,
            state: 'progressing',
            updatedAt: new Date().toISOString(),
          },
        ],
      });
    });
    expect(screen.getByTestId('latest-download-info')).toHaveTextContent('50%');

    // Cycle zoom and toggle mute from toolbar
    await user.click(screen.getByTestId('btn-zoom-cycle'));
    expect(screen.getByTestId('btn-zoom-cycle')).toHaveTextContent('110%');

    await user.click(screen.getByTestId('btn-service-mute'));
    expect(screen.getByTestId('btn-service-mute')).toHaveTextContent('Muted');

    // Sleep primary service -> Hibernation card & RAM saved counter
    await user.click(screen.getByTestId('btn-service-sleep'));
    expect(screen.getByTestId(`hibernation-card-${primary.id}`)).toBeInTheDocument();
    expect(screen.getByTestId('ram-saved-counter')).toHaveTextContent('185 MB saved');

    // Wake via toolbar button
    await user.click(screen.getByTestId('btn-service-sleep'));
    expect(screen.queryByTestId(`hibernation-card-${primary.id}`)).not.toBeInTheDocument();

    // Service context menu popover actions via right-click & trigger
    fireEvent.contextMenu(screen.getByTestId(`service-icon-${secondary.id}`));
    expect(screen.getByTestId('service-context-menu')).toBeInTheDocument();
    await user.click(screen.getByRole('menuitem', { name: 'Open in Split Pane' }));
    expect(getActiveWorkspace(useAppStore.getState().config)?.splitServiceId).toBe(secondary.id);

    await user.click(screen.getByTestId(`service-menu-trigger-${primary.id}`));
    await user.click(screen.getByRole('menuitem', { name: 'Reload' }));
    expect(reloadSpy).toHaveBeenCalledWith(primary.id, false);

    await user.click(screen.getByTestId(`service-menu-trigger-${primary.id}`));
    await user.click(screen.getByRole('menuitem', { name: 'Hard Reload' }));
    expect(reloadSpy).toHaveBeenCalledWith(primary.id, true);

    await user.click(screen.getByTestId(`service-menu-trigger-${primary.id}`));
    await user.click(screen.getByRole('menuitem', { name: 'Reset Session' }));
    expect(resetSessionSpy).toHaveBeenCalledWith(primary.id);

    await user.click(screen.getByTestId(`service-menu-trigger-${primary.id}`));
    await user.click(screen.getByRole('menuitem', { name: 'Sleep Service' }));
    expect(useAppStore.getState().sleepingIds).toContain(primary.id);

    await user.click(screen.getByTestId(`service-menu-trigger-${primary.id}`));
    await user.click(screen.getByRole('menuitem', { name: 'Wake Service' }));
    expect(useAppStore.getState().sleepingIds).not.toContain(primary.id);

    await user.click(screen.getByTestId(`service-menu-trigger-${primary.id}`));
    await user.click(screen.getByRole('menuitem', { name: 'Unmute Service' }));

    await user.click(screen.getByTestId(`service-menu-trigger-${primary.id}`));
    await user.click(screen.getByRole('menuitem', { name: 'Edit / Custom CSS' }));
    expect(screen.getByTestId('modal-service-catalog')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Cancel' }));

    await user.click(screen.getByTestId(`service-menu-trigger-${secondary.id}`));
    await user.click(screen.getByRole('menuitem', { name: 'Delete Service' }));
    expect(
      useAppStore.getState().config.services.find((s) => s.id === secondary.id),
    ).toBeUndefined();

    // Open Find-in-Page bar via toolbar button
    await user.click(screen.getByTestId('btn-find-toggle'));
    const findInput = screen.getByLabelText('Find in active chat');
    await user.type(findInput, 'hello{Enter}');
    await user.click(screen.getByLabelText('Previous match'));
    await user.click(screen.getByLabelText('Next match'));
    fireEvent.keyDown(findInput, { key: 'Escape' });
    expect(screen.queryByTestId('find-in-page-bar')).not.toBeInTheDocument();
  });

  test('renders empty workspace state when workspace has no services', async () => {
    const user = userEvent.setup();
    setupBridgeWithSpies();
    render(<App />);
    await waitFor(() => expect(useAppStore.getState().initialized).toBe(true));

    await act(async () => {
      await useAppStore.getState().addWorkspace('Empty Space', '✨');
    });

    expect(screen.getByTestId('empty-workspace-state')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: /Add First Service/i }));
    expect(screen.getByTestId('modal-service-catalog')).toBeInTheDocument();
  });

  test('responds to keyboard shortcuts (Ctrl+K, Ctrl+F, Ctrl+\\, Ctrl+Shift+B/M/L, Ctrl+1..9)', async () => {
    const user = userEvent.setup();
    setupBridgeWithSpies();
    render(<App />);
    await waitFor(() => expect(useAppStore.getState().initialized).toBe(true));

    // Ctrl+K opens & closes Quick Switcher
    fireEvent.keyDown(window, { key: 'k', ctrlKey: true });
    expect(screen.getByTestId('modal-quick-switcher')).toBeInTheDocument();
    fireEvent.keyDown(window, { key: 'k', ctrlKey: true });
    expect(screen.queryByTestId('modal-quick-switcher')).not.toBeInTheDocument();

    // Ctrl+F toggles Find bar
    fireEvent.keyDown(window, { key: 'f', ctrlKey: true });
    expect(screen.getByTestId('find-in-page-bar')).toBeInTheDocument();
    fireEvent.keyDown(window, { key: 'f', ctrlKey: true });

    // Ctrl+\ toggles Split View
    fireEvent.keyDown(window, { key: '\\', ctrlKey: true });
    await waitFor(() => {
      expect(screen.getByTestId('split-view-divider')).toBeInTheDocument();
    });

    // Ctrl+Shift+M toggles DND badge in Titlebar; clicking DND badge turns it off
    fireEvent.keyDown(window, { key: 'M', ctrlKey: true, shiftKey: true });
    await waitFor(() => {
      expect(screen.getByTestId('titlebar-dnd-badge')).toBeInTheDocument();
    });
    await user.click(screen.getByTestId('titlebar-dnd-badge'));
    await waitFor(() => {
      expect(screen.queryByTestId('titlebar-dnd-badge')).not.toBeInTheDocument();
    });

    // Ctrl+Shift+B toggles Privacy Blur cover
    fireEvent.keyDown(window, { key: 'B', ctrlKey: true, shiftKey: true });
    expect(screen.getByTestId('overlay-privacy-blur')).toBeInTheDocument();
    fireEvent.keyDown(window, { key: 'B', ctrlKey: true, shiftKey: true });
    expect(screen.queryByTestId('overlay-privacy-blur')).not.toBeInTheDocument();

    // Ctrl+Shift+L when PIN not configured opens Settings modal
    fireEvent.keyDown(window, { key: 'L', ctrlKey: true, shiftKey: true });
    await waitFor(() => {
      expect(screen.getByTestId('modal-settings')).toBeInTheDocument();
    });
    fireEvent.keyDown(window, { key: 'Escape' });

    // Ctrl+2 switches to second service in active workspace
    const activeWs = getActiveWorkspace(useAppStore.getState().config);
    const services = activeWs
      ? getWorkspaceServices(useAppStore.getState().config, activeWs.id)
      : [];
    fireEvent.keyDown(window, { key: '2', ctrlKey: true });
    await waitFor(() => {
      expect(getActiveWorkspace(useAppStore.getState().config)?.activeServiceId).toBe(
        services[1]?.id,
      );
    });
  });

  test('opens HelpModal via Titlebar/F1, suspends WebContentsView on Sidebar context menu, and removes services from toolbar & modal', async () => {
    const user = userEvent.setup();
    const { setOverlaySpy } = setupBridgeWithSpies();
    render(<App />);
    await waitFor(() => expect(useAppStore.getState().initialized).toBe(true));

    // 1) Titlebar Help button & F1 open HelpModal
    await user.click(screen.getByTestId('btn-titlebar-help'));
    expect(screen.getByTestId('modal-help')).toBeInTheDocument();
    expect(setOverlaySpy).toHaveBeenLastCalledWith(true);

    await user.click(screen.getByTestId('btn-close-help'));
    expect(screen.queryByTestId('modal-help')).not.toBeInTheDocument();

    fireEvent.keyDown(window, { key: 'F1' });
    expect(screen.getByTestId('modal-help')).toBeInTheDocument();
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(screen.queryByTestId('modal-help')).not.toBeInTheDocument();

    // 2) Sidebar service context menu sets overlay active so native WebContentsView cannot hide it
    setOverlaySpy.mockClear();
    await user.click(screen.getByTestId('service-menu-trigger-svc-zalo-work'));
    expect(screen.getByTestId('service-context-menu')).toBeInTheDocument();
    expect(setOverlaySpy).toHaveBeenCalledWith(true);

    // 3) ContextToolbar inline 2-step Remove removes active service cleanly
    await user.click(screen.getByTestId('btn-toolbar-remove-service'));
    await user.click(screen.getByTestId('btn-toolbar-confirm-remove'));
    expect(screen.queryByTestId('service-icon-svc-zalo-work')).not.toBeInTheDocument();

    // 4) Edit remaining service from toolbar and remove via ServiceCatalogModal
    await user.click(screen.getByTestId('btn-toolbar-edit-service'));
    expect(screen.getByTestId('modal-service-catalog')).toBeInTheDocument();
    await user.click(screen.getByTestId('btn-modal-delete-service'));
    await user.click(screen.getByTestId('btn-confirm-delete-service'));
    expect(screen.queryByTestId('service-icon-svc-telegram-work')).not.toBeInTheDocument();
  });

  test('displays live per-service RAM badge, Sidebar tooltip, and HibernationCard freed MB', async () => {
    const user = userEvent.setup();
    setupBridgeWithSpies();
    render(<App />);
    await waitFor(() => expect(useAppStore.getState().initialized).toBe(true));

    const activeWs = getActiveWorkspace(useAppStore.getState().config);
    expect(activeWs).toBeDefined();
    if (!activeWs?.activeServiceId) return;
    const primaryId = activeWs.activeServiceId;

    // Without metrics, no RAM pill is shown
    expect(screen.queryByTestId('active-service-ram')).not.toBeInTheDocument();

    // Populate live RAM metrics for active service
    act(() => {
      useAppStore.setState({
        serviceMetrics: {
          [primaryId]: {
            serviceId: primaryId,
            pid: 4242,
            memoryMb: 142,
            lastKnownMemoryMb: 142,
            cpuPercent: 1.5,
            sharedProcessCount: 1,
          },
        },
      });
    });

    expect(screen.getByTestId('active-service-ram')).toHaveTextContent('142 MB');
    expect(screen.getByTestId(`service-icon-${primaryId}`)).toHaveAttribute(
      'title',
      expect.stringContaining('· 142 MB'),
    );

    // Hibernate service: RAM pill hides, Sidebar shows freed MB, card shows 142 MB
    await user.click(screen.getByTestId('btn-service-sleep'));
    expect(screen.queryByTestId('active-service-ram')).not.toBeInTheDocument();
    expect(screen.getByTestId(`service-icon-${primaryId}`)).toHaveAttribute(
      'title',
      expect.stringContaining('· Freed 142 MB'),
    );
    expect(screen.getByTestId(`hibernation-card-${primaryId}`)).toHaveTextContent(
      'save 142 MB of RAM',
    );
  });

  test('activates 2-row and 3-pane tile layouts, renders tertiary pane & updates partition bar', async () => {
    const user = userEvent.setup();
    const { setBoundsSpy } = setupBridgeWithSpies();
    render(<App />);
    await waitFor(() => expect(useAppStore.getState().initialized).toBe(true));

    // Mock viewport rect so 3-pane bounds are non-zero
    const viewport = screen.getByTestId('chat-viewport');
    jest.spyOn(viewport, 'getBoundingClientRect').mockReturnValue({
      x: 0,
      y: 0,
      left: 0,
      top: 0,
      right: 1200,
      bottom: 600,
      width: 1200,
      height: 600,
      toJSON: () => ({}),
    });

    // Work workspace has 3 default services (Zalo, Telegram, Teams)
    const layoutSelect = screen.getByTestId('select-tile-layout');
    fireEvent.change(layoutSelect, { target: { value: '2-row' } });
    await waitFor(() => {
      expect(getActiveWorkspace(useAppStore.getState().config)?.tileLayout).toBe('2-row');
    });
    expect(screen.getByTestId('split-pane')).toBeInTheDocument();
    expect(screen.queryByTestId('tertiary-pane')).not.toBeInTheDocument();

    // Activate 3-col layout -> renders tertiary pane and tertiary service dropdown
    fireEvent.change(layoutSelect, { target: { value: '3-col' } });
    await waitFor(() => {
      expect(screen.getByTestId('tertiary-pane')).toBeInTheDocument();
    });
    expect(screen.getByTestId('select-tertiary-service')).toBeInTheDocument();
    expect(setBoundsSpy).toHaveBeenLastCalledWith(
      expect.objectContaining({ width: expect.any(Number) }),
      expect.objectContaining({ width: expect.any(Number) }),
      expect.objectContaining({ width: expect.any(Number) }),
    );

    // Resize secondary divider via keyboard and switch to main-left-2 and main-right-2
    fireEvent.keyDown(screen.getByTestId('secondary-split-divider'), { key: 'ArrowRight' });
    expect(getActiveWorkspace(useAppStore.getState().config)?.secondarySplitRatio).toBeCloseTo(
      0.55,
      2,
    );

    fireEvent.change(layoutSelect, { target: { value: 'main-left-2' } });
    await waitFor(() => {
      expect(getActiveWorkspace(useAppStore.getState().config)?.tileLayout).toBe('main-left-2');
    });
    expect(screen.getByTestId('tertiary-pane')).toBeInTheDocument();

    fireEvent.change(layoutSelect, { target: { value: 'main-right-2' } });
    await waitFor(() => {
      expect(getActiveWorkspace(useAppStore.getState().config)?.tileLayout).toBe('main-right-2');
    });

    // Hibernating tertiary service renders HibernationCard inside tertiary-pane
    const tertiaryId = getActiveWorkspace(useAppStore.getState().config)?.tertiaryServiceId;
    expect(tertiaryId).toBeTruthy();
    if (tertiaryId) {
      await act(async () => {
        await useAppStore.getState().hibernateService(tertiaryId);
      });
      expect(screen.getByTestId(`hibernation-card-${tertiaryId}`)).toBeInTheDocument();
      await user.click(screen.getByTestId(`btn-wake-${tertiaryId}`));
      expect(screen.queryByTestId(`hibernation-card-${tertiaryId}`)).not.toBeInTheDocument();
    }

    // DownloadStatusBar uses resolveServicePartition for workspace-shared mode
    const activeServiceId = getActiveWorkspace(useAppStore.getState().config)?.activeServiceId;
    expect(activeServiceId).toBeTruthy();
    if (activeServiceId) {
      await act(async () => {
        await useAppStore
          .getState()
          .updateService(activeServiceId, { profileMode: 'workspace-shared' });
      });
      expect(screen.getByTestId('partition-label')).toHaveTextContent('persist:profile_ws_ws-work');
    }

    // Switch back to single layout
    fireEvent.change(layoutSelect, { target: { value: 'single' } });
    await waitFor(() => {
      expect(screen.queryByTestId('tertiary-pane')).not.toBeInTheDocument();
    });
  });

  test('renders quiet-hours moon indicator and hides unread badges in Sidebar during quiet hours', async () => {
    setupBridgeWithSpies();
    render(<App />);
    await waitFor(() => expect(useAppStore.getState().initialized).toBe(true));

    const workWs = useAppStore.getState().config.workspaces[0];
    const workSvc = getWorkspaceServices(useAppStore.getState().config, workWs.id)[0];

    act(() => {
      useAppStore.setState({
        badges: {
          [workSvc.id]: { direct: 7, indirect: 0 },
        },
      });
    });

    expect(screen.getByTestId(`ws-badge-direct-${workWs.id}`)).toHaveTextContent('7');
    expect(screen.queryByTestId(`ws-quiet-indicator-${workWs.id}`)).not.toBeInTheDocument();

    // Force quiet hours on workspace -> moon indicator appears and badges hide
    await act(async () => {
      await useAppStore.getState().setWorkspaceFocusOverride(workWs.id, 'force-quiet');
    });

    expect(screen.getByTestId(`ws-quiet-indicator-${workWs.id}`)).toHaveTextContent('🌙');
    expect(screen.queryByTestId(`ws-badge-direct-${workWs.id}`)).not.toBeInTheDocument();

    // Force active restores unread badges and removes moon indicator
    await act(async () => {
      await useAppStore.getState().setWorkspaceFocusOverride(workWs.id, 'force-active');
    });

    expect(screen.queryByTestId(`ws-quiet-indicator-${workWs.id}`)).not.toBeInTheDocument();
    expect(screen.getByTestId(`ws-badge-direct-${workWs.id}`)).toHaveTextContent('7');
  });
});
