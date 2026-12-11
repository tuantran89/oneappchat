import '@testing-library/jest-dom';
import { act, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import jsQR from 'jsqr';
import { createDefaultConfig, type LanPairingPayload } from '@onechat/shared';
import { App } from '../App';
import {
  createMemoryMobileEngine,
  setMobileEngineForTests,
  type MemoryEngineOptions,
  type MemoryOneChatEngine,
} from '../lib/mobileBridge';
import { decodeQrDataUrl, setQrDecoderForTests } from '../lib/mobileUtils';
import { useMobileStore } from '../stores/useMobileStore';

jest.mock('jsqr', () => ({
  __esModule: true,
  default: jest.fn(),
}));

const VALID_PAIRING: LanPairingPayload = {
  format: 'onechat-lan-pair',
  version: 1,
  host: '192.168.1.99',
  hosts: ['192.168.1.99'],
  port: 49310,
  token: 'abcdef0123456789abcdef0123456789abcdef01',
  certFingerprintSha256: 'fedcba9876543210fedcba9876543210fedcba9876543210fedcba9876543210',
  deviceName: 'DESKTOP-MAIN',
  expiresAt: new Date(Date.now() + 15 * 60 * 1000).toISOString(),
};

function setupApp(options: MemoryEngineOptions = {}): MemoryOneChatEngine {
  const initialConfig = options.initialConfig ?? createDefaultConfig();
  const engine = createMemoryMobileEngine({ ...options, initialConfig });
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
    installedApps: [],
    authenticatedMap: {},
    phoneLinkPreview: null,
    phoneLinkBusy: false,
    lastPhoneLinkOutcome: null,
    lanRemoteServices: [],
    toastMessage: null,
  });

  return engine;
}

