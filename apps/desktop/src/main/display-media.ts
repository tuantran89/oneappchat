import crypto from 'crypto';
import { DesktopCapturerSource, desktopCapturer } from 'electron';
import type {
  DisplayMediaPickerRequest,
  DisplayMediaPickerResponse,
  DisplayMediaSourceOption,
} from '@onechat/shared';

/** Default timeout (ms) before an unanswered screen-sharing picker auto-cancels cleanly. */
export const DEFAULT_DISPLAY_MEDIA_TIMEOUT_MS = 120_000;

/** Resolved stream selection returned to Electron's `setDisplayMediaRequestHandler` callback. */
export interface DisplayMediaSelection {
  video: DesktopCapturerSource;
  audio?: 'loopback';
}

/** Input passed when a service session requests display media via `getDisplayMedia()`. */
export interface DisplayMediaCaptureInput {
  origin: string;
  serviceName: string;
  videoRequested: boolean;
  audioRequested: boolean;
}

/** Injectable `desktopCapturer.getSources` adapter for deterministic unit testing. */
export type DesktopSourcesFetcher = (
  options: Electron.SourcesOptions,
) => Promise<DesktopCapturerSource[]>;

/** Configuration options for `DisplayMediaManager`. */
export interface DisplayMediaManagerOptions {
  onPickerRequest: (payload: DisplayMediaPickerRequest) => void;
  getSources?: DesktopSourcesFetcher;
  platform?: NodeJS.Platform;
  timeoutMs?: number;
}

interface PendingDisplayRequest {
  requestId: string;
  sourcesById: Map<string, DesktopCapturerSource>;
  resolve: (selection: DisplayMediaSelection | null) => void;
  timer: NodeJS.Timeout;
}

/**
 * Coordinates WebRTC `getDisplayMedia()` screen & window sharing requests across isolated
 * service sessions, fetching live screen/window thumbnails via Electron `desktopCapturer`,
 * prompting the renderer's Screen & Window Picker modal, and returning the selected video
 * source plus optional Windows system loopback audio.
 */
export class DisplayMediaManager {
  private readonly onPickerRequest: (payload: DisplayMediaPickerRequest) => void;

  private readonly getSources: DesktopSourcesFetcher;

  private readonly platform: NodeJS.Platform;

  private readonly timeoutMs: number;

  private pending: PendingDisplayRequest | null = null;

  /**
   * Creates a new DisplayMediaManager.
   *
   * @param options - Renderer picker emitter and optional test overrides.
   */
  constructor(options: DisplayMediaManagerOptions) {
    this.onPickerRequest = options.onPickerRequest;
    this.getSources = options.getSources ?? ((opts) => desktopCapturer.getSources(opts));
    this.platform = options.platform ?? process.platform;
    this.timeoutMs = options.timeoutMs ?? DEFAULT_DISPLAY_MEDIA_TIMEOUT_MS;
  }

  /**
   * Opens the interactive Screen & Window Picker modal for a requesting HTTPS service
   * and resolves with the chosen `DesktopCapturerSource` (plus optional Windows `'loopback'`
   * system audio), or `null` if cancelled or unavailable.
   *
   * @param input - Request origin, display service name, and media flags.
   * @returns Selected stream specification or `null` on cancellation.
   */
  public async requestSource(
    input: DisplayMediaCaptureInput,
  ): Promise<DisplayMediaSelection | null> {
    if (!input.videoRequested) {
      return null;
    }

    // Cancel any superseded pending picker request so Chromium never leaks a hanging promise.
    this.cancelPending();

    let rawSources: DesktopCapturerSource[];
    try {
      rawSources = await this.getSources({
        types: ['screen', 'window'],
        thumbnailSize: { width: 320, height: 180 },
        fetchWindowIcons: true,
      });
    } catch {
      return null;
    }

    if (!Array.isArray(rawSources) || rawSources.length === 0) {
      return null;
    }

    const sourcesById = new Map<string, DesktopCapturerSource>();
    const options: DisplayMediaSourceOption[] = [];

    rawSources.forEach((source) => {
      if (!source || !source.id) {
        return;
      }
      const kind: 'screen' | 'window' = source.id.startsWith('screen:') ? 'screen' : 'window';
      const thumbnailDataUrl =
        source.thumbnail && typeof source.thumbnail.toDataURL === 'function'
          ? source.thumbnail.toDataURL()
          : '';
      const appIconDataUrl =
        source.appIcon &&
        typeof source.appIcon.isEmpty === 'function' &&
        !source.appIcon.isEmpty() &&
        typeof source.appIcon.toDataURL === 'function'
          ? source.appIcon.toDataURL()
          : null;

      sourcesById.set(source.id, source);
      options.push({
        id: source.id,
        name: source.name || (kind === 'screen' ? 'Screen' : 'Window'),
        kind,
        thumbnailDataUrl,
        appIconDataUrl,
        displayId: source.display_id ?? '',
      });
    });

    if (options.length === 0) {
      return null;
    }

    // Put screens first, then application windows for intuitive Chrome-like browsing.
    options.sort((a, b) => {
      if (a.kind !== b.kind) {
        return a.kind === 'screen' ? -1 : 1;
      }
      return 0;
    });

    const requestId = crypto.randomUUID();
    const supportsSystemAudio = this.platform === 'win32';

    return new Promise<DisplayMediaSelection | null>((resolve) => {
      const timer = setTimeout(() => {
        if (this.pending?.requestId === requestId) {
          this.pending = null;
          resolve(null);
        }
      }, this.timeoutMs);
      if (typeof timer.unref === 'function') {
        timer.unref();
      }

      this.pending = {
        requestId,
        sourcesById,
        resolve,
        timer,
      };

      this.onPickerRequest({
        requestId,
        serviceName: input.serviceName,
        origin: input.origin,
        audioRequested: Boolean(input.audioRequested),
        supportsSystemAudio,
        sources: options,
      });
    });
  }

  /**
   * Resolves the currently pending Screen & Window Picker request from renderer IPC.
   *
   * @param response - User selection or cancellation (`sourceId: null`).
   * @returns True if a matching pending request was resolved.
   */
  public resolveRequest(response: DisplayMediaPickerResponse): boolean {
    if (!this.pending || this.pending.requestId !== response.requestId) {
      return false;
    }

    const current = this.pending;
    this.pending = null;
    clearTimeout(current.timer);

    if (!response.sourceId) {
      current.resolve(null);
      return true;
    }

    const selected = current.sourcesById.get(response.sourceId);
    if (!selected) {
      current.resolve(null);
      return true;
    }

    const useLoopbackAudio = Boolean(response.shareAudio) && this.platform === 'win32';
    current.resolve({
      video: selected,
      audio: useLoopbackAudio ? 'loopback' : undefined,
    });
    return true;
  }

  /** Cancels any active picker request cleanly (e.g., on main window close). */
  public cancelPending(): void {
    if (!this.pending) {
      return;
    }
    const current = this.pending;
    this.pending = null;
    clearTimeout(current.timer);
    current.resolve(null);
  }
}
