import { EventEmitter } from 'events';
import type { UpdaterStatus } from '@onechat/shared';
import { AutoUpdaterAdapter, UpdateManager } from '../updater';

jest.mock('electron', () => ({
  app: {
    isPackaged: false,
    getVersion: () => '1.1.2',
  },
}));

jest.mock('electron-updater', () => ({
  autoUpdater: {
    autoDownload: true,
    autoInstallOnAppQuit: false,
    on: jest.fn(),
    removeListener: jest.fn(),
    checkForUpdates: jest.fn(() => Promise.resolve(null)),
    downloadUpdate: jest.fn(() => Promise.resolve([])),
    quitAndInstall: jest.fn(),
  },
}));

function createMockUpdater(): AutoUpdaterAdapter & EventEmitter {
  const emitter = new EventEmitter();
  return Object.assign(emitter, {
    autoDownload: true,
    autoInstallOnAppQuit: false,
    checkForUpdates: jest.fn(() => Promise.resolve(null)),
    downloadUpdate: jest.fn(() => Promise.resolve([])),
    quitAndInstall: jest.fn(),
  });
}

describe('UpdateManager', () => {
  const originalPortableEnv = process.env.PORTABLE_EXECUTABLE_DIR;

  afterEach(() => {
    if (originalPortableEnv === undefined) {
      delete process.env.PORTABLE_EXECUTABLE_DIR;
    } else {
      process.env.PORTABLE_EXECUTABLE_DIR = originalPortableEnv;
    }
    jest.clearAllMocks();
  });

  it('reports unsupported in unpackaged dev builds and portable Windows builds', async () => {
    const devUpdater = createMockUpdater();
    const devManager = new UpdateManager({
      updater: devUpdater,
      isPackaged: false,
      isPortable: false,
      currentVersion: '1.1.2',
    });

    expect(devManager.isSupported()).toBe(false);
    expect(devManager.getStatus().state).toBe('unsupported');
    expect((await devManager.checkForUpdates()).state).toBe('unsupported');
    expect((await devManager.downloadUpdate()).state).toBe('unsupported');
    devManager.quitAndInstall();
    expect(devUpdater.checkForUpdates).not.toHaveBeenCalled();
    expect(devUpdater.quitAndInstall).not.toHaveBeenCalled();

    process.env.PORTABLE_EXECUTABLE_DIR = 'C:\\Portable\\OneChatApp';
    const portableManager = new UpdateManager({
      updater: createMockUpdater(),
      isPackaged: true,
      currentVersion: '1.1.2',
    });
    expect(portableManager.isSupported()).toBe(false);
    expect(portableManager.getStatus().message).toContain('portable');
  });

  it('enforces autoDownload=false, opt-in startup checks, manual download, and quitAndInstall', async () => {
    const mockUpdater = createMockUpdater();
    const statuses: UpdaterStatus[] = [];
    const manager = new UpdateManager({
      updater: mockUpdater,
      isPackaged: true,
      isPortable: false,
      currentVersion: '1.1.2',
      onStatusChanged: (st) => statuses.push(st),
    });

    expect(manager.isSupported()).toBe(true);
    expect(mockUpdater.autoDownload).toBe(false);
    expect(mockUpdater.autoInstallOnAppQuit).toBe(false);

    // Startup check does NOT run when autoCheckUpdates is false
    await manager.maybeCheckOnStartup(false);
    expect(mockUpdater.checkForUpdates).not.toHaveBeenCalled();

    // Startup check runs when autoCheckUpdates is true
    (mockUpdater.checkForUpdates as jest.Mock).mockImplementationOnce(async () => {
      mockUpdater.emit('checking-for-update');
      mockUpdater.emit('update-available', { version: '1.2.0' });
    });
    const afterCheck = await manager.maybeCheckOnStartup(true);
    expect(afterCheck.state).toBe('available');
    expect(afterCheck.availableVersion).toBe('1.2.0');
    expect(afterCheck.checkedAt).not.toBeNull();

    // quitAndInstall is ignored until downloaded
    manager.quitAndInstall();
    expect(mockUpdater.quitAndInstall).not.toHaveBeenCalled();

    // Explicit download transitions downloading -> downloaded
    (mockUpdater.downloadUpdate as jest.Mock).mockImplementationOnce(async () => {
      mockUpdater.emit('download-progress', { percent: 47.6 });
      mockUpdater.emit('update-downloaded', { version: '1.2.0' });
    });
    const afterDownload = await manager.downloadUpdate();
    expect(afterDownload.state).toBe('downloaded');
    expect(afterDownload.progressPercent).toBe(100);
    expect(statuses.some((s) => s.state === 'downloading' && s.progressPercent === 48)).toBe(true);

    manager.quitAndInstall();
    expect(mockUpdater.quitAndInstall).toHaveBeenCalledWith(false, true);

    manager.dispose();
    expect(mockUpdater.listenerCount('update-available')).toBe(0);
  });

  it('handles update-not-available and network errors gracefully', async () => {
    const mockUpdater = createMockUpdater();
    const manager = new UpdateManager({
      updater: mockUpdater,
      isPackaged: true,
      isPortable: false,
      currentVersion: '1.1.2',
    });

    (mockUpdater.checkForUpdates as jest.Mock).mockImplementationOnce(async () => {
      mockUpdater.emit('update-not-available');
    });
    const upToDate = await manager.checkForUpdates();
    expect(upToDate.state).toBe('not-available');
    expect(upToDate.availableVersion).toBeNull();

    // downloadUpdate is a no-op when not available
    expect((await manager.downloadUpdate()).state).toBe('not-available');

    (mockUpdater.checkForUpdates as jest.Mock).mockRejectedValueOnce(new Error('Network offline'));
    const failedCheck = await manager.checkForUpdates();
    expect(failedCheck.state).toBe('error');
    expect(failedCheck.message).toBe('The update request failed. Please try again later.');

    await manager.downloadUpdate();
    expect(mockUpdater.downloadUpdate).not.toHaveBeenCalled();

    mockUpdater.emit('error', new Error('Unexpected updater error'));
    expect(manager.getStatus().message).toBe('The update request failed. Please try again later.');

    manager.dispose();
  });

  it('does not expose HTTP headers or response details in updater status', async () => {
    const updater = createMockUpdater();
    const manager = new UpdateManager({ updater, isPackaged: true, isPortable: false });
    const error = new Error('HttpError: 404 Not Found\nset-cookie: secret-value');
    (updater.checkForUpdates as jest.Mock).mockImplementationOnce(async () => {
      updater.emit('error', error);
      throw error;
    });
    const result = await manager.checkForUpdates();
    expect(result.message).toBe('The update release source is unavailable or inaccessible.');
    expect(JSON.stringify(result)).not.toContain('secret-value');
    updater.emit('error', new Error('HTTP 500\nset-cookie: another-secret'));
    expect(manager.getStatus().message).toBe('The update request failed. Please try again later.');
  });

  it('reports a portable GitHub 404 without exposing response details', async () => {
    const originalFetch = global.fetch;
    const originalFile = process.env.PORTABLE_EXECUTABLE_FILE;
    process.env.PORTABLE_EXECUTABLE_FILE = 'C:\\OneChatApp.exe';
    global.fetch = jest.fn().mockResolvedValue({ ok: false, status: 404 });
    try {
      const manager = new UpdateManager({ isPackaged: true, isPortable: true });
      expect((await manager.checkForUpdates()).message)
        .toBe('The update release source is unavailable or inaccessible.');
    } finally {
      global.fetch = originalFetch;
      if (originalFile === undefined) delete process.env.PORTABLE_EXECUTABLE_FILE;
      else process.env.PORTABLE_EXECUTABLE_FILE = originalFile;
    }
  });

  it('recovers cleanly when checkForUpdates resolves without emitting an event', async () => {
    const updater = createMockUpdater();
    const manager = new UpdateManager({
      updater,
      isPackaged: true,
      isPortable: false,
      currentVersion: '1.4.2',
    });

    // Resolves with updateInfo version without emitting 'update-available'
    (updater.checkForUpdates as jest.Mock).mockResolvedValueOnce({
      updateInfo: { version: '1.4.3' },
    });
    const available = await manager.checkForUpdates();
    expect(available.state).toBe('available');
    expect(available.availableVersion).toBe('1.4.3');

    // Resolves with null without emitting 'update-not-available'
    (updater.checkForUpdates as jest.Mock).mockResolvedValueOnce(null);
    const upToDate = await manager.checkForUpdates();
    expect(upToDate.state).toBe('not-available');
    expect(upToDate.message).toBe('OneChatApp is up to date.');
  });
});
