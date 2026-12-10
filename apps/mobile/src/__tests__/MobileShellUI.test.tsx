import '@testing-library/jest-dom';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createDefaultConfig } from '@onechat/shared';
import { App } from '../App';
import {
  createMemoryMobileEngine,
  setMobileEngineForTests,
  type MemoryOneChatEngine,
} from '../lib/mobileBridge';
import { useMobileStore } from '../stores/useMobileStore';

function setupMobileApp(): MemoryOneChatEngine {
  const initialConfig = createDefaultConfig();
  const engine = createMemoryMobileEngine({ initialConfig });
  setMobileEngineForTests(engine);

  useMobileStore.setState({
    config: initialConfig,
    initialized: false,
    badges: {},
    hibernatedMap: {},
    notifications: [],
    shelfItems: [],
    armedShelfItemId: null,
    activeSheet: 'none',
    overflowMenuOpen: false,
    editingServiceId: null,
    showFocusChatList: false,
    findBarOpen: false,
    findQuery: '',
    isLocked: false,
    hasPin: false,
    privacyShield: false,
    imeBottomInset: 0,
    lastPrimaryBounds: null,
    lastSecondaryBounds: null,
    lanSession: {
      pairing: null,
      connected: false,
      busy: false,
      deviceName: null,
      activeHost: null,
      workspacesCount: 0,
      remoteShelfItems: [],
      error: null,
    },
    toastMessage: null,
  });

  return engine;
}

