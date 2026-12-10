import { createDefaultConfig, type LanPairingPayload } from '@onechat/shared';
import {
  createMemoryMobileEngine,
  getMobileEngine,
  isNativeMobilePlatform,
  resetMemoryMobileEngine,
  setMobileEngineForTests,
} from '../lib/mobileBridge';
import {
  computeWorkspaceBadges,
  createMobileId,
  cycleMobileDisplayMode,
  formatBytes,
  formatShortTime,
  getDisplayModeLabel,
  parseLanPairingInput,
} from '../lib/mobileUtils';
import {
  getActiveMobileWorkspace,
  getMobileWorkspaceServices,
  isMobileOverlayOpen,
  useMobileStore,
} from '../stores/useMobileStore';

function createValidPairing(overrides: Partial<LanPairingPayload> = {}): LanPairingPayload {
  return {
    format: 'onechat-lan-pair',
    version: 1,
    host: '192.168.1.42',
    hosts: ['192.168.1.42', '100.80.10.5'],
    port: 49210,
    token: 'a1b2c3d4e5f60718293a4b5c6d7e8f90a1b2c3d4',
    certFingerprintSha256: '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef',
    deviceName: 'STUDIO-DESKTOP',
    expiresAt: new Date(Date.now() + 10 * 60 * 1000).toISOString(),
    ...overrides,
  };
}

