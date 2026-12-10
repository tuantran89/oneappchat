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

    // Toggle Android LAN QR Sync card, start pairing, copy pairing JSON, and stop
    await user.click(screen.getByTestId('btn-toggle-lan-card'));
    expect(screen.getByTestId('lan-pairing-panel')).toBeInTheDocument();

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
  });
});
