import { IPC_CHANNELS, createDefaultConfig } from '@onechat/shared';
import {
  detectBadgeCount,
  detectCustomBadge,
  detectDiscordBadge,
  detectMessengerBadge,
  detectSlackBadge,
  detectTelegramBadge,
  detectWhatsappBadge,
  detectZaloBadge,
  parsePositiveInt,
  parseTitleBadgeCount,
} from '../recipes/detectors';
import { createShellApi } from '../shell';
import {
  BADGE_HIDDEN_POLL_INTERVAL_MS,
  BADGE_POLL_INTERVAL_MS,
  SERVICE_NOTIFICATION_MESSAGE_TYPE,
  extractValidatedNotification,
  hasRelevantBadgeMutation,
  initServicePreload,
  parseServicePreloadArgs,
} from '../service';

jest.mock('electron', () => ({
  contextBridge: {
    exposeInMainWorld: jest.fn(),
  },
  ipcRenderer: {
    invoke: jest.fn(),
    send: jest.fn(),
    on: jest.fn(),
    removeListener: jest.fn(),
  },
}));

describe('preload recipe badge detectors', () => {
  beforeEach(() => {
    document.body.innerHTML = '';
    document.title = '';
  });

  describe('numeric and title parsing helpers', () => {
    it('parses positive integers cleanly and clamps huge numbers', () => {
      expect(parsePositiveInt('12')).toBe(12);
      expect(parsePositiveInt('99+')).toBe(99);
      expect(parsePositiveInt('5 unread messages')).toBe(5);
      expect(parsePositiveInt('999999')).toBe(9999);
      expect(parsePositiveInt('')).toBe(0);
      expect(parsePositiveInt('no digits')).toBe(0);
      expect(parsePositiveInt(null)).toBe(0);
      expect(parsePositiveInt(undefined)).toBe(0);
    });

    it('parses unread counts from title parentheses and brackets', () => {
      expect(parseTitleBadgeCount('(3) Zalo')).toBe(3);
      expect(parseTitleBadgeCount('[12] Messenger')).toBe(12);
      expect(parseTitleBadgeCount('(99+) Telegram')).toBe(99);
      expect(parseTitleBadgeCount('• ( 7 ) Discord')).toBe(7);
      expect(parseTitleBadgeCount('Slack - General')).toBe(0);
      expect(parseTitleBadgeCount('')).toBe(0);
      expect(parseTitleBadgeCount(null)).toBe(0);
    });
  });

  describe('per-recipe detectors', () => {
    it('detects Zalo direct and muted unread badges', () => {
      document.body.innerHTML = `
        <div class="conv-unread">4</div>
        <div data-id="conv-unread-2">2</div>
        <div class="conv-unread muted">5</div>
      `;
      expect(detectZaloBadge(document, '(3) Zalo')).toEqual({ direct: 6, indirect: 5 });
      expect(detectZaloBadge(document, '(10) Zalo')).toEqual({ direct: 10, indirect: 5 });
    });

    it('detects Telegram Web A/K active and muted unread badges', () => {
      document.body.innerHTML = `
        <span class="Badge unread">3</span>
        <span class="dialog-subtitle-badge-unread">2</span>
        <span class="Badge unread muted">7</span>
        <span class="dialog-subtitle-badge-unread is-muted"></span>
      `;
      expect(detectTelegramBadge(document, 'Telegram')).toEqual({ direct: 5, indirect: 8 });
      expect(detectTelegramBadge(document, '(9) Telegram')).toEqual({ direct: 9, indirect: 8 });
    });

    it('detects Messenger unread counts via title and DOM badges', () => {
      document.body.innerHTML = `
        <div data-testid="mwthreadlist-unread"></div>
        <span aria-label="2 unread messages"></span>
      `;
      expect(detectMessengerBadge(document, 'Messenger')).toEqual({ direct: 3, indirect: 0 });
      expect(detectMessengerBadge(document, '(8) Messenger')).toEqual({ direct: 8, indirect: 0 });
    });

    it('detects WhatsApp active and muted unread counts', () => {
      document.body.innerHTML = `
        <div role="listitem">
          <span data-testid="icon-unread-count">3</span>
        </div>
        <div role="listitem">
          <span data-testid="muted"></span>
          <span data-testid="icon-unread-count">4</span>
        </div>
        <div data-testid="cell-frame-container">
          <span data-icon="muted"></span>
          <span aria-label="unread message"></span>
        </div>
      `;
      expect(detectWhatsappBadge(document, '(1) WhatsApp')).toEqual({ direct: 3, indirect: 5 });
    });

    it('detects Discord mentions as direct and unread channels/bullet as indirect', () => {
      document.body.innerHTML = `
        <div class="numberBadge_abc">2</div>
        <div class="modeUnread_xyz"></div>
        <div class="unreadImportant_123"></div>
      `;
      expect(detectDiscordBadge(document, '• Discord')).toEqual({ direct: 2, indirect: 2 });

      document.body.innerHTML = '';
      expect(detectDiscordBadge(document, '• #general | Discord')).toEqual({
        direct: 0,
        indirect: 1,
      });
    });

    it('detects Slack mentions and unread channels', () => {
      document.body.innerHTML = `
        <span class="p-channel_sidebar__badge">4</span>
        <div class="p-channel_sidebar__channel--unread"></div>
        <div data-qa="channel_sidebar_name_unread"></div>
      `;
      expect(detectSlackBadge(document, '* Workspace - Slack')).toEqual({
        direct: 4,
        indirect: 2,
      });

      document.body.innerHTML = '';
      expect(detectSlackBadge(document, '! Slack')).toEqual({ direct: 0, indirect: 1 });
    });

    it('detects Custom web app badges via title or data-onechat-unread', () => {
      document.body.innerHTML = `<span data-onechat-unread="6"></span>`;
      expect(detectCustomBadge(document, '* My Tool')).toEqual({ direct: 6, indirect: 1 });
      expect(detectCustomBadge(document, '(11) My Tool')).toEqual({ direct: 11, indirect: 0 });
    });
  });

  describe('detectBadgeCount dispatcher and defensive behavior', () => {
    it('dispatches all recipes and falls back to custom for unknown ids', () => {
      document.title = '(4) Test';
      expect(detectBadgeCount('zalo', document)).toEqual({ direct: 4, indirect: 0 });
      expect(detectBadgeCount('telegram', document)).toEqual({ direct: 4, indirect: 0 });
      expect(detectBadgeCount('messenger', document)).toEqual({ direct: 4, indirect: 0 });
      expect(detectBadgeCount('whatsapp', document)).toEqual({ direct: 4, indirect: 0 });
      expect(detectBadgeCount('discord', document)).toEqual({ direct: 4, indirect: 0 });
      expect(detectBadgeCount('slack', document)).toEqual({ direct: 4, indirect: 0 });
      expect(detectBadgeCount('custom', document)).toEqual({ direct: 4, indirect: 0 });
      expect(detectBadgeCount('unknown-app', document)).toEqual({ direct: 4, indirect: 0 });
    });

    it('never throws if Document querySelectorAll throws or document is malformed', () => {
      const brokenDoc = {
        get title(): string {
          throw new Error('DOM detached');
        },
        querySelectorAll: () => {
          throw new Error('Selector crash');
        },
      } as unknown as Document;

      expect(detectBadgeCount('zalo', brokenDoc)).toEqual({ direct: 0, indirect: 0 });
      expect(detectBadgeCount('telegram', brokenDoc, '(2) Safe')).toEqual({
        direct: 2,
        indirect: 0,
      });
      expect(detectBadgeCount('custom', null as unknown as Document, '(1) Ok')).toEqual({
        direct: 1,
        indirect: 0,
      });
    });
  });
});

