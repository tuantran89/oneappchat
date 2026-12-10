import '@testing-library/jest-dom';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import jsQR from 'jsqr';
import { createDefaultConfig, type LanPairingPayload } from '@onechat/shared';
import { App } from '../App';
import { createMemoryMobileEngine, setMobileEngineForTests } from '../lib/mobileBridge';
import { useMobileStore } from '../stores/useMobileStore';

jest.mock('jsqr', () => ({
  __esModule: true,
  default: jest.fn(),
}));

const VALID_PAIRING: LanPairingPayload = {
  format: 'onechat-lan-pair',
  version: 1,
  host: '192.168.1.88',
  hosts: ['192.168.1.88'],
  port: 49300,
  token: 'abcdef0123456789abcdef0123456789abcdef01',
  certFingerprintSha256: 'fedcba9876543210fedcba9876543210fedcba9876543210fedcba9876543210',
  deviceName: 'WORKSTATION-PC',
  expiresAt: new Date(Date.now() + 15 * 60 * 1000).toISOString(),
};

function setupApp(): void {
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
}

describe('Mobile Bottom Sheets: Shelf, LAN QR Sync, Snippets, Notifications, Settings & Lock', () => {
  jest.setTimeout(15_000);

  afterEach(() => {
    setMobileEngineForTests(null);
    jest.useRealTimers();
    jest.restoreAllMocks();
  });

  test('Shared Media Shelf picks files, toggles 1-tap Armed attachment, copies, shares, and clears', async () => {
    const user = userEvent.setup({ delay: null });
    setupApp();

    render(<App />);
    await waitFor(() => expect(useMobileStore.getState().initialized).toBe(true));

    await user.click(screen.getByTestId('btn-open-shelf'));
    expect(screen.getByTestId('shelf-empty-state')).toBeInTheDocument();

    await user.click(screen.getByTestId('btn-shelf-pick'));
    await user.click(screen.getByTestId('btn-shelf-pick'));
    expect(useMobileStore.getState().shelfItems).toHaveLength(2);

    const firstItem = useMobileStore.getState().shelfItems[0];
    await user.click(screen.getByTestId(`btn-arm-shelf-${firstItem.id}`));
    expect(screen.getByTestId('shelf-armed-notice')).toHaveTextContent(
      'Armed: Tap 📎 inside any chat to attach immediately',
    );

    await user.click(screen.getByTestId(`btn-copy-shelf-${firstItem.id}`));
    await user.click(screen.getByTestId(`btn-share-shelf-${firstItem.id}`));

    // Close sheet -> viewport banner shows armed status and allows disarming
    await user.click(screen.getByTestId('btn-close-shelf'));
    expect(screen.getByTestId('armed-shelf-banner')).toBeInTheDocument();
    await user.click(screen.getByTestId('btn-banner-disarm'));
    expect(screen.queryByTestId('armed-shelf-banner')).not.toBeInTheDocument();

    // Reopen shelf, remove 1 item, then clear all
    await user.click(screen.getByTestId('btn-open-shelf'));
    await user.click(screen.getByTestId(`btn-remove-shelf-${firstItem.id}`));
    expect(useMobileStore.getState().shelfItems).toHaveLength(1);
    await user.click(screen.getByTestId('btn-shelf-clear'));
    expect(screen.getByTestId('shelf-empty-state')).toBeInTheDocument();
  });

  test('LAN QR Sync supports camera fallback, live QR decode, config sync, pull to phone, and push to PC', async () => {
    const user = userEvent.setup({ delay: null });
    setupApp();

    // Stage one phone file first so we can push it to PC
    await useMobileStore.getState().pickFilesToShelf();

    render(<App />);
    await waitFor(() => expect(useMobileStore.getState().initialized).toBe(true));

    await user.click(screen.getByTestId('btn-open-lansync'));
    expect(screen.getByTestId('sheet-lansync')).toBeInTheDocument();

    // 1. Camera unavailable fallback
    const originalMediaDevices = navigator.mediaDevices;
    Object.defineProperty(navigator, 'mediaDevices', {
      value: undefined,
      configurable: true,
    });
    await user.click(screen.getByTestId('btn-toggle-qr-camera'));
    expect(screen.getByTestId('qr-camera-error')).toHaveTextContent('unavailable');

    // 2. Camera permission denied fallback
    Object.defineProperty(navigator, 'mediaDevices', {
      value: {
        getUserMedia: jest.fn().mockRejectedValue(new Error('Permission denied')),
      },
      configurable: true,
    });
    await user.click(screen.getByTestId('btn-toggle-qr-camera'));
    expect(screen.getByTestId('qr-camera-error')).toHaveTextContent('permission was denied');

    // 3. Manual invalid pairing JSON error banner
    await user.type(screen.getByTestId('input-lan-pairing-json'), 'not-json');
    await user.click(screen.getByTestId('btn-connect-lan'));
    expect(screen.getByTestId('lan-error-banner')).toBeInTheDocument();

    // 4. Live camera QR decode path via mocked getUserMedia + canvas + jsQR
    jest.useFakeTimers();
    const stopTrack = jest.fn();
    Object.defineProperty(navigator, 'mediaDevices', {
      value: {
        getUserMedia: jest.fn().mockResolvedValue({
          getTracks: () => [{ stop: stopTrack }],
        }),
      },
      configurable: true,
    });
    jest.spyOn(HTMLMediaElement.prototype, 'play').mockResolvedValue(undefined);
    Object.defineProperty(HTMLVideoElement.prototype, 'videoWidth', {
      get: () => 320,
      configurable: true,
    });
    Object.defineProperty(HTMLVideoElement.prototype, 'videoHeight', {
      get: () => 240,
      configurable: true,
    });
    jest.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({
      drawImage: jest.fn(),
      getImageData: jest.fn(() => ({
        data: new Uint8ClampedArray(16),
        width: 2,
        height: 2,
      })),
    } as unknown as CanvasRenderingContext2D);
    (jsQR as jest.Mock).mockReturnValueOnce({ data: JSON.stringify(VALID_PAIRING) });

    await act(async () => {
      fireEvent.click(screen.getByTestId('btn-toggle-qr-camera'));
    });
    expect(screen.getByTestId('qr-camera-viewport')).toBeInTheDocument();

    await act(async () => {
      jest.advanceTimersByTime(300);
    });

    await waitFor(() => {
      expect(screen.getByTestId('lan-connected-card')).toHaveTextContent('WORKSTATION-PC');
    });
    expect(stopTrack).toHaveBeenCalled();

    Object.defineProperty(navigator, 'mediaDevices', {
      value: originalMediaDevices,
      configurable: true,
    });
    jest.useRealTimers();

    // 3. Connected LAN actions: 1-tap sync config, pull from PC, send to PC, refresh, disconnect
    await user.click(screen.getByTestId('btn-lan-sync-config'));
    expect(useMobileStore.getState().config.snippets.some((s) => s.id === 'snip-pc-sync')).toBe(
      true,
    );

    await user.click(screen.getByTestId('btn-lan-pull-remote-shelf-1'));
    expect(
      useMobileStore.getState().shelfItems.some((s) => s.fileName === 'desktop-architecture.png'),
    ).toBe(true);

    const localItem = useMobileStore.getState().shelfItems[0];
    await user.click(screen.getByTestId(`btn-lan-push-${localItem.id}`));
    expect(useMobileStore.getState().lanSession.remoteShelfItems.length).toBeGreaterThanOrEqual(2);

    await user.click(screen.getByTestId('btn-lan-refresh'));
    await user.click(screen.getByTestId('btn-lan-disconnect'));
    expect(screen.queryByTestId('lan-connected-card')).not.toBeInTheDocument();
  });

  test('Snippets, Notifications, Settings toggles, Backup JSON, and PIN + Biometric Lock flows', async () => {
    const user = userEvent.setup({ delay: null });
    setupApp();

    render(<App />);
    await waitFor(() => expect(useMobileStore.getState().initialized).toBe(true));

    // Snippets: add, insert, delete
    await user.click(screen.getByTestId('btn-open-snippets'));
    await user.type(screen.getByTestId('input-snippet-title'), 'Standup');
    await user.type(screen.getByTestId('input-snippet-content'), 'Joining call in 2 mins');
    await user.click(screen.getByTestId('btn-add-snippet'));
    const standupSnip = useMobileStore
      .getState()
      .config.snippets.find((s) => s.title === 'Standup')!;
    await user.click(screen.getByTestId(`btn-delete-snippet-${standupSnip.id}`));
    await user.click(screen.getByTestId('btn-insert-snippet-snip-brb'));
    expect(screen.queryByTestId('sheet-snippets')).not.toBeInTheDocument();

    // Notifications: DND, mark read, clear, reopen, jump to notification
    await user.click(screen.getByTestId('btn-overflow-menu'));
    await user.click(screen.getByTestId('menu-notifications'));
    await user.click(screen.getByTestId('btn-notif-dnd'));
    await user.click(screen.getByTestId('btn-notif-read-all'));
    await user.click(screen.getByTestId('notif-item-notif-welcome'));
    expect(screen.queryByTestId('sheet-notifications')).not.toBeInTheDocument();

    await user.click(screen.getByTestId('btn-overflow-menu'));
    await user.click(screen.getByTestId('menu-notifications'));
    await user.click(screen.getByTestId('btn-notif-clear'));
    expect(screen.getByText('No recent notifications.')).toBeInTheDocument();
    await user.click(screen.getByLabelText('Close notifications'));

    // Settings: Theme, DND, Privacy Shield, Background Sync, Backups & PIN Lock
    await user.click(screen.getByTestId('btn-overflow-menu'));
    await user.click(screen.getByTestId('menu-settings'));

    await user.click(screen.getByTestId('btn-theme-light'));
    expect(document.documentElement.classList.contains('dark')).toBe(false);
    await user.click(screen.getByTestId('btn-theme-dark'));
    expect(document.documentElement.classList.contains('dark')).toBe(true);
    await user.click(screen.getByTestId('btn-theme-system'));
    await user.click(screen.getByTestId('btn-settings-dnd'));

    await user.click(screen.getByTestId('btn-settings-privacy-shield'));
    expect(useMobileStore.getState().privacyShield).toBe(true);

    await user.click(screen.getByTestId('btn-settings-bgsync'));
    expect(useMobileStore.getState().runtimeInfo.backgroundSyncEnabled).toBe(true);

    await user.click(screen.getByTestId('btn-reset-session'));

    // Backup invalid import error, then valid export & import
    await user.type(screen.getByTestId('textarea-backup-json'), 'bad-backup');
    await user.click(screen.getByTestId('btn-import-backup'));
    expect(screen.getByTestId('settings-backup-error')).toBeInTheDocument();

    await user.click(screen.getByTestId('btn-export-backup'));
    expect((screen.getByTestId('textarea-backup-json') as HTMLTextAreaElement).value).toContain(
      'onechat-backup',
    );
    await user.click(screen.getByTestId('btn-import-backup'));

    // Set PIN (invalid first, then valid 2468), test wrong disable PIN, then Lock App
    await user.type(screen.getByTestId('input-set-pin'), '12');
    await user.click(screen.getByTestId('btn-enable-pin'));
    expect(screen.getByTestId('settings-pin-error')).toBeInTheDocument();

    await user.clear(screen.getByTestId('input-set-pin'));
    await user.type(screen.getByTestId('input-set-pin'), '2468');
    await user.click(screen.getByTestId('btn-enable-pin'));
    expect(useMobileStore.getState().hasPin).toBe(true);

    await user.type(screen.getByTestId('input-disable-pin'), '9999');
    await user.click(screen.getByTestId('btn-disable-pin'));
    expect(screen.getByTestId('settings-pin-error')).toBeInTheDocument();
    await user.clear(screen.getByTestId('input-disable-pin'));

    await user.click(screen.getByTestId('btn-settings-lock-now'));
    expect(screen.getByTestId('mobile-lock-screen')).toBeInTheDocument();

    // Wrong PIN & Clear keypad -> Keypad unlock with 2-4-6-8
    await user.click(screen.getByTestId('btn-pad-9'));
    await user.click(screen.getByTestId('btn-pad-clear'));
    await user.click(screen.getByTestId('btn-pad-0'));
    await user.click(screen.getByTestId('btn-unlock-pin'));
    expect(screen.getByTestId('lock-error-msg')).toBeInTheDocument();

    await user.click(screen.getByTestId('btn-pad-2'));
    await user.click(screen.getByTestId('btn-pad-4'));
    await user.click(screen.getByTestId('btn-pad-6'));
    await user.click(screen.getByTestId('btn-pad-8'));
    await user.click(screen.getByTestId('btn-unlock-pin'));
    expect(screen.queryByTestId('mobile-lock-screen')).not.toBeInTheDocument();

    // Lock via overflow menu and unlock with Biometrics
    await user.click(screen.getByTestId('btn-overflow-menu'));
    await user.click(screen.getByTestId('menu-lock-now'));
    expect(screen.getByTestId('mobile-lock-screen')).toBeInTheDocument();
    await user.click(screen.getByTestId('btn-unlock-biometric'));
    expect(screen.queryByTestId('mobile-lock-screen')).not.toBeInTheDocument();

    // Disable PIN
    await user.click(screen.getByTestId('btn-overflow-menu'));
    await user.click(screen.getByTestId('menu-settings'));
    await user.type(screen.getByTestId('input-disable-pin'), '2468');
    await user.click(screen.getByTestId('btn-disable-pin'));
    expect(useMobileStore.getState().hasPin).toBe(false);
  });

  test('covers matchMedia system theme, shelf thumbnail, manual camera stop, empty LAN shelves, and failed biometrics', async () => {
    const user = userEvent.setup({ delay: null });
    const initialConfig = createDefaultConfig();
    const engine = createMemoryMobileEngine({
      initialConfig,
      runtimeInfo: {
        flavor: 'playstore',
        multiProfileSupported: false,
        biometricAvailable: true,
      },
      initialShelf: [
        {
          id: 'thumb-1',
          kind: 'photo',
          fileName: 'thumb.png',
          filePath: '/cache/thumb.png',
          mimeType: 'image/png',
          sizeBytes: 1200,
          sourceServiceId: null,
          sourceName: 'Camera',
          thumbnailDataUrl: 'data:image/png;base64,iVBORw0KGgo=',
          createdAt: new Date().toISOString(),
        },
      ],
      remoteShelf: [],
    });
    jest.spyOn(engine, 'unlockWithBiometrics').mockResolvedValue({ ok: false, error: 'Failed' });
    setMobileEngineForTests(engine);

    Object.defineProperty(window, 'matchMedia', {
      writable: true,
      value: jest.fn().mockImplementation((query: string) => ({
        matches: true,
        media: query,
        addEventListener: jest.fn(),
        removeEventListener: jest.fn(),
      })),
    });

    const { unmount } = render(<App />);
    unmount();

    render(<App />);
    await waitFor(() => expect(useMobileStore.getState().initialized).toBe(true));

    // Shelf thumbnail image renders, then clear shelf so LAN local shelf is empty too
    await user.click(screen.getByTestId('btn-open-shelf'));
    expect(screen.getByAltText('thumb.png')).toBeInTheDocument();
    await user.click(screen.getByTestId('btn-shelf-clear'));
    await user.click(screen.getByLabelText('Close Shared Media Shelf'));

    // Start & manually stop QR camera, then manually paste valid pairing JSON with empty shelves
    const stopTrack = jest.fn();
    Object.defineProperty(navigator, 'mediaDevices', {
      value: {
        getUserMedia: jest.fn().mockResolvedValue({
          getTracks: () => [{ stop: stopTrack }],
        }),
      },
      configurable: true,
    });
    jest.spyOn(HTMLMediaElement.prototype, 'play').mockResolvedValue(undefined);

    await user.click(screen.getByTestId('btn-open-lansync'));
    await user.click(screen.getByTestId('btn-toggle-qr-camera'));
    await user.click(screen.getByTestId('btn-toggle-qr-camera'));
    expect(stopTrack).toHaveBeenCalled();

    fireEvent.change(screen.getByTestId('input-lan-pairing-json'), {
      target: { value: JSON.stringify(VALID_PAIRING) },
    });
    await user.click(screen.getByTestId('btn-connect-lan'));
    expect(screen.getByText(/No files currently staged on your PC/)).toBeInTheDocument();
    expect(screen.getByText(/Stage photos or files in your Phone Shelf/)).toBeInTheDocument();
    await user.click(screen.getByTestId('btn-close-lansync'));

    // Playstore Settings notice + Lock & failed biometric message
    await user.click(screen.getByTestId('btn-overflow-menu'));
    await user.click(screen.getByTestId('menu-settings'));
    expect(screen.getByText(/Disabled on Play Store flavor/)).toBeInTheDocument();
    await user.click(screen.getByTestId('btn-close-settings'));

    await user.click(screen.getByTestId('btn-overflow-menu'));
    await user.click(screen.getByTestId('menu-lock-now'));
    await user.click(screen.getByTestId('btn-unlock-biometric'));
    expect(screen.getByTestId('lock-error-msg')).toHaveTextContent('Biometric verification failed');
  });
});
