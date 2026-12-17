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
  capturePreviewsSpy: jest.SpyInstance;
  openFileSpy: jest.SpyInstance;
  showInFolderSpy: jest.SpyInstance;
  reloadSpy: jest.SpyInstance;
  resetSessionSpy: jest.SpyInstance;
} {
  const initial = createDefaultConfig();
  initial.settings.language = 'vi';
  const bridge = createMemoryBridge(initial);
  const setBoundsSpy = jest.spyOn(bridge.views, 'setBounds');
  const setOverlaySpy = jest.spyOn(bridge.views, 'setOverlayActive');
  const capturePreviewsSpy = jest.spyOn(bridge.views, 'capturePreviews');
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
    activeNativeConnectorId: null,
    nativeMessages: [],
    viewPreviews: {},
    isLocked: false,
    isPrivacyBlurred: false,
    activeDrawer: null,
    activeModal: null,
    contextMenuServiceId: null,
    workspacePopoverId: null,
    isAddWorkspaceOpen: false,
    isLayoutPopoverOpen: false,
    isSidebarMoreOpen: false,
    editingServiceId: null,
    findBarOpen: false,
    findQuery: '',
    toastMessage: null,
  });

  return {
    bridge,
    setBoundsSpy,
    setOverlaySpy,
    capturePreviewsSpy,
    openFileSpy,
    showInFolderSpy,
    reloadSpy,
    resetSessionSpy,
  };
}

