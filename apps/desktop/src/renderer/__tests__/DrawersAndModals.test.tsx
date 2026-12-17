import '@testing-library/jest-dom';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createDefaultConfig, type OneChatApi } from '@onechat/shared';
import { App } from '../App';
import { createMemoryBridge, resetFallbackBridge } from '../lib/bridge';
import { getActiveWorkspace, useAppStore } from '../stores/useAppStore';

function setupApp(language: 'en' | 'vi' = 'vi'): {
  bridge: OneChatApi;
  setOverlaySpy: jest.SpyInstance;
  startDragSpy: jest.SpyInstance;
  pasteSpy: jest.SpyInstance;
  copySpy: jest.SpyInstance;
  insertTextSpy: jest.SpyInstance;
} {
  const initial = createDefaultConfig();
  initial.settings.language = language;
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

  return { bridge, setOverlaySpy, startDragSpy, pasteSpy, copySpy, insertTextSpy };
}

describe('Drawers, Modals & Privacy Overlays', () => {
  afterEach(() => {
    delete window.onechat;
    jest.restoreAllMocks();
  });

  test('changes language immediately and persists the choice', async () => {
    const user = userEvent.setup();
    const { bridge } = setupApp('en');
    render(<App />);
    await waitFor(() => expect(useAppStore.getState().initialized).toBe(true));
    expect(screen.getByTestId('btn-drawer-notifications')).toHaveAccessibleName('Notifications');
    expect(screen.getByTestId('btn-drawer-notifications')).toHaveTextContent('Notifications');
    expect(screen.getByTestId('btn-sidebar-more')).toHaveTextContent('More tools');
    expect(screen.getByTestId('btn-toolbar-more')).toHaveAccessibleName('More actions');
    await user.click(screen.getByTestId('btn-add-workspace'));
    expect(screen.getByTestId('btn-confirm-add-workspace')).toHaveTextContent('Add');
    fireEvent.keyDown(window, { key: 'Escape' });
    fireEvent.contextMenu(screen.getByTestId('service-icon-svc-zalo-work'));
    await user.click(screen.getByRole('menuitem', { name: 'Delete' }));
    expect(screen.getByTestId('service-context-menu')).toHaveTextContent('Delete Zalo?');
    fireEvent.keyDown(window, { key: 'Escape' });
    await act(async () => {
      useAppStore.getState().openModal('settings');
    });
    expect(screen.getByRole('dialog', { name: 'Settings' })).toBeInTheDocument();
    await user.click(screen.getByTestId('settings-tab-general'));
    expect(screen.getByRole('option', { name: 'Tiếng Việt' })).toHaveAttribute('lang', 'vi');
    await user.selectOptions(screen.getByTestId('setting-language'), 'vi');
    expect(screen.getByRole('dialog', { name: 'Cài đặt' })).toBeInTheDocument();
    expect(screen.getByTestId('btn-drawer-notifications')).toHaveAccessibleName('Thông báo');
    expect(screen.getByTestId('btn-toolbar-more')).toHaveAccessibleName('Thêm thao tác');
    await waitFor(async () => expect((await bridge.config.get()).settings.language).toBe('vi'));
    await user.selectOptions(screen.getByTestId('setting-language'), 'en');
    expect(screen.getByRole('dialog', { name: 'Settings' })).toBeInTheDocument();
    expect(screen.getByTestId('btn-drawer-notifications')).toHaveTextContent('Notifications');

    await act(async () => {
      await useAppStore.getState().handleShortcutCommand('set-language-vi');
    });
    expect(screen.getByTestId('setting-language')).toHaveValue('vi');
    expect((await bridge.config.get()).settings.language).toBe('vi');
    await act(async () => {
      await useAppStore.getState().handleShortcutCommand('set-language-en');
    });
    expect(screen.getByTestId('setting-language')).toHaveValue('en');
    expect((await bridge.config.get()).settings.language).toBe('en');
  });

  test('SharedShelfDrawer supports drag/drop, thumbnail, copy, paste, remove, clear & LAN QR', async () => {
    const user = userEvent.setup();
    const { bridge, startDragSpy, copySpy, pasteSpy } = setupApp();
    const addLocalFilesSpy = jest.spyOn(bridge.shelf, 'addLocalFiles');

    render(<App />);
    await waitFor(() => expect(useAppStore.getState().initialized).toBe(true));

    await act(async () => {
      await useAppStore.getState().toggleSplitView();
    });
    await user.click(screen.getByTestId('btn-drawer-shelf'));
    expect(screen.getByTestId('drawer-shelf')).toBeInTheDocument();

    const dropzone = screen.getByTestId('shelf-dropzone');
    fireEvent.dragOver(dropzone);
    fireEvent.dragLeave(dropzone);

    const fakeFile = new File(['hello'], 'invoice.pdf', { type: 'application/pdf' });
    Object.defineProperty(fakeFile, 'path', { value: 'C:\\Temp\\invoice.pdf' });

    fireEvent.drop(dropzone, {
      dataTransfer: { files: [fakeFile] },
    });

    await waitFor(() => {
      expect(screen.getByText('invoice.pdf')).toBeInTheDocument();
    });

    const photoFile = new File(['png'], 'screenshot.png', { type: 'image/png' });
    fireEvent.change(screen.getByLabelText(/Kéo thả tệp/i), {
      target: { files: [photoFile] },
    });

    await waitFor(() => {
      expect(screen.getByText('screenshot.png')).toBeInTheDocument();
    });

    bridge.shelf.getPathForFile = jest.fn((file: File) =>
      file.name === 'electron33.png' ? 'C:\\Users\\OS\\Pictures\\electron33.png' : '',
    );
    const electron33File = new File(['png33'], 'electron33.png', { type: 'image/png' });
    fireEvent.change(screen.getByLabelText(/Kéo thả tệp/i), {
      target: { files: [electron33File] },
    });
    await waitFor(() => {
      expect(screen.getByText('electron33.png')).toBeInTheDocument();
    });

    const virtualFile = new File(['virtual'], 'clipboard-blob.png', { type: 'image/png' });
    fireEvent.change(screen.getByLabelText(/Kéo thả tệp/i), {
      target: { files: [virtualFile] },
    });
    expect(useAppStore.getState().toastMessage).toContain('Chọn tệp từ máy');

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

    await user.click(screen.getByLabelText(`Xóa ${item.fileName}`));
    await user.click(screen.getByTestId('btn-shelf-clear'));
    expect(useAppStore.getState().shelfItems).toHaveLength(0);

    await user.click(screen.getByTestId('btn-toggle-lan-card'));
    expect(screen.getByTestId('lan-pairing-panel')).toBeInTheDocument();
    expect(screen.getByTestId('lan-disabled-notice')).toHaveTextContent('Đồng bộ LAN đang tắt');
    expect(screen.queryByTestId('btn-lan-start')).not.toBeInTheDocument();

    expect((await bridge.lan!.start()).running).toBe(false);

    await user.click(screen.getByTestId('btn-open-settings-lan'));
    expect(screen.getByTestId('modal-settings')).toBeInTheDocument();
    expect(screen.queryByTestId('drawer-shelf')).not.toBeInTheDocument();

    await user.click(screen.getByTestId('settings-tab-general'));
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
    expect(screen.getByTestId('lan-clients-count')).toHaveTextContent('0 thiết bị');

    await user.click(screen.getByTestId('btn-lan-copy-json'));
    expect(useAppStore.getState().toastMessage).toContain('ghép đôi LAN JSON');

    await user.click(screen.getByTestId('btn-lan-stop'));
    await waitFor(() => {
      expect(screen.queryByTestId('img-lan-qr')).not.toBeInTheDocument();
    });
  });

  test('NotificationDrawer floats with Esc dismiss, 2 tabs, unread filter & clear', async () => {
    const user = userEvent.setup();
    const { setOverlaySpy } = setupApp();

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
            body: 'Kiểm tra thiết kế mới',
            timestamp: new Date().toISOString(),
            read: false,
          },
          {
            id: 'n-2',
            serviceId: targetService.id,
            workspaceId: targetService.workspaceId,
            serviceName: targetService.name,
            title: 'Bob',
            body: 'Tin nhắn cũ',
            timestamp: new Date().toISOString(),
            read: true,
          },
        ],
      });
    });

    setOverlaySpy.mockClear();
    await user.click(screen.getByTestId('btn-drawer-notifications'));
    expect(screen.getByTestId('drawer-notifications')).toBeInTheDocument();
    // Docked notifications drawer keeps live chats visible without overlay suspension
    expect(setOverlaySpy).not.toHaveBeenCalledWith(true);

    // Switch between Thông báo & Hộp thư API tabs
    await user.click(screen.getByTestId('tab-drawer-native-inbox'));
    expect(screen.getByTestId('drawer-native-inbox')).toBeInTheDocument();
    await user.click(screen.getByTestId('tab-drawer-notifications'));

    await user.click(screen.getByLabelText('Chỉ chưa đọc'));
    expect(screen.getByText('Alice')).toBeInTheDocument();
    expect(screen.queryByText('Bob')).not.toBeInTheDocument();

    await user.click(screen.getByTestId('btn-notif-mark-read'));
    await user.click(screen.getByTestId('btn-notif-clear'));
    expect(useAppStore.getState().notifications).toHaveLength(0);

    // Dismiss with Escape
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(screen.queryByTestId('drawer-notifications')).not.toBeInTheDocument();
  });

  test('SnippetsDrawer docks beside chat, adds, inserts into active chat, deletes, and closes on Esc', async () => {
    const user = userEvent.setup();
    const { insertTextSpy, setOverlaySpy } = setupApp();

    render(<App />);
    await waitFor(() => expect(useAppStore.getState().initialized).toBe(true));

    await user.click(screen.getByTestId('btn-sidebar-more'));
    await user.click(screen.getByTestId('btn-drawer-snippets'));
    expect(screen.getByTestId('drawer-snippets')).toBeInTheDocument();
    await waitFor(() => expect(setOverlaySpy).toHaveBeenLastCalledWith(false));

    await user.click(screen.getByTestId('btn-add-snippet'));

    await user.type(screen.getByTestId('input-snippet-title'), 'Họp nhanh');
    await user.type(screen.getByTestId('input-snippet-content'), 'Mình vào họp sau 2 phút nhé!');
    await user.click(screen.getByTestId('btn-add-snippet'));

    const created = useAppStore.getState().config.snippets.find((s) => s.title === 'Họp nhanh');
    expect(created).toBeDefined();
    if (!created) return;

    await user.click(screen.getByTestId(`btn-insert-snippet-${created.id}`));
    expect(insertTextSpy).toHaveBeenCalledWith(expect.any(String), 'Mình vào họp sau 2 phút nhé!');

    // Reopen and delete snippet
    await user.click(screen.getByTestId('btn-sidebar-more'));
    await user.click(screen.getByTestId('btn-drawer-snippets'));
    await user.click(screen.getByRole('button', { name: /Họp nhanh/ }));
    expect(useAppStore.getState().config.snippets.find((s) => s.id === created.id)).toBeUndefined();

    fireEvent.keyDown(window, { key: 'Escape' });
    expect(screen.queryByTestId('drawer-snippets')).not.toBeInTheDocument();
  });

  test('QuickSwitcher searches services, workspaces, commands & handles empty results', async () => {
    const user = userEvent.setup();
    const { setOverlaySpy } = setupApp();

    render(<App />);
    await waitFor(() => expect(useAppStore.getState().initialized).toBe(true));

    await user.click(screen.getByTestId('btn-quick-switcher'));
    expect(screen.getByTestId('modal-quick-switcher')).toBeInTheDocument();
    await waitFor(() => expect(setOverlaySpy).toHaveBeenCalledWith(true));

    const searchInput = screen.getByTestId('input-quick-switcher');
    await user.type(searchInput, 'zzzz-khong-ton-tai');
    expect(screen.getByText('Không tìm thấy kết quả hoặc lệnh phù hợp.')).toBeInTheDocument();

    await user.clear(searchInput);
    const firstSvc = useAppStore.getState().config.services[0];
    await user.click(screen.getByTestId(`switcher-item-svc:${firstSvc.id}`));
    expect(screen.queryByTestId('modal-quick-switcher')).not.toBeInTheDocument();

    await user.click(screen.getByTestId('btn-quick-switcher'));
    await user.click(screen.getByTestId('switcher-item-cmd:shelf'));
    expect(screen.getByTestId('drawer-shelf')).toBeInTheDocument();

    await user.click(screen.getByTestId('btn-quick-switcher'));
    await user.click(screen.getByTestId('switcher-item-cmd:blur'));
    expect(screen.getByTestId('overlay-privacy-blur')).toBeInTheDocument();
    await user.click(screen.getByTestId('btn-resume-privacy'));

    await user.click(screen.getByTestId('btn-quick-switcher'));
    const nextInput = screen.getByTestId('input-quick-switcher');
    await user.type(nextInput, 'Cài đặt');
    fireEvent.keyDown(nextInput, { key: 'ArrowDown' });
    fireEvent.keyDown(nextInput, { key: 'ArrowUp' });
    fireEvent.keyDown(nextInput, { key: 'Enter' });
    expect(screen.getByTestId('modal-settings')).toBeInTheDocument();
  });

  test('ServiceCatalogModal supports grouped search, friction-free add, SSO & Nâng cao', async () => {
    const user = userEvent.setup();
    const { setOverlaySpy } = setupApp();

    render(<App />);
    await waitFor(() => expect(useAppStore.getState().initialized).toBe(true));

    // 1) Open Add Mode: built-in recipe hides URL/hibernation/proxy/CSS & shows suggested chips
    await user.click(screen.getByTestId('btn-add-service'));
    expect(screen.getByTestId('modal-service-catalog')).toBeInTheDocument();
    await waitFor(() => expect(setOverlaySpy).toHaveBeenCalledWith(true));

    expect(screen.queryByTestId('input-service-url')).not.toBeInTheDocument();
    expect(screen.queryByTestId('input-service-hibernation')).not.toBeInTheDocument();
    expect(screen.queryByTestId('btn-toggle-advanced-section')).not.toBeInTheDocument();

    // Suggested name chip fills input
    await user.click(screen.getByTestId('chip-suggested-name-Zalo công việc'));
    expect(screen.getByTestId('input-service-name')).toHaveValue('Zalo công việc');

    // Diacritic-insensitive catalog search ("lich" finds "Lịch và họp" / Google Calendar)
    await user.type(screen.getByTestId('input-catalog-search'), 'lich');
    expect(screen.getByTestId('catalog-recipe-google-calendar')).toBeInTheDocument();
    await user.clear(screen.getByTestId('input-catalog-search'));

    // Selecting custom recipe reveals URL field and validates http(s)
    await user.click(screen.getByTestId('catalog-recipe-custom'));
    await user.clear(screen.getByTestId('input-service-name'));
    await user.type(screen.getByTestId('input-service-name'), 'Chat nội bộ');
    await user.clear(screen.getByTestId('input-service-url'));
    await user.type(screen.getByTestId('input-service-url'), 'ftp://invalid.example');
    await user.click(screen.getByTestId('btn-save-service'));
    expect(screen.getByTestId('service-catalog-error')).toHaveTextContent('https:// hoặc http://');

    await user.clear(screen.getByTestId('input-service-url'));
    await user.type(screen.getByTestId('input-service-url'), 'https://chat.internal.example');
    await user.click(screen.getByTestId('btn-save-service'));

    await waitFor(() => {
      expect(screen.queryByTestId('modal-service-catalog')).not.toBeInTheDocument();
    });
    const created = useAppStore.getState().config.services.find((s) => s.name === 'Chat nội bộ');
    expect(created).toBeDefined();
    if (!created) return;

    // 2) Add Gmail friction-free, then edit to test SSO helper & Nâng cao
    await user.click(screen.getByTestId('btn-add-service'));
    await user.click(screen.getByTestId('catalog-recipe-gmail'));
    await user.click(screen.getByTestId('btn-save-service'));
    const gmailSvc = useAppStore.getState().config.services.find((s) => s.recipeId === 'gmail');
    expect(gmailSvc).toBeDefined();
    if (!gmailSvc) return;

    act(() => {
      useAppStore.getState().openModal('serviceCatalog', gmailSvc.id);
    });

    // SSO helper checkbox visible for Google/Microsoft
    const ssoCheckbox = screen.getByTestId('toggle-sso-shared-helper');
    await user.click(ssoCheckbox);
    expect(screen.getByTestId('select-service-profile-mode')).toHaveValue('workspace-shared');

    // Switch to custom-profile & create profile inline
    fireEvent.change(screen.getByTestId('select-service-profile-mode'), {
      target: { value: 'custom-profile' },
    });
    await user.click(screen.getByTestId('btn-inline-create-profile'));
    await user.type(screen.getByTestId('input-inline-profile-name'), 'Google Công ty');
    await user.click(screen.getByTestId('btn-inline-save-profile'));
    const prof = (useAppStore.getState().config.profiles ?? []).find(
      (p) => p.name === 'Google Công ty',
    );
    expect(prof).toBeDefined();

    // Nâng cao accordion is closed by default
    expect(screen.queryByTestId('input-service-css')).not.toBeInTheDocument();
    await user.click(screen.getByTestId('btn-toggle-advanced-section'));
    expect(screen.getByTestId('input-service-css')).toBeInTheDocument();
    expect(screen.getByTestId('toggle-service-internal-routing')).toBeChecked();

    await user.click(screen.getByTestId('btn-save-service'));
    await waitFor(() => {
      expect(screen.queryByTestId('modal-service-catalog')).not.toBeInTheDocument();
    });
  });

  test('SettingsModal exposes 3 Vietnamese tabs (Khóa PIN & Bảo mật, Cập nhật & Hệ thống, Sao lưu)', async () => {
    const user = userEvent.setup();
    const { bridge, setOverlaySpy } = setupApp();
    const checkSpy = jest.spyOn(bridge.updater!, 'check');

    render(<App />);
    await waitFor(() => expect(useAppStore.getState().initialized).toBe(true));

    await user.click(screen.getByTestId('btn-sidebar-more'));
    await user.click(screen.getByTestId('btn-settings'));
    expect(screen.getByTestId('modal-settings')).toBeInTheDocument();

    // Only 3 tabs exist (no workspaces or focus tabs)
    expect(screen.getByTestId('settings-tab-security')).toBeInTheDocument();
    expect(screen.getByTestId('settings-tab-general')).toBeInTheDocument();
    expect(screen.getByTestId('settings-tab-backup')).toBeInTheDocument();
    expect(screen.queryByTestId('settings-tab-workspaces')).not.toBeInTheDocument();
    expect(screen.queryByTestId('settings-tab-focus')).not.toBeInTheDocument();

    // Security tab: PIN setup, lock/unlock, disable PIN
    await user.type(screen.getByTestId('input-set-pin'), '4321');
    await user.type(screen.getByTestId('input-confirm-pin'), '4321');
    await user.click(screen.getByTestId('btn-enable-pin'));
    await waitFor(() => {
      expect(screen.getByTestId('pin-feedback')).toHaveTextContent('Đã lưu mã PIN');
    });

    // General tab: Theme, Smart Hibernation, Updates
    await user.click(screen.getByTestId('settings-tab-general'));
    await user.click(screen.getByTestId('btn-theme-light'));
    expect(document.documentElement.classList.contains('dark')).toBe(false);
    await user.click(screen.getByTestId('btn-theme-dark'));
    expect(document.documentElement.classList.contains('dark')).toBe(true);

    await user.click(screen.getByTestId('btn-check-updates'));
    expect(checkSpy).toHaveBeenCalledTimes(1);

    // Backup tab: export & import
    await user.click(screen.getByTestId('settings-tab-backup'));
    await user.click(screen.getByTestId('btn-export-backup'));
    expect(screen.getByTestId('backup-feedback')).toHaveTextContent('Đã xuất bản sao lưu');
    await user.click(screen.getByTestId('btn-import-backup'));
    expect(screen.getByTestId('backup-feedback')).toHaveTextContent('thành công');

    await user.click(screen.getByTestId('btn-close-settings'));

    // Lock & unlock via AppLockScreen
    await user.click(screen.getByTestId('btn-sidebar-more'));
    await user.click(screen.getByTestId('btn-lock-app'));
    expect(screen.getByTestId('overlay-app-lock')).toBeInTheDocument();
    await waitFor(() => expect(setOverlaySpy).toHaveBeenCalledWith(true));

    await user.type(screen.getByTestId('input-unlock-pin'), '0000');
    await user.click(screen.getByTestId('btn-unlock-app'));
    expect(screen.getByTestId('unlock-error')).toBeInTheDocument();

    await user.type(screen.getByTestId('input-unlock-pin'), '4321');
    await user.click(screen.getByTestId('btn-unlock-app'));
    await waitFor(() => {
      expect(screen.queryByTestId('overlay-app-lock')).not.toBeInTheDocument();
    });
  }, 15000);

  test('UnifiedInboxDrawer supports multi-provider (Telegram MTProto/Bot, Slack, Discord, Microsoft, Google), unified threads & WebView jump', async () => {
    const user = userEvent.setup();
    setupApp();

    render(<App />);
    await waitFor(() => expect(useAppStore.getState().initialized).toBe(true));

    await user.click(screen.getByTestId('btn-sidebar-more'));
    await user.click(screen.getByTestId('btn-drawer-native-inbox'));
    expect(screen.getByTestId('drawer-native-inbox')).toBeInTheDocument();
    expect(screen.getByTestId('native-connector-status-badge')).toHaveTextContent('Chưa kết nối');

    // 1) Connect Telegram MTProto with OTP step
    await user.click(screen.getByTestId('btn-tg-mode-mtproto'));
    await user.type(screen.getByTestId('input-telegram-api-id'), '12345');
    await user.type(screen.getByTestId('input-telegram-api-hash'), 'hash123');
    await user.type(screen.getByTestId('input-telegram-phone'), '+84901234567');
    await user.click(screen.getByTestId('btn-connect-telegram'));

    await waitFor(() => {
      expect(screen.getByTestId('input-telegram-otp')).toBeInTheDocument();
    });
    await user.type(screen.getByTestId('input-telegram-otp'), '99999');
    await user.click(screen.getByTestId('btn-submit-telegram-auth-step'));

    await waitFor(() => {
      expect(screen.getByTestId('native-connector-status-badge')).toHaveTextContent('Đã kết nối');
    });
    await waitFor(() => {
      expect(screen.getByTestId('native-thread-tg-chat-1001')).toBeInTheDocument();
    });

    // 2) Connect Slack & verify cross-account thread list shows both Telegram and Slack
    await user.click(screen.getByTestId('provider-tab-slack'));
    await user.type(screen.getByTestId('input-slack-token'), 'xoxb-test-token');
    await user.click(screen.getByTestId('btn-connect-slack'));
    await waitFor(() => {
      expect(screen.getByTestId('native-thread-sl-general')).toBeInTheDocument();
      expect(screen.getByTestId('native-thread-tg-chat-1001')).toBeInTheDocument();
    });

    // 3) Connect Google OAuth
    await user.click(screen.getByTestId('provider-tab-google'));
    await user.click(screen.getByTestId('btn-connect-google'));
    await waitFor(() => {
      expect(screen.getByTestId('native-thread-gg-inbox-1')).toBeInTheDocument();
    });

    // 4) Select Telegram thread, send quick reply, and jump to WebView
    await user.click(screen.getByTestId('native-thread-tg-chat-1001'));
    await user.type(screen.getByTestId('input-native-reply'), 'Đã nhận được rồi!');
    await user.click(screen.getByTestId('btn-send-native-reply'));
    await waitFor(() => {
      expect(screen.getByTestId('drawer-native-inbox')).toHaveTextContent('Đã nhận được rồi!');
    });

    await user.click(screen.getByTestId('btn-native-open-webview'));
    expect(getActiveWorkspace(useAppStore.getState().config)?.activeServiceId).toBe(
      'svc-telegram-work',
    );
  });

  test('PhoneLinkModal & BroadcastMediaModal render in Vietnamese and complete workflows', async () => {
    const user = userEvent.setup();
    const { bridge } = setupApp();
    const broadcastSpy = jest.spyOn(bridge.shelf, 'broadcastToServices');

    render(<App />);
    await waitFor(() => expect(useAppStore.getState().initialized).toBe(true));

    await user.click(screen.getByTestId('btn-toolbar-more'));
    await user.click(screen.getByTestId('btn-toolbar-link-phone'));
    expect(screen.getByTestId('modal-phone-link')).toBeInTheDocument();
    await waitFor(() => {
      expect(screen.getByTestId('img-desktop-login-qr')).toBeInTheDocument();
    });
    await user.click(screen.getByTestId('btn-close-phone-link'));

    await user.click(screen.getByTestId('btn-drawer-shelf'));
    await user.click(screen.getByTestId('btn-shelf-capture-clipboard'));
    await waitFor(() => {
      expect(screen.getByTestId('modal-broadcast-media')).toBeInTheDocument();
    });

    await user.click(screen.getByTestId('broadcast-target-svc-zalo-work'));
    await user.click(screen.getByTestId('btn-confirm-broadcast'));
    await waitFor(() => {
      expect(broadcastSpy).toHaveBeenCalledWith(expect.any(String), ['svc-zalo-work']);
    });
  });
});