describe('preload shell bridge', () => {
  it('routes all OneChatApi calls to whitelisted IPC channels without leaking ipcRenderer', async () => {
    const listeners = new Map<string, Array<(event: unknown, payload: unknown) => void>>();
    const mockIpc = {
      invoke: jest.fn().mockResolvedValue({ ok: true }),
      send: jest.fn(),
      on: jest.fn((channel: string, fn: (event: unknown, payload: unknown) => void) => {
        const list = listeners.get(channel) ?? [];
        list.push(fn);
        listeners.set(channel, list);
      }),
      removeListener: jest.fn((channel: string, fn: (event: unknown, payload: unknown) => void) => {
        const list = listeners.get(channel) ?? [];
        listeners.set(
          channel,
          list.filter((entry) => entry !== fn),
        );
      }),
    };

    const api = createShellApi(mockIpc as unknown as Parameters<typeof createShellApi>[0]);
    expect((api as unknown as Record<string, unknown>).ipcRenderer).toBeUndefined();

    const cfg = createDefaultConfig();
    await api.config.get();
    await api.config.save(cfg);
    await api.config.exportBackup();
    await api.config.importBackup();

    await api.views.setBounds({ x: 0, y: 0, width: 800, height: 600 });
    await api.views.setBounds(
      { x: 0, y: 0, width: 400, height: 600 },
      { x: 404, y: 0, width: 400, height: 600 },
    );
    await api.views.setOverlayActive(true);
    await api.views.activate('svc-1');
    await api.views.activate('svc-1', 'svc-2');
    await api.views.reload('svc-1');
    await api.views.reload('svc-1', true);
    await api.views.resetSession('svc-1');
    await api.views.hibernate('svc-1');
    await api.views.wake('svc-1');
    await api.views.setZoom('svc-1', 1.1);
    await api.views.setAudioMuted('svc-1', true);
    await api.views.setCustomCss('svc-1', 'body {}');
    await api.views.findInPage('svc-1', 'hello', { forward: true });
    await api.views.stopFindInPage('svc-1');
    await api.views.insertText('svc-1', 'quick reply');

    await api.shelf.list();
    await api.shelf.addLocalFiles(['C:\\a.png']);
    await api.shelf.copyToClipboard('item-1');
    await api.shelf.pasteToService('item-1', 'svc-1');
    await api.shelf.removeItem('item-1');
    await api.shelf.clear();
    api.shelf.startDrag('item-1');

    await api.notifications.list();
    await api.notifications.markAllRead();
    await api.notifications.clear();

    await api.downloads.list();
    await api.downloads.showInFolder('dl-1');
    await api.downloads.openFile('dl-1');

    await api.security.isLockRequired();
    await api.security.setPin('1234');
    await api.security.disablePin('1234');
    await api.security.unlock('1234');
    await api.security.lockNow();

    expect(mockIpc.invoke).toHaveBeenCalledWith(IPC_CHANNELS.CONFIG_GET);
    expect(mockIpc.invoke).toHaveBeenCalledWith(IPC_CHANNELS.CONFIG_SAVE, cfg);
    expect(mockIpc.invoke).toHaveBeenCalledWith(
      IPC_CHANNELS.VIEWS_SET_BOUNDS,
      { x: 0, y: 0, width: 800, height: 600 },
      null,
      null,
    );
    expect(mockIpc.send).toHaveBeenCalledWith(IPC_CHANNELS.SHELF_START_DRAG, 'item-1');

    const badgeListener = jest.fn();
    const unsubBadges = api.events.onBadgesUpdated(badgeListener);
    const unsubHib = api.events.onHibernationChanged(jest.fn());
    const unsubMedia = api.events.onMediaStateChanged(jest.fn());
    const unsubNotif = api.events.onNotificationNew(jest.fn());
    const unsubShelf = api.events.onShelfUpdated(jest.fn());
    const unsubDl = api.events.onDownloadUpdated(jest.fn());
    const unsubShortcut = api.events.onShortcutCommand(jest.fn());

    const badgeHandlers = listeners.get(IPC_CHANNELS.EVENT_BADGES_UPDATED) ?? [];
    expect(badgeHandlers).toHaveLength(1);
    badgeHandlers[0]({ sender: 'should-not-leak' }, { 'svc-1': { direct: 2, indirect: 0 } });
    expect(badgeListener).toHaveBeenCalledWith({ 'svc-1': { direct: 2, indirect: 0 } });

    unsubBadges();
    unsubHib();
    unsubMedia();
    unsubNotif();
    unsubShelf();
    unsubDl();
    unsubShortcut();
    expect(mockIpc.removeListener).toHaveBeenCalledTimes(7);
  });
});

