import { app } from 'electron';
import { autoUpdater as defaultAutoUpdater } from 'electron-updater';
import type { UpdaterStatus } from '@onechat/shared';

/** Minimal EventEmitter-compatible interface matching `electron-updater`'s AppUpdater. */
export interface AutoUpdaterAdapter {
  autoDownload: boolean;
  autoInstallOnAppQuit?: boolean;
  on: (event: string, listener: (...args: unknown[]) => void) => unknown;
  removeListener?: (event: string, listener: (...args: unknown[]) => void) => unknown;
  checkForUpdates: () => Promise<unknown>;
  downloadUpdate: () => Promise<unknown>;
  quitAndInstall: (isSilent?: boolean, isForceRunAfter?: boolean) => void;
}

/** Configuration options for UpdateManager. */
export interface UpdateManagerOptions {
  updater?: AutoUpdaterAdapter;
  isPackaged?: boolean;
  isPortable?: boolean;
  currentVersion?: string;
  onStatusChanged?: (status: UpdaterStatus) => void;
}

/**
 * Manages manual and opt-in startup auto-update checks, explicit user-triggered downloads
 * (`autoDownload = false`), and restart-to-install transitions using `electron-updater`.
 * Gracefully reports `'unsupported'` in unpackaged dev builds and portable Windows builds.
 */
export class UpdateManager {
  private readonly updater: AutoUpdaterAdapter;

  private readonly supported: boolean;

  private readonly onStatusChanged?: (status: UpdaterStatus) => void;

  private readonly boundListeners: Array<{
    event: string;
    listener: (...args: unknown[]) => void;
  }> = [];

  private status: UpdaterStatus;

  /**
   * Creates a new UpdateManager and attaches `electron-updater` lifecycle listeners when supported.
   *
   * @param options - Optional adapter overrides and status change callback.
   */
  constructor(options: UpdateManagerOptions = {}) {
    const isPackaged = options.isPackaged ?? Boolean(app?.isPackaged);
    const isPortable = options.isPortable ?? Boolean(process.env.PORTABLE_EXECUTABLE_DIR);
    const currentVersion =
      options.currentVersion ??
      (typeof app?.getVersion === 'function' ? app.getVersion() : '0.0.0');

    this.supported = isPackaged && !isPortable;
    this.updater = options.updater ?? (defaultAutoUpdater as unknown as AutoUpdaterAdapter);
    this.onStatusChanged = options.onStatusChanged;

    this.status = this.supported
      ? {
          state: 'idle',
          currentVersion,
          availableVersion: null,
          progressPercent: null,
          message: null,
          checkedAt: null,
        }
      : {
          state: 'unsupported',
          currentVersion,
          availableVersion: null,
          progressPercent: null,
          message: isPortable
            ? 'Auto-updates are disabled in portable builds.'
            : 'Auto-updates are only available in packaged releases.',
          checkedAt: null,
        };

    if (this.supported) {
      this.updater.autoDownload = false;
      this.updater.autoInstallOnAppQuit = true;
      this.attachListeners();
    }
  }

  /** Returns whether auto-updates are supported in the current runtime environment. */
  public isSupported(): boolean {
    return this.supported;
  }

  /** Returns a detached copy of the current `UpdaterStatus`. */
  public getStatus(): UpdaterStatus {
    return { ...this.status };
  }

  /**
   * Triggers a startup update check ONLY when `autoCheckUpdates` is explicitly enabled.
   *
   * @param autoCheckUpdates - Persisted `settings.autoCheckUpdates` flag.
   * @returns Latest `UpdaterStatus`.
   */
  public async maybeCheckOnStartup(autoCheckUpdates: boolean): Promise<UpdaterStatus> {
    if (!autoCheckUpdates || !this.supported) {
      return this.getStatus();
    }
    return this.checkForUpdates();
  }

  /**
   * Checks GitHub Releases for a newer installer without auto-downloading.
   *
   * @returns Updated `UpdaterStatus`.
   */
  public async checkForUpdates(): Promise<UpdaterStatus> {
    if (!this.supported) {
      return this.getStatus();
    }
    if (this.status.state === 'checking' || this.status.state === 'downloading') {
      return this.getStatus();
    }

    this.updateStatus({
      state: 'checking',
      progressPercent: null,
      message: 'Checking for updates...',
    });

    try {
      await this.updater.checkForUpdates();
    } catch (error) {
      this.updateStatus({
        state: 'error',
        progressPercent: null,
        checkedAt: new Date().toISOString(),
        message: error instanceof Error ? error.message : 'Failed to check for updates.',
      });
    }

    return this.getStatus();
  }