describe('Same-Phone & Desktop-to-Phone Account Linking', () => {
  jest.setTimeout(15_000);

  afterEach(() => {
    setQrDecoderForTests(null);
    setMobileEngineForTests(null);
    jest.restoreAllMocks();
  });

  test('Zalo shows live QR preview, 1-tap links via http://zaloapp.com/qr/l, blocks null QR, and auto-closes on serviceAuthChanged', async () => {
    const user = userEvent.setup({ delay: null });
    const engine = setupApp();
    const captureSpy = jest.spyOn(engine, 'captureServiceLoginQr');
    const triggerSpy = jest.spyOn(engine, 'triggerNativeAppLink');
    const openNativeSpy = jest.spyOn(engine, 'openInstalledNativeApp');

    setQrDecoderForTests(async () => 'http://zaloapp.com/qr/l?tk=zaloqr:v2_demo_123');

    render(<App />);
    await waitFor(() => expect(useMobileStore.getState().initialized).toBe(true));

    expect(screen.getByTestId('btn-phone-link')).toBeInTheDocument();
    expect(screen.getByTestId('phone-link-installed-dot')).toBeInTheDocument();

    await user.click(screen.getByTestId('btn-phone-link'));
    expect(screen.getByTestId('sheet-phone-link')).toBeInTheDocument();
    expect(screen.getByTestId('phone-link-installed-badge')).toHaveTextContent(
      'Installed on this phone ✓',
    );
    expect(screen.getByTestId('phone-link-zalo-tip')).toHaveTextContent('Chọn ảnh có sẵn');
    expect(screen.getByTestId('phone-link-zalo-tip')).toHaveTextContent('#1 newest photo');
    expect(screen.getByTestId('btn-phone-link-primary')).toHaveTextContent(
      '📲 Open Zalo Confirm / Save QR #1 to Gallery',
    );
    expect(screen.getByTestId('btn-zalo-continue-in-app')).toHaveTextContent(
      'Continue with Phone & Password Inside OneChatApp',
    );

    // Live QR preview auto-captured on open with 1-tap readiness
    await waitFor(() =>
      expect(screen.getByTestId('phone-link-live-qr-preview')).toBeInTheDocument(),
    );
    await waitFor(() =>
      expect(screen.getByTestId('phone-link-qr-status')).toHaveTextContent(
        'Ready for 1-Tap Link ✓',
      ),
    );

    // Manual Refresh QR button
    const capturesBefore = captureSpy.mock.calls.length;
    await user.click(screen.getByTestId('btn-refresh-phone-qr'));
    await waitFor(() => expect(captureSpy.mock.calls.length).toBeGreaterThan(capturesBefore));

    // Primary 1-Tap Zalo deep-link CTA (passes both decoded URL + qrImageDataUrl backup)
    await user.click(screen.getByTestId('btn-phone-link-primary'));
    expect(triggerSpy).toHaveBeenCalledWith(
      expect.objectContaining({
        recipeId: 'zalo',
        qrText: 'http://zaloapp.com/qr/l?tk=zaloqr:v2_demo_123',
        qrImageDataUrl: expect.stringMatching(/^data:image\/png;base64,/),
        autoCleanupMs: 120_000,
      }),
    );
    expect(useMobileStore.getState().lastPhoneLinkOutcome?.actionTaken).toBe('deep-link');
    expect(screen.getByTestId('phone-link-outcome-message')).toHaveTextContent(
      'Opened Zalo directly to confirm sign-in',
    );
    expect(screen.getByTestId('phone-link-qr-preview')).toBeInTheDocument();

    // Non-deep-link Zalo QR payload falls back to gallery-saved cleanly
    setQrDecoderForTests(async () => 'zalo-non-url-qr-payload');
    await user.click(screen.getByTestId('btn-phone-link-primary'));
    expect(useMobileStore.getState().lastPhoneLinkOutcome?.actionTaken).toBe('gallery-saved');

    // Split-screen Zalo CTA
    await user.click(screen.getByTestId('btn-phone-link-split'));
    expect(triggerSpy).toHaveBeenLastCalledWith(
      expect.objectContaining({
        recipeId: 'zalo',
        launchAdjacent: true,
        autoCleanupMs: 120_000,
      }),
    );

    // When decoder returns null on Zalo, do NOT call triggerNativeAppLink
    const callsBeforeBlocked = triggerSpy.mock.calls.length;
    setQrDecoderForTests(async () => null);
    await user.click(screen.getByTestId('btn-phone-link-primary'));
    expect(triggerSpy.mock.calls.length).toBe(callsBeforeBlocked);
    expect(useMobileStore.getState().lastPhoneLinkOutcome?.ok).toBe(false);
    expect(screen.getByTestId('phone-link-outcome-message')).toHaveTextContent(
      'Waiting for login QR code to load in WebView',
    );

    // Open Installed Native App button under Other Actions
    await user.click(screen.getByTestId('btn-open-native-app'));
    expect(openNativeSpy).toHaveBeenCalledWith({ recipeId: 'zalo', launchAdjacent: false });

    // Continue with Phone & Password Inside OneChatApp closes sheet
    await user.click(screen.getByTestId('btn-zalo-continue-in-app'));
    expect(screen.queryByTestId('sheet-phone-link')).not.toBeInTheDocument();
    await user.click(screen.getByTestId('btn-phone-link'));
    expect(screen.getByTestId('sheet-phone-link')).toBeInTheDocument();

    // serviceAuthChanged with authenticated: true auto-closes PhoneLinkSheet & shows toast
    await act(async () => {
      engine.emitEvent('serviceAuthChanged', {
        serviceId: 'svc-zalo-work',
        authenticated: true,
      });
    });
    expect(screen.queryByTestId('sheet-phone-link')).not.toBeInTheDocument();
    expect(useMobileStore.getState().authenticatedMap['svc-zalo-work']).toBe(true);
    expect(useMobileStore.getState().toastMessage).toBe(
      '✓ Account linked and active inside OneChatApp!',
    );

    // Re-opening sheet shows emerald authenticated banner
    await user.click(screen.getByTestId('btn-phone-link'));
    expect(screen.getByTestId('phone-link-authenticated-banner')).toHaveTextContent(
      'Account Linked & Signed In Inside OneChatApp',
    );
    await user.click(screen.getByTestId('btn-phone-link-return-chat'));
    expect(screen.queryByTestId('sheet-phone-link')).not.toBeInTheDocument();
  });

  test('Telegram 1-tap QR links via tg://login and blocks fallthrough when jsQR returns null or evil URL', async () => {
    const user = userEvent.setup({ delay: null });
    const engine = setupApp();
    const triggerSpy = jest.spyOn(engine, 'triggerNativeAppLink');

    setQrDecoderForTests(async () => 'tg://login?token=mock_token_123');

    render(<App />);
    await waitFor(() => expect(useMobileStore.getState().initialized).toBe(true));

    await act(async () => {
      await useMobileStore.getState().selectService('svc-telegram-work');
    });
    await user.click(screen.getByTestId('btn-phone-link'));

    await waitFor(() =>
      expect(screen.getByTestId('phone-link-qr-status')).toHaveTextContent(
        'Ready for 1-Tap Link ✓',
      ),
    );
    expect(screen.getByTestId('btn-phone-link-primary')).toHaveTextContent(
      '⚡ 1-Tap Confirm in Telegram App (QR Deep-Link)',
    );
    expect(screen.getByTestId('btn-telegram-phone-code')).toHaveTextContent(
      '📲 Sign In by Phone Number (Get 5-Digit Code in Telegram Notification)',
    );

    await user.click(screen.getByTestId('btn-phone-link-primary'));
    expect(triggerSpy).toHaveBeenCalledTimes(1);
    expect(triggerSpy).toHaveBeenCalledWith(
      expect.objectContaining({
        recipeId: 'telegram',
        qrText: 'tg://login?token=mock_token_123',
        autoCleanupMs: 120_000,
      }),
    );
    expect(useMobileStore.getState().lastPhoneLinkOutcome?.actionTaken).toBe('deep-link');
    expect(screen.getByTestId('phone-link-outcome-message')).toHaveTextContent('1-tap login');

    // CRITICAL: When jsQR returns null, NEVER call triggerNativeAppLink!
    setQrDecoderForTests(async () => null);
    await user.click(screen.getByTestId('btn-phone-link-primary'));
    expect(triggerSpy).toHaveBeenCalledTimes(1);
    expect(useMobileStore.getState().lastPhoneLinkOutcome).toEqual(
      expect.objectContaining({
        ok: false,
        actionTaken: 'failed',
      }),
    );
    expect(screen.getByTestId('phone-link-outcome-message')).toHaveTextContent(
      'Waiting for login QR code to load in WebView — tap Refresh QR and try again.',
    );

    // Disallowed QR URL must also block calling triggerNativeAppLink!
    setQrDecoderForTests(async () => 'https://evil.example.com/phish');
    await user.click(screen.getByTestId('btn-phone-link-primary'));
    expect(triggerSpy).toHaveBeenCalledTimes(1);
    expect(useMobileStore.getState().lastPhoneLinkOutcome?.ok).toBe(false);
    expect(screen.getByTestId('phone-link-outcome-message')).toHaveTextContent(
      'Blocked untrusted QR link',
    );

    // Secondary Telegram Phone Number button switches login method, closes sheet, shows toast
    const switchMethodSpy = jest.spyOn(engine, 'switchServiceLoginMethod');
    await user.click(screen.getByTestId('btn-telegram-phone-code'));
    expect(switchMethodSpy).toHaveBeenCalledWith({
      serviceId: 'svc-telegram-work',
      method: 'phone',
    });
    expect(screen.queryByTestId('sheet-phone-link')).not.toBeInTheDocument();
    expect(useMobileStore.getState().toastMessage).toBe(
      'Switched Telegram to Phone Number login (5-digit code will arrive in your Telegram app notification)',
    );
  });

  test('decodes fallbackQrImageDataUrl when primary qrImageDataUrl returns null', async () => {
    const user = userEvent.setup({ delay: null });
    const engine = setupApp();
    const triggerSpy = jest.spyOn(engine, 'triggerNativeAppLink');

    const primaryDataUrl = 'data:image/png;base64,PRIMARY_UNREADABLE';
    const fallbackDataUrl = 'data:image/png;base64,FALLBACK_READABLE';
    jest.spyOn(engine, 'captureServiceLoginQr').mockResolvedValue({
      ok: true,
      authenticated: false,
      qrImageDataUrl: primaryDataUrl,
      fallbackQrImageDataUrl: fallbackDataUrl,
      pageUrl: 'https://web.telegram.org/a/',
    });

    setQrDecoderForTests(async (dataUrl) => {
      if (dataUrl === primaryDataUrl) {
        return null;
      }
      if (dataUrl === fallbackDataUrl) {
        return 'tg://login?token=fallback_bitmap_token_777';
      }
      return null;
    });

    render(<App />);
    await waitFor(() => expect(useMobileStore.getState().initialized).toBe(true));

    await act(async () => {
      await useMobileStore.getState().selectService('svc-telegram-work');
    });
    await user.click(screen.getByTestId('btn-phone-link'));

    await waitFor(() =>
      expect(screen.getByTestId('phone-link-qr-status')).toHaveTextContent(
        'Ready for 1-Tap Link ✓',
      ),
    );
    expect(useMobileStore.getState().phoneLinkPreview?.decodedQr).toBe(
      'tg://login?token=fallback_bitmap_token_777',
    );

    await user.click(screen.getByTestId('btn-phone-link-primary'));
    expect(triggerSpy).toHaveBeenCalledWith(
      expect.objectContaining({
        recipeId: 'telegram',
        qrText: 'tg://login?token=fallback_bitmap_token_777',
      }),
    );
  });

  test('WhatsApp supports BOTH 1-tap wa.me QR deep-link and in-sheet phone number -> 8-char code K7M9-P2X4', async () => {
    const user = userEvent.setup({ delay: null });
    const cfg = createDefaultConfig();
    cfg.services.push({
      id: 'svc-whatsapp-work',
      workspaceId: 'ws-work',
      recipeId: 'whatsapp',
      name: 'WhatsApp',
      url: 'https://web.whatsapp.com',
      customCss: '',
      isMuted: false,
      audioMuted: false,
      zoomFactor: 1,
      hibernationMinutes: 0,
      order: 3,
      createdAt: new Date().toISOString(),
    });
    cfg.workspaces[0].activeServiceId = 'svc-whatsapp-work';

    const engine = setupApp({ initialConfig: cfg });
    const submitPhoneSpy = jest.spyOn(engine, 'submitPhonePairingNumber');
    const triggerSpy = jest.spyOn(engine, 'triggerNativeAppLink');
    const openNativeSpy = jest.spyOn(engine, 'openInstalledNativeApp');

    setQrDecoderForTests(async () => 'https://wa.me/settings/linked_devices#2@wa_demo_token_99');

    render(<App />);
    await waitFor(() => expect(useMobileStore.getState().initialized).toBe(true));

    await user.click(screen.getByTestId('btn-phone-link'));
    expect(screen.getByTestId('btn-phone-link-primary')).toHaveTextContent(
      '⚡ 1-Tap Link via WhatsApp App',
    );
    expect(screen.getByTestId('input-whatsapp-phone')).toBeInTheDocument();
    expect(screen.getByTestId('btn-whatsapp-get-code')).toHaveTextContent(
      'Generate 8-Char Link Code',
    );

    // 1-Tap WhatsApp QR link via wa.me/settings/linked_devices
    await waitFor(() =>
      expect(screen.getByTestId('phone-link-qr-status')).toHaveTextContent(
        'Ready for 1-Tap Link ✓',
      ),
    );
    await user.click(screen.getByTestId('btn-phone-link-primary'));
    expect(triggerSpy).toHaveBeenCalledTimes(1);
    expect(triggerSpy).toHaveBeenCalledWith(
      expect.objectContaining({
        recipeId: 'whatsapp',
        qrText: 'https://wa.me/settings/linked_devices#2@wa_demo_token_99',
        autoCleanupMs: 120_000,
      }),
    );
    expect(useMobileStore.getState().lastPhoneLinkOutcome?.actionTaken).toBe('deep-link');

    // When WhatsApp QR decoder returns null, 1-tap button blocks fallthrough
    setQrDecoderForTests(async () => null);
    await user.click(screen.getByTestId('btn-phone-link-primary'));
    expect(triggerSpy).toHaveBeenCalledTimes(1);
    expect(useMobileStore.getState().lastPhoneLinkOutcome?.ok).toBe(false);
    expect(screen.getByTestId('phone-link-outcome-message')).toHaveTextContent(
      'Waiting for WhatsApp login QR code to load in WebView',
    );

    // Short invalid number rejected before hitting native bridge
    await user.type(screen.getByTestId('input-whatsapp-phone'), '123');
    await user.click(screen.getByTestId('btn-whatsapp-get-code'));
    expect(submitPhoneSpy).not.toHaveBeenCalled();
    expect(useMobileStore.getState().lastPhoneLinkOutcome?.ok).toBe(false);

    // Valid phone number submits to native bridge & displays K7M9-P2X4 without jumping out
    await user.clear(screen.getByTestId('input-whatsapp-phone'));
    await user.type(screen.getByTestId('input-whatsapp-phone'), '+84 912 345 678');
    await user.click(screen.getByTestId('btn-whatsapp-get-code'));

    expect(submitPhoneSpy).toHaveBeenCalledWith({
      serviceId: 'svc-whatsapp-work',
      phoneNumber: '+84 912 345 678',
    });
    expect(triggerSpy).toHaveBeenCalledTimes(1);
    expect(useMobileStore.getState().lastPhoneLinkOutcome?.actionTaken).toBe('code-copied');
    expect(screen.getByTestId('whatsapp-pairing-code')).toHaveTextContent('K7M9-P2X4');

    // User taps explicit Open WhatsApp to Confirm Code button
    await user.click(screen.getByTestId('btn-whatsapp-open-confirm'));
    expect(openNativeSpy).toHaveBeenCalledWith({ recipeId: 'whatsapp', launchAdjacent: false });

    // Secondary WhatsApp QR split-screen action
    await user.click(screen.getByTestId('btn-phone-link-whatsapp-qr'));
    expect(triggerSpy).toHaveBeenLastCalledWith(
      expect.objectContaining({
        recipeId: 'whatsapp',
        launchAdjacent: true,
      }),
    );

    // Failure & thrown exception branches for submitWhatsAppPairingPhone
    submitPhoneSpy
      .mockResolvedValueOnce({ ok: false, error: 'Phone number button not visible yet' })
      .mockRejectedValueOnce(new Error('Bridge error'));
    await act(async () => {
      const failRes = await useMobileStore.getState().submitWhatsAppPairingPhone('+84 912 345 678');
      expect(failRes?.ok).toBe(false);
      const errRes = await useMobileStore.getState().submitWhatsAppPairingPhone('+84 912 345 678');
      expect(errRes?.actionTaken).toBe('failed');
    });
  });

  test('MobileCatalogModal Installed on This Phone strip adds or selects service and opens PhoneLinkSheet', async () => {
    const user = userEvent.setup({ delay: null });
    setupApp();

    render(<App />);
    await waitFor(() => expect(useMobileStore.getState().initialized).toBe(true));

    await act(async () => {
      await useMobileStore.getState().openSheet('catalog');
    });
    expect(screen.getByTestId('installed-apps-strip')).toBeInTheDocument();

    // Tap WhatsApp (not in default ws-work yet) -> adds WhatsApp and opens phonelink sheet
    await user.click(screen.getByTestId('installed-app-pill-whatsapp'));
    await waitFor(() => expect(screen.getByTestId('sheet-phone-link')).toBeInTheDocument());
    expect(
      useMobileStore.getState().config.services.some((svc) => svc.recipeId === 'whatsapp'),
    ).toBe(true);

    // Reopen catalog and tap Zalo (already in ws-work) -> selects existing Zalo and opens phonelink
    await act(async () => {
      await useMobileStore.getState().openSheet('catalog');
    });
    await user.click(screen.getByTestId('installed-app-pill-zalo'));
    await waitFor(() => expect(screen.getByTestId('sheet-phone-link')).toBeInTheDocument());
    expect(useMobileStore.getState().config.workspaces[0].activeServiceId).toBe('svc-zalo-work');
  });

  test('MobileLanSyncSheet Approve Desktop Login relay fetches PC QR and triggers native phone app link', async () => {
    const user = userEvent.setup({ delay: null });
    const engine = setupApp();
    const lanFetchSpy = jest.spyOn(engine, 'lanFetchLoginQr');
    const triggerSpy = jest.spyOn(engine, 'triggerNativeAppLink');

    setQrDecoderForTests(async () => 'tg://login?token=desktop_pc_relay_999');

    render(<App />);
    await waitFor(() => expect(useMobileStore.getState().initialized).toBe(true));

    await act(async () => {
      await useMobileStore.getState().connectLanPairing(VALID_PAIRING);
      await useMobileStore.getState().openSheet('lansync');
    });

    expect(screen.getByTestId('lan-desktop-login-relay')).toBeInTheDocument();
    await user.click(screen.getByTestId('btn-lan-load-services'));

    const tgApproveBtn = await screen.findByTestId('btn-lan-approve-login-svc-telegram-work');
    await user.click(tgApproveBtn);

    expect(lanFetchSpy).toHaveBeenCalledWith({
      pairing: VALID_PAIRING,
      serviceId: 'svc-telegram-work',
    });
    expect(triggerSpy).toHaveBeenCalledWith(
      expect.objectContaining({
        recipeId: 'telegram',
        qrText: 'tg://login?token=desktop_pc_relay_999',
        autoCleanupMs: 120_000,
      }),
    );
    expect(useMobileStore.getState().lastPhoneLinkOutcome?.actionTaken).toBe('deep-link');
  });

  test('handles non-installed Discord, Teams 2FA guide, authenticated capture, empty state, and error branches', async () => {
    const user = userEvent.setup({ delay: null });
    const cfg = createDefaultConfig();
    cfg.services.push({
      id: 'svc-discord-work',
      workspaceId: 'ws-work',
      recipeId: 'discord',
      name: 'Discord',
      url: 'https://discord.com/app',
      customCss: '',
      isMuted: false,
      audioMuted: false,
      zoomFactor: 1,
      hibernationMinutes: 30,
      order: 3,
      createdAt: new Date().toISOString(),
    });
    cfg.workspaces[0].activeServiceId = 'svc-discord-work';

    const engine = setupApp({ initialConfig: cfg });
    const triggerSpy = jest.spyOn(engine, 'triggerNativeAppLink');
    render(<App />);
    await waitFor(() => expect(useMobileStore.getState().initialized).toBe(true));

    await user.click(screen.getByTestId('btn-phone-link'));
    expect(screen.getByTestId('phone-link-not-installed-badge')).toHaveTextContent(
      'App not detected on phone',
    );
    expect(screen.getByTestId('btn-phone-link-primary')).toHaveTextContent(
      '⚡ 1-Tap Link Account into OneChatApp',
    );
    expect(screen.queryByTestId('btn-telegram-phone-code')).not.toBeInTheDocument();

    // Discord with null decoded QR blocks triggerNativeAppLink
    await user.click(screen.getByTestId('btn-phone-link-primary'));
    expect(triggerSpy).not.toHaveBeenCalled();
    expect(useMobileStore.getState().lastPhoneLinkOutcome?.actionTaken).toBe('failed');

    // Teams installed -> 2-step guide + Authenticator + teams.microsoft.com fallback
    await act(async () => {
      await useMobileStore.getState().selectService('svc-teams-work');
    });
    expect(screen.getByTestId('phone-link-2fa-guide')).toHaveTextContent('Step 1:');
    expect(screen.getByTestId('btn-phone-link-primary')).toHaveTextContent(
      'Continue Sign-In Inside OneChatApp',
    );
    expect(screen.getByTestId('btn-phone-link-approve-2fa')).toHaveTextContent(
      'Open Microsoft Authenticator',
    );
    expect(screen.getByTestId('btn-teams-fallback-domain')).toHaveTextContent(
      '🔄 Webpage Not Loading? Switch to teams.microsoft.com',
    );
    await user.click(screen.getByTestId('btn-phone-link-approve-2fa'));
    expect(useMobileStore.getState().lastPhoneLinkOutcome?.actionTaken).toBe('opened-app');

    // Clicking Teams fallback domain button updates URL, invokes bridge, closes sheet, shows toast
    const teamsSwitchSpy = jest.spyOn(engine, 'switchServiceLoginMethod');
    await user.click(screen.getByTestId('btn-teams-fallback-domain'));
    expect(teamsSwitchSpy).toHaveBeenCalledWith({
      serviceId: 'svc-teams-work',
      method: 'teams-com',
    });
    expect(screen.queryByTestId('sheet-phone-link')).not.toBeInTheDocument();
    expect(
      useMobileStore.getState().config.services.find((s) => s.id === 'svc-teams-work')?.url,
    ).toBe('https://teams.microsoft.com/v2/');
    expect(useMobileStore.getState().toastMessage).toBe(
      'Switched Microsoft Teams to teams.microsoft.com/v2/',
    );

    // Reopen sheet and verify clicking primary button closes sheet for in-app sign-in
    await user.click(screen.getByTestId('btn-phone-link'));
    await user.click(screen.getByTestId('btn-phone-link-primary'));
    expect(screen.queryByTestId('sheet-phone-link')).not.toBeInTheDocument();

    // Cover switchActiveServiceLoginMethod 'qr', failure, and error branches
    teamsSwitchSpy
      .mockResolvedValueOnce({ ok: true })
      .mockResolvedValueOnce({ ok: false })
      .mockRejectedValueOnce(new Error('Switch bridge failed'));
    await act(async () => {
      await useMobileStore.getState().switchActiveServiceLoginMethod('qr');
      expect(useMobileStore.getState().toastMessage).toBe('Switched to QR code login.');
      await useMobileStore.getState().switchActiveServiceLoginMethod('phone');
      expect(useMobileStore.getState().toastMessage).toBe(
        'Could not switch login method — try reloading the chat.',
      );
      await useMobileStore.getState().switchActiveServiceLoginMethod('phone');
      expect(useMobileStore.getState().toastMessage).toBe(
        'Could not switch login method — try reloading the chat.',
      );
    });
    teamsSwitchSpy.mockRestore();

    // Open native app defaulting to active service (with split-screen flag) & non-installed app
    await act(async () => {
      expect(await useMobileStore.getState().openNativePhoneApp(undefined, true)).toBe(true);
      expect(await useMobileStore.getState().openNativePhoneApp('discord', false)).toBe(false);
    });

    // Capture authenticated, failure, and thrown exception branches on Zalo
    await act(async () => {
      await useMobileStore.getState().selectService('svc-zalo-work');
    });
    const captureSpy = jest
      .spyOn(engine, 'captureServiceLoginQr')
      .mockResolvedValueOnce({ ok: true, authenticated: true })
      .mockResolvedValueOnce({ ok: true, authenticated: true })
      .mockResolvedValueOnce({ ok: false, error: 'WebView busy' })
      .mockRejectedValueOnce(new Error('Native bridge crash'))
      .mockResolvedValueOnce({ ok: false, error: 'Not ready' })
      .mockRejectedValueOnce(new Error('Preview crash'));

    await act(async () => {
      await useMobileStore.getState().previewActiveServiceLoginQr();
    });
    expect(useMobileStore.getState().authenticatedMap['svc-zalo-work']).toBe(true);

    await act(async () => {
      const authRes = await useMobileStore.getState().linkActiveServiceWithPhoneApp('qr-gallery');
      expect(authRes?.ok).toBe(true);
    });

    let failRes = null;
    await act(async () => {
      failRes = await useMobileStore.getState().linkActiveServiceWithPhoneApp('qr-gallery');
    });
    expect(failRes).toEqual(expect.objectContaining({ ok: false, message: 'WebView busy' }));

    let crashRes = null;
    await act(async () => {
      crashRes = await useMobileStore.getState().linkActiveServiceWithPhoneApp('auto');
    });
    expect(crashRes).toEqual(expect.objectContaining({ ok: false, actionTaken: 'failed' }));

    await act(async () => {
      await useMobileStore.getState().previewActiveServiceLoginQr();
      expect(useMobileStore.getState().phoneLinkPreview?.error).toBe('Not ready');
      await useMobileStore.getState().previewActiveServiceLoginQr();
      expect(useMobileStore.getState().phoneLinkPreview?.error).toBe(
        'Could not capture login QR from WebView.',
      );
    });
    captureSpy.mockRestore();

    // Approve Desktop login guard & error branches
    await act(async () => {
      expect(
        await useMobileStore.getState().approveDesktopLoginFromPhone(cfg.services[0]),
      ).toBeNull();
      await useMobileStore.getState().connectLanPairing(VALID_PAIRING);
    });

    jest.spyOn(engine, 'lanFetchLoginQr').mockResolvedValueOnce({
      ok: false,
      serviceId: 'missing',
      recipeId: 'custom',
      serviceName: 'Missing',
      capturedAt: new Date().toISOString(),
      error: 'Desktop service missing',
    });
    await act(async () => {
      const res = await useMobileStore.getState().approveDesktopLoginFromPhone(cfg.services[0]);
      expect(res?.ok).toBe(false);
    });

    jest.spyOn(engine, 'lanFetchLoginQr').mockRejectedValueOnce(new Error('Socket timeout'));
    await act(async () => {
      const res = await useMobileStore.getState().approveDesktopLoginFromPhone(cfg.services[0]);
      expect(res?.actionTaken).toBe('failed');
    });

    jest.spyOn(engine, 'lanPullConfig').mockResolvedValueOnce({ ok: false, error: 'Timeout' });
    await act(async () => {
      await useMobileStore.getState().refreshLanRemoteServices();
    });
    expect(useMobileStore.getState().lanSession.error).toBe('Timeout');

    // Empty workspace shows phone-link-empty & guards linking actions
    await act(async () => {
      await useMobileStore.getState().addWorkspace('Empty', '🧪');
      await useMobileStore.getState().openSheet('phonelink');
    });
    expect(screen.getByTestId('phone-link-empty')).toBeInTheDocument();
    await act(async () => {
      await useMobileStore.getState().previewActiveServiceLoginQr();
      expect(useMobileStore.getState().phoneLinkPreview).toBeNull();
      expect(await useMobileStore.getState().submitWhatsAppPairingPhone('+84912345678')).toBeNull();
      expect(await useMobileStore.getState().linkActiveServiceWithPhoneApp()).toBeNull();
      await useMobileStore.getState().switchActiveServiceLoginMethod('phone');
      expect(useMobileStore.getState().toastMessage).toBe('Select a chat service first.');
      expect(await useMobileStore.getState().openNativePhoneApp()).toBe(false);
    });

    // HelpSheet shows updated v1.1.2 title and Link Phone Account card
    await act(async () => {
      await useMobileStore.getState().openSheet('help');
    });
    expect(screen.getByText('OneChatApp Mobile Guide (v1.1.2)')).toBeInTheDocument();
    expect(screen.getByText('Link Phone Account (Same-Phone & PC Relay)')).toBeInTheDocument();
  });

  test('decodeQrDataUrl and memory engine cover canvas decoding, submitPhonePairingNumber, and saveOnly branches', async () => {
    const engine = createMemoryMobileEngine();
    expect((await engine.captureServiceLoginQr({ serviceId: 'missing-id' })).ok).toBe(false);
    expect(
      (await engine.switchServiceLoginMethod({ serviceId: 'missing-id', method: 'phone' })).ok,
    ).toBe(false);
    expect(
      (await engine.switchServiceLoginMethod({ serviceId: 'svc-teams-work', method: 'teams-com' }))
        .ok,
    ).toBe(true);
    expect(
      (
        await engine.submitPhonePairingNumber({
          serviceId: 'missing-id',
          phoneNumber: '+84912345678',
        })
      ).ok,
    ).toBe(false);
    expect(
      (await engine.submitPhonePairingNumber({ serviceId: 'svc-zalo-work', phoneNumber: '123' }))
        .ok,
    ).toBe(false);
    expect(
      await engine.submitPhonePairingNumber({
        serviceId: 'svc-zalo-work',
        phoneNumber: '+84 912 345 678',
      }),
    ).toEqual({ ok: true, pairingCode: 'K7M9-P2X4' });
    expect((await engine.triggerNativeAppLink({ recipeId: 'custom' })).actionTaken).toBe('failed');
    expect(
      (
        await engine.triggerNativeAppLink({
          recipeId: 'zalo',
          qrImageDataUrl: 'data:image/png;base64,AAAA',
          saveOnly: true,
        })
      ).message,
    ).toContain('Saved QR to Gallery');
    expect(
      (
        await engine.triggerNativeAppLink({
          recipeId: 'whatsapp',
          pairingCode: 'K7M9-P2X4',
          saveOnly: true,
        })
      ).message,
    ).toBe('Copied K7M9-P2X4 to clipboard.');

    const expiredPairing: LanPairingPayload = {
      ...VALID_PAIRING,
      expiresAt: new Date(Date.now() - 10_000).toISOString(),
    };
    expect(
      (await engine.lanFetchLoginQr({ pairing: expiredPairing, serviceId: 'svc-zalo-work' })).ok,
    ).toBe(false);
    expect(
      (await engine.lanFetchLoginQr({ pairing: VALID_PAIRING, serviceId: 'missing-svc' })).ok,
    ).toBe(false);

    // Invalid inputs for decodeQrDataUrl
    expect(await decodeQrDataUrl('')).toBeNull();
    expect(await decodeQrDataUrl('https://not-a-data-url.com')).toBeNull();

    // Mock Canvas + Image + jsQR happy path, DPR clamping, 360x360 retry, and error path
    const mockedJsQR = jsQR as unknown as jest.Mock;
    mockedJsQR.mockReturnValue({ data: 'https://discord.com/ra/token_xyz' });

    const fakeCtx = {
      imageSmoothingEnabled: true,
      drawImage: jest.fn(),
      getImageData: jest.fn((_x: number, _y: number, w: number, h: number) => ({
        data: new Uint8ClampedArray(16),
        width: w,
        height: h,
      })),
    };
    const origGetContext = HTMLCanvasElement.prototype.getContext;
    HTMLCanvasElement.prototype.getContext = jest.fn(
      () => fakeCtx,
    ) as unknown as typeof HTMLCanvasElement.prototype.getContext;

    const OriginalImage = global.Image;
    let shouldFailLoad = false;
    let mockImgSize = 2;
    class MockImage {
      width = mockImgSize;

      height = mockImgSize;

      naturalWidth = mockImgSize;

      naturalHeight = mockImgSize;

      onload: (() => void) | null = null;

      onerror: (() => void) | null = null;

      set src(_val: string) {
        queueMicrotask(() => {
          if (shouldFailLoad) {
            this.onerror?.();
          } else {
            this.onload?.();
          }
        });
      }
    }
    global.Image = MockImage as unknown as typeof Image;

    const decoded = await decodeQrDataUrl('data:image/png;base64,AAAA');
    expect(decoded).toBe('https://discord.com/ra/token_xyz');

    // High-DPR 1440px image clamps first pass to 720px, then retries at 360px (smoothing off)
    mockImgSize = 1440;
    fakeCtx.drawImage.mockClear();
    fakeCtx.getImageData.mockClear();
    fakeCtx.imageSmoothingEnabled = true;
    mockedJsQR
      .mockReturnValueOnce(null)
      .mockReturnValueOnce({ data: 'tg://login?token=retry_360_ok' });
    const retried = await decodeQrDataUrl('data:image/png;base64,LARGE_DPR3');
    expect(retried).toBe('tg://login?token=retry_360_ok');
    expect(fakeCtx.drawImage).toHaveBeenNthCalledWith(1, expect.anything(), 0, 0, 720, 720);
    expect(fakeCtx.drawImage).toHaveBeenNthCalledWith(2, expect.anything(), 0, 0, 360, 360);
    expect(fakeCtx.imageSmoothingEnabled).toBe(false);

    shouldFailLoad = true;
    expect(await decodeQrDataUrl('data:image/png;base64,BBBB')).toBeNull();

    global.Image = OriginalImage;
    HTMLCanvasElement.prototype.getContext = origGetContext;
  });
});
