import { EventEmitter } from 'events';
import { IPC_CHANNELS, createDefaultConfig } from '@onechat/shared';

const mockGetPathForFile = jest.fn((file: { name?: string }) =>
  file?.name ? `/resolved/${file.name}` : '',
);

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
  webUtils: {
    getPathForFile: (file: { name?: string }) => mockGetPathForFile(file),
  },
}));

// Import after jest.mock so module-level contextBridge check runs safely.
// eslint-disable-next-line import/first
import { createShellApi } from '../shell';

describe('preload createShellApi bridge', () => {
  it('forwards invoke, send, and event subscriptions across all whitelisted channels', async () => {
    const emitter = new EventEmitter();
    const invoke = jest.fn((channel: string, ...args: unknown[]) =>
      Promise.resolve({ channel, args }),
    );
    const send = jest.fn();
    const on = jest.fn((channel: string, listener: (...args: unknown[]) => void) => {
      emitter.on(channel, listener);
    });
    const removeListener = jest.fn((channel: string, listener: (...args: unknown[]) => void) => {
      emitter.removeListener(channel, listener);
    });

    const api = createShellApi({
      invoke,
      send,
      on: on as never,
      removeListener: removeListener as never,
    });

    const cfg = createDefaultConfig();
    await api.config.get();
    await api.config.save(cfg);
    await api.config.exportBackup();
    await api.config.importBackup();

    await api.views.setBounds(
      { x: 0, y: 0, width: 100, height: 100 },
      { x: 104, y: 0, width: 100, height: 100 },
      { x: 208, y: 0, width: 100, height: 100 },
    );
    expect(invoke).toHaveBeenCalledWith(
      IPC_CHANNELS.VIEWS_SET_BOUNDS,
      { x: 0, y: 0, width: 100, height: 100 },
      { x: 104, y: 0, width: 100, height: 100 },
      { x: 208, y: 0, width: 100, height: 100 },
    );
    await api.views.setOverlayActive(true);
    await api.views.activate('svc-1', 'svc-2', 'svc-3');
    expect(invoke).toHaveBeenCalledWith(IPC_CHANNELS.VIEWS_ACTIVATE, 'svc-1', 'svc-2', 'svc-3');
    await api.views.reload('svc-1');
    await api.views.resetSession('svc-1');
    await api.views.hibernate('svc-1');
    await api.views.wake('svc-1');
    await api.views.setZoom('svc-1', 1.1);
    await api.views.setAudioMuted('svc-1', true);
    await api.views.setCustomCss('svc-1', 'body{}');
    await api.views.findInPage('svc-1', 'hello');
    await api.views.stopFindInPage('svc-1');
    await api.views.insertText('svc-1', 'world');
    await api.views.capturePreviews?.();
    expect(invoke).toHaveBeenCalledWith(IPC_CHANNELS.VIEWS_CAPTURE_PREVIEW);

    await api.shelf.list();
    await api.shelf.addLocalFiles(['/tmp/a.png']);
    expect(api.shelf.getPathForFile?.({ name: 'photo.png' } as File)).toBe('/resolved/photo.png');
    mockGetPathForFile.mockImplementationOnce(() => {
      throw new Error('Unsupported virtual file');
    });
    expect(api.shelf.getPathForFile?.({ name: 'virtual.png' } as File)).toBe('');
    await api.shelf.copyToClipboard('item-1');
    await api.shelf.pasteToService('item-1', 'svc-1');
    await api.shelf.removeItem('item-1');
    await api.shelf.clear();
    api.shelf.startDrag('item-1');
    expect(send).toHaveBeenCalledWith(IPC_CHANNELS.SHELF_START_DRAG, 'item-1');
    await api.shelf.captureClipboard?.();
    await api.shelf.broadcastToServices?.('item-1', ['svc-1', 'svc-2']);
    expect(invoke).toHaveBeenCalledWith(IPC_CHANNELS.SHELF_CAPTURE_CLIPBOARD);
    expect(invoke).toHaveBeenCalledWith(IPC_CHANNELS.SHELF_BROADCAST, 'item-1', ['svc-1', 'svc-2']);

    await api.search?.query('bao cao', 15);
    expect(invoke).toHaveBeenCalledWith(IPC_CHANNELS.SEARCH_QUERY, 'bao cao', 15);

    await api.connectors?.getStatuses();
    await api.connectors?.connectTelegram({ botToken: '123:abc' });
    await api.connectors?.connect?.('slack', { token: 'xoxb-123' });
    await api.connectors?.submitAuthStep?.('telegram', { code: '12345' });
    await api.connectors?.disconnect('telegram');
    await api.connectors?.listThreads('telegram');
    await api.connectors?.listMessages('telegram', '-1001', 30);
    await api.connectors?.sendMessage('telegram', '-1001', 'Hello');
    expect(invoke).toHaveBeenCalledWith(IPC_CHANNELS.CONNECTORS_STATUS);
    expect(invoke).toHaveBeenCalledWith(IPC_CHANNELS.CONNECTORS_CONNECT_TELEGRAM, {
      botToken: '123:abc',
    });
    expect(invoke).toHaveBeenCalledWith(IPC_CHANNELS.CONNECTORS_CONNECT, 'slack', {
      token: 'xoxb-123',
    });
    expect(invoke).toHaveBeenCalledWith(IPC_CHANNELS.CONNECTORS_AUTH_STEP, 'telegram', {
      code: '12345',
    });
    expect(invoke).toHaveBeenCalledWith(IPC_CHANNELS.CONNECTORS_DISCONNECT, 'telegram');
    expect(invoke).toHaveBeenCalledWith(IPC_CHANNELS.CONNECTORS_THREADS, 'telegram');
    expect(invoke).toHaveBeenCalledWith(IPC_CHANNELS.CONNECTORS_MESSAGES, 'telegram', '-1001', 30);
    expect(invoke).toHaveBeenCalledWith(
      IPC_CHANNELS.CONNECTORS_SEND_MESSAGE,
      'telegram',
      '-1001',
      'Hello',
    );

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

    await api.lan?.start();
    await api.lan?.getStatus();
    await api.lan?.stop();
    await api.lan?.captureLoginQr?.('svc-zalo-work');
    expect(invoke).toHaveBeenCalledWith(IPC_CHANNELS.LAN_START);
    expect(invoke).toHaveBeenCalledWith(IPC_CHANNELS.LAN_STATUS);
    expect(invoke).toHaveBeenCalledWith(IPC_CHANNELS.LAN_STOP);
    expect(invoke).toHaveBeenCalledWith(IPC_CHANNELS.LAN_CAPTURE_LOGIN_QR, 'svc-zalo-work');

    await api.metrics?.get();
    expect(invoke).toHaveBeenCalledWith(IPC_CHANNELS.METRICS_GET);

    await api.permissions?.list();
    await api.permissions?.revoke('https://chat.zalo.me', 'media');
    await api.permissions?.clear();
    expect(invoke).toHaveBeenCalledWith(IPC_CHANNELS.PERMISSIONS_LIST);
    expect(invoke).toHaveBeenCalledWith(
      IPC_CHANNELS.PERMISSIONS_REVOKE,
      'https://chat.zalo.me',
      'media',
    );
    expect(invoke).toHaveBeenCalledWith(IPC_CHANNELS.PERMISSIONS_CLEAR);

    await api.updater?.getStatus();
    await api.updater?.check();
    await api.updater?.download();
    await api.updater?.install();
    expect(invoke).toHaveBeenCalledWith(IPC_CHANNELS.UPDATER_STATUS);
    expect(invoke).toHaveBeenCalledWith(IPC_CHANNELS.UPDATER_CHECK);
    expect(invoke).toHaveBeenCalledWith(IPC_CHANNELS.UPDATER_DOWNLOAD);
    expect(invoke).toHaveBeenCalledWith(IPC_CHANNELS.UPDATER_INSTALL);

    const testProxy = {
      mode: 'custom' as const,
      protocol: 'socks5' as const,
      host: '127.0.0.1',
      port: 1080,
    };
    await api.proxy?.test(testProxy, 'https://example.com');
    expect(invoke).toHaveBeenCalledWith(IPC_CHANNELS.PROXY_TEST, testProxy, 'https://example.com');

    await api.displayMedia?.respond({
      requestId: 'dm-1',
      sourceId: 'screen:0:0',
      shareAudio: true,
    });
    expect(invoke).toHaveBeenCalledWith(IPC_CHANNELS.DISPLAY_MEDIA_RESPOND, {
      requestId: 'dm-1',
      sourceId: 'screen:0:0',
      shareAudio: true,
    });

    const lanEvents: unknown[] = [];
    const metricsEvents: unknown[] = [];
    const updaterEvents: unknown[] = [];
    const routedEvents: unknown[] = [];
    const broadcastEvents: unknown[] = [];
    const connectorStatusEvents: unknown[] = [];
    const connectorMsgEvents: unknown[] = [];
    const displayMediaEvents: unknown[] = [];
    const unsubs = [
      api.events.onBadgesUpdated(() => {}),
      api.events.onHibernationChanged(() => {}),
      api.events.onMediaStateChanged(() => {}),
      api.events.onNotificationNew(() => {}),
      api.events.onShelfUpdated(() => {}),
      api.events.onDownloadUpdated(() => {}),
      api.events.onShortcutCommand(() => {}),
      api.events.onLanStatusChanged?.((payload) => lanEvents.push(payload)),
      api.events.onMetricsUpdated?.((payload) => metricsEvents.push(payload)),
      api.events.onUpdaterStatusChanged?.((payload) => updaterEvents.push(payload)),
      api.events.onInternalUrlRouted?.((payload) => routedEvents.push(payload)),
      api.events.onBroadcastMediaPrompt?.((payload) => broadcastEvents.push(payload)),
      api.events.onConnectorStatusChanged?.((payload) => connectorStatusEvents.push(payload)),
      api.events.onConnectorMessageNew?.((payload) => connectorMsgEvents.push(payload)),
      api.events.onDisplayMediaPickerRequest?.((payload) => displayMediaEvents.push(payload)),
    ];

    emitter.emit(IPC_CHANNELS.EVENT_LAN_STATUS_CHANGED, {}, { running: true });
    emitter.emit(IPC_CHANNELS.EVENT_METRICS_UPDATED, {}, { 'svc-1': { memoryMb: 120 } });
    emitter.emit(IPC_CHANNELS.EVENT_UPDATER_STATUS, {}, { state: 'available' });
    emitter.emit(
      IPC_CHANNELS.EVENT_INTERNAL_URL_ROUTED,
      {},
      { targetServiceId: 'svc-2', targetWorkspaceId: 'ws-work', url: 'https://chat.zalo.me' },
    );
    emitter.emit(IPC_CHANNELS.EVENT_BROADCAST_MEDIA_PROMPT, {}, { id: 'shelf-99' });
    emitter.emit(
      IPC_CHANNELS.EVENT_CONNECTOR_STATUS,
      {},
      { connectorId: 'telegram', state: 'connected' },
    );
    emitter.emit(IPC_CHANNELS.EVENT_CONNECTOR_MESSAGE, {}, { id: 'tg:1:2', text: 'hi' });
    emitter.emit(IPC_CHANNELS.EVENT_DISPLAY_MEDIA_PICKER, {}, { requestId: 'dm-1' });
    expect(lanEvents).toEqual([{ running: true }]);
    expect(metricsEvents).toEqual([{ 'svc-1': { memoryMb: 120 } }]);
    expect(updaterEvents).toEqual([{ state: 'available' }]);
    expect(routedEvents).toEqual([
      { targetServiceId: 'svc-2', targetWorkspaceId: 'ws-work', url: 'https://chat.zalo.me' },
    ]);
    expect(broadcastEvents).toEqual([{ id: 'shelf-99' }]);
    expect(connectorStatusEvents).toEqual([{ connectorId: 'telegram', state: 'connected' }]);
    expect(connectorMsgEvents).toEqual([{ id: 'tg:1:2', text: 'hi' }]);
    expect(displayMediaEvents).toEqual([{ requestId: 'dm-1' }]);

    unsubs.forEach((unsub) => unsub?.());
    expect(emitter.listenerCount(IPC_CHANNELS.EVENT_LAN_STATUS_CHANGED)).toBe(0);
    expect(emitter.listenerCount(IPC_CHANNELS.EVENT_METRICS_UPDATED)).toBe(0);
    expect(emitter.listenerCount(IPC_CHANNELS.EVENT_UPDATER_STATUS)).toBe(0);
    expect(emitter.listenerCount(IPC_CHANNELS.EVENT_INTERNAL_URL_ROUTED)).toBe(0);
    expect(emitter.listenerCount(IPC_CHANNELS.EVENT_BROADCAST_MEDIA_PROMPT)).toBe(0);
    expect(emitter.listenerCount(IPC_CHANNELS.EVENT_CONNECTOR_STATUS)).toBe(0);
    expect(emitter.listenerCount(IPC_CHANNELS.EVENT_CONNECTOR_MESSAGE)).toBe(0);
    expect(emitter.listenerCount(IPC_CHANNELS.EVENT_DISPLAY_MEDIA_PICKER)).toBe(0);
  });
});