  /**
   * Downloads an available update package after explicit user confirmation.
   *
   * @returns Updated `UpdaterStatus`.
   */
  public async downloadUpdate(): Promise<UpdaterStatus> {
    if (!this.supported) {
      return this.getStatus();
    }
    if (this.status.state !== 'available' && this.status.state !== 'error') {
      return this.getStatus();
    }

    this.updateStatus({
      state: 'downloading',
      progressPercent: 0,
      message: 'Downloading update...',
    });

    try {
      await this.updater.downloadUpdate();
    } catch (error) {
      this.updateStatus({
        state: 'error',
        progressPercent: null,
        message: error instanceof Error ? error.message : 'Failed to download update.',
      });
    }

    return this.getStatus();
  }

  /**
   * Quits OneChatApp and launches the downloaded installer if an update is ready.
   */
  public quitAndInstall(): void {
    if (!this.supported || this.status.state !== 'downloaded') {
      return;
    }
    this.updater.quitAndInstall(false, true);
  }

  /** Detaches all `electron-updater` event listeners on shutdown. */
  public dispose(): void {
    if (typeof this.updater.removeListener !== 'function') {
      this.boundListeners.length = 0;
      return;
    }
    this.boundListeners.forEach(({ event, listener }) => {
      this.updater.removeListener?.(event, listener);
    });
    this.boundListeners.length = 0;
  }

  /** Attaches event listeners to the underlying `electron-updater` adapter. */
  private attachListeners(): void {
    const register = (event: string, listener: (...args: unknown[]) => void): void => {
      this.updater.on(event, listener);
      this.boundListeners.push({ event, listener });
    };

    register('checking-for-update', () => {
      this.updateStatus({
        state: 'checking',
        progressPercent: null,
        message: 'Checking for updates...',
      });
    });

    register('update-available', (rawInfo) => {
      const info = rawInfo as { version?: string } | undefined;
      const version = typeof info?.version === 'string' ? info.version : null;
      this.updateStatus({
        state: 'available',
        availableVersion: version,
        progressPercent: null,
        checkedAt: new Date().toISOString(),
        message: version ? `Version ${version} is available.` : 'An update is available.',
      });
    });

    register('update-not-available', () => {
      this.updateStatus({
        state: 'not-available',
        availableVersion: null,
        progressPercent: null,
        checkedAt: new Date().toISOString(),
        message: 'OneChatApp is up to date.',
      });
    });

    register('download-progress', (rawProgress) => {
      const progress = rawProgress as { percent?: number } | undefined;
      const rawPct = typeof progress?.percent === 'number' ? progress.percent : 0;
      const pct = Number.isFinite(rawPct) ? Math.min(100, Math.max(0, Math.round(rawPct))) : 0;
      this.updateStatus({
        state: 'downloading',
        progressPercent: pct,
        message: `Downloading update (${pct}%)...`,
      });
    });

    register('update-downloaded', (rawInfo) => {
      const info = rawInfo as { version?: string } | undefined;
      const version =
        typeof info?.version === 'string' ? info.version : this.status.availableVersion;
      this.updateStatus({
        state: 'downloaded',
        availableVersion: version,
        progressPercent: 100,
        message: version
          ? `Version ${version} downloaded and ready to install.`
          : 'Update downloaded and ready to install.',
      });
    });

    register('error', (rawError) => {
      let message = 'Auto-updater error occurred.';
      if (rawError instanceof Error) {
        message = rawError.message;
      } else if (typeof rawError === 'string' && rawError.trim().length > 0) {
        message = rawError;
      }
      this.updateStatus({
        state: 'error',
        progressPercent: null,
        message,
      });
    });
  }

  /** Merges status updates and notifies listeners with a cloned snapshot. */
  private updateStatus(patch: Partial<UpdaterStatus>): void {
    this.status = {
      ...this.status,
      ...patch,
    };
    this.onStatusChanged?.(this.getStatus());
  }
}
