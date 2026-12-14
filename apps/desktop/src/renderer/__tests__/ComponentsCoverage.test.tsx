import '@testing-library/jest-dom';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import {
  createDefaultConfig,
  type NativeConnectorStatus,
  type OneChatApi,
  type UpdaterStatus,
} from '@onechat/shared';
import { App } from '../App';
import { createMemoryBridge, resetFallbackBridge } from '../lib/bridge';
import { getActiveWorkspace, useAppStore } from '../stores/useAppStore';

jest.setTimeout(15_000);

function setupCoverageApp(): { bridge: OneChatApi } {
  const initial = createDefaultConfig();
  initial.settings.language = 'vi';
  initial.services.push({
    id: 'svc-gmail-test',
    workspaceId: 'ws-work',
    recipeId: 'gmail',
    name: 'Gmail Công việc',
    url: 'https://mail.google.com',
    order: 3,
    isMuted: false,
    audioMuted: false,
    zoomFactor: 1,
    hibernationMinutes: 30,
    customCss: '',
    profileMode: 'private',
    profileId: null,
    createdAt: new Date().toISOString(),
  });
  const bridge = createMemoryBridge(initial);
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
    originPermissions: [
      {
        origin: 'https://chat.zalo.me',
        permission: 'media',
        decision: 'allow',
        updatedAt: new Date().toISOString(),
      },
      {
        origin: 'https://web.telegram.org',
        permission: 'clipboard-read',
        decision: 'deny',
        updatedAt: new Date().toISOString(),
      },
    ],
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
  return { bridge };
}

