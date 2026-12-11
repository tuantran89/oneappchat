import '@testing-library/jest-dom';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createDefaultConfig, type OneChatApi } from '@onechat/shared';
import { App } from '../App';
import { createMemoryBridge, resetFallbackBridge } from '../lib/bridge';
import { getActiveWorkspace, useAppStore } from '../stores/useAppStore';

function setupApp(): {
  bridge: OneChatApi;
  setOverlaySpy: jest.SpyInstance;
  startDragSpy: jest.SpyInstance;
  pasteSpy: jest.SpyInstance;
  copySpy: jest.SpyInstance;
  insertTextSpy: jest.SpyInstance;
} {
  const initial = createDefaultConfig();
  const bridge = createMemoryBridge(initial);
  const setOverlaySpy = jest.spyOn(bridge.views, 'setOverlayActive');
  const startDragSpy = jest.spyOn(bridge.shelf, 'startDrag');
  const pasteSpy = jest.spyOn(bridge.shelf, 'pasteToService');
  const copySpy = jest.spyOn(bridge.shelf, 'copyToClipboard');
  const insertTextSpy = jest.spyOn(bridge.views, 'insertText');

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
    loginQrSnapshot: null,
    loginQrLoading: false,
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
    editingServiceId: null,
    findBarOpen: false,
    findQuery: '',
    toastMessage: null,
  });

  return { bridge, setOverlaySpy, startDragSpy, pasteSpy, copySpy, insertTextSpy };
}