describe('Mobile Shell UI: Header, Viewport Stage, Dock, Workspaces & Service Catalog', () => {
  jest.setTimeout(15_000);

  afterEach(() => {
    setMobileEngineForTests(null);
    jest.restoreAllMocks();
  });

  test('switches services, cycles Focus/Desktop/Responsive modes, toggles Split View, Find, and Hibernation', async () => {
    const user = userEvent.setup({ delay: null });
    const engine = setupMobileApp();

    render(<App />);

    await waitFor(() => {
      expect(useMobileStore.getState().initialized).toBe(true);
    });

    expect(screen.getByTestId('mobile-header')).toBeInTheDocument();
    expect(screen.getByTestId('profile-isolation-subtitle')).toHaveTextContent(
      'ProfileStore • Isolated',
    );
    expect(screen.getByTestId('preview-card-svc-zalo-work')).toBeInTheDocument();

    // Emit unread badges for current and background workspace
    act(() => {
      engine.emitEvent('badgesUpdated', {
        badges: {
          'svc-zalo-work': { direct: 5, indirect: 0 },
          'svc-telegram-work': { direct: 0, indirect: 2 },
          'svc-messenger-personal': { direct: 1, indirect: 0 },
        },
      });
    });

    expect(screen.getByTestId('badge-direct-svc-zalo-work')).toHaveTextContent('5');
    expect(screen.getByTestId('badge-indirect-svc-telegram-work')).toBeInTheDocument();
    expect(screen.getByTestId('other-workspace-unread-dot')).toBeInTheDocument();

    // Zalo defaults to Responsive mode -> cycle Responsive -> Desktop -> Focus -> Responsive
    expect(screen.getByTestId('btn-display-mode')).toHaveTextContent('Responsive');
    expect(screen.queryByTestId('btn-focus-chats')).not.toBeInTheDocument();

    await user.click(screen.getByTestId('btn-display-mode'));
    expect(screen.getByTestId('btn-display-mode')).toHaveTextContent('Desktop');
    expect(screen.queryByTestId('btn-focus-chats')).not.toBeInTheDocument();

    await user.click(screen.getByTestId('btn-display-mode'));
    expect(screen.getByTestId('btn-display-mode')).toHaveTextContent('Focus');
    await user.click(screen.getByTestId('btn-focus-chats'));
    expect(screen.getByTestId('preview-card-svc-zalo-work')).toHaveTextContent(
      'Chat Sidebar Visible',
    );

    await user.click(screen.getByTestId('btn-display-mode'));
    expect(screen.getByTestId('btn-display-mode')).toHaveTextContent('Responsive');

    // Overflow actions: Split View, Find in Page, Reload, Mute, Hibernate & Wake
    await user.click(screen.getByTestId('btn-overflow-menu'));
    expect(engine.getOverlayActive()).toBe(true);
    await user.click(screen.getByTestId('menu-split-view'));
    expect(screen.getByTestId('mobile-split-pane')).toBeInTheDocument();
    expect(screen.getByTestId('preview-card-svc-telegram-work')).toBeInTheDocument();

    // Keyboard & pointer drag resize on split divider
    const stage = screen.getByTestId('mobile-viewport-stage');
    jest.spyOn(stage, 'getBoundingClientRect').mockReturnValue({
      x: 0,
      y: 48,
      width: 800,
      height: 600,
      top: 48,
      left: 0,
      right: 800,
      bottom: 648,
      toJSON: () => ({}),
    });
    const divider = screen.getByTestId('mobile-split-divider');
    fireEvent.keyDown(divider, { key: 'ArrowLeft' });
    fireEvent.keyDown(divider, { key: 'ArrowRight' });
    fireEvent.pointerDown(divider, { clientX: 400 });
    fireEvent.pointerMove(window, { clientX: 320 });
    fireEvent.pointerUp(window);

    // Find in page (including clearing query)
    await user.click(screen.getByTestId('btn-overflow-menu'));
    await user.click(screen.getByTestId('menu-find-in-page'));
    await user.type(screen.getByTestId('input-find-in-page'), 'invoice');
    await user.click(screen.getByTestId('btn-find-next'));
    await user.click(screen.getByTestId('btn-find-prev'));
    await user.clear(screen.getByTestId('input-find-in-page'));
    await user.click(screen.getByTestId('btn-close-find'));
    expect(screen.queryByTestId('mobile-find-bar')).not.toBeInTheDocument();

    // Mute & Reload
    await user.click(screen.getByTestId('btn-overflow-menu'));
    await user.click(screen.getByTestId('menu-mute-service'));
    await user.click(screen.getByTestId('btn-overflow-menu'));
    await user.click(screen.getByTestId('menu-reload-service'));

    // Hibernate active service and wake from wake card
    await user.click(screen.getByTestId('btn-overflow-menu'));
    await user.click(screen.getByTestId('menu-hibernate-service'));
    expect(screen.getByTestId('hibernation-card-svc-zalo-work')).toBeInTheDocument();

    await user.click(screen.getByTestId('btn-wake-svc-zalo-work'));
    expect(screen.queryByTestId('hibernation-card-svc-zalo-work')).not.toBeInTheDocument();

    // Switch primary service via BottomServiceDock
    await user.click(screen.getByTestId('dock-service-svc-telegram-work'));
    expect(screen.getByTestId('mobile-header')).toHaveTextContent('Telegram');
  });

  test('manages workspaces and adds multi-account & custom services with Play Store notice', async () => {
    const user = userEvent.setup({ delay: null });
    setupMobileApp();

    render(<App />);

    await waitFor(() => {
      expect(useMobileStore.getState().initialized).toBe(true);
    });

    // Open Catalog in Work workspace -> Zalo already exists, so suggested name is "Zalo #2"
    await user.click(screen.getByTestId('btn-dock-add-service'));
    expect(screen.getByTestId('sheet-catalog')).toBeInTheDocument();
    expect(screen.getByTestId('playstore-compliance-notice')).toHaveTextContent(
      'Independent multi-profile workspace browser',
    );
    expect(screen.getByTestId('input-catalog-name')).toHaveValue('Zalo #2');

    // Test invalid URL error on Custom template, then submit valid HTTPS service
    await user.click(screen.getByTestId('catalog-template-custom'));
    await user.clear(screen.getByTestId('input-catalog-url'));
    await user.type(screen.getByTestId('input-catalog-url'), 'ftp://unsafe.example.org');
    fireEvent.submit(screen.getByTestId('btn-submit-catalog').closest('form')!);
    expect(screen.getByTestId('catalog-error-msg')).toBeInTheDocument();

    await user.clear(screen.getByTestId('input-catalog-name'));
    await user.type(screen.getByTestId('input-catalog-name'), 'Team Portal');
    await user.clear(screen.getByTestId('input-catalog-url'));
    await user.type(screen.getByTestId('input-catalog-url'), 'https://chat.example.org');
    await user.selectOptions(screen.getByTestId('select-catalog-mode'), 'mobile-responsive');
    await user.click(screen.getByTestId('btn-submit-catalog'));

    expect(screen.getByTestId('mobile-header')).toHaveTextContent('Team Portal');

    // Edit & save service name, then reopen & remove newly added service
    await user.click(screen.getByTestId('btn-overflow-menu'));
    await user.click(screen.getByTestId('menu-edit-service'));
    await user.clear(screen.getByTestId('input-catalog-name'));
    await user.type(screen.getByTestId('input-catalog-name'), 'Team Portal v2');
    await user.click(screen.getByTestId('btn-submit-catalog'));
    expect(screen.getByTestId('mobile-header')).toHaveTextContent('Team Portal v2');

    await user.click(screen.getByTestId('btn-overflow-menu'));
    await user.click(screen.getByTestId('menu-edit-service'));
    await user.click(screen.getByTestId('btn-delete-service'));
    expect(screen.queryByText('Team Portal v2')).not.toBeInTheDocument();

    // Open Help & Quick Guide sheet from overflow menu
    await user.click(screen.getByTestId('btn-overflow-menu'));
    await user.click(screen.getByTestId('menu-help'));
    expect(screen.getByTestId('sheet-help')).toBeInTheDocument();
    await user.click(screen.getByTestId('btn-close-help'));
    expect(screen.queryByTestId('sheet-help')).not.toBeInTheDocument();

    // Direct 2-tap Remove Service from overflow menu & BottomServiceDock edit pencil
    expect(screen.getByTestId('dock-edit-svc-zalo-work')).toBeInTheDocument();
    await user.click(screen.getByTestId('btn-overflow-menu'));
    await user.click(screen.getByTestId('menu-remove-service'));
    await user.click(screen.getByTestId('menu-confirm-remove-service'));
    expect(screen.queryByTestId('dock-service-svc-zalo-work')).not.toBeInTheDocument();

    // Workspaces sheet: create new workspace -> renders empty workspace CTA -> switch & delete
    await user.click(screen.getByTestId('btn-workspace-pill'));
    expect(screen.getByTestId('sheet-workspaces')).toBeInTheDocument();
    await user.click(screen.getByTestId('btn-mute-workspace-ws-personal'));
    await user.type(screen.getByTestId('input-new-workspace'), 'Side Project');
    await user.click(screen.getByTestId('btn-create-workspace'));

    await user.click(screen.getByTestId('btn-close-workspaces'));
    expect(screen.getByTestId('mobile-empty-workspace')).toBeInTheDocument();

    await user.click(screen.getByTestId('btn-workspace-pill'));
    const createdWs = useMobileStore
      .getState()
      .config.workspaces.find((w) => w.name === 'Side Project')!;
    await user.click(screen.getByTestId(`btn-delete-workspace-${createdWs.id}`));
    await user.click(screen.getByTestId('btn-select-workspace-ws-personal'));
    expect(screen.getByTestId('btn-workspace-pill')).toHaveTextContent('Personal');
  });
});
