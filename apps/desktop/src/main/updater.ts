import { app } from 'electron';
import { autoUpdater as defaultAutoUpdater } from 'electron-updater';
import type { UpdaterStatus } from '@onechat/shared';
import { PortableUpdater } from './portable-updater';

const RELEASE_UNAVAILABLE = 'The update release source is unavailable or inaccessible.';
const REQUEST_FAILED = 'The update request failed. Please try again later.';
const SAFE_ERRORS = new Set([
  'Portable update or checksum is missing from this release.',
  'Invalid portable update checksum.',
  'Portable update checksum mismatch.',
  'Invalid stable release version.',
  'Invalid stable release.',
  'Invalid release download URL.',
  'Download the update first.',
  'Check for an update first.',
  'Cannot write to the portable executable folder.',
]);

function safeUpdaterError(error: unknown): string {
  let message = '';
  if (error instanceof Error) message = error.message;
  else if (typeof error === 'string') message = error;
  const statusCode = typeof error === 'object' && error !== null && 'statusCode' in error
    ? Number(error.statusCode) : NaN;
  if ([401, 403, 404].includes(statusCode) ||
      /\b(?:http(?:error)?\s*[: ]\s*|status(?:code)?\s*[:= ]\s*|request failed\s*\()\s*(?:401|403|404)\b/i.test(message)) {
    return RELEASE_UNAVAILABLE;
  }
  return SAFE_ERRORS.has(message) ? message : REQUEST_FAILED;
}

/** Minimal EventEmitter-compatible interface matching `electron-updater`'s AppUpdater. */
export interface AutoUpdaterAdapter {
  autoDownload: boolean;
  autoInstallOnAppQuit?: boolean;
  allowPrerelease?: boolean;
  allowDowngrade?: boolean;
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
 * (`autoDownload = false`), and restart-to-install transitions. Installed builds use
 * `electron-updater`; portable builds update their original executable separately.
 */
export class UpdateManager {
  private readonly updater: AutoUpdaterAdapter;

  private readonly supported: boolean;

  private readonly portable: PortableUpdater | null;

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
    const isPortable = options.isPortable ?? Boolean(
      process.env.PORTABLE_EXECUTABLE_FILE || process.env.PORTABLE_EXECUTABLE_DIR,
    );
    const currentVersion =
      options.currentVersion ??
      (typeof app?.getVersion === 'function' ? app.getVersion() : '0.0.0');

    const portableExecutable = process.env.PORTABLE_EXECUTABLE_FILE;
    this.supported = isPackaged && (!isPortable || Boolean(portableExecutable));
    this.portable = this.supported && isPortable && portableExecutable
      ? new PortableUpdater(portableExecutable, currentVersion) : null;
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

    if (this.supported && !this.portable) {
      this.updater.autoDownload = false;
      this.updater.autoInstallOnAppQuit = false;
      this.updater.allowPrerelease = false;
      this.updater.allowDowngrade = false;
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
      availableVersion: null,
      progressPercent: null,
      message: 'Checking for updates...',
    });

    try {
      if (this.portable) {
        const version = await this.portable.check();
        this.updateStatus({ state: version ? 'available' : 'not-available', availableVersion: version,
          checkedAt: new Date().toISOString(), message: version ? `Version ${version} is available.` : 'OneChatApp is up to date.' });
      } else {
        const result = (await this.updater.checkForUpdates()) as
          | { updateInfo?: { version?: string } }
          | null
          | undefined;
        // Guard against adapters or builds that resolve without emitting an update event
        // so the updater never stays stuck in 'checking' indefinitely.
        if (this.getStatus().state === 'checking') {
          const foundVersion =
            typeof result?.updateInfo?.version === 'string' ? result.updateInfo.version : null;
          if (foundVersion && foundVersion !== this.status.currentVersion) {
            this.updateStatus({
              state: 'available',
              availableVersion: foundVersion,
              progressPercent: null,
              checkedAt: new Date().toISOString(),
              message: `Version ${foundVersion} is available.`,
            });
          } else {
            this.updateStatus({
              state: 'not-available',
              availableVersion: null,
              progressPercent: null,
              checkedAt: new Date().toISOString(),
              message: 'OneChatApp is up to date.',
            });
          }
        }
      }
    } catch (error) {
      this.updateStatus({
        state: 'error',
        progressPercent: null,
        checkedAt: new Date().toISOString(),
        message: safeUpdaterError(error),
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
    if (this.status.state !== 'available' && !(this.status.state === 'error' && this.status.availableVersion)) {
      return this.getStatus();
    }

    this.updateStatus({
      state: 'downloading',
      progressPercent: 0,
      message: 'Downloading update...',
    });

    try {
      if (this.portable) {
        await this.portable.download((percent) => this.updateStatus({ progressPercent: percent, message: `Downloading update (${percent}%)...` }));
        this.updateStatus({ state: 'downloaded', progressPercent: 100, message: `Version ${this.status.availableVersion} downloaded and ready to install.` });
      } else {
        await this.updater.downloadUpdate();
      }
    } catch (error) {
      this.updateStatus({
        state: 'error',
        progressPercent: null,
        message: safeUpdaterError(error),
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
    if (this.portable) {
      const fail = (error: Error): void => this.updateStatus({ state: 'error', message: safeUpdaterError(error) });
      this.portable.install(fail).catch(fail);
    } else {
      try { this.updater.quitAndInstall(false, true); } catch (error) {
        this.updateStatus({ state: 'error', message: safeUpdaterError(error) });
      }
    }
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
      this.updateStatus({
        state: 'error',
        progressPercent: null,
        message: safeUpdaterError(rawError),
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
