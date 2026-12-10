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

    await api.views.setBounds({ x: 0, y: 0, width: 100, height: 100 });
    await api.views.setOverlayActive(true);
    await api.views.activate('svc-1');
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
    expect(invoke).toHaveBeenCalledWith(IPC_CHANNELS.LAN_START);
    expect(invoke).toHaveBeenCalledWith(IPC_CHANNELS.LAN_STATUS);
    expect(invoke).toHaveBeenCalledWith(IPC_CHANNELS.LAN_STOP);

    const lanEvents: unknown[] = [];
    const unsubs = [
      api.events.onBadgesUpdated(() => {}),
      api.events.onHibernationChanged(() => {}),
      api.events.onMediaStateChanged(() => {}),
      api.events.onNotificationNew(() => {}),
      api.events.onShelfUpdated(() => {}),
      api.events.onDownloadUpdated(() => {}),
      api.events.onShortcutCommand(() => {}),
      api.events.onLanStatusChanged?.((payload) => lanEvents.push(payload)),
    ];

    emitter.emit(IPC_CHANNELS.EVENT_LAN_STATUS_CHANGED, {}, { running: true });
    expect(lanEvents).toEqual([{ running: true }]);

    unsubs.forEach((unsub) => unsub?.());
    expect(emitter.listenerCount(IPC_CHANNELS.EVENT_LAN_STATUS_CHANGED)).toBe(0);
  });
});
