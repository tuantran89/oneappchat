import { globalShortcut } from 'electron';
import type { AppSettings, SharedShelfItem } from '@onechat/shared';
import type { ClipboardBridge } from './clipboard-bridge';

/** Default Electron global accelerator for Global Media Capture. */
export const DEFAULT_GLOBAL_CAPTURE_HOTKEY = 'CommandOrControl+Shift+A';

/** Minimal globalShortcut contract injectable for deterministic unit testing. */
export interface GlobalShortcutAdapter {
  register: (accelerator: string, callback: () => void) => boolean;
  unregister: (accelerator: string) => void;
}

/** Dependencies injected into `GlobalCaptureManager`. */
export interface GlobalCaptureManagerOptions {
  clipboardBridge: Pick<ClipboardBridge, 'captureClipboardMedia'>;
  onCaptured: (item: SharedShelfItem) => void;
  restoreWindow?: () => void;
  shortcutApi?: GlobalShortcutAdapter;
}

/**
 * Manages the opt-in OS-wide hotkey that captures clipboard image media directly onto
 * OneChatApp's Shared Media Shelf and restores the shell window to prompt multi-chat broadcast.
 */
export class GlobalCaptureManager {
  private readonly clipboardBridge: Pick<ClipboardBridge, 'captureClipboardMedia'>;

  private readonly onCaptured: (item: SharedShelfItem) => void;

  private readonly restoreWindow?: () => void;

  private readonly shortcutApi: GlobalShortcutAdapter;

  private activeHotkey: string | null = null;

  /**
   * Creates a new GlobalCaptureManager.
   *
   * @param options - Clipboard bridge, capture callback, window restorer, and optional adapter.
   */
  constructor(options: GlobalCaptureManagerOptions) {
    this.clipboardBridge = options.clipboardBridge;
    this.onCaptured = options.onCaptured;
    this.restoreWindow = options.restoreWindow;
    this.shortcutApi = options.shortcutApi ?? globalShortcut;
  }

  /**
   * Returns the currently registered OS global hotkey accelerator, or `null` when disabled.
   *
   * @returns Active accelerator string or `null`.
   */
  public getActiveHotkey(): string | null {
    return this.activeHotkey;
  }

  /**
   * Synchronizes OS global shortcut registration with the latest `AppSettings`.
   * Safely unregisters previous hotkeys and catches invalid accelerators or OS conflicts.
   *
   * @param settings - Partial settings containing `globalCaptureEnabled` and `globalCaptureHotkey`.
   * @returns `true` if a global shortcut is currently registered.
   */
  public syncWithSettings(
    settings: Pick<AppSettings, 'globalCaptureEnabled' | 'globalCaptureHotkey'>,
  ): boolean {
    this.unregisterActive();

    if (settings.globalCaptureEnabled !== true) {
      return false;
    }

    const candidate = (settings.globalCaptureHotkey ?? DEFAULT_GLOBAL_CAPTURE_HOTKEY).trim();
    if (!candidate) {
      return false;
    }

    try {
      const registered = this.shortcutApi.register(candidate, () => {
        this.triggerCapture().catch(() => {});
      });
      if (registered) {
        this.activeHotkey = candidate;
        return true;
      }
      return false;
    } catch {
      this.activeHotkey = null;
      return false;
    }
  }

  /**
   * Stages the current clipboard image (if any) onto the Shared Shelf, restores the main
   * window, and emits the captured item for the multi-chat broadcast prompt.
   *
   * @returns Newly staged SharedShelfItem, or `null` when clipboard contains no image.
   */
  public async triggerCapture(): Promise<SharedShelfItem | null> {
    const captured = await this.clipboardBridge.captureClipboardMedia('Global Capture');
    if (!captured) {
      return null;
    }

    this.restoreWindow?.();
    this.onCaptured(captured);
    return captured;
  }

  /** Unregisters any active OS global shortcut and cleans up manager state. */
  public dispose(): void {
    this.unregisterActive();
  }

  /** Safely unregisters the currently tracked global hotkey if present. */
  private unregisterActive(): void {
    if (!this.activeHotkey) {
      return;
    }
    const previous = this.activeHotkey;
    this.activeHotkey = null;
    try {
      this.shortcutApi.unregister(previous);
    } catch {
      // Ignore shutdown or OS unregister errors.
    }
  }
}