describe('AppShell, Titlebar, Sidebar, ContextToolbar, ChatViewport & DownloadStatusBar', () => {
  afterEach(() => {
    delete window.onechat;
    jest.restoreAllMocks();
  });

  test('renders Titlebar workspace bar, WorkspacePopover, inline add workspace, and split view', async () => {
    const user = userEvent.setup();
    const { setBoundsSpy } = setupBridgeWithSpies();

    render(<App />);

    await waitFor(() => {
      expect(useAppStore.getState().initialized).toBe(true);
    });

    expect(screen.getByTestId('app-titlebar')).toBeInTheDocument();
    expect(screen.getByTestId('app-sidebar')).toBeInTheDocument();
    expect(screen.getByTestId('chat-viewport')).toBeInTheDocument();
    expect(screen.queryByTestId('ram-saved-counter')).not.toBeInTheDocument();
    expect(screen.queryByTestId('btn-titlebar-help')).not.toBeInTheDocument();
    expect(setBoundsSpy).toHaveBeenCalled();

    // First-time split hint is visible on Work workspace (>=2 services, single pane)
    expect(screen.getByTestId('split-view-hint')).toHaveTextContent('Shift+click để xem cạnh nhau');

    const workWs = useAppStore.getState().config.workspaces[0];
    const personalWs = useAppStore.getState().config.workspaces[1];

    // Switch to Personal workspace (1 service) and open WorkspacePopover via right-click
    await user.click(screen.getByTestId(`workspace-btn-${personalWs.id}`));
    expect(screen.getByTestId(`workspace-btn-${personalWs.id}`)).toHaveAttribute(
      'aria-current',
      'page',
    );

    fireEvent.contextMenu(screen.getByTestId(`workspace-btn-${personalWs.id}`));
    expect(screen.getByTestId('workspace-popover')).toBeInTheDocument();
    await user.click(screen.getByTestId('btn-workspace-mute'));
    expect(getActiveWorkspace(useAppStore.getState().config)?.isMuted).toBe(true);
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(screen.queryByTestId('workspace-popover')).not.toBeInTheDocument();

    // Inline + button creates a new workspace
    await user.click(screen.getByTestId('btn-add-workspace'));
    await user.type(screen.getByTestId('input-new-workspace-name'), 'Khách hàng');
    await user.click(screen.getByTestId('btn-confirm-add-workspace'));
    const createdWs = useAppStore.getState().config.workspaces.find((w) => w.name === 'Khách hàng');
    expect(createdWs).toBeDefined();

    // Delete newly created workspace via WorkspacePopover 2-step confirm
    if (createdWs) {
      await user.click(screen.getByTestId(`workspace-options-btn-${createdWs.id}`));
      await user.click(screen.getByTestId('btn-delete-workspace'));
      expect(screen.getByTestId('ws-delete-confirm-box')).toHaveTextContent('Xóa Khách hàng?');
      await user.click(screen.getByTestId('btn-confirm-delete-workspace'));
      expect(useAppStore.getState().config.workspaces.some((w) => w.id === createdWs.id)).toBe(
        false,
      );
    }

    // Switch back to Work workspace (has 3 services) and open 4-shape TileLayoutPopover
    await user.click(screen.getByTestId(`workspace-btn-${workWs.id}`));
    const wsServices = getWorkspaceServices(useAppStore.getState().config, workWs.id);
    expect(wsServices.length).toBeGreaterThanOrEqual(2);

    await user.click(screen.getByTestId('btn-layout-popover'));
    expect(screen.getByTestId('tile-layout-popover')).toBeInTheDocument();
    expect(screen.getByTestId('layout-option-single')).toBeInTheDocument();
    expect(screen.getByTestId('layout-option-2-col')).toBeInTheDocument();
    expect(screen.getByTestId('layout-option-3-col')).toBeInTheDocument();
    expect(screen.getByTestId('layout-option-2-top-1-bottom')).toBeInTheDocument();

    await user.click(screen.getByTestId('layout-option-2-col'));
    expect(screen.getByTestId('split-view-divider')).toBeInTheDocument();
    expect(screen.getByTestId('select-split-service')).toBeInTheDocument();
    // Split hint auto-dismisses when split view activates
    expect(screen.queryByTestId('split-view-hint')).not.toBeInTheDocument();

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

    // Change split service selector & swap panes inside popover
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

    // Activate 2-top-1-bottom layout and verify all 3 panes
    await user.click(screen.getByTestId('layout-option-2-top-1-bottom'));
    expect(getActiveWorkspace(useAppStore.getState().config)?.tileLayout).toBe('2-top-1-bottom');
    expect(screen.getByTestId('primary-pane')).toBeInTheDocument();
    expect(screen.getByTestId('split-pane')).toBeInTheDocument();
    expect(screen.getByTestId('tertiary-pane')).toBeInTheDocument();

    // Close layout popover with Escape
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(screen.queryByTestId('tile-layout-popover')).not.toBeInTheDocument();

    // Shift+Click right split service returns to single pane
    const splitId = getActiveWorkspace(useAppStore.getState().config)?.splitServiceId;
    if (splitId) {
      fireEvent.click(screen.getByTestId(`service-icon-${splitId}`), { shiftKey: true });
    }
  });

  test('covers readable/collapsible/draggable Sidebar, clean badges, context menu, zoom, compact lock & downloads', async () => {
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

    // Expanded 200px sidebar displays readable service names without tooltips
    expect(screen.getByTestId('app-sidebar')).toHaveClass('w-[200px]');
    expect(screen.getByTestId(`service-icon-${primary.id}`)).toHaveTextContent(primary.name);

    // Collapse & expand sidebar
    await user.click(screen.getByTestId('btn-toggle-sidebar'));
    expect(screen.getByTestId('app-sidebar')).toHaveClass('w-[64px]');
    expect(useAppStore.getState().config.settings.sidebarCollapsed).toBe(true);
    await user.click(screen.getByTestId('btn-toggle-sidebar'));
    expect(screen.getByTestId('app-sidebar')).toHaveClass('w-[200px]');

    // Drag-to-reorder services persists order 0..N-1
    const firstRow = screen.getByTestId(`service-icon-${primary.id}`).closest('[draggable="true"]');
    const secondRow = screen
      .getByTestId(`service-icon-${secondary.id}`)
      .closest('[draggable="true"]');
    expect(firstRow).toBeTruthy();
    expect(secondRow).toBeTruthy();
    if (firstRow && secondRow) {
      fireEvent.dragStart(firstRow);
      fireEvent.dragOver(secondRow);
      fireEvent.drop(secondRow);
      const reordered = getWorkspaceServices(useAppStore.getState().config, activeWs.id);
      expect(reordered[0].id).toBe(secondary.id);
      expect(reordered[1].id).toBe(primary.id);
    }

    // Push badges, active audio dot, and completed download into store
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

    expect(screen.getByTestId(`service-audio-dot-${primary.id}`)).toBeInTheDocument();
    expect(screen.getByTestId('partition-label')).toHaveAttribute(
      'title',
      expect.stringContaining(`persist:service_${primary.id}`),
    );
    expect(screen.getByTestId('latest-download-info')).toHaveTextContent('report.pdf');

    await user.click(screen.getByRole('button', { name: 'Mở tệp' }));
    expect(openFileSpy).toHaveBeenCalledWith('dl-1');

    await user.click(screen.getByRole('button', { name: 'Mở thư mục' }));
    expect(showInFolderSpy).toHaveBeenCalledWith('dl-1');

    // Zoom -, editable %, and + controls
    await user.click(screen.getByTestId('btn-zoom-in'));
    expect(screen.getByTestId('input-zoom-percent')).toHaveValue('110%');

    const zoomInput = screen.getByTestId('input-zoom-percent');
    await user.clear(zoomInput);
    await user.type(zoomInput, '125{Enter}');
    expect(
      useAppStore.getState().config.services.find((s) => s.id === primary.id)?.zoomFactor,
    ).toBe(1.25);

    await user.click(screen.getByTestId('btn-zoom-out'));
    expect(screen.getByTestId('input-zoom-percent')).toHaveValue('115%');

    // <700px compact lock toggle cycles auto -> compact -> desktop
    await user.click(screen.getByTestId('btn-toolbar-more'));
    await user.click(screen.getByTestId('btn-pane-compact-mode'));
    await user.click(screen.getByTestId('btn-toolbar-more'));
    expect(
      useAppStore.getState().config.services.find((s) => s.id === primary.id)?.desktopPaneMode,
    ).toBe('compact');

    await user.click(screen.getByTestId('btn-service-mute'));
    expect(screen.getByTestId('btn-service-mute')).toHaveTextContent('Đã tắt tiếng');

    // Sleep & wake primary service
    await user.click(screen.getByTestId('btn-toolbar-more'));
    await user.click(screen.getByTestId('btn-service-sleep'));
    expect(screen.getByTestId(`hibernation-card-${primary.id}`)).toBeInTheDocument();
    await user.click(screen.getByTestId('btn-toolbar-more'));
    await user.click(screen.getByTestId('btn-service-sleep'));
    expect(screen.queryByTestId(`hibernation-card-${primary.id}`)).not.toBeInTheDocument();

    // Service context menu actions + 2-step delete confirmation
    fireEvent.contextMenu(screen.getByTestId(`service-icon-${secondary.id}`));
    expect(screen.getByTestId('service-context-menu')).toBeInTheDocument();
    await user.click(screen.getByRole('menuitem', { name: 'Xem cạnh nhau' }));
    expect(getActiveWorkspace(useAppStore.getState().config)?.splitServiceId).toBe(secondary.id);

    await user.click(screen.getByTestId(`service-menu-trigger-${primary.id}`));
    await user.click(screen.getByRole('menuitem', { name: 'Tải lại' }));
    expect(reloadSpy).toHaveBeenCalledWith(primary.id, false);

    await user.click(screen.getByTestId(`service-menu-trigger-${primary.id}`));
    await user.click(screen.getByRole('menuitem', { name: 'Đặt lại phiên' }));
    expect(resetSessionSpy).toHaveBeenCalledWith(primary.id);

    await user.click(screen.getByTestId(`service-menu-trigger-${secondary.id}`));
    await user.click(screen.getByRole('menuitem', { name: 'Xóa' }));
    expect(screen.getByTestId('service-context-menu')).toHaveTextContent(`Xóa ${secondary.name}?`);
    await user.click(screen.getByTestId('btn-confirm-context-delete'));
    expect(
      useAppStore.getState().config.services.find((s) => s.id === secondary.id),
    ).toBeUndefined();

    // Open Find-in-Page bar via toolbar button
    await user.click(screen.getByTestId('btn-find-toggle'));
    const findInput = screen.getByLabelText('Tìm trong trang đang mở');
    await user.type(findInput, 'hello{Enter}');
    await user.click(screen.getByLabelText('Kết quả trước'));
    await user.click(screen.getByLabelText('Kết quả tiếp theo'));
    fireEvent.keyDown(findInput, { key: 'Escape' });
    expect(screen.queryByTestId('find-in-page-bar')).not.toBeInTheDocument();
  });

  test('renders empty workspace state when workspace has no services', async () => {
    const user = userEvent.setup();
    setupBridgeWithSpies();
    render(<App />);
    await waitFor(() => expect(useAppStore.getState().initialized).toBe(true));

    await act(async () => {
      await useAppStore.getState().addWorkspace('Trống', '✨');
    });

    expect(screen.getByTestId('empty-workspace-state')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: /Thêm ứng dụng đầu tiên/i }));
    expect(screen.getByTestId('modal-service-catalog')).toBeInTheDocument();
  });

  test('responds to keyboard shortcuts (Ctrl+K, Ctrl+F, Ctrl+\\, Ctrl++/Ctrl+-/Ctrl+0, Ctrl+Shift+B/M/L, Ctrl+1..9)', async () => {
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

    // Ctrl++ / Ctrl+- / Ctrl+0 adjust zoom
    fireEvent.keyDown(window, { key: '=', ctrlKey: true });
    await waitFor(() => {
      expect(screen.getByTestId('input-zoom-percent')).toHaveValue('110%');
    });
    fireEvent.keyDown(window, { key: '0', ctrlKey: true });
    await waitFor(() => {
      expect(screen.getByTestId('input-zoom-percent')).toHaveValue('100%');
    });

    // Ctrl+\ toggles Split View
    fireEvent.keyDown(window, { key: '\\', ctrlKey: true });
    await waitFor(() => {
      expect(screen.getByTestId('split-view-divider')).toBeInTheDocument();
    });

    // Ctrl+Shift+M toggles DND badge in Titlebar; clicking DND badge turns it off
    fireEvent.keyDown(window, { key: 'M', ctrlKey: true, shiftKey: true });
    await waitFor(() => {
      expect(screen.getByTestId('titlebar-dnd-badge')).toHaveTextContent('Không làm phiền · Tắt');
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

  test('opens HelpModal via overflow menu & F1, captures preview snapshots behind overlays, and removes services', async () => {
    const user = userEvent.setup();
    const { setOverlaySpy, capturePreviewsSpy } = setupBridgeWithSpies();
    capturePreviewsSpy.mockResolvedValue({ 'svc-zalo-work': 'data:image/png;base64,AAA' });

    render(<App />);
    await waitFor(() => expect(useAppStore.getState().initialized).toBe(true));

    // 1) Sidebar "..." overflow menu -> HelpModal & F1
    await user.click(screen.getByTestId('btn-sidebar-more'));
    expect(screen.getByTestId('sidebar-more-menu')).toBeInTheDocument();
    await user.click(screen.getByTestId('btn-sidebar-help'));
    expect(screen.getByTestId('modal-help')).toBeInTheDocument();
    await waitFor(() => {
      expect(capturePreviewsSpy).toHaveBeenCalled();
      expect(setOverlaySpy).toHaveBeenLastCalledWith(true);
    });
    expect(screen.getByTestId('pane-preview-svc-zalo-work')).toBeInTheDocument();

    await user.click(screen.getByTestId('btn-close-help'));
    expect(screen.queryByTestId('modal-help')).not.toBeInTheDocument();

    fireEvent.keyDown(window, { key: 'F1' });
    expect(screen.getByTestId('modal-help')).toBeInTheDocument();
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(screen.queryByTestId('modal-help')).not.toBeInTheDocument();

    // 2) ContextToolbar inline 2-step Remove removes active service cleanly
    await user.click(screen.getByTestId('btn-toolbar-more'));
    await user.click(screen.getByTestId('btn-toolbar-remove-service'));
    await user.click(screen.getByTestId('btn-toolbar-confirm-remove'));
    expect(screen.queryByTestId('service-icon-svc-zalo-work')).not.toBeInTheDocument();

    // 3) Edit remaining service from toolbar and remove via ServiceCatalogModal
    await user.click(screen.getByTestId('btn-toolbar-more'));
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

    expect(screen.queryByTestId('active-service-ram')).not.toBeInTheDocument();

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

    await user.click(screen.getByTestId('btn-toolbar-more'));
    await user.click(screen.getByTestId('btn-service-sleep'));
    expect(screen.queryByTestId('active-service-ram')).not.toBeInTheDocument();
    expect(screen.getByTestId(`service-icon-${primaryId}`)).toHaveAttribute(
      'title',
      expect.stringContaining('· Đã giải phóng 142 MB'),
    );
    expect(screen.getByTestId(`hibernation-card-${primaryId}`)).toHaveTextContent('142 MB RAM');
  });

  test('renders quiet-hours moon indicator and hides unread badges during quiet hours', async () => {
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

    await act(async () => {
      await useAppStore.getState().setWorkspaceFocusOverride(workWs.id, 'force-quiet');
    });

    expect(screen.getByTestId(`ws-quiet-indicator-${workWs.id}`)).toHaveTextContent('🌙');
    expect(screen.queryByTestId(`ws-badge-direct-${workWs.id}`)).not.toBeInTheDocument();

    await act(async () => {
      await useAppStore.getState().setWorkspaceFocusOverride(workWs.id, 'force-active');
    });

    expect(screen.queryByTestId(`ws-quiet-indicator-${workWs.id}`)).not.toBeInTheDocument();
    expect(screen.getByTestId(`ws-badge-direct-${workWs.id}`)).toHaveTextContent('7');
  });

  test('persists split ratio once on mouseup, renders drag shield, loading shimmer, and sidebar drop line', async () => {
    const { bridge } = setupBridgeWithSpies();
    const saveSpy = jest.spyOn(bridge.config, 'save');
    render(<App />);
    await waitFor(() => expect(useAppStore.getState().initialized).toBe(true));

    const activeWs = getActiveWorkspace(useAppStore.getState().config)!;
    const wsServices = getWorkspaceServices(useAppStore.getState().config, activeWs.id);

    // Loading state shows both non-occluded toolbar bar and viewport shimmer
    act(() => {
      useAppStore.setState({ loadingServiceIds: { [wsServices[0].id]: true } });
    });
    expect(screen.getByTestId('toolbar-loading-bar')).toBeInTheDocument();
    expect(screen.getByTestId(`pane-loading-${wsServices[0].id}`)).toBeInTheDocument();

    act(() => {
      useAppStore.setState({ loadingServiceIds: {} });
    });
    expect(screen.queryByTestId('toolbar-loading-bar')).not.toBeInTheDocument();

    // Sidebar drag-over & drag-leave displays and clears drop target line
    const firstRow = screen.getByTestId(`service-icon-${wsServices[0].id}`).parentElement!;
    const secondRow = screen.getByTestId(`service-icon-${wsServices[1].id}`).parentElement!;
    fireEvent.dragStart(firstRow);
    fireEvent.dragOver(secondRow);
    expect(screen.getByTestId(`service-drop-indicator-${wsServices[1].id}`)).toBeInTheDocument();
    fireEvent.dragLeave(secondRow);
    expect(
      screen.queryByTestId(`service-drop-indicator-${wsServices[1].id}`),
    ).not.toBeInTheDocument();
    fireEvent.dragEnd(firstRow);

    // Split divider drag previews in memory without calling config.save until mouseup
    await act(async () => {
      await useAppStore.getState().setTileLayout('2-col', activeWs.id);
    });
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
    saveSpy.mockClear();
    const divider = screen.getByTestId('split-view-divider');
    fireEvent.mouseDown(divider, { clientX: 500 });
    expect(screen.getByTestId('split-drag-shield')).toBeInTheDocument();
    fireEvent.mouseMove(window, { clientX: 550 });
    fireEvent.mouseMove(window, { clientX: 620 });
    expect(saveSpy).not.toHaveBeenCalled();
    expect(getActiveWorkspace(useAppStore.getState().config)?.splitRatio).toBeCloseTo(0.62, 2);

    fireEvent.mouseUp(window);
    expect(screen.queryByTestId('split-drag-shield')).not.toBeInTheDocument();
    expect(saveSpy).toHaveBeenCalledTimes(1);

    // Secondary vertical split divider drag also previews in memory and persists once on mouseup
    if (wsServices.length >= 3) {
      await act(async () => {
        await useAppStore.getState().setTileLayout('main-left-2', activeWs.id);
      });
      saveSpy.mockClear();
      const secDivider = screen.getByTestId('secondary-split-divider');
      fireEvent.mouseDown(secDivider, { clientY: 300 });
      fireEvent.mouseMove(window, { clientY: 240 });
      expect(saveSpy).not.toHaveBeenCalled();
      expect(getActiveWorkspace(useAppStore.getState().config)?.secondarySplitRatio).toBeCloseTo(
        0.4,
        2,
      );
      fireEvent.mouseUp(window);
      expect(saveSpy).toHaveBeenCalledTimes(1);
    }
  });

  test('shows clickable Titlebar update pill and opens Settings Updates tab on open-updates command', async () => {
    const user = userEvent.setup();
    setupBridgeWithSpies();
    render(<App />);
    await waitFor(() => expect(useAppStore.getState().initialized).toBe(true));

    expect(screen.queryByTestId('btn-titlebar-update')).not.toBeInTheDocument();

    act(() => {
      useAppStore.setState({
        updaterStatus: {
          state: 'available',
          currentVersion: '1.4.2',
          availableVersion: '1.4.3',
          progressPercent: null,
          message: 'Version 1.4.3 is available.',
          checkedAt: new Date().toISOString(),
        },
      });
    });

    const pill = screen.getByTestId('btn-titlebar-update');
    expect(pill).toHaveTextContent(/v1\.4\.3/);
    await user.click(pill);
    expect(screen.getByTestId('modal-settings')).toBeInTheDocument();
    expect(screen.getByTestId('btn-download-update')).toBeInTheDocument();

    // Downloading state shows progress bar in Settings and percentage in Titlebar pill
    act(() => {
      useAppStore.setState({
        updaterStatus: {
          state: 'downloading',
          currentVersion: '1.4.2',
          availableVersion: '1.4.3',
          progressPercent: 48,
          message: 'Downloading update (48%)...',
          checkedAt: new Date().toISOString(),
        },
      });
    });
    expect(screen.getByTestId('updater-progress-bar')).toBeInTheDocument();
    expect(screen.getByTestId('btn-titlebar-update')).toHaveTextContent(/48%/);

    // Closing Settings and dispatching open-updates reopens directly on Updates tab
    act(() => {
      useAppStore.getState().closeModal();
    });
    expect(screen.queryByTestId('modal-settings')).not.toBeInTheDocument();
    await act(async () => {
      await useAppStore.getState().handleShortcutCommand('open-updates');
    });
    expect(screen.getByTestId('modal-settings')).toBeInTheDocument();
    expect(screen.getByTestId('btn-check-updates')).toBeInTheDocument();
  });

  test('jumpToNotification preserves split view and sibling pane when clicking secondary notification', async () => {
    const { bridge } = setupBridgeWithSpies();
    const activateSpy = jest.spyOn(bridge.views, 'activate');
    render(<App />);
    await waitFor(() => expect(useAppStore.getState().initialized).toBe(true));

    const activeWs = getActiveWorkspace(useAppStore.getState().config)!;
    const wsServices = getWorkspaceServices(useAppStore.getState().config, activeWs.id);

    await act(async () => {
      await useAppStore.getState().setTileLayout('2-col', activeWs.id);
    });
    const splitBefore = getActiveWorkspace(useAppStore.getState().config)!;
    expect(splitBefore.activeServiceId).toBe(wsServices[0].id);
    expect(splitBefore.splitServiceId).toBe(wsServices[1].id);

    activateSpy.mockClear();
    await act(async () => {
      await useAppStore.getState().jumpToNotification({
        id: 'notif-split-1',
        serviceId: wsServices[1].id,
        workspaceId: activeWs.id,
        serviceName: wsServices[1].name,
        title: 'New message',
        body: 'Ping',
        timestamp: new Date().toISOString(),
        read: false,
      });
    });

    const splitAfter = getActiveWorkspace(useAppStore.getState().config)!;
    expect(splitAfter.tileLayout).toBe('2-col');
    expect(splitAfter.activeServiceId).toBe(wsServices[0].id);
    expect(splitAfter.splitServiceId).toBe(wsServices[1].id);
    expect(activateSpy).toHaveBeenLastCalledWith(wsServices[0].id, wsServices[1].id, null);
  });

  test('renders DisplayMediaPickerModal, switches tabs, toggles audio, and submits or cancels cleanly', async () => {
    const user = userEvent.setup();
    const { bridge } = setupBridgeWithSpies();
    const respondSpy = jest.fn(async () => true);
    bridge.displayMedia = { respond: respondSpy };

    render(<App />);
    await waitFor(() => expect(useAppStore.getState().initialized).toBe(true));

    act(() => {
      useAppStore.setState({
        activeModal: 'displayMediaPicker',
        displayMediaRequest: {
          requestId: 'req-share-1',
          serviceName: 'Microsoft Teams',
          origin: 'https://teams.cloud.microsoft',
          audioRequested: true,
          supportsSystemAudio: true,
          sources: [
            {
              id: 'screen:1:0',
              name: 'Monitor 1',
              kind: 'screen',
              thumbnailDataUrl: 'data:image/png;base64,AAA',
              appIconDataUrl: null,
              displayId: '1',
            },
            {
              id: 'window:7:0',
              name: 'VS Code',
              kind: 'window',
              thumbnailDataUrl: 'data:image/png;base64,BBB',
              appIconDataUrl: 'data:image/png;base64,CCC',
              displayId: '',
            },
          ],
        },
      });
    });

    expect(screen.getByTestId('modal-display-media-picker')).toBeInTheDocument();
    expect(screen.getByTestId('display-source-screen:1:0')).toBeInTheDocument();
    expect(screen.getByTestId('toggle-share-system-audio')).toBeChecked();

    await user.click(screen.getByTestId('tab-share-window'));
    expect(screen.getByTestId('display-source-window:7:0')).toBeInTheDocument();
    await user.click(screen.getByTestId('tab-share-screen'));
    await user.click(screen.getByTestId('tab-share-window'));
    await user.click(screen.getByTestId('toggle-share-system-audio'));
    expect(screen.getByTestId('toggle-share-system-audio')).not.toBeChecked();
    await user.click(screen.getByTestId('toggle-share-system-audio'));
    await user.click(screen.getByTestId('display-source-window:7:0'));
    await user.click(screen.getByTestId('btn-display-media-share'));

    expect(respondSpy).toHaveBeenCalledWith({
      requestId: 'req-share-1',
      sourceId: 'window:7:0',
      shareAudio: true,
    });
    expect(screen.queryByTestId('modal-display-media-picker')).not.toBeInTheDocument();

    // Double-click source confirms immediately even without thumbnail
    act(() => {
      useAppStore.setState({
        activeModal: 'displayMediaPicker',
        displayMediaRequest: {
          requestId: 'req-share-2',
          serviceName: 'Google Meet',
          origin: 'https://meet.google.com',
          audioRequested: false,
          supportsSystemAudio: false,
          sources: [
            {
              id: 'screen:1:0',
              name: 'Monitor 1',
              kind: 'screen',
              thumbnailDataUrl: '',
              appIconDataUrl: null,
              displayId: '1',
            },
          ],
        },
      });
    });
    expect(screen.queryByTestId('toggle-share-system-audio')).not.toBeInTheDocument();
    await user.dblClick(screen.getByTestId('display-source-screen:1:0'));
    expect(respondSpy).toHaveBeenLastCalledWith({
      requestId: 'req-share-2',
      sourceId: 'screen:1:0',
      shareAudio: false,
    });

    // Empty source list + Cancel button and Escape cancel cleanly
    act(() => {
      useAppStore.setState({
        activeModal: 'displayMediaPicker',
        displayMediaRequest: {
          requestId: 'req-share-3',
          serviceName: 'Zalo',
          origin: 'https://chat.zalo.me',
          audioRequested: false,
          supportsSystemAudio: true,
          sources: [],
        },
      });
    });
    expect(screen.getByTestId('btn-display-media-share')).toBeDisabled();
    await user.click(screen.getByTestId('btn-display-media-cancel'));
    expect(respondSpy).toHaveBeenLastCalledWith({
      requestId: 'req-share-3',
      sourceId: null,
      shareAudio: false,
    });

    act(() => {
      useAppStore.setState({
        activeModal: 'displayMediaPicker',
        displayMediaRequest: {
          requestId: 'req-share-4',
          serviceName: 'Google Meet',
          origin: 'https://meet.google.com',
          audioRequested: false,
          supportsSystemAudio: true,
          sources: [
            {
              id: 'screen:1:0',
              name: 'Monitor 1',
              kind: 'screen',
              thumbnailDataUrl: '',
              appIconDataUrl: null,
              displayId: '1',
            },
          ],
        },
      });
    });
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(respondSpy).toHaveBeenLastCalledWith({
      requestId: 'req-share-4',
      sourceId: null,
      shareAudio: false,
    });
  });
});