function resetStoreState(): void {
  useMobileStore.setState({
    config: createDefaultConfig(),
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

describe('mobileUtils, mobileBridge, and useMobileStore', () => {
  afterEach(() => {
    setMobileEngineForTests(null);
    resetStoreState();
  });

  test('mobileUtils formatters, display mode cycler, and LAN pairing parser handle edge cases', () => {
    expect(createMobileId('svc')).toMatch(/^svc_/);
    expect(formatBytes(0)).toBe('0 B');
    expect(formatBytes(-50)).toBe('0 B');
    expect(formatBytes(Number.NaN)).toBe('0 B');
    expect(formatBytes(512)).toBe('512 B');
    expect(formatBytes(2048)).toBe('2.0 KB');
    expect(formatBytes(2 * 1024 * 1024)).toBe('2.0 MB');

    expect(formatShortTime('invalid-date')).toBe('');
    expect(formatShortTime(new Date(Date.now() - 10_000).toISOString())).toBe('Just now');
    expect(formatShortTime(new Date(Date.now() - 120_000).toISOString())).toBe('2m ago');
    expect(formatShortTime(new Date(Date.now() - 7200_000).toISOString())).toBe('2h ago');
    expect(formatShortTime(new Date(Date.now() - 172_800_000).toISOString())).not.toBe('');

    expect(cycleMobileDisplayMode('mobile-responsive')).toBe('desktop-pan');
    expect(cycleMobileDisplayMode('desktop-pan')).toBe('desktop-focus');
    expect(cycleMobileDisplayMode('desktop-focus')).toBe('mobile-responsive');

    expect(getDisplayModeLabel('desktop-focus')).toBe('Focus');
    expect(getDisplayModeLabel('desktop-pan')).toBe('Desktop');
    expect(getDisplayModeLabel('mobile-responsive')).toBe('Responsive');

    const cfg = createDefaultConfig();
    const totals = computeWorkspaceBadges('ws-work', cfg.services, {
      'svc-zalo-work': { direct: 3, indirect: 1 },
      'svc-telegram-work': { direct: 2, indirect: 4 },
    });
    expect(totals).toEqual({ direct: 5, indirect: 5 });

    expect(parseLanPairingInput('   ').ok).toBe(false);
    expect(parseLanPairingInput('{bad-json').ok).toBe(false);
    expect(parseLanPairingInput(JSON.stringify({ format: 'wrong' })).ok).toBe(false);

    const validParsed = parseLanPairingInput(JSON.stringify(createValidPairing()));
    expect(validParsed.ok).toBe(true);
  });

  test('createMemoryMobileEngine handles backup, shelf, lock, playstore flavor, and LAN methods', async () => {
    expect(isNativeMobilePlatform()).toBe(false);
    const engine = resetMemoryMobileEngine({
      runtimeInfo: {
        flavor: 'playstore',
        multiProfileSupported: false,
        biometricAvailable: false,
      },
    });
    expect(getMobileEngine()).toBe(engine);

    const runtime = await engine.getRuntimeInfo();
    expect(runtime.flavor).toBe('playstore');
    expect(runtime.multiProfileSupported).toBe(false);

    // Background sync blocked on playstore flavor
    const bgRes = await engine.setBackgroundSync({ enabled: true });
    expect(bgRes).toEqual({ ok: false, enabled: false });

    // Biometrics unavailable
    const bioRes = await engine.unlockWithBiometrics();
    expect(bioRes.ok).toBe(false);
    const lockWithoutPin = await engine.lockNow();
    expect(lockWithoutPin.ok).toBe(false);

    // PIN validation
    expect((await engine.setPin({ pin: '12' })).ok).toBe(false);
    expect((await engine.setPin({ pin: '1357' })).ok).toBe(true);
    expect((await engine.lockNow()).ok).toBe(true);
    expect((await engine.unlockWithPin({ pin: '0000' })).ok).toBe(false);
    expect((await engine.unlockWithPin({ pin: '1357' })).ok).toBe(true);
    expect((await engine.disablePin({ currentPin: '9999' })).ok).toBe(false);
    expect((await engine.disablePin({ currentPin: '1357' })).ok).toBe(true);

    // Backup export & import validation
    const exported = await engine.exportBackupJson();
    expect(exported.ok).toBe(true);
    expect((await engine.importBackupJson({ json: '{oops' })).ok).toBe(false);
    expect((await engine.importBackupJson({ json: JSON.stringify({ format: 'bad' }) })).ok).toBe(
      false,
    );
    expect((await engine.importBackupJson({ json: exported.json! })).ok).toBe(true);

    // Shelf missing items & arming
    expect((await engine.armShelfItem({ itemId: 'missing' })).ok).toBe(false);
    expect((await engine.copyShelfItem({ itemId: 'missing' })).ok).toBe(false);
    expect((await engine.shareShelfItem({ itemId: 'missing' })).ok).toBe(false);

    const picked1 = await engine.pickFilesToShelf();
    const firstId = picked1.items[0].id;
    expect((await engine.armShelfItem({ itemId: firstId })).armedItemId).toBe(firstId);
    const afterRemove = await engine.removeShelfItem({ itemId: firstId });
    expect(afterRemove.armedItemId).toBeNull();

    // LAN error branches (expired & missing items)
    const expiredPairing = createValidPairing({
      expiresAt: new Date(Date.now() - 60_000).toISOString(),
    });
    expect((await engine.lanPing({ pairing: expiredPairing })).ok).toBe(false);
    expect((await engine.lanPullConfig({ pairing: expiredPairing })).ok).toBe(false);
    expect((await engine.lanListRemoteShelf({ pairing: expiredPairing })).ok).toBe(false);

    const validPairing = createValidPairing();
    expect(
      (await engine.lanPullShelfItem({ pairing: validPairing, remoteItemId: 'missing' })).ok,
    ).toBe(false);
    expect(
      (await engine.lanPushShelfItem({ pairing: validPairing, localItemId: 'missing' })).ok,
    ).toBe(false);
  });

  test('useMobileStore init, native listeners, overlay tracking, workspaces, services, and LAN sync', async () => {
    const engine = createMemoryMobileEngine();
    setMobileEngineForTests(engine);

    const unsub = await useMobileStore.getState().init();
    expect(useMobileStore.getState().initialized).toBe(true);

    // Native event variants
    engine.emitEvent('badgesUpdated', { 'svc-zalo-work': { direct: 4, indirect: 0 } });
    expect(useMobileStore.getState().badges['svc-zalo-work'].direct).toBe(4);

    engine.emitEvent('hibernationChanged', { serviceId: 'svc-telegram-work', hibernated: true });
    expect(useMobileStore.getState().hibernatedMap['svc-telegram-work']).toBe(true);

    engine.emitEvent('hibernationChanged', { 'svc-telegram-work': false });
    expect(useMobileStore.getState().hibernatedMap['svc-telegram-work']).toBe(false);

    engine.emitEvent('notificationNew', {
      id: 'n-direct',
      serviceId: 'svc-zalo-work',
      workspaceId: 'ws-work',
      serviceName: 'Zalo',
      title: 'Ping',
      body: 'Hello',
      timestamp: new Date().toISOString(),
      read: false,
    });
    expect(useMobileStore.getState().notifications[0].id).toBe('n-direct');

    engine.emitEvent('shelfUpdated', []);
    expect(useMobileStore.getState().shelfItems).toEqual([]);

    engine.emitEvent('imeInsetsChanged', { bottomInset: 280 });
    expect(useMobileStore.getState().imeBottomInset).toBe(280);

    // Overlay flag syncs automatically
    expect(isMobileOverlayOpen(useMobileStore.getState())).toBe(false);
    await useMobileStore.getState().openSheet('shelf');
    expect(engine.getOverlayActive()).toBe(true);
    await useMobileStore.getState().closeSheet();
    expect(engine.getOverlayActive()).toBe(false);

    // Display mode cycling (Responsive -> Desktop -> Focus -> Responsive) & focus chat list
    await useMobileStore.getState().toggleFocusChatList();
    expect(useMobileStore.getState().showFocusChatList).toBe(false);

    await useMobileStore.getState().cycleActiveServiceDisplayMode();
    let activeWs = getActiveMobileWorkspace(useMobileStore.getState().config)!;
    let [zalo] = getMobileWorkspaceServices(useMobileStore.getState().config, activeWs.id);
    expect(zalo.mobileDisplayMode).toBe('desktop-pan');

    await useMobileStore.getState().cycleActiveServiceDisplayMode();
    activeWs = getActiveMobileWorkspace(useMobileStore.getState().config)!;
    [zalo] = getMobileWorkspaceServices(useMobileStore.getState().config, activeWs.id);
    expect(zalo.mobileDisplayMode).toBe('desktop-focus');

    await useMobileStore.getState().toggleFocusChatList();
    expect(useMobileStore.getState().showFocusChatList).toBe(true);

    await useMobileStore.getState().cycleActiveServiceDisplayMode();
    activeWs = getActiveMobileWorkspace(useMobileStore.getState().config)!;
    [zalo] = getMobileWorkspaceServices(useMobileStore.getState().config, activeWs.id);
    expect(zalo.mobileDisplayMode).toBe('mobile-responsive');
    expect(useMobileStore.getState().showFocusChatList).toBe(false);

    // Selecting service as split pane & toggling split view off
    await useMobileStore.getState().selectService('svc-telegram-work', true);
    expect(getActiveMobileWorkspace(useMobileStore.getState().config)?.splitServiceId).toBe(
      'svc-telegram-work',
    );
    await useMobileStore.getState().setSplitRatio(0.95);
    expect(getActiveMobileWorkspace(useMobileStore.getState().config)?.splitRatio).toBe(0.75);
    await useMobileStore.getState().toggleSplitView();
    expect(getActiveMobileWorkspace(useMobileStore.getState().config)?.splitServiceId).toBeNull();

    // Split view warning on 1-service workspace (Personal)
    await useMobileStore.getState().switchWorkspace('ws-personal');
    await useMobileStore.getState().toggleSplitView();
    expect(useMobileStore.getState().toastMessage).toContain('at least 2 services');

    // toggleSheet toggles open and closed; syncOverlayState works
    await useMobileStore.getState().toggleSheet('snippets');
    expect(useMobileStore.getState().activeSheet).toBe('snippets');
    await useMobileStore.getState().toggleSheet('snippets');
    expect(useMobileStore.getState().activeSheet).toBe('none');
    await useMobileStore.getState().syncOverlayState();

    // Delete workspace guard when only 1 workspace remains
    await useMobileStore.getState().deleteWorkspace('ws-work');
    await useMobileStore.getState().deleteWorkspace('ws-personal');
    expect(useMobileStore.getState().toastMessage).toContain('At least one workspace');

    // Empty workspace branches (insertSnippet, findQuery, cycleDisplayMode, reload)
    await useMobileStore.getState().addWorkspace('Empty', '');
    await useMobileStore.getState().insertSnippet('hi');
    expect(useMobileStore.getState().toastMessage).toContain('Select a chat service');
    await useMobileStore.getState().cycleActiveServiceDisplayMode();
    await useMobileStore.getState().toggleFocusChatList();
    await useMobileStore.getState().reloadActiveService(true);
    await useMobileStore.getState().setFindQuery('abc');
    await useMobileStore.getState().findNext(true);

    // LAN Sync guards before pairing & error branches
    expect(await useMobileStore.getState().syncConfigFromPc()).toBe(false);
    expect(await useMobileStore.getState().pullShelfItemFromPc('x')).toBe(false);
    expect(await useMobileStore.getState().pushShelfItemToPc('x')).toBe(false);
    await useMobileStore.getState().refreshLanRemoteShelf();

    expect(await useMobileStore.getState().connectLanPairing('{bad')).toBe(false);
    expect(
      await useMobileStore
        .getState()
        .connectLanPairing({ format: 'bad' } as unknown as LanPairingPayload),
    ).toBe(false);
    const expired = createValidPairing({
      expiresAt: new Date(Date.now() - 5000).toISOString(),
    });
    expect(await useMobileStore.getState().connectLanPairing(JSON.stringify(expired))).toBe(false);

    // LAN Sync connect via JSON string, pull config/shelf, push shelf, and disconnect
    const pairing = createValidPairing();
    expect(await useMobileStore.getState().connectLanPairing(JSON.stringify(pairing))).toBe(true);
    expect(useMobileStore.getState().lanSession.connected).toBe(true);

    expect(await useMobileStore.getState().pullShelfItemFromPc('non-existent')).toBe(false);
    expect(await useMobileStore.getState().pushShelfItemToPc('non-existent')).toBe(false);

    expect(await useMobileStore.getState().syncConfigFromPc()).toBe(true);
    expect(useMobileStore.getState().config.snippets.some((s) => s.id === 'snip-pc-sync')).toBe(
      true,
    );

    expect(await useMobileStore.getState().pullShelfItemFromPc('remote-shelf-1')).toBe(true);
    const pulledLocalId = useMobileStore.getState().shelfItems[0].id;
    expect(await useMobileStore.getState().pushShelfItemToPc(pulledLocalId)).toBe(true);

    useMobileStore.getState().disconnectLan();
    expect(useMobileStore.getState().lanSession.connected).toBe(false);

    unsub();
  });

  test('useMobileStore covers guard clauses, playstore lock/bgsync fallbacks, and LAN failure branches', async () => {
    const engine = createMemoryMobileEngine({
      runtimeInfo: {
        flavor: 'playstore',
        multiProfileSupported: false,
        biometricAvailable: false,
      },
      remoteShelf: [],
    });
    setMobileEngineForTests(engine);

    const unsub = await useMobileStore.getState().init();

    // Null / edge-case event payloads
    engine.emitEvent('badgesUpdated', null);
    engine.emitEvent('hibernationChanged', null);
    engine.emitEvent('notificationNew', null);
    engine.emitEvent('notificationNew', {
      notification: {
        id: 'n-wrapped',
        serviceId: 'svc-zalo-work',
        workspaceId: 'ws-work',
        serviceName: 'Zalo',
        title: 'Wrapped',
        body: 'Msg',
        timestamp: new Date().toISOString(),
        read: false,
      },
    });
    engine.emitEvent('shelfUpdated', null);
    engine.emitEvent('shelfUpdated', { items: [] });
    engine.emitEvent('imeInsetsChanged', null);
    engine.emitEvent('imeInsetsChanged', { bottom: -25 });
    expect(useMobileStore.getState().imeBottomInset).toBe(0);

    // Workspace & service guard branches
    await useMobileStore.getState().switchWorkspace('unknown-ws');
    await useMobileStore.getState().addWorkspace('   ', '');
    await useMobileStore.getState().deleteService('unknown-svc');
    await useMobileStore.getState().toggleServiceMute('unknown-svc');
    await useMobileStore.getState().addSnippet('', 'body');
    await useMobileStore.getState().addSnippet('title', '');
    await useMobileStore.getState().jumpToNotification({
      id: 'n-bad',
      serviceId: 'svc-zalo-work',
      workspaceId: 'missing-ws',
      serviceName: 'Zalo',
      title: 'T',
      body: 'B',
      timestamp: new Date().toISOString(),
      read: false,
    });

    // Split pane same-as-active guard, auto-wake on selectService, toggleHibernation wake branch
    await useMobileStore.getState().selectService('svc-zalo-work', true);
    expect(getActiveMobileWorkspace(useMobileStore.getState().config)?.splitServiceId).toBeNull();

    await useMobileStore.getState().selectService('svc-telegram-work', true);
    await useMobileStore.getState().toggleServiceHibernation('svc-telegram-work');
    expect(useMobileStore.getState().hibernatedMap['svc-telegram-work']).toBe(true);
    // Selecting sleeping split service makes it primary, clears split, and wakes it
    await useMobileStore.getState().selectService('svc-telegram-work', false);
    expect(getActiveMobileWorkspace(useMobileStore.getState().config)?.splitServiceId).toBeNull();

    // Toggle hibernation when already sleeping wakes service
    await useMobileStore.getState().toggleServiceHibernation('svc-zalo-work');
    await useMobileStore.getState().toggleServiceHibernation('svc-zalo-work');
    expect(useMobileStore.getState().hibernatedMap['svc-zalo-work']).toBe(false);

    // Telegram is mobile-responsive -> toggleFocusChatList is a safe no-op
    await useMobileStore.getState().toggleFocusChatList();
    expect(useMobileStore.getState().showFocusChatList).toBe(false);

    // Delete non-active service
    await useMobileStore.getState().deleteService('svc-zalo-work');

    // Shelf copy/share failure branches
    await useMobileStore.getState().copyShelfItem('missing-item');
    await useMobileStore.getState().shareShelfItem('missing-item');

    // Playstore flavor lockNow guard, biometrics unavailable, and background sync notice
    await useMobileStore.getState().lockNow();
    expect(useMobileStore.getState().toastMessage).toContain('Configure a PIN');
    expect(await useMobileStore.getState().unlockWithBiometrics()).toBe(false);
    await useMobileStore.getState().setBackgroundSync(true);
    expect(useMobileStore.getState().toastMessage).toContain('Sideload APK');

    // LAN Sync post-connect expiry failure branches for refreshLanRemoteShelf & syncConfigFromPc
    const shortLived = createValidPairing({
      expiresAt: new Date(Date.now() + 5000).toISOString(),
    });
    expect(await useMobileStore.getState().connectLanPairing(shortLived)).toBe(true);
    // Mutate session pairing to an expired timestamp to test remote error handling
    useMobileStore.setState((prev) => ({
      lanSession: {
        ...prev.lanSession,
        pairing: createValidPairing({
          expiresAt: new Date(Date.now() - 5000).toISOString(),
        }),
      },
    }));
    await useMobileStore.getState().refreshLanRemoteShelf();
    expect(useMobileStore.getState().lanSession.error).toBeTruthy();
    expect(await useMobileStore.getState().syncConfigFromPc()).toBe(false);

    unsub();
  });
});