describe('preload service observer and notification nonce guard', () => {
  beforeEach(() => {
    jest.useFakeTimers();
    document.body.innerHTML = '';
    document.title = '';
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  it('parses service preload arguments from process.argv', () => {
    const parsed = parseServicePreloadArgs([
      'electron',
      '--onechat-service-id=svc-zalo',
      '--onechat-recipe-id=zalo',
      '--onechat-notif-nonce=abc123',
    ]);
    expect(parsed).toEqual({
      serviceId: 'svc-zalo',
      recipeId: 'zalo',
      notifNonce: 'abc123',
    });

    expect(parseServicePreloadArgs(['electron'])).toEqual({
      serviceId: '',
      recipeId: 'custom',
      notifNonce: '',
    });
  });

  it('validates notification postMessage nonce, source, type, and length limits', () => {
    const validEvent = {
      source: window,
      data: {
        type: SERVICE_NOTIFICATION_MESSAGE_TYPE,
        nonce: 'secret-nonce',
        title: '  Alice  ',
        body: '  Hello world  ',
        tag: 'dm-1',
      },
    } as unknown as MessageEvent;

    expect(extractValidatedNotification(validEvent, window, 'secret-nonce', 'svc-1')).toEqual({
      serviceId: 'svc-1',
      title: 'Alice',
      body: 'Hello world',
      tag: 'dm-1',
    });

    // Supports main-world __onechatNotifNonce envelope too
    const shimEvent = {
      source: window,
      data: {
        __onechatNotifNonce: 'secret-nonce',
        title: 'Bob',
        body: 'Ping',
      },
    } as unknown as MessageEvent;
    expect(extractValidatedNotification(shimEvent, window, 'secret-nonce', 'svc-1')).toEqual({
      serviceId: 'svc-1',
      title: 'Bob',
      body: 'Ping',
      tag: undefined,
    });

    // Wrong nonce
    expect(extractValidatedNotification(validEvent, window, 'other-nonce', 'svc-1')).toBeNull();

    // Cross-frame source spoofing
    const spoofedSource = { ...validEvent, source: {} } as unknown as MessageEvent;
    expect(extractValidatedNotification(spoofedSource, window, 'secret-nonce', 'svc-1')).toBeNull();

    // Wrong type or empty title
    const wrongType = {
      source: window,
      data: { type: 'other', nonce: 'secret-nonce', title: 'Hi' },
    } as unknown as MessageEvent;
    expect(extractValidatedNotification(wrongType, window, 'secret-nonce', 'svc-1')).toBeNull();

    const emptyTitle = {
      source: window,
      data: { type: SERVICE_NOTIFICATION_MESSAGE_TYPE, nonce: 'secret-nonce', title: '   ' },
    } as unknown as MessageEvent;
    expect(extractValidatedNotification(emptyTitle, window, 'secret-nonce', 'svc-1')).toBeNull();

    // Non-object payload
    const primitiveData = { source: window, data: 'raw-string' } as unknown as MessageEvent;
    expect(extractValidatedNotification(primitiveData, window, 'secret-nonce', 'svc-1')).toBeNull();

    // Missing expected nonce
    expect(extractValidatedNotification(validEvent, window, '', 'svc-1')).toBeNull();
  });

  it('throttles MutationObserver updates and cleans up pending timers', () => {
    const send = jest.fn();
    const observerRef: { callback: MutationCallback | null } = { callback: null };
    const disconnect = jest.fn();
    const observe = jest.fn();
    const OriginalMutationObserver = global.MutationObserver;

    class MockMutationObserver {
      constructor(cb: MutationCallback) {
        observerRef.callback = cb;
      }

      observe = observe;

      disconnect = disconnect;

      takeRecords = jest.fn(() => []);
    }

    global.MutationObserver = MockMutationObserver as unknown as typeof MutationObserver;
    try {
      const fakeDoc = {
        title: '',
        readyState: 'loading',
        documentElement: document.documentElement,
        querySelectorAll: () => [],
      } as unknown as Document;

      const cleanup = initServicePreload({
        args: { serviceId: 'svc-tg', recipeId: 'telegram', notifNonce: 'n1' },
        doc: fakeDoc,
        ipc: { send },
        pollIntervalMs: 5000,
        throttleMs: 300,
      });

      expect(send).not.toHaveBeenCalled();
      window.dispatchEvent(new Event('DOMContentLoaded'));
      expect(observe).toHaveBeenCalledTimes(1);
      expect(send).toHaveBeenCalledTimes(1);

      // Trigger two rapid mutations — second should coalesce into first throttle timer
      (fakeDoc as unknown as { title: string }).title = '(3) Telegram';
      observerRef.callback?.([], {} as MutationObserver);
      observerRef.callback?.([], {} as MutationObserver);

      jest.advanceTimersByTime(300);
      expect(send).toHaveBeenCalledWith(IPC_CHANNELS.SERVICE_BADGE, {
        serviceId: 'svc-tg',
        direct: 3,
        indirect: 0,
      });

      // Trigger pending throttle timer then clean up before it fires
      (fakeDoc as unknown as { title: string }).title = '(9) Telegram';
      observerRef.callback?.([], {} as MutationObserver);
      cleanup();
      expect(disconnect).toHaveBeenCalledTimes(1);
    } finally {
      global.MutationObserver = OriginalMutationObserver;
    }
  });

  it('emits deduplicated badge updates on poll and forwards valid notifications', () => {
    const send = jest.fn();
    document.title = '(2) Zalo';

    const cleanup = initServicePreload({
      args: {
        serviceId: 'svc-zalo',
        recipeId: 'zalo',
        notifNonce: 'nonce-42',
      },
      ipc: { send },
      pollIntervalMs: 1500,
      throttleMs: 200,
    });

    expect(send).toHaveBeenCalledWith(IPC_CHANNELS.SERVICE_BADGE, {
      serviceId: 'svc-zalo',
      direct: 2,
      indirect: 0,
    });
    expect(send).toHaveBeenCalledTimes(1);

    // Unchanged on next poll -> should not emit duplicate
    jest.advanceTimersByTime(1500);
    expect(send).toHaveBeenCalledTimes(1);

    // Updated title -> emitted on poll
    document.title = '(5) Zalo';
    jest.advanceTimersByTime(1500);
    expect(send).toHaveBeenCalledWith(IPC_CHANNELS.SERVICE_BADGE, {
      serviceId: 'svc-zalo',
      direct: 5,
      indirect: 0,
    });

    // Valid postMessage -> forwarded
    window.dispatchEvent(
      new MessageEvent('message', {
        source: window,
        data: {
          type: SERVICE_NOTIFICATION_MESSAGE_TYPE,
          nonce: 'nonce-42',
          title: 'New Message',
          body: 'Ping!',
        },
      }),
    );
    expect(send).toHaveBeenCalledWith(IPC_CHANNELS.SERVICE_NOTIFICATION, {
      serviceId: 'svc-zalo',
      title: 'New Message',
      body: 'Ping!',
      tag: undefined,
    });

    // Invalid postMessage -> ignored
    const countBeforeInvalid = send.mock.calls.length;
    window.dispatchEvent(
      new MessageEvent('message', {
        source: window,
        data: {
          type: SERVICE_NOTIFICATION_MESSAGE_TYPE,
          nonce: 'wrong-nonce',
          title: 'Spoofed',
        },
      }),
    );
    expect(send).toHaveBeenCalledTimes(countBeforeInvalid);

    cleanup();
  });

  it('no-ops cleanly when serviceId is missing', () => {
    const send = jest.fn();
    const cleanup = initServicePreload({
      args: { serviceId: '', recipeId: 'custom', notifNonce: '' },
      ipc: { send },
    });
    expect(send).not.toHaveBeenCalled();
    cleanup();
  });

  it('scopes badge observer without characterData, filters irrelevant mutations, and adapts polling to visibility', () => {
    const send = jest.fn();
    const observedCalls: Array<{ target: Node; options: MutationObserverInit }> = [];
    const callbacks: MutationCallback[] = [];
    const OriginalMutationObserver = global.MutationObserver;

    const RecordingMutationObserver = jest.fn((cb: MutationCallback) => {
      callbacks.push(cb);
      return {
        observe: (target: Node, options: MutationObserverInit): void => {
          observedCalls.push({ target, options });
        },
        disconnect: jest.fn(),
        takeRecords: jest.fn(() => []),
      };
    });

    global.MutationObserver = RecordingMutationObserver as unknown as typeof MutationObserver;
    try {
      document.head.innerHTML = '<title>WhatsApp</title>';
      document.body.innerHTML =
        '<div id="pane-side"><div role="listitem"><span data-testid="icon-unread-count">1</span></div></div><div id="composer">typing</div>';

      let isHidden = false;
      Object.defineProperty(document, 'hidden', {
        configurable: true,
        get: () => isHidden,
      });

      const cleanup = initServicePreload({
        args: { serviceId: 'svc-wa', recipeId: 'whatsapp', notifNonce: 'n2' },
        ipc: { send },
        throttleMs: 200,
      });

      expect(BADGE_POLL_INTERVAL_MS).toBe(5000);
      expect(BADGE_HIDDEN_POLL_INTERVAL_MS).toBe(15000);

      // First observer is <title> (characterData: true), second is #pane-side (false)
      expect(observedCalls).toHaveLength(2);
      expect((observedCalls[0].target as Element).tagName).toBe('TITLE');
      expect(observedCalls[0].options.characterData).toBe(true);
      expect((observedCalls[1].target as Element).id).toBe('pane-side');
      expect(observedCalls[1].options.characterData).toBe(false);

      const initialCalls = send.mock.calls.length;

      // Irrelevant mutation on #composer is filtered out
      const composer = document.getElementById('composer')!;
      expect(
        hasRelevantBadgeMutation(
          [{ target: composer } as unknown as MutationRecord],
          ['[data-testid="icon-unread-count"]'],
        ),
      ).toBe(false);

      const badgeNode = document.querySelector('[data-testid="icon-unread-count"]')!;
      badgeNode.textContent = '4';
      callbacks[1]([{ target: composer } as unknown as MutationRecord], {} as MutationObserver);
      jest.advanceTimersByTime(300);
      expect(send).toHaveBeenCalledTimes(initialCalls);

      // Relevant badge mutation triggers throttled emit
      callbacks[1]([{ target: badgeNode } as unknown as MutationRecord], {} as MutationObserver);
      jest.advanceTimersByTime(200);
      expect(send).toHaveBeenLastCalledWith(IPC_CHANNELS.SERVICE_BADGE, {
        serviceId: 'svc-wa',
        direct: 4,
        indirect: 0,
      });

      // Switch to hidden -> polling slows down to 15s
      isHidden = true;
      document.dispatchEvent(new Event('visibilitychange'));
      badgeNode.textContent = '7';
      jest.advanceTimersByTime(5000);
      expect(send).toHaveBeenLastCalledWith(IPC_CHANNELS.SERVICE_BADGE, {
        serviceId: 'svc-wa',
        direct: 4,
        indirect: 0,
      });

      jest.advanceTimersByTime(10000);
      expect(send).toHaveBeenLastCalledWith(IPC_CHANNELS.SERVICE_BADGE, {
        serviceId: 'svc-wa',
        direct: 7,
        indirect: 0,
      });

      // Returning visible checks immediately
      badgeNode.textContent = '9';
      isHidden = false;
      document.dispatchEvent(new Event('visibilitychange'));
      expect(send).toHaveBeenLastCalledWith(IPC_CHANNELS.SERVICE_BADGE, {
        serviceId: 'svc-wa',
        direct: 9,
        indirect: 0,
      });

      cleanup();
    } finally {
      global.MutationObserver = OriginalMutationObserver;
      Object.defineProperty(document, 'hidden', {
        configurable: true,
        get: () => false,
      });
    }
  });
});