describe('Comprehensive Renderer Component Branch Coverage', () => {
  afterEach(() => {
    delete window.onechat;
    jest.restoreAllMocks();
  });

  test('SettingsModal covers security PIN, permissions, general toggles, updater, backup', async () => {
    const user = userEvent.setup();
    const { bridge } = setupCoverageApp();

    jest.spyOn(bridge.permissions!, 'list').mockResolvedValueOnce([
      {
        origin: 'https://chat.zalo.me',
        permission: 'media',
        decision: 'allow',
        updatedAt: new Date().toISOString(),
      },
      {
        origin: 'https://web.telegram.org',
        permission: 'clipboard-read',
        decision: 'deny',
        updatedAt: new Date().toISOString(),
      },
    ]);
    const exportSpy = jest.spyOn(bridge.config, 'exportBackup');
    const importSpy = jest.spyOn(bridge.config, 'importBackup');

    render(<App />);
    await waitFor(() => expect(useAppStore.getState().initialized).toBe(true));

    await act(async () => {
      useAppStore.getState().openModal('settings', null);
    });
    expect(screen.getByTestId('modal-settings')).toBeInTheDocument();

    // PIN validation errors + enable + disable flow
    await user.type(screen.getByTestId('input-set-pin'), '12');
    await user.click(screen.getByTestId('btn-enable-pin'));
    expect(screen.getByTestId('pin-feedback')).toHaveTextContent('ít nhất 4 ký tự');

    await user.clear(screen.getByTestId('input-set-pin'));
    await user.type(screen.getByTestId('input-set-pin'), '1234');
    await user.type(screen.getByTestId('input-confirm-pin'), '9999');
    await user.click(screen.getByTestId('btn-enable-pin'));
    expect(screen.getByTestId('pin-feedback')).toHaveTextContent('không khớp');

    await user.clear(screen.getByTestId('input-confirm-pin'));
    await user.type(screen.getByTestId('input-confirm-pin'), '1234');
    await user.click(screen.getByTestId('btn-enable-pin'));
    expect(screen.getByTestId('pin-feedback')).toHaveTextContent('Đã lưu mã PIN');

    // Disable PIN wrong then right
    await user.type(screen.getByTestId('input-current-pin'), '0000');
    await user.click(screen.getByTestId('btn-disable-pin'));
    expect(screen.getByTestId('pin-feedback')).toHaveTextContent('không đúng');

    await user.clear(screen.getByTestId('input-current-pin'));
    await user.type(screen.getByTestId('input-current-pin'), '1234');
    await user.click(screen.getByTestId('btn-disable-pin'));
    expect(screen.getByTestId('pin-feedback')).toHaveTextContent('Đã tắt mã PIN');

    // Site permissions revoke & clear
    const revokeBtns = screen.getAllByTestId('btn-revoke-permission');
    await user.click(revokeBtns[0]);
    await user.click(screen.getByTestId('btn-clear-permissions'));
    expect(screen.getByText(/Chưa có quyền trang web/i)).toBeInTheDocument();

    // General tab: toggles, smart hibernation, exempt recipe, updater states
    await user.click(screen.getByTestId('settings-tab-general'));
    await user.click(screen.getByTestId('btn-theme-light'));
    await user.click(screen.getByTestId('btn-theme-system'));
    await user.click(screen.getByTestId('btn-theme-dark'));

    await user.click(screen.getByLabelText(/Thu nhỏ xuống khay/i));
    await user.click(screen.getByLabelText(/Khởi động OneChatApp/i));
    await user.click(screen.getByLabelText(/Kiểm tra chính tả/i));
    await user.click(screen.getByLabelText(/Phân loại tệp tải xuống/i));
    await user.click(screen.getByTestId('toggle-lan-sync'));
    await user.click(screen.getByTestId('toggle-internal-url-routing'));
    await user.click(screen.getByTestId('toggle-smart-hibernation'));
    await user.click(screen.getByTestId('toggle-protect-unread'));
    await user.click(screen.getByTestId('exempt-recipe-zalo'));
    await user.click(screen.getByTestId('exempt-recipe-zalo'));
    await user.click(screen.getByTestId('toggle-global-capture'));
    await user.clear(screen.getByTestId('input-global-capture-hotkey'));
    await user.type(screen.getByTestId('input-global-capture-hotkey'), 'Ctrl+Shift+Y');
    await user.click(screen.getByTestId('toggle-auto-updates'));
    await user.click(screen.getByTestId('btn-check-updates'));

    // Cycle updaterStatus states to cover Vietnamese status formatters and buttons
    const states: UpdaterStatus[] = [
      {
        state: 'checking',
        currentVersion: '1.1.2',
        availableVersion: null,
        progressPercent: null,
        message: null,
        checkedAt: null,
      },
      {
        state: 'available',
        currentVersion: '1.1.2',
        availableVersion: '1.2.0',
        progressPercent: null,
        message: null,
        checkedAt: null,
      },
      {
        state: 'downloading',
        currentVersion: '1.1.2',
        availableVersion: '1.2.0',
        progressPercent: 45,
        message: null,
        checkedAt: null,
      },
      {
        state: 'downloaded',
        currentVersion: '1.1.2',
        availableVersion: '1.2.0',
        progressPercent: 100,
        message: null,
        checkedAt: null,
      },
      {
        state: 'not-available',
        currentVersion: '1.1.2',
        availableVersion: null,
        progressPercent: null,
        message: null,
        checkedAt: null,
      },
      {
        state: 'unsupported',
        currentVersion: '1.1.2',
        availableVersion: null,
        progressPercent: null,
        message: null,
        checkedAt: null,
      },
      {
        state: 'error',
        currentVersion: '1.1.2',
        availableVersion: null,
        progressPercent: null,
        message: null,
        checkedAt: null,
      },
      {
        state: 'idle',
        currentVersion: '1.1.2',
        availableVersion: null,
        progressPercent: null,
        message: null,
        checkedAt: null,
      },
    ];
    await states.reduce<Promise<void>>(
      (chain, st) =>
        chain.then(async () => {
          act(() => {
            useAppStore.setState({ updaterStatus: st });
          });
          if (st.state === 'available') {
            await user.click(screen.getByTestId('btn-download-update'));
          }
          if (st.state === 'downloaded') {
            await user.click(screen.getByTestId('btn-install-update'));
          }
        }),
      Promise.resolve(),
    );

    // Backup tab: export & import success + error branches
    await user.click(screen.getByTestId('settings-tab-backup'));
    exportSpy.mockResolvedValueOnce({ ok: true, filePath: 'C:\\temp\\backup.json' });
    await user.click(screen.getByTestId('btn-export-backup'));
    expect(screen.getByTestId('backup-feedback')).toHaveTextContent('C:\\temp\\backup.json');

    exportSpy.mockResolvedValueOnce({ ok: false, error: 'Disk full' });
    await user.click(screen.getByTestId('btn-export-backup'));
    expect(screen.getByTestId('backup-feedback')).toHaveTextContent('Disk full');

    importSpy.mockResolvedValueOnce({ ok: true });
    await user.click(screen.getByTestId('btn-import-backup'));
    expect(screen.getByTestId('backup-feedback')).toHaveTextContent('khôi phục bản sao lưu');

    importSpy.mockResolvedValueOnce({ ok: false, error: 'Bad JSON' });
    await user.click(screen.getByTestId('btn-import-backup'));
    expect(screen.getByTestId('backup-feedback')).toHaveTextContent('Bad JSON');
  }, 15_000);

  test('QuickSwitcher covers filters, FTS hits, keyboard navigation, and commands', async () => {
    const user = userEvent.setup();
    const { bridge } = setupCoverageApp();
    const hits = [
      {
        entityType: 'message' as const,
        entityId: 'telegram:chat-1:msg-1',
        serviceId: 'svc-telegram-work',
        title: 'Nhóm Dự Án',
        preview: 'Cần review PR',
        sourceLabel: 'Telegram',
        timestamp: new Date().toISOString(),
        score: 1,
      },
      {
        entityType: 'notification' as const,
        entityId: 'notif-1',
        serviceId: 'svc-zalo-work',
        title: 'Thông báo Zalo',
        preview: 'Tin mới',
        sourceLabel: 'Zalo',
        timestamp: new Date().toISOString(),
        score: 0.9,
      },
      {
        entityType: 'snippet' as const,
        entityId: 'snip-extra',
        serviceId: null,
        title: 'Mẫu ngoài',
        preview: 'Nội dung mẫu',
        sourceLabel: 'Snippet',
        timestamp: new Date().toISOString(),
        score: 0.8,
      },
      {
        entityType: 'shelf' as const,
        entityId: 'shelf-extra',
        serviceId: null,
        title: 'report.pdf',
        preview: 'PDF',
        sourceLabel: 'Shelf',
        timestamp: new Date().toISOString(),
        score: 0.7,
      },
    ];
    jest.spyOn(bridge.search!, 'query').mockResolvedValue(hits);

    render(<App />);
    await waitFor(() => expect(useAppStore.getState().initialized).toBe(true));

    await act(async () => {
      await useAppStore.getState().addSnippet('Chào buổi sáng', 'Chúc bạn ngày mới tốt lành');
      useAppStore.setState({
        nativeThreads: [
          {
            chatId: 'chat-1',
            connectorId: 'telegram',
            title: 'Nhóm Dự Án',
            lastMessagePreview: 'Cần review PR',
            lastTimestamp: new Date().toISOString(),
            unreadCount: 2,
          },
        ],
        ftsHits: hits,
      });
      useAppStore.getState().openModal('quickSwitcher', null);
    });

    const input = screen.getByTestId('input-quick-switcher');
    expect(input).toBeInTheDocument();

    await user.click(screen.getByTestId('cmd-filter-search'));
    await user.type(input, 'review');
    await waitFor(() => {
      expect(screen.getByTestId('switcher-item-fts:message:telegram:chat-1:msg-1')).toBeVisible();
    });
    await user.click(screen.getByTestId('switcher-item-fts:message:telegram:chat-1:msg-1'));
    expect(useAppStore.getState().activeDrawer).toBe('nativeInbox');

    await act(async () => {
      useAppStore.getState().openModal('quickSwitcher', null);
    });

    await user.click(screen.getByTestId('cmd-filter-command'));
    const nextInput = screen.getByTestId('input-quick-switcher');
    fireEvent.keyDown(nextInput, { key: 'ArrowDown' });
    fireEvent.keyDown(nextInput, { key: 'ArrowUp' });
    fireEvent.keyDown(nextInput, { key: 'Enter' });

    await act(async () => {
      useAppStore.getState().openModal('quickSwitcher', null);
    });
    await user.click(screen.getByTestId('cmd-filter-service'));
    fireEvent.keyDown(screen.getByTestId('input-quick-switcher'), {
      key: 'Enter',
      shiftKey: true,
    });
    expect(getActiveWorkspace(useAppStore.getState().config)?.tileLayout).not.toBe('single');
  });

  test('PhoneLinkModal covers LAN sync pairing, QR spotlight, and pairing code copy', async () => {
    const user = userEvent.setup();
    setupCoverageApp();

    render(<App />);
    await waitFor(() => expect(useAppStore.getState().initialized).toBe(true));

    await act(async () => {
      await useAppStore.getState().updateSettings({ lanSyncEnabled: true });
      useAppStore.getState().openModal('phoneLink', null);
    });

    expect(screen.getByTestId('modal-phone-link')).toBeInTheDocument();
    await user.click(screen.getByTestId('btn-phone-link-start-lan'));
    await waitFor(() => {
      expect(screen.getByTestId('btn-phone-link-copy-lan')).toBeInTheDocument();
    });
    await user.click(screen.getByTestId('btn-phone-link-copy-lan'));
    await user.click(screen.getByTestId('btn-phone-link-stop-lan'));

    act(() => {
      useAppStore.setState({
        loginQrLoading: false,
        loginQrSnapshot: {
          ok: true,
          serviceId: 'svc-zalo-work',
          recipeId: 'zalo',
          serviceName: 'Zalo Work',
          qrImageDataUrl: 'data:image/png;base64,AAAA',
          pairingCode: 'PAIR-9876',
          capturedAt: new Date().toISOString(),
        },
      });
    });
    expect(screen.getByTestId('img-desktop-login-qr')).toBeInTheDocument();
    expect(screen.getByTestId('text-desktop-pairing-code')).toHaveTextContent('PAIR-9876');
    await user.click(screen.getByTestId('btn-copy-pairing-code'));
    await user.click(screen.getByTestId('btn-close-phone-link'));
  });

  test('ServiceCatalogModal edit mode covers SSO, custom profile, and Nang cao accordion', async () => {
    const user = userEvent.setup();
    const { bridge } = setupCoverageApp();
    jest.spyOn(bridge.proxy!, 'test').mockResolvedValueOnce({ ok: true, latencyMs: 12 });

    render(<App />);
    await waitFor(() => expect(useAppStore.getState().initialized).toBe(true));

    await act(async () => {
      useAppStore.getState().openModal('serviceCatalog', 'svc-gmail-test');
    });

    // SSO shared helper + custom-profile inline creation
    await user.click(screen.getByTestId('toggle-sso-shared-helper'));
    await user.selectOptions(screen.getByTestId('select-service-profile-mode'), 'custom-profile');
    await user.click(screen.getByTestId('btn-inline-create-profile'));
    await user.type(screen.getByTestId('input-inline-profile-name'), 'Google Công ty');
    await user.click(screen.getByTestId('btn-inline-save-profile'));

    // Expand closed-by-default Nâng cao accordion
    await user.click(screen.getByTestId('btn-toggle-advanced-section'));
    await user.click(screen.getByTestId('toggle-service-internal-routing'));

    // Switch back to private to test proxy section
    await user.selectOptions(screen.getByTestId('select-service-profile-mode'), 'private');
    await user.selectOptions(screen.getByTestId('select-proxy-mode'), 'custom');
    await user.selectOptions(screen.getByTestId('select-proxy-protocol'), 'socks5');
    await user.type(screen.getByTestId('input-proxy-host'), '127.0.0.1');
    await user.clear(screen.getByTestId('input-proxy-port'));
    await user.type(screen.getByTestId('input-proxy-port'), '1080');
    await user.type(screen.getByTestId('input-proxy-username'), 'user');
    await user.type(screen.getByTestId('input-proxy-password'), 'pass');
    await user.type(screen.getByTestId('input-proxy-bypass'), 'localhost');
    await user.click(screen.getByTestId('btn-test-proxy'));
    await waitFor(() => {
      expect(screen.getByTestId('proxy-test-feedback')).toHaveTextContent('12 ms');
    });

    fireEvent.change(screen.getByTestId('input-service-css'), { target: { value: 'body {}' } });
    await user.click(screen.getByTestId('btn-save-service'));
    expect(screen.queryByTestId('modal-service-catalog')).not.toBeInTheDocument();
  });

  test('WorkspacePopover & UnifiedInboxDrawer cover schedule, layouts, and 5 providers', async () => {
    const user = userEvent.setup();
    const { bridge } = setupCoverageApp();

    type ConnectorsFull = Required<NonNullable<OneChatApi['connectors']>>;
    const connectSpy = jest.spyOn(bridge.connectors! as ConnectorsFull, 'connect');
    const authStepSpy = jest.spyOn(bridge.connectors! as ConnectorsFull, 'submitAuthStep');

    render(<App />);
    await waitFor(() => expect(useAppStore.getState().initialized).toBe(true));

    // WorkspacePopover quiet hours & 4 layout choices
    await user.click(screen.getByTestId('workspace-options-btn-ws-work'));
    expect(screen.getByTestId('workspace-popover')).toBeInTheDocument();
    await user.clear(screen.getByTestId('input-ws-popover-name'));
    await user.type(screen.getByTestId('input-ws-popover-name'), 'Công việc A');
    await user.click(screen.getByTestId('btn-ws-popover-save'));
    await user.click(screen.getByTestId('toggle-work-hours-ws-work'));
    await user.selectOptions(screen.getByTestId('select-focus-override-ws-work'), 'force-quiet');
    await user.click(screen.getByTestId('work-day-ws-work-0'));
    await user.click(screen.getByTestId('ws-layout-2-top-1-bottom'));
    await user.click(screen.getByTestId('ws-layout-single'));
    await user.click(screen.getByLabelText('Đóng bảng tùy chỉnh bàn làm việc'));

    // UnifiedInboxDrawer multi-provider tabs + MTProto OTP/2FA
    await act(async () => {
      useAppStore.getState().setActiveDrawerTab('nativeInbox');
    });

    await (['slack', 'discord', 'microsoft-graph', 'google', 'telegram'] as const).reduce<
      Promise<void>
    >(
      (chain, provider) =>
        chain.then(async () => {
          await user.click(screen.getByTestId(`provider-tab-${provider}`));
          expect(screen.getByTestId('connector-form-panel')).toBeInTheDocument();
        }),
      Promise.resolve(),
    );

    // Connect Slack, Discord, MS Graph, and Google via UI forms
    await user.click(screen.getByTestId('provider-tab-slack'));
    await user.type(screen.getByTestId('input-slack-token'), 'xoxb-demo');
    await user.click(screen.getByTestId('btn-connect-slack'));
    await waitFor(() => expect(screen.getByTestId('btn-disconnect-slack')).toBeInTheDocument());

    await user.click(screen.getByTestId('provider-tab-discord'));
    await user.type(screen.getByTestId('input-discord-token'), 'dc-demo');
    await user.click(screen.getByTestId('btn-connect-discord'));
    await waitFor(() => expect(screen.getByTestId('btn-disconnect-discord')).toBeInTheDocument());

    await user.click(screen.getByTestId('provider-tab-microsoft-graph'));
    await user.type(screen.getByTestId('input-ms-client-id'), 'ms-id');
    await user.type(screen.getByTestId('input-ms-tenant-id'), 'tenant-id');
    await user.click(screen.getByTestId('btn-connect-microsoft-graph'));
    await waitFor(() => {
      expect(screen.getByTestId('btn-disconnect-microsoft-graph')).toBeInTheDocument();
    });

    await user.click(screen.getByTestId('provider-tab-google'));
    await user.type(screen.getByTestId('input-google-client-id'), 'g-id');
    await user.type(screen.getByTestId('input-google-client-secret'), 'g-sec');
    await user.click(screen.getByTestId('btn-connect-google'));
    await waitFor(() => expect(screen.getByTestId('btn-disconnect-google')).toBeInTheDocument());

    await user.click(screen.getByTestId('btn-native-open-webview'));
    await user.click(screen.getByTestId('provider-tab-telegram'));

    // Telegram MTProto -> OTP -> 2FA -> connected
    await user.click(screen.getByTestId('btn-tg-mode-mtproto'));
    connectSpy.mockResolvedValueOnce({
      connectorId: 'telegram',
      state: 'connecting',
      authStep: 'telegram-code',
      accountLabel: 'Telegram MTProto',
      username: null,
      linkedServiceId: null,
      lastSyncAt: null,
      error: null,
    } satisfies NativeConnectorStatus);
    await user.type(screen.getByTestId('input-telegram-api-id'), '12345');
    await user.type(screen.getByTestId('input-telegram-api-hash'), 'hash123');
    await user.type(screen.getByTestId('input-telegram-phone'), '+84901234567');
    await user.click(screen.getByTestId('btn-connect-telegram'));

    await waitFor(() => {
      expect(screen.getByTestId('input-telegram-otp')).toBeInTheDocument();
    });
    authStepSpy.mockResolvedValueOnce({
      connectorId: 'telegram',
      state: 'connecting',
      authStep: 'telegram-password',
      accountLabel: 'Telegram MTProto',
      username: null,
      linkedServiceId: null,
      lastSyncAt: null,
      error: null,
    } satisfies NativeConnectorStatus);
    await user.type(screen.getByTestId('input-telegram-otp'), '54321');
    await user.click(screen.getByTestId('btn-submit-telegram-auth-step'));

    await waitFor(() => {
      expect(screen.getByTestId('input-telegram-2fa')).toBeInTheDocument();
    });
    authStepSpy.mockResolvedValueOnce({
      connectorId: 'telegram',
      state: 'connected',
      authStep: 'none',
      accountLabel: 'Telegram Personal',
      username: '@demo',
      linkedServiceId: null,
      lastSyncAt: new Date().toISOString(),
      error: null,
    } satisfies NativeConnectorStatus);
    await user.type(screen.getByTestId('input-telegram-2fa'), 'secret2fa');
    await user.click(screen.getByTestId('btn-submit-telegram-auth-step'));

    await waitFor(() => {
      expect(screen.getByTestId('btn-disconnect-telegram')).toBeInTheDocument();
    });
    await user.click(screen.getByTestId('btn-disconnect-telegram'));
  });

  test('createMemoryBridge covers all 5 connectors, authStep, views, search, and proxy', async () => {
    const bridge = createMemoryBridge(createDefaultConfig());

    // Connectors: slack, discord, microsoft-graph, google, telegram MTProto + authStep
    const slackErr = await bridge.connectors!.connect!('slack', { token: '' });
    expect(slackErr.state).toBe('error');
    const slackOk = await bridge.connectors!.connect!('slack', { token: 'xoxb-123' });
    expect(slackOk.state).toBe('connected');

    const discordErr = await bridge.connectors!.connect!('discord', { botToken: '' });
    expect(discordErr.state).toBe('error');
    const discordOk = await bridge.connectors!.connect!('discord', { botToken: 'dc-123' });
    expect(discordOk.state).toBe('connected');

    const msOk = await bridge.connectors!.connect!('microsoft-graph', { clientId: 'ms-1' });
    expect(msOk.state).toBe('connected');

    const gOk = await bridge.connectors!.connect!('google', { clientId: 'g-1' });
    expect(gOk.state).toBe('connected');

    const tgErr = await bridge.connectors!.connect!('telegram', {
      mode: 'mtproto',
      apiId: 0,
      apiHash: '',
      phoneNumber: '',
    });
    expect(tgErr.state).toBe('error');

    const tgOtp = await bridge.connectors!.connect!('telegram', {
      mode: 'mtproto',
      apiId: 123,
      apiHash: 'abc',
      phoneNumber: '+8490',
    });
    expect(tgOtp.authStep).toBe('telegram-code');

    const tgDone = await bridge.connectors!.submitAuthStep!('telegram', { code: '12345' });
    expect(tgDone.state).toBe('connected');

    const threads = await bridge.connectors!.listThreads();
    expect(threads.length).toBeGreaterThanOrEqual(4);
    const msgs = await bridge.connectors!.listMessages('slack', 'sl-general', 10);
    expect(msgs.length).toBe(1);

    const sendOk = await bridge.connectors!.sendMessage('slack', 'sl-general', 'hello');
    expect(sendOk.ok).toBe(true);
    const sendEmpty = await bridge.connectors!.sendMessage('slack', 'sl-general', '   ');
    expect(sendEmpty.ok).toBe(false);

    await bridge.connectors!.disconnect('slack');
    const sendDisconn = await bridge.connectors!.sendMessage('slack', 'sl-general', 'hi');
    expect(sendDisconn.ok).toBe(false);

    // Views, search, proxy, updater, permissions
    expect(await bridge.views.capturePreviews!()).toEqual({});
    expect(await bridge.views.findInPage('svc-zalo-work', 'hello')).toEqual({
      activeMatchOrdinal: 1,
      matches: 1,
    });
    expect(await bridge.views.findInPage('svc-zalo-work', '')).toEqual({
      activeMatchOrdinal: 0,
      matches: 0,
    });
    expect(await bridge.views.insertText('svc-zalo-work', 'hi')).toBe(true);
    expect(
      await bridge.proxy!.test({ mode: 'custom', protocol: 'http', host: '', port: 0 }),
    ).toEqual({
      ok: false,
      error: 'Invalid proxy host or port',
    });
    expect(
      await bridge.proxy!.test({ mode: 'custom', protocol: 'http', host: '127.0.0.1', port: 8080 }),
    ).toEqual({ ok: true, latencyMs: 38, statusCode: 200 });

    const searchHits = await bridge.search!.query('Slack');
    expect(Array.isArray(searchHits)).toBe(true);

    // Notifications, security, updater, shelf, lan
    await bridge.notifications.list();
    await bridge.notifications.markAllRead();
    await bridge.notifications.clear();

    await bridge.security.setPin('9876');
    expect((await bridge.security.unlock('0000')).ok).toBe(false);
    expect((await bridge.security.unlock('9876')).ok).toBe(true);
    await bridge.security.lockNow();
    expect(await bridge.security.isLockRequired()).toBe(true);
    expect((await bridge.security.disablePin('0000')).ok).toBe(false);
    expect((await bridge.security.disablePin('9876')).ok).toBe(true);

    const qrMissing = await bridge.lan!.captureLoginQr!('non-existent');
    expect(qrMissing.ok).toBe(false);
    const qrFound = await bridge.lan!.captureLoginQr!('svc-zalo-work');
    expect(qrFound.ok).toBe(true);

    await bridge.updater!.getStatus();
    await bridge.updater!.check();
    await bridge.updater!.download();
    await bridge.updater!.install();

    await bridge.views.setZoom('svc-zalo-work', 1.2);
    await bridge.views.setAudioMuted('svc-zalo-work', true);
    await bridge.views.setCustomCss('svc-zalo-work', 'a{}');
    await bridge.views.hibernate('svc-zalo-work');
    await bridge.views.wake('svc-zalo-work');
    await bridge.views.reload('svc-zalo-work', false);
    await bridge.views.resetSession('svc-zalo-work');
    await bridge.views.stopFindInPage('svc-zalo-work');

    const added = await bridge.shelf.addLocalFiles(['C:\\Temp\\demo.png']);
    expect(added.length).toBeGreaterThanOrEqual(1);
    const clip = await bridge.shelf.captureClipboard!();
    expect(clip).not.toBeNull();
    const bOk = await bridge.shelf.broadcastToServices!(added[0].id, ['svc-zalo-work', 'missing']);
    expect(bOk.ok).toBe(true);
    const bMiss = await bridge.shelf.broadcastToServices!('missing-id', ['svc-zalo-work']);
    expect(bMiss.ok).toBe(false);
    await bridge.shelf.removeItem(added[0].id);
    await bridge.shelf.clear();
  });

  test('ChatViewport covers all 5 split/3-pane layouts, previews, hibernation, and empty state', async () => {
    const user = userEvent.setup();
    setupCoverageApp();

    render(<App />);
    await waitFor(() => expect(useAppStore.getState().initialized).toBe(true));

    // Set 3 services in active workspace and test all multi-pane layouts + divider keys
    const layouts = ['2-row', '3-col', 'main-left-2', 'main-right-2', '2-top-1-bottom'] as const;
    await layouts.reduce<Promise<void>>(
      (chain, layout) =>
        chain.then(async () => {
          await act(async () => {
            await useAppStore.getState().setTileLayout(layout, 'ws-work');
          });
          const divider = screen.getByTestId('split-view-divider');
          fireEvent.keyDown(divider, { key: 'ArrowLeft' });
          fireEvent.keyDown(divider, { key: 'ArrowRight' });
          fireEvent.keyDown(divider, { key: 'ArrowUp' });
          fireEvent.keyDown(divider, { key: 'ArrowDown' });

          const secDivider = screen.queryByTestId('secondary-split-divider');
          if (secDivider) {
            fireEvent.keyDown(secDivider, { key: 'ArrowLeft' });
            fireEvent.keyDown(secDivider, { key: 'ArrowRight' });
            fireEvent.keyDown(secDivider, { key: 'ArrowUp' });
            fireEvent.keyDown(secDivider, { key: 'ArrowDown' });
          }
        }),
      Promise.resolve(),
    );

    // Frozen view previews + hibernation card wake
    act(() => {
      useAppStore.setState({
        viewPreviews: { 'svc-zalo-work': 'data:image/png;base64,AAAA' },
        sleepingIds: ['svc-telegram-work'],
      });
    });
    expect(screen.getByTestId('pane-preview-svc-zalo-work')).toBeInTheDocument();
    await user.click(screen.getByTestId('btn-wake-svc-telegram-work'));

    // Empty workspace state
    await act(async () => {
      await useAppStore.getState().addWorkspace('Trống', '✨');
    });
    expect(screen.getByTestId('empty-workspace-state')).toBeInTheDocument();
    await user.click(screen.getByText('Thêm ứng dụng đầu tiên'));
    expect(screen.getByTestId('modal-service-catalog')).toBeInTheDocument();
  });

  test('useAppStore handleShortcutCommand covers all keyboard command branches', async () => {
    setupCoverageApp();
    await useAppStore.getState().init();

    const commands = [
      'quick-switcher',
      'quick-switcher',
      'find-in-page',
      'toggle-shelf',
      'toggle-notifications',
      'toggle-notifications',
      'toggle-snippets',
      'toggle-split-view',
      'toggle-privacy-blur',
      'toggle-dnd',
      'lock-app',
      'open-settings',
      'open-help',
      'open-help',
      'add-service',
      'zoom-in',
      'zoom-out',
      'zoom-reset',
      'reset-active-session',
      'reload-service',
      'next-service',
      'prev-service',
      'switch-service-2',
      'switch-service:1',
    ] as const;

    await commands.reduce<Promise<void>>(
      (chain, cmd) =>
        chain.then(async () => {
          await act(async () => {
            await useAppStore.getState().handleShortcutCommand(cmd);
          });
        }),
      Promise.resolve(),
    );
    await act(async () => {
      const store = useAppStore.getState();
      await store.reorderWorkspaceServices('ws-work', [
        'svc-teams-work',
        'svc-zalo-work',
        'svc-telegram-work',
      ]);
      await store.setTileLayout('2-col', 'ws-work');
      await store.swapSplitPanes();
      await store.dismissSplitHint();
      await store.addSessionProfile('Shared Profile', '#10B981');
      await store.markAllNotificationsRead();
      await store.clearNotifications();
      await store.captureClipboardToShelf();
      await store.connectTelegramNative({ mode: 'bot', botToken: '123:abc' });
      await store.sendNativeReply('tg-chat-1001', 'Hello', 'telegram');
      await store.jumpToNotification({
        id: 'n1',
        serviceId: 'svc-zalo-work',
        workspaceId: 'ws-work',
        serviceName: 'Zalo Work',
        title: 'Hi',
        body: 'Test',
        timestamp: new Date().toISOString(),
        read: false,
      });
    });
    expect(useAppStore.getState().findBarOpen).toBe(true);
  });

  test('HelpModal, QuickSwitcher commands, and UnifiedInboxDrawer reply composer', async () => {
    const user = userEvent.setup();
    setupCoverageApp();

    render(<App />);
    await waitFor(() => expect(useAppStore.getState().initialized).toBe(true));

    // HelpModal buttons
    await act(async () => {
      useAppStore.getState().openModal('help', null);
    });
    await user.click(screen.getByTestId('btn-help-hard-reload'));
    await act(async () => {
      useAppStore.getState().openModal('help', null);
    });
    await user.click(screen.getByTestId('btn-help-reset-session'));
    await act(async () => {
      useAppStore.getState().openModal('help', null);
    });
    await user.click(screen.getByTestId('btn-help-open-lan-sync'));
    expect(screen.getByTestId('drawer-shelf')).toBeInTheDocument();

    // QuickSwitcher remaining filters & commands
    await act(async () => {
      await useAppStore.getState().addSnippet('Báo cáo', 'Đã gửi báo cáo');
      await useAppStore.getState().addLocalFilesToShelf(['C:\\Temp\\note.txt']);
      useAppStore.getState().openModal('quickSwitcher', null);
    });
    await (['workspace', 'snippet', 'file', 'all'] as const).reduce<Promise<void>>(
      (chain, filter) =>
        chain.then(async () => {
          await user.click(screen.getByTestId(`cmd-filter-${filter}`));
        }),
      Promise.resolve(),
    );
    const qsInput = screen.getByTestId('input-quick-switcher');
    await user.type(qsInput, 'zzzznohit');
    expect(screen.getByText(/Không tìm thấy kết quả/i)).toBeInTheDocument();
    await user.clear(qsInput);

    await [
      'switcher-item-cmd:mute-active',
      'switcher-item-cmd:sleep-active',
      'switcher-item-cmd:tile-2-col',
      'switcher-item-cmd:tile-2-top-1-bottom',
      'switcher-item-cmd:tile-3-pane',
      'switcher-item-cmd:dnd',
      'switcher-item-cmd:blur',
      'switcher-item-cmd:settings',
    ].reduce<Promise<void>>(
      (chain, cmdId) =>
        chain.then(async () => {
          await act(async () => {
            useAppStore.getState().openModal('quickSwitcher', null);
          });
          await user.click(screen.getByTestId(cmdId));
        }),
      Promise.resolve(),
    );

    // UnifiedInboxDrawer reply composer
    await act(async () => {
      await useAppStore.getState().connectNativeConnector('slack', { token: 'xoxb-1' });
      useAppStore.getState().setActiveDrawerTab('nativeInbox');
    });
    await user.type(screen.getByTestId('input-native-reply'), 'Đã nhận thông tin');
    await user.click(screen.getByTestId('btn-send-native-reply'));
    await waitFor(() => {
      expect(screen.getByTestId('drawer-native-inbox')).toHaveTextContent('Đã nhận thông tin');
    });
    await user.keyboard('{Escape}');

    // Sidebar context menu branches (rename, mute, sleep, session mode, split, reload, delete)
    fireEvent.contextMenu(screen.getByTestId('service-icon-svc-zalo-work'));
    expect(screen.getByTestId('service-context-menu')).toBeInTheDocument();
    await user.click(screen.getByText('Mở link trong app'));
    fireEvent.contextMenu(screen.getByTestId('service-icon-svc-zalo-work'));
    await user.click(screen.getByText('Xem cạnh nhau'));
    fireEvent.contextMenu(screen.getByTestId('service-icon-svc-zalo-work'));
    await user.click(screen.getByText('Tải lại'));
    fireEvent.contextMenu(screen.getByTestId('service-icon-svc-zalo-work'));
    await user.click(screen.getByText('Đặt lại phiên'));
    fireEvent.contextMenu(screen.getByTestId('service-icon-svc-gmail-test'));
    await user.click(within(screen.getByTestId('service-context-menu')).getByText('Xóa'));
    await user.click(screen.getByTestId('btn-confirm-context-delete'));

    // BroadcastMediaModal + bridge search/metrics/telegram edge branches
    await act(async () => {
      await useAppStore.getState().addLocalFilesToShelf(['C:\\Temp\\photo.png']);
      const shelfItem = useAppStore.getState().shelfItems[0];
      useAppStore.getState().openBroadcastModal(shelfItem);
    });
    expect(screen.getByTestId('modal-broadcast-media')).toBeInTheDocument();
    await user.click(screen.getByTestId('broadcast-target-svc-zalo-work'));
    await user.click(screen.getByTestId('btn-confirm-broadcast'));

    const b2 = createMemoryBridge(createDefaultConfig());
    await b2.connectors!.connectTelegram({
      mode: 'mtproto',
      apiId: 123,
      apiHash: 'abc',
      phoneNumber: '+8490',
      phoneCode: '11111',
    });
    await b2.connectors!.connectTelegram({ mode: 'bot', botToken: '' });
    await b2.shelf.addLocalFiles(['C:\\Temp\\report.pdf']);
    await b2.search!.query('');
    await b2.search!.query('report');
    await b2.search!.query('Zalo');
    await b2.views.hibernate('svc-zalo-work');
    await b2.views.wake('svc-zalo-work');
    await b2.config.importBackup();
    await b2.config.exportBackup();
    await b2.config.importBackup();

    // Cover permissions, metrics, downloads, LAN auto-stop on config save/import, & store fallbacks
    await b2.permissions!.list();
    await b2.permissions!.revoke('https://chat.zalo.me', 'media');
    await b2.permissions!.clear();
    await b2.metrics!.get();
    await b2.downloads.list();
    await b2.downloads.openFile('d1');
    await b2.downloads.showInFolder('d1');
    const cfgLan = await b2.config.get();
    await b2.config.save({
      ...cfgLan,
      settings: { ...cfgLan.settings, lanSyncEnabled: true },
    });
    await b2.lan!.start();
    await b2.lan!.getStatus();
    await b2.config.save({
      ...cfgLan,
      settings: { ...cfgLan.settings, lanSyncEnabled: false },
    });

    // Store defensive branches (no-connector / no-search / failed broadcast / null clipboard)
    const origConnectors = window.onechat?.connectors;
    const origSearch = window.onechat?.search;
    const origCapture = window.onechat?.shelf.captureClipboard;
    const origBroadcast = window.onechat?.shelf.broadcastToServices;
    if (window.onechat) {
      window.onechat.connectors = undefined;
      window.onechat.search = undefined;
      window.onechat.shelf.captureClipboard = async () => null;
      window.onechat.shelf.broadcastToServices = undefined;
      await act(async () => {
        const s = useAppStore.getState();
        await s.captureClipboardToShelf();
        await s.broadcastMediaToServices('missing', ['svc-zalo-work']);
        await s.runLocalSearch('hello');
        await s.connectNativeConnector('slack', { token: 'x' });
        await s.submitConnectorAuthStep('telegram', { code: '1' });
        await s.disconnectNativeConnector('slack');
        await s.sendNativeReply('c1', 'hi', 'slack');
        await s.handleShortcutCommand('switch-service-8');
        await s.handleShortcutCommand('open-help');
        await s.handleShortcutCommand('open-help');
        await s.handleShortcutCommand('toggle-notifications');
        await s.handleShortcutCommand('toggle-notifications');
      });
      window.onechat.connectors = origConnectors;
      window.onechat.search = origSearch;
      window.onechat.shelf.captureClipboard = origCapture;
      window.onechat.shelf.broadcastToServices = origBroadcast;
    }

    // Also cover bridge event emissions -> store subscribers
    await act(async () => {
      const s = useAppStore.getState();
      await s.broadcastMediaToServices('missing-id', ['svc-zalo-work']);
      await s.connectNativeConnector('google', {});
      await s.connectNativeConnector('microsoft-graph', {});
      await s.sendNativeReply('tg-chat-1001', '   ', 'telegram');
      await s.selectNativeThread('non-existent', 'telegram');
      await s.setServiceZoom('svc-zalo-work', 1.25);
      await s.toggleServiceMute('svc-zalo-work');
      await s.toggleSidebarCollapsed();
      await s.toggleSidebarCollapsed();
      await s.toggleGlobalDnd();
      await s.toggleGlobalDnd();
      await s.reloadService('svc-zalo-work', true);
      await s.resetServiceSession('svc-zalo-work');
      await s.captureActiveServiceLoginQr();
      await s.startLanSync();
      await s.stopLanSync();
      await s.setSplitRatio(0.4);
      await s.setSecondarySplitRatio(0.6);
      await s.setSplitService('svc-telegram-work');
      await s.setTertiaryService('svc-teams-work');
      await s.setSplitService('svc-teams-work');
      await s.setSplitService('svc-zalo-work');
      await s.setSplitService(null);
      await s.toggleSplitView();
      await s.toggleSplitView();
      await s.deleteService('svc-gmail-test');
    });

    await b2.views.setBounds(null, null, null);
    await b2.views.activate(null, null, null);
    await b2.views.insertText('svc-zalo-work', '');
    await b2.connectors!.disconnect('discord');
    await b2.connectors!.listMessages('telegram', 'tg-chat-1001', 5);
    await b2.connectors!.sendMessage('telegram', 'tg-chat-1001', 'hi');
    await b2.connectors!.connect!('slack', { token: 'xoxb-1' });
  });
});