describe('Drawers, Modals & Privacy Overlays', () => {
  afterEach(() => {
    delete window.onechat;
    jest.restoreAllMocks();
  });

  test('SharedShelfDrawer supports drag/drop, thumbnail, copy, paste, remove, clear', async () => {
    const user = userEvent.setup();
    const { bridge, startDragSpy, copySpy, pasteSpy } = setupApp();
    const addLocalFilesSpy = jest.spyOn(bridge.shelf, 'addLocalFiles');

    render(<App />);
    await waitFor(() => expect(useAppStore.getState().initialized).toBe(true));

    await user.click(screen.getByTestId('btn-toggle-split'));
    await user.click(screen.getByTestId('btn-drawer-shelf'));
    expect(screen.getByTestId('drawer-shelf')).toBeInTheDocument();

    const dropzone = screen.getByTestId('shelf-dropzone');
    fireEvent.dragOver(dropzone);
    fireEvent.dragLeave(dropzone);

    // Drop a local file onto dropzone
    const fakeFile = new File(['hello'], 'invoice.pdf', { type: 'application/pdf' });
    Object.defineProperty(fakeFile, 'path', { value: 'C:\\Temp\\invoice.pdf' });

    fireEvent.drop(dropzone, {
      dataTransfer: { files: [fakeFile] },
    });

    await waitFor(() => {
      expect(screen.getByText('invoice.pdf')).toBeInTheDocument();
    });

    // Also add a photo with thumbnail via file input and verify thumbnail rendering
    const photoFile = new File(['png'], 'screenshot.png', { type: 'image/png' });
    fireEvent.change(screen.getByLabelText(/Drop files here/i), {
      target: { files: [photoFile] },
    });

    await waitFor(() => {
      expect(screen.getByText('screenshot.png')).toBeInTheDocument();
    });

    // Simulate Electron 33+ sandboxed File without .path resolved via preload getPathForFile
    bridge.shelf.getPathForFile = jest.fn((file: File) =>
      file.name === 'electron33.png' ? 'C:\\Users\\OS\\Pictures\\electron33.png' : '',
    );
    const electron33File = new File(['png33'], 'electron33.png', { type: 'image/png' });
    fireEvent.change(screen.getByLabelText(/Drop files here/i), {
      target: { files: [electron33File] },
    });
    await waitFor(() => {
      expect(screen.getByText('electron33.png')).toBeInTheDocument();
    });

    // Virtual file with empty path shows guidance toast instead of passing bare filename
    const virtualFile = new File(['virtual'], 'clipboard-blob.png', { type: 'image/png' });
    fireEvent.change(screen.getByLabelText(/Drop files here/i), {
      target: { files: [virtualFile] },
    });
    expect(useAppStore.getState().toastMessage).toContain('Browse Local Files');

    // Native Browse Local Files button invokes addLocalFiles(undefined)
    await user.click(screen.getByTestId('btn-shelf-browse'));
    expect(addLocalFilesSpy).toHaveBeenCalledWith(undefined);

    act(() => {
      useAppStore.setState((state) => ({
        shelfItems: state.shelfItems.map((entry, idx) =>
          idx === 0 ? { ...entry, thumbnailDataUrl: 'data:image/png;base64,AAAA' } : entry,
        ),
      }));
    });

    const item = useAppStore.getState().shelfItems[0];
    expect(screen.getByAltText(item.fileName)).toBeInTheDocument();

    fireEvent.dragStart(screen.getByTestId(`shelf-item-${item.id}`));
    expect(startDragSpy).toHaveBeenCalledWith(item.id);

    await user.click(screen.getByTestId(`btn-shelf-copy-${item.id}`));
    expect(copySpy).toHaveBeenCalledWith(item.id);

    const activeWs = getActiveWorkspace(useAppStore.getState().config);
    await user.click(screen.getByTestId(`btn-shelf-paste-primary-${item.id}`));
    expect(pasteSpy).toHaveBeenCalledWith(item.id, activeWs?.activeServiceId);

    await user.click(screen.getByTestId(`btn-shelf-paste-split-${item.id}`));
    expect(pasteSpy).toHaveBeenCalledWith(item.id, activeWs?.splitServiceId);

    // Remove single item then clear remaining
    await user.click(screen.getByLabelText(`Remove ${item.fileName}`));
    await user.click(screen.getByTestId('btn-shelf-clear'));
    expect(useAppStore.getState().shelfItems).toHaveLength(0);

    // Toggle Android LAN QR Sync card: disabled by default until enabled in Settings
    await user.click(screen.getByTestId('btn-toggle-lan-card'));
    expect(screen.getByTestId('lan-pairing-panel')).toBeInTheDocument();
    expect(screen.getByTestId('lan-disabled-notice')).toHaveTextContent('LAN Sync is off');
    expect(screen.queryByTestId('btn-lan-start')).not.toBeInTheDocument();

    // Direct memory-bridge start is blocked while lanSyncEnabled is false
    expect((await bridge.lan!.start()).running).toBe(false);

    // Open Settings via gate button, enable LAN Sync, and return to Shared Shelf
    await user.click(screen.getByTestId('btn-open-settings-lan'));
    expect(screen.getByTestId('modal-settings')).toBeInTheDocument();
    expect(screen.queryByTestId('drawer-shelf')).not.toBeInTheDocument();

    const lanToggle = screen.getByTestId('toggle-lan-sync');
    expect(lanToggle).not.toBeChecked();
    await user.click(lanToggle);
    expect(lanToggle).toBeChecked();
    await user.click(screen.getByTestId('btn-close-settings'));

    await user.click(screen.getByTestId('btn-drawer-shelf'));
    await user.click(screen.getByTestId('btn-toggle-lan-card'));

    await user.click(screen.getByTestId('btn-lan-start'));
    await waitFor(() => {
      expect(screen.getByTestId('img-lan-qr')).toBeInTheDocument();
    });
    expect(screen.getByTestId('img-lan-qr').getAttribute('src')).toMatch(
      /^data:image\/svg\+xml;utf8,/,
    );
    expect(screen.getByTestId('lan-host-port')).toHaveTextContent('192.168.1.100:54321');
    expect(screen.getByTestId('lan-clients-count')).toHaveTextContent('0 connected');

    await user.click(screen.getByTestId('btn-lan-copy-json'));
    expect(useAppStore.getState().toastMessage).toContain('LAN pairing JSON copied');

    // Disabling LAN Sync in Settings while running stops the memory-bridge server
    await user.click(screen.getByTestId('btn-settings'));
    await user.click(screen.getByTestId('toggle-lan-sync'));
    await waitFor(() => {
      expect(useAppStore.getState().lanStatus.running).toBe(false);
    });
    await user.click(screen.getByTestId('toggle-lan-sync'));
    await user.click(screen.getByTestId('btn-close-settings'));

    await user.click(screen.getByTestId('btn-lan-start'));
    await waitFor(() => {
      expect(screen.getByTestId('img-lan-qr')).toBeInTheDocument();
    });

    await user.click(screen.getByTestId('btn-lan-stop'));
    await waitFor(() => {
      expect(screen.queryByTestId('img-lan-qr')).not.toBeInTheDocument();
    });
  });

  test('NotificationDrawer filters unread, jumps to service, marks read, and clears', async () => {
    const user = userEvent.setup();
    setupApp();

    render(<App />);
    await waitFor(() => expect(useAppStore.getState().initialized).toBe(true));

    const targetService = useAppStore.getState().config.services[1];
    act(() => {
      useAppStore.setState({
        notifications: [
          {
            id: 'n-1',
            serviceId: targetService.id,
            workspaceId: targetService.workspaceId,
            serviceName: targetService.name,
            title: 'Alice',
            body: 'Check the attached mockups',
            timestamp: new Date().toISOString(),
            read: false,
          },
          {
            id: 'n-2',
            serviceId: targetService.id,
            workspaceId: targetService.workspaceId,
            serviceName: targetService.name,
            title: 'Bob',
            body: 'Old message',
            timestamp: new Date().toISOString(),
            read: true,
          },
        ],
      });
    });

    await user.click(screen.getByTestId('btn-drawer-notifications'));
    expect(screen.getByTestId('drawer-notifications')).toBeInTheDocument();

    await user.click(screen.getByLabelText('Unread only'));
    expect(screen.getByText('Alice')).toBeInTheDocument();
    expect(screen.queryByText('Bob')).not.toBeInTheDocument();

    await user.click(screen.getByTestId('notif-item-n-1'));
    expect(getActiveWorkspace(useAppStore.getState().config)?.activeServiceId).toBe(
      targetService.id,
    );

    await user.click(screen.getByTestId('btn-notif-mark-read'));
    await user.click(screen.getByTestId('btn-notif-clear'));
    expect(useAppStore.getState().notifications).toHaveLength(0);
  });

  test('SnippetsDrawer adds, inserts into active chat, and deletes snippets', async () => {
    const user = userEvent.setup();
    const { insertTextSpy } = setupApp();

    render(<App />);
    await waitFor(() => expect(useAppStore.getState().initialized).toBe(true));

    await user.click(screen.getByTestId('btn-drawer-snippets'));
    expect(screen.getByTestId('drawer-snippets')).toBeInTheDocument();

    // Empty submit does nothing
    await user.click(screen.getByTestId('btn-add-snippet'));

    await user.type(screen.getByTestId('input-snippet-title'), 'Standup');
    await user.type(screen.getByTestId('input-snippet-content'), 'Joining in 2 mins!');
    await user.click(screen.getByTestId('btn-add-snippet'));

    const created = useAppStore.getState().config.snippets.find((s) => s.title === 'Standup');
    expect(created).toBeDefined();
    if (!created) return;

    await user.click(screen.getByTestId(`btn-insert-snippet-${created.id}`));
    expect(insertTextSpy).toHaveBeenCalledWith(expect.any(String), 'Joining in 2 mins!');

    await user.click(screen.getByLabelText('Delete snippet Standup'));
    expect(useAppStore.getState().config.snippets.find((s) => s.id === created.id)).toBeUndefined();
  });

  test('QuickSwitcher searches services, workspaces, commands & handles empty results', async () => {
    const user = userEvent.setup();
    const { setOverlaySpy } = setupApp();

    render(<App />);
    await waitFor(() => expect(useAppStore.getState().initialized).toBe(true));

    await user.click(screen.getByTestId('btn-quick-switcher'));
    expect(screen.getByTestId('modal-quick-switcher')).toBeInTheDocument();
    expect(setOverlaySpy).toHaveBeenCalledWith(true);

    // Search with no matches
    const searchInput = screen.getByTestId('input-quick-switcher');
    await user.type(searchInput, 'zzzz-nonexistent');
    expect(screen.getByText('No matching chats or commands.')).toBeInTheDocument();

    // Run a service item
    await user.clear(searchInput);
    const firstSvc = useAppStore.getState().config.services[0];
    await user.click(screen.getByTestId(`switcher-item-svc:${firstSvc.id}`));
    expect(screen.queryByTestId('modal-quick-switcher')).not.toBeInTheDocument();

    // Reopen and run command items
    await user.click(screen.getByTestId('btn-quick-switcher'));
    await user.click(screen.getByTestId('switcher-item-cmd:shelf'));
    expect(screen.getByTestId('drawer-shelf')).toBeInTheDocument();

    await user.click(screen.getByTestId('btn-quick-switcher'));
    await user.click(screen.getByTestId('switcher-item-cmd:split'));

    await user.click(screen.getByTestId('btn-quick-switcher'));
    await user.click(screen.getByTestId('switcher-item-cmd:dnd'));

    await user.click(screen.getByTestId('btn-quick-switcher'));
    await user.click(screen.getByTestId('switcher-item-cmd:blur'));
    expect(screen.getByTestId('overlay-privacy-blur')).toBeInTheDocument();
    await user.click(screen.getByTestId('btn-resume-privacy'));

    // Reopen and keyboard navigate to Settings
    await user.click(screen.getByTestId('btn-quick-switcher'));
    const nextInput = screen.getByTestId('input-quick-switcher');
    await user.type(nextInput, 'Settings');
    fireEvent.keyDown(nextInput, { key: 'ArrowDown' });
    fireEvent.keyDown(nextInput, { key: 'ArrowUp' });
    fireEvent.keyDown(nextInput, { key: 'Enter' });
    expect(screen.getByTestId('modal-settings')).toBeInTheDocument();
  });

  test('ServiceCatalogModal validates URL, adds new service, and edits existing service', async () => {
    const user = userEvent.setup();
    const { setOverlaySpy } = setupApp();

    render(<App />);
    await waitFor(() => expect(useAppStore.getState().initialized).toBe(true));

    await user.click(screen.getByTestId('btn-add-service'));
    expect(screen.getByTestId('modal-service-catalog')).toBeInTheDocument();
    expect(setOverlaySpy).toHaveBeenCalledWith(true);

    await user.click(screen.getByTestId('catalog-recipe-custom'));
    await user.clear(screen.getByTestId('input-service-name'));
    await user.type(screen.getByTestId('input-service-name'), 'Internal Chat');
    await user.clear(screen.getByTestId('input-service-url'));
    await user.type(screen.getByTestId('input-service-url'), 'ftp://invalid.example');
    await user.click(screen.getByTestId('btn-save-service'));

    expect(screen.getByTestId('service-catalog-error')).toHaveTextContent('https:// or http://');

    await user.clear(screen.getByTestId('input-service-url'));
    await user.type(screen.getByTestId('input-service-url'), 'https://chat.internal.example');
    fireEvent.change(screen.getByTestId('input-service-hibernation'), { target: { value: '25' } });
    fireEvent.change(screen.getByTestId('input-service-css'), {
      target: { value: 'body { font-size: 14px; }' },
    });
    await user.click(screen.getByTestId('btn-save-service'));

    await waitFor(() => {
      expect(screen.queryByTestId('modal-service-catalog')).not.toBeInTheDocument();
    });
    const created = useAppStore.getState().config.services.find((s) => s.name === 'Internal Chat');
    expect(created).toBeDefined();
    if (!created) return;

    // Open Edit mode for existing service and save updated name
    act(() => {
      useAppStore.getState().openModal('serviceCatalog', created.id);
    });
    expect(screen.getByText('Edit Internal Chat')).toBeInTheDocument();
    await user.clear(screen.getByTestId('input-service-name'));
    await user.type(screen.getByTestId('input-service-name'), 'Internal Chat v2');
    await user.click(screen.getByTestId('btn-save-service'));

    await waitFor(() => {
      expect(
        useAppStore.getState().config.services.some((s) => s.name === 'Internal Chat v2'),
      ).toBe(true);
    });
  });

  test('SettingsModal configures General, Workspaces, DND, Backup, and App Lock PIN', async () => {
    const user = userEvent.setup();
    const { setOverlaySpy } = setupApp();

    render(<App />);
    await waitFor(() => expect(useAppStore.getState().initialized).toBe(true));

    await user.click(screen.getByTestId('btn-settings'));
    expect(screen.getByTestId('modal-settings')).toBeInTheDocument();

    // General: Theme & all checkboxes
    await user.click(screen.getByTestId('btn-theme-light'));
    expect(document.documentElement.classList.contains('dark')).toBe(false);
    await user.click(screen.getByTestId('btn-theme-system'));
    await user.click(screen.getByTestId('btn-theme-dark'));
    expect(document.documentElement.classList.contains('dark')).toBe(true);

    await user.click(screen.getByLabelText('Minimize to System Tray on close'));
    await user.click(screen.getByLabelText('Launch OneChatApp on OS startup'));
    await user.click(screen.getByLabelText('Enable Spellcheck in chat inputs'));
    await user.click(screen.getByLabelText('Organize downloads into per-service subfolders'));
    const lanSyncCheckbox = screen.getByTestId('toggle-lan-sync');
    expect(lanSyncCheckbox).not.toBeChecked();
    await user.click(lanSyncCheckbox);
    expect(useAppStore.getState().config.settings.lanSyncEnabled).toBe(true);
    await user.click(lanSyncCheckbox);
    expect(useAppStore.getState().config.settings.lanSyncEnabled).toBe(false);

    // Workspaces tab: add, rename on blur, delete
    await user.click(screen.getByTestId('settings-tab-workspaces'));
    await user.type(screen.getByTestId('input-new-workspace'), 'Clients');
    await user.click(screen.getByTestId('btn-add-workspace'));
    expect(useAppStore.getState().config.workspaces.some((w) => w.name === 'Clients')).toBe(true);

    const renameInput = screen.getByLabelText('Rename Clients');
    fireEvent.change(renameInput, { target: { value: 'VIP Clients' } });
    fireEvent.blur(renameInput);
    expect(useAppStore.getState().config.workspaces.some((w) => w.name === 'VIP Clients')).toBe(
      true,
    );

    await user.click(screen.getByLabelText('Delete workspace VIP Clients'));
    expect(useAppStore.getState().config.workspaces.some((w) => w.name === 'VIP Clients')).toBe(
      false,
    );

    // Focus & DND tab: all presets
    await user.click(screen.getByTestId('settings-tab-focus'));
    await user.click(screen.getByTestId('btn-dnd-30m'));
    await user.click(screen.getByTestId('btn-dnd-1h'));
    await user.click(screen.getByTestId('btn-dnd-tomorrow'));
    expect(useAppStore.getState().config.settings.globalDnd).toBe(true);
    await user.click(screen.getByTestId('btn-dnd-off'));
    expect(useAppStore.getState().config.settings.globalDnd).toBe(false);

    // Backup tab: import failure before export, then export + import success
    await user.click(screen.getByTestId('settings-tab-backup'));
    await user.click(screen.getByTestId('btn-import-backup'));
    expect(screen.getByTestId('backup-feedback')).toHaveTextContent('Import failed');
    await user.click(screen.getByTestId('btn-export-backup'));
    expect(screen.getByTestId('backup-feedback')).toHaveTextContent('Backup exported');
    await user.click(screen.getByTestId('btn-import-backup'));
    expect(screen.getByTestId('backup-feedback')).toHaveTextContent('imported successfully');

    // App Lock Security tab: short PIN, mismatch, valid PIN, lock/unlock, disable PIN
    await user.click(screen.getByTestId('settings-tab-security'));
    await user.type(screen.getByTestId('input-set-pin'), '12');
    await user.click(screen.getByTestId('btn-enable-pin'));
    expect(screen.getByTestId('pin-feedback')).toHaveTextContent('at least 4');

    await user.clear(screen.getByTestId('input-set-pin'));
    await user.type(screen.getByTestId('input-set-pin'), '4321');
    await user.type(screen.getByTestId('input-confirm-pin'), '9999');
    await user.click(screen.getByTestId('btn-enable-pin'));
    expect(screen.getByTestId('pin-feedback')).toHaveTextContent('does not match');

    await user.clear(screen.getByTestId('input-confirm-pin'));
    await user.type(screen.getByTestId('input-confirm-pin'), '4321');
    await user.click(screen.getByTestId('btn-enable-pin'));
    await waitFor(() => {
      expect(screen.getByTestId('pin-feedback')).toHaveTextContent('saved successfully');
    });

    // Wrong PIN disable attempt
    await user.type(screen.getByTestId('input-current-pin'), '0000');
    await user.click(screen.getByTestId('btn-disable-pin'));
    expect(screen.getByTestId('pin-feedback')).toHaveTextContent('Incorrect current PIN');

    await user.click(screen.getByTestId('btn-close-settings'));

    // Lock the app and verify AppLockScreen + overlay suspension
    await user.click(screen.getByTestId('btn-lock-app'));
    expect(screen.getByTestId('overlay-app-lock')).toBeInTheDocument();
    expect(setOverlaySpy).toHaveBeenCalledWith(true);

    // Wrong PIN shows error
    await user.type(screen.getByTestId('input-unlock-pin'), '0000');
    await user.click(screen.getByTestId('btn-unlock-app'));
    expect(screen.getByTestId('unlock-error')).toBeInTheDocument();

    // Correct PIN unlocks app
    await user.type(screen.getByTestId('input-unlock-pin'), '4321');
    await user.click(screen.getByTestId('btn-unlock-app'));
    await waitFor(() => {
      expect(screen.queryByTestId('overlay-app-lock')).not.toBeInTheDocument();
    });

    // Disable PIN cleanly from Settings
    await user.click(screen.getByTestId('btn-settings'));
    await user.click(screen.getByTestId('settings-tab-security'));
    await user.type(screen.getByTestId('input-current-pin'), '4321');
    await user.click(screen.getByTestId('btn-disable-pin'));
    await waitFor(() => {
      expect(screen.getByTestId('pin-feedback')).toHaveTextContent('PIN disabled');
    });
  }, 15000);

  test('PhoneLinkModal opens from Link Phone button, captures & refreshes QR, and starts LAN pairing', async () => {
    const user = userEvent.setup();
    const { bridge, setOverlaySpy } = setupApp();
    const captureSpy = jest.spyOn(bridge.lan!, 'captureLoginQr');

    render(<App />);
    await waitFor(() => expect(useAppStore.getState().initialized).toBe(true));

    await user.click(screen.getByTestId('btn-toolbar-link-phone'));
    expect(screen.getByTestId('modal-phone-link')).toBeInTheDocument();
    expect(setOverlaySpy).toHaveBeenCalledWith(true);

    await waitFor(() => {
      expect(screen.getByTestId('img-desktop-login-qr')).toBeInTheDocument();
    });
    expect(captureSpy).toHaveBeenCalledTimes(1);

    // Refresh Service QR triggers another capture
    await user.click(screen.getByTestId('btn-refresh-login-qr'));
    await waitFor(() => {
      expect(captureSpy).toHaveBeenCalledTimes(2);
    });

    // Option 1 is gated off by default until LAN Sync is enabled in Settings
    expect(screen.getByTestId('phone-link-lan-disabled-notice')).toHaveTextContent(
      'LAN Sync is off',
    );
    expect(screen.queryByTestId('btn-phone-link-start-lan')).not.toBeInTheDocument();

    await user.click(screen.getByTestId('btn-open-settings-lan'));
    expect(screen.getByTestId('modal-settings')).toBeInTheDocument();
    await user.click(screen.getByTestId('toggle-lan-sync'));
    await user.click(screen.getByTestId('btn-close-settings'));

    await user.click(screen.getByTestId('btn-toolbar-link-phone'));
    expect(screen.getByTestId('modal-phone-link')).toBeInTheDocument();

    // Start LAN QR Pairing from Option 1 now that LAN Sync is enabled
    await user.click(screen.getByTestId('btn-phone-link-start-lan'));
    await waitFor(() => {
      expect(screen.getByTestId('img-phone-link-lan-qr')).toBeInTheDocument();
    });
    await user.click(screen.getByTestId('btn-phone-link-copy-lan'));
    expect(useAppStore.getState().toastMessage).toContain('LAN pairing JSON copied');

    await user.click(screen.getByTestId('btn-phone-link-stop-lan'));
    await waitFor(() => {
      expect(screen.queryByTestId('img-phone-link-lan-qr')).not.toBeInTheDocument();
    });

    // Close PhoneLinkModal
    await user.click(screen.getByTestId('btn-close-phone-link'));
    expect(screen.queryByTestId('modal-phone-link')).not.toBeInTheDocument();
  });

  test('SettingsModal manages Application Updates, Smart Hibernation, and Site Permissions', async () => {
    const user = userEvent.setup();
    const { bridge } = setupApp();
    const checkSpy = jest.spyOn(bridge.updater!, 'check');
    const downloadSpy = jest.spyOn(bridge.updater!, 'download');
    const installSpy = jest.spyOn(bridge.updater!, 'install');
    const revokeSpy = jest
      .spyOn(bridge.permissions!, 'revoke')
      .mockImplementation(async (origin, permission) =>
        useAppStore
          .getState()
          .originPermissions.filter(
            (item) => !(item.origin === origin && item.permission === permission),
          ),
      );
    const clearPermSpy = jest.spyOn(bridge.permissions!, 'clear');

    render(<App />);
    await waitFor(() => expect(useAppStore.getState().initialized).toBe(true));

    await user.click(screen.getByTestId('btn-settings'));

    // General: Auto-updates checkbox & Check for Updates workflow
    const autoUpdateToggle = screen.getByTestId('toggle-auto-updates');
    expect(autoUpdateToggle).not.toBeChecked();
    await user.click(autoUpdateToggle);
    expect(useAppStore.getState().config.settings.autoCheckUpdates).toBe(true);

    await user.click(screen.getByTestId('btn-check-updates'));
    expect(checkSpy).toHaveBeenCalledTimes(1);
    await waitFor(() => {
      expect(screen.getByTestId('updater-status-text')).toHaveTextContent('latest version');
    });

    // Simulate available -> download -> downloaded -> install
    act(() => {
      useAppStore.setState({
        updaterStatus: {
          state: 'available',
          currentVersion: '0.1.0',
          availableVersion: '0.2.0',
          progressPercent: null,
          message: null,
          checkedAt: new Date().toISOString(),
        },
      });
    });
    expect(screen.getByTestId('updater-status-text')).toHaveTextContent('v0.2.0 is available');
    await user.click(screen.getByTestId('btn-download-update'));
    expect(downloadSpy).toHaveBeenCalledTimes(1);

    act(() => {
      useAppStore.setState({
        updaterStatus: {
          state: 'downloaded',
          currentVersion: '0.1.0',
          availableVersion: '0.2.0',
          progressPercent: 100,
          message: null,
          checkedAt: new Date().toISOString(),
        },
      });
    });
    expect(screen.getByTestId('updater-status-text')).toHaveTextContent('ready to install');
    await user.click(screen.getByTestId('btn-install-update'));
    expect(installSpy).toHaveBeenCalledTimes(1);

    // Focus & DND: Smart Hibernation toggles, idle minutes, unread protection, recipe exemptions
    await user.click(screen.getByTestId('settings-tab-focus'));
    expect(screen.getByTestId('smart-hibernation-section')).toBeInTheDocument();

    const smartToggle = screen.getByTestId('toggle-smart-hibernation');
    expect(smartToggle).toBeChecked();
    await user.click(smartToggle);
    expect(useAppStore.getState().config.settings.smartHibernation?.enabled).toBe(false);
    await user.click(smartToggle);
    expect(useAppStore.getState().config.settings.smartHibernation?.enabled).toBe(true);

    fireEvent.change(screen.getByTestId('input-default-hibernation-mins'), {
      target: { value: '45' },
    });
    expect(useAppStore.getState().config.settings.smartHibernation?.defaultIdleMinutes).toBe(45);

    await user.click(screen.getByTestId('toggle-protect-unread'));
    expect(useAppStore.getState().config.settings.smartHibernation?.protectUnreadDirect).toBe(true);

    const zaloExemptBtn = screen.getByTestId('exempt-recipe-zalo');
    await user.click(zaloExemptBtn);
    expect(useAppStore.getState().config.settings.smartHibernation?.exemptRecipeIds).toContain(
      'zalo',
    );
    await user.click(zaloExemptBtn);
    expect(useAppStore.getState().config.settings.smartHibernation?.exemptRecipeIds).not.toContain(
      'zalo',
    );

    // Security & Lock: Site Permissions list, Revoke single, Clear All, and empty state
    await user.click(screen.getByTestId('settings-tab-security'));
    expect(screen.getByTestId('site-permissions-section')).toBeInTheDocument();
    expect(screen.getByText('No custom site permissions recorded yet.')).toBeInTheDocument();

    act(() => {
      useAppStore.setState({
        originPermissions: [
          {
            origin: 'https://chat.zalo.me',
            permission: 'media',
            decision: 'allow',
            updatedAt: new Date().toISOString(),
          },
          {
            origin: 'https://teams.cloud.microsoft',
            permission: 'clipboard-read',
            decision: 'deny',
            updatedAt: new Date().toISOString(),
          },
        ],
      });
    });

    expect(screen.getByText('https://chat.zalo.me')).toBeInTheDocument();
    const revokeButtons = screen.getAllByTestId('btn-revoke-permission');
    expect(revokeButtons).toHaveLength(2);
    await user.click(revokeButtons[0]);
    expect(revokeSpy).toHaveBeenCalledWith('https://chat.zalo.me', 'media');
    await waitFor(() => {
      expect(screen.queryByText('https://chat.zalo.me')).not.toBeInTheDocument();
    });

    await user.click(screen.getByTestId('btn-clear-permissions'));
    expect(clearPermSpy).toHaveBeenCalledTimes(1);
    await waitFor(() => {
      expect(screen.getByText('No custom site permissions recorded yet.')).toBeInTheDocument();
    });

    // Verify ServiceCatalogModal picks up smartHibernation.defaultIdleMinutes (45)
    await user.click(screen.getByTestId('btn-close-settings'));
    await user.click(screen.getByTestId('btn-add-service'));
    expect(screen.getByTestId('input-service-hibernation')).toHaveValue(45);
  });

  test('Command Center filters and executes snippet insertion, shelf file paste, and quick actions', async () => {
    const user = userEvent.setup();
    const { insertTextSpy, pasteSpy } = setupApp();

    render(<App />);
    await waitFor(() => expect(useAppStore.getState().initialized).toBe(true));

    // Stage a file on the shared shelf
    await act(async () => {
      await useAppStore.getState().addLocalFilesToShelf(['C:\\Temp\\diagram.png']);
    });
    const shelfItem = useAppStore.getState().shelfItems[0];
    expect(shelfItem).toBeDefined();

    // Open Command Center and filter to Snippet -> insert default snippet
    await user.click(screen.getByTestId('btn-quick-switcher'));
    await user.click(screen.getByTestId('cmd-filter-snippet'));
    const firstSnippet = useAppStore.getState().config.snippets[0];
    await user.click(screen.getByTestId(`switcher-item-snip:${firstSnippet.id}`));
    expect(insertTextSpy).toHaveBeenCalledWith(expect.any(String), firstSnippet.content);
    expect(screen.queryByTestId('modal-quick-switcher')).not.toBeInTheDocument();

    // Reopen Command Center, filter to File -> paste shelf item into active service
    await user.click(screen.getByTestId('btn-quick-switcher'));
    await user.click(screen.getByTestId('cmd-filter-file'));
    await user.click(screen.getByTestId(`switcher-item-file:${shelfItem.id}`));
    const activeServiceId = getActiveWorkspace(useAppStore.getState().config)?.activeServiceId;
    expect(pasteSpy).toHaveBeenCalledWith(shelfItem.id, activeServiceId);

    // Reopen Command Center, filter to Command -> mute active service & trigger 3-Pane tile layout
    await user.click(screen.getByTestId('btn-quick-switcher'));
    await user.click(screen.getByTestId('cmd-filter-command'));
    await user.click(screen.getByTestId('switcher-item-cmd:mute-active'));
    expect(
      useAppStore.getState().config.services.find((s) => s.id === activeServiceId)?.isMuted,
    ).toBe(true);

    await user.click(screen.getByTestId('btn-quick-switcher'));
    await user.click(screen.getByTestId('switcher-item-cmd:tile-3-pane'));
    expect(getActiveWorkspace(useAppStore.getState().config)?.tileLayout).toBe('3-col');

    // Reset to single pane, then Shift+Enter on Telegram in Command Center opens it in split pane
    await act(async () => {
      await useAppStore.getState().setTileLayout('single');
    });
    await user.click(screen.getByTestId('btn-quick-switcher'));
    await user.click(screen.getByTestId('cmd-filter-service'));
    const searchInput = screen.getByTestId('input-quick-switcher');
    await user.type(searchInput, 'Telegram');
    fireEvent.keyDown(searchInput, { key: 'Enter', shiftKey: true });
    await waitFor(() => {
      expect(getActiveWorkspace(useAppStore.getState().config)?.splitServiceId).toBe(
        'svc-telegram-work',
      );
    });
  });

  test('Settings & ServiceCatalogModal manage Shared Profiles, Per-App Proxy test, Work Hours & URL routing', async () => {
    const user = userEvent.setup();
    setupApp();

    render(<App />);
    await waitFor(() => expect(useAppStore.getState().initialized).toBe(true));

    // 1) Settings -> General: toggle internal URL routing
    await user.click(screen.getByTestId('btn-settings'));
    const internalRoutingToggle = screen.getByTestId('toggle-internal-url-routing');
    expect(internalRoutingToggle).toBeChecked();
    await user.click(internalRoutingToggle);
    expect(useAppStore.getState().config.settings.internalUrlRoutingEnabled).toBe(false);
    await user.click(internalRoutingToggle);
    expect(useAppStore.getState().config.settings.internalUrlRoutingEnabled).toBe(true);

    // 2) Settings -> Workspaces: create a Shared Session Profile
    await user.click(screen.getByTestId('settings-tab-workspaces'));
    expect(screen.getByTestId('session-profiles-section')).toBeInTheDocument();
    await user.type(screen.getByTestId('input-new-profile-name'), 'Corp SSO');
    await user.click(screen.getByTestId('btn-add-profile'));

    const createdProfile = (useAppStore.getState().config.profiles ?? []).find(
      (p) => p.name === 'Corp SSO',
    );
    expect(createdProfile).toBeDefined();
    if (!createdProfile) return;

    // 3) Settings -> Focus & DND: configure Workspace Work Hours & Focus Override
    await user.click(screen.getByTestId('settings-tab-focus'));
    expect(screen.getByTestId('workspace-work-hours-section')).toBeInTheDocument();
    const workWsId = useAppStore.getState().config.workspaces[0].id;
    await user.click(screen.getByTestId(`toggle-work-hours-${workWsId}`));
    await user.click(screen.getByTestId(`work-day-${workWsId}-0`));
    fireEvent.change(screen.getByTestId(`input-work-start-${workWsId}`), {
      target: { value: '08:30' },
    });
    fireEvent.change(screen.getByTestId(`input-work-end-${workWsId}`), {
      target: { value: '17:30' },
    });
    fireEvent.change(screen.getByTestId(`select-focus-override-${workWsId}`), {
      target: { value: 'force-quiet' },
    });
    const updatedWs = useAppStore.getState().config.workspaces.find((w) => w.id === workWsId);
    expect(updatedWs?.workSchedule?.enabled).toBe(true);
    expect(updatedWs?.workSchedule?.startTime).toBe('08:30');
    expect(updatedWs?.focusOverride).toBe('force-quiet');

    await user.click(screen.getByTestId('btn-close-settings'));

    // 4) ServiceCatalogModal: test Per-App Proxy (invalid & valid) and assign Shared Profile
    await user.click(screen.getByTestId('btn-add-service'));
    await user.click(screen.getByTestId('catalog-recipe-slack'));
    await user.click(screen.getByTestId('btn-toggle-proxy-section'));

    fireEvent.change(screen.getByTestId('select-proxy-mode'), { target: { value: 'custom' } });
    fireEvent.change(screen.getByTestId('select-proxy-protocol'), { target: { value: 'socks5' } });
    // Empty host -> Test Connection reports failure
    await user.click(screen.getByTestId('btn-test-proxy'));
    await waitFor(() => {
      expect(screen.getByTestId('proxy-test-feedback')).toHaveTextContent(
        'Invalid proxy host or port',
      );
    });

    // Valid host & port -> Test Connection succeeds with latency
    await user.type(screen.getByTestId('input-proxy-host'), '127.0.0.1');
    fireEvent.change(screen.getByTestId('input-proxy-port'), { target: { value: '1080' } });
    await user.click(screen.getByTestId('btn-test-proxy'));
    await waitFor(() => {
      expect(screen.getByTestId('proxy-test-feedback')).toHaveTextContent('Connected (38 ms)');
    });

    // Disable internal routing for this service and save with custom proxy
    await user.click(screen.getByTestId('toggle-service-internal-routing'));
    await user.click(screen.getByTestId('btn-save-service'));
    await waitFor(() => {
      expect(screen.queryByTestId('modal-service-catalog')).not.toBeInTheDocument();
    });

    const addedSlack = useAppStore.getState().config.services.find((s) => s.recipeId === 'slack');
    expect(addedSlack?.proxy).toMatchObject({
      mode: 'custom',
      protocol: 'socks5',
      host: '127.0.0.1',
      port: 1080,
    });
    expect(addedSlack?.disableInternalRouting).toBe(true);

    // Edit service and assign Named Shared Profile -> shows inherited proxy note
    if (!addedSlack) return;
    act(() => {
      useAppStore.getState().openModal('serviceCatalog', addedSlack.id);
    });
    fireEvent.change(screen.getByTestId('select-service-profile-mode'), {
      target: { value: 'custom-profile' },
    });
    expect(screen.getByTestId('select-service-profile-id')).toHaveValue(createdProfile.id);
    expect(screen.getByTestId('proxy-inherited-note')).toBeInTheDocument();
    await user.click(screen.getByTestId('btn-save-service'));

    await waitFor(() => {
      const updatedSlack = useAppStore
        .getState()
        .config.services.find((s) => s.id === addedSlack.id);
      expect(updatedSlack?.profileMode).toBe('custom-profile');
      expect(updatedSlack?.profileId).toBe(createdProfile.id);
    });

    // Deleting the profile in Settings resets the service back to private
    await user.click(screen.getByTestId('btn-settings'));
    await user.click(screen.getByTestId('settings-tab-workspaces'));
    await user.click(screen.getByTestId(`btn-delete-profile-${createdProfile.id}`));
    const resetSlack = useAppStore.getState().config.services.find((s) => s.id === addedSlack.id);
    expect(resetSlack?.profileMode).toBe('private');
    expect(resetSlack?.profileId).toBeNull();
  });

  test('Command Center executes SQLite FTS5 Search across messages, notifications, snippets & shelf', async () => {
    const user = userEvent.setup();
    const { bridge, insertTextSpy, pasteSpy } = setupApp();

    const searchSpy = jest.spyOn(bridge.search!, 'query').mockResolvedValue([
      {
        entityType: 'message',
        entityId: 'tg:tg-chat-1001:42',
        serviceId: 'svc-telegram-work',
        title: 'Product Team',
        preview: 'Alex: Ship the release build today',
        sourceLabel: 'telegram · Alex',
        timestamp: new Date().toISOString(),
        score: 1.1,
      },
      {
        entityType: 'notification',
        entityId: 'notif-99',
        serviceId: 'svc-teams-work',
        title: 'Sprint Review',
        preview: 'Release notes are ready',
        sourceLabel: 'Microsoft Teams',
        timestamp: new Date().toISOString(),
        score: 1.0,
      },
      {
        entityType: 'snippet',
        entityId: 'snip-brb',
        serviceId: null,
        title: 'Be right back',
        preview: 'On it—will follow up in a few minutes!',
        sourceLabel: 'Snippet',
        timestamp: new Date().toISOString(),
        score: 0.9,
      },
      {
        entityType: 'shelf',
        entityId: 'shelf-doc-1',
        serviceId: null,
        title: 'release-checklist.pdf',
        preview: 'file · Local File',
        sourceLabel: 'Local File',
        timestamp: new Date().toISOString(),
        score: 0.85,
      },
    ]);

    render(<App />);
    await waitFor(() => expect(useAppStore.getState().initialized).toBe(true));

    // Seed matching native thread so clicking message hit selects it
    act(() => {
      useAppStore.setState({
        nativeThreads: [
          {
            chatId: 'tg-chat-1001',
            connectorId: 'telegram',
            title: 'Product Team',
            unreadCount: 1,
            lastMessagePreview: 'Ship the release build today',
            lastTimestamp: new Date().toISOString(),
          },
        ],
      });
    });

    // 1) Filter by Search and select a message hit -> opens Unified Native Inbox on that thread
    await user.click(screen.getByTestId('btn-quick-switcher'));
    await user.click(screen.getByTestId('cmd-filter-search'));
    await user.type(screen.getByTestId('input-quick-switcher'), 'release');

    await waitFor(() => expect(searchSpy).toHaveBeenCalledWith('release', 20));
    await waitFor(() => {
      expect(
        screen.getByTestId('switcher-item-fts:message:tg:tg-chat-1001:42'),
      ).toBeInTheDocument();
    });

    await user.click(screen.getByTestId('switcher-item-fts:message:tg:tg-chat-1001:42'));
    expect(screen.queryByTestId('modal-quick-switcher')).not.toBeInTheDocument();
    expect(screen.getByTestId('drawer-native-inbox')).toBeInTheDocument();
    expect(useAppStore.getState().activeNativeChatId).toBe('tg-chat-1001');

    // 2) Select a notification hit -> switches active service
    await user.click(screen.getByTestId('btn-quick-switcher'));
    await user.click(screen.getByTestId('cmd-filter-search'));
    await user.type(screen.getByTestId('input-quick-switcher'), 'release');
    await waitFor(() => {
      expect(screen.getByTestId('switcher-item-fts:notification:notif-99')).toBeInTheDocument();
    });
    await user.click(screen.getByTestId('switcher-item-fts:notification:notif-99'));
    expect(getActiveWorkspace(useAppStore.getState().config)?.activeServiceId).toBe(
      'svc-teams-work',
    );

    // 3) Select a snippet FTS hit -> inserts snippet into active chat
    await user.click(screen.getByTestId('btn-quick-switcher'));
    await user.click(screen.getByTestId('cmd-filter-search'));
    await user.type(screen.getByTestId('input-quick-switcher'), 'release');
    await waitFor(() => {
      expect(screen.getByTestId('switcher-item-fts:snippet:snip-brb')).toBeInTheDocument();
    });
    await user.click(screen.getByTestId('switcher-item-fts:snippet:snip-brb'));
    expect(insertTextSpy).toHaveBeenCalledWith(
      'svc-teams-work',
      'On it—will follow up in a few minutes!',
    );

    // 4) Select a shelf FTS hit -> pastes item into active chat
    await user.click(screen.getByTestId('btn-quick-switcher'));
    await user.click(screen.getByTestId('cmd-filter-search'));
    await user.type(screen.getByTestId('input-quick-switcher'), 'release');
    await waitFor(() => {
      expect(screen.getByTestId('switcher-item-fts:shelf:shelf-doc-1')).toBeInTheDocument();
    });
    await user.click(screen.getByTestId('switcher-item-fts:shelf:shelf-doc-1'));
    expect(pasteSpy).toHaveBeenCalledWith('shelf-doc-1', 'svc-teams-work');
  });

  test('SharedShelfDrawer captures clipboard photo & BroadcastMediaModal sends to multiple chats', async () => {
    const user = userEvent.setup();
    const { bridge } = setupApp();
    const broadcastSpy = jest.spyOn(bridge.shelf, 'broadcastToServices');

    render(<App />);
    await waitFor(() => expect(useAppStore.getState().initialized).toBe(true));

    // When clipboard has no image, shows helpful toast
    jest.spyOn(bridge.shelf, 'captureClipboard').mockResolvedValueOnce(null);
    await user.click(screen.getByTestId('btn-drawer-shelf'));
    await user.click(screen.getByTestId('btn-shelf-capture-clipboard'));
    await waitFor(() => {
      expect(useAppStore.getState().toastMessage).toBe('No image found on clipboard.');
    });
    expect(screen.queryByTestId('modal-broadcast-media')).not.toBeInTheDocument();

    // Capturing a clipboard photo stages it and opens BroadcastMediaModal
    await user.click(screen.getByTestId('btn-shelf-capture-clipboard'));
    await waitFor(() => {
      expect(screen.getByTestId('modal-broadcast-media')).toBeInTheDocument();
    });
    const capturedItem = useAppStore.getState().broadcastShelfItem;
    expect(capturedItem).not.toBeNull();
    if (!capturedItem) return;

    // Confirm button disabled until at least one target service is checked
    expect(screen.getByTestId('btn-confirm-broadcast')).toBeDisabled();

    await user.click(screen.getByTestId('broadcast-target-svc-zalo-work'));
    await user.click(screen.getByTestId('broadcast-target-svc-telegram-work'));
    expect(screen.getByTestId('btn-confirm-broadcast')).toBeEnabled();

    await user.click(screen.getByTestId('btn-confirm-broadcast'));
    await waitFor(() => {
      expect(broadcastSpy).toHaveBeenCalledWith(capturedItem.id, [
        'svc-zalo-work',
        'svc-telegram-work',
      ]);
    });
    await waitFor(() => {
      expect(screen.queryByTestId('modal-broadcast-media')).not.toBeInTheDocument();
    });
    expect(useAppStore.getState().toastMessage).toContain('Broadcast media to 2 chats');

    // Opening Broadcast directly from a shelf card also works
    await user.click(screen.getByTestId(`btn-shelf-broadcast-${capturedItem.id}`));
    expect(screen.getByTestId('modal-broadcast-media')).toBeInTheDocument();
    await user.click(screen.getByTestId('btn-close-broadcast'));
    expect(screen.queryByTestId('modal-broadcast-media')).not.toBeInTheDocument();
  });

  test('UnifiedInboxDrawer connects Telegram, selects thread, sends reply, opens WebView & disconnects', async () => {
    const user = userEvent.setup();
    setupApp();

    render(<App />);
    await waitFor(() => expect(useAppStore.getState().initialized).toBe(true));

    await user.click(screen.getByTestId('btn-drawer-native-inbox'));
    expect(screen.getByTestId('drawer-native-inbox')).toBeInTheDocument();
    expect(screen.getByTestId('telegram-connector-form')).toBeInTheDocument();
    expect(screen.getByTestId('native-connector-status-badge')).toHaveTextContent('Disconnected');

    // Connect Telegram with bot token
    await user.type(screen.getByTestId('input-telegram-token'), '123456:TEST_BOT_TOKEN');
    await user.click(screen.getByTestId('btn-connect-telegram'));

    await waitFor(() => {
      expect(screen.getByTestId('native-connector-status-badge')).toHaveTextContent('Connected');
    });
    await waitFor(() => {
      expect(screen.getByTestId('native-thread-tg-chat-1001')).toBeInTheDocument();
    });

    // Select thread and send quick reply
    await user.click(screen.getByTestId('native-thread-tg-chat-1001'));
    await user.type(screen.getByTestId('input-native-reply'), 'On it right now!');
    await user.click(screen.getByTestId('btn-send-native-reply'));

    await waitFor(() => {
      expect(screen.getByTestId('drawer-native-inbox')).toHaveTextContent('On it right now!');
    });

    // 1-click Open WebView fallback selects Telegram service
    await user.click(screen.getByTestId('btn-native-open-webview'));
    expect(getActiveWorkspace(useAppStore.getState().config)?.activeServiceId).toBe(
      'svc-telegram-work',
    );

    // Reopen drawer and disconnect
    await user.click(screen.getByTestId('btn-drawer-native-inbox'));
    await user.click(screen.getByTestId('btn-disconnect-telegram'));
    await waitFor(() => {
      expect(screen.getByTestId('native-connector-status-badge')).toHaveTextContent('Disconnected');
    });
  });

  test('SettingsModal configures Global Media Capture Hotkey toggle and accelerator', async () => {
    const user = userEvent.setup();
    setupApp();

    render(<App />);
    await waitFor(() => expect(useAppStore.getState().initialized).toBe(true));

    await user.click(screen.getByTestId('btn-settings'));
    expect(screen.getByTestId('global-capture-section')).toBeInTheDocument();

    const captureToggle = screen.getByTestId('toggle-global-capture');
    expect(captureToggle).not.toBeChecked();
    await user.click(captureToggle);
    expect(captureToggle).toBeChecked();
    expect(useAppStore.getState().config.settings.globalCaptureEnabled).toBe(true);

    const hotkeyInput = screen.getByTestId('input-global-capture-hotkey');
    expect(hotkeyInput).toHaveValue('CommandOrControl+Shift+A');
    fireEvent.change(hotkeyInput, { target: { value: 'CommandOrControl+Alt+S' } });
    expect(useAppStore.getState().config.settings.globalCaptureHotkey).toBe(
      'CommandOrControl+Alt+S',
    );
  });
});
