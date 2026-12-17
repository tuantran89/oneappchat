import { Input, WebContents } from 'electron';
import type { ShortcutCommand } from '@onechat/shared';

/** Minimal keyboard input shape from Electron's `before-input-event`. */
export interface ShortcutInputLike {
  type?: string;
  control: boolean;
  meta: boolean;
  shift: boolean;
  alt: boolean;
  key: string;
}

const SWITCH_SERVICE_BY_DIGIT: Record<string, ShortcutCommand> = {
  '1': 'switch-service-1',
  '2': 'switch-service-2',
  '3': 'switch-service-3',
  '4': 'switch-service-4',
  '5': 'switch-service-5',
  '6': 'switch-service-6',
  '7': 'switch-service-7',
  '8': 'switch-service-8',
  '9': 'switch-service-9',
};

/**
 * Maps an Electron `before-input-event` key combination to a shared `ShortcutCommand`,
 * or returns `null` if the key press should pass through to the focused web app.
 *
 * Supported shortcuts (Ctrl on Windows/Linux, Cmd on macOS):
 * - `Ctrl/Cmd + K` -> `quick-switcher`
 * - `Ctrl/Cmd + F` -> `find-in-page`
 * - `Ctrl/Cmd + \` -> `toggle-split-view`
 * - `Ctrl/Cmd + ,` -> `open-settings`
 * - `Ctrl/Cmd + R` -> `reload-service`
 * - `Ctrl/Cmd + 1..9` -> `switch-service-1` .. `switch-service-9`
 * - `Ctrl/Cmd + =` / `Ctrl/Cmd + +` -> `zoom-in`
 * - `Ctrl/Cmd + -` -> `zoom-out`
 * - `Ctrl/Cmd + 0` -> `zoom-reset`
 * - `Ctrl/Cmd + Tab` -> `next-service`
 * - `Ctrl/Cmd + Shift + Tab` -> `prev-service`
 * - `Ctrl/Cmd + Shift + M` -> `toggle-dnd`
 * - `Ctrl/Cmd + Shift + B` -> `toggle-privacy-blur`
 * - `Ctrl/Cmd + Shift + L` -> `lock-app`
 * - `Ctrl/Cmd + Shift + S` -> `toggle-shelf`
 * - `Ctrl/Cmd + Shift + N` -> `toggle-notifications`
 * - `Ctrl/Cmd + Shift + P` -> `toggle-snippets`
 * - `F1` / `Ctrl/Cmd + /` / `Ctrl/Cmd + Shift + ?` -> `open-help`
 *
 * @param input - Keyboard event descriptor.
 * @returns Matched ShortcutCommand or null.
 */
export function mapInputToShortcutCommand(input: ShortcutInputLike): ShortcutCommand | null {
  if (input.type && input.type !== 'keyDown') {
    return null;
  }

  const key = input.key.toLowerCase();

  if (key === 'f1' && !input.alt && !input.control && !input.meta && !input.shift) {
    return 'open-help';
  }

  const primaryModifier = input.control || input.meta;
  if (!primaryModifier || input.alt) {
    return null;
  }

  if (input.shift) {
    if (key === '?' || key === '/') {
      return 'open-help';
    }
    if (key === '=' || key === '+') {
      return 'zoom-in';
    }
    if (key === 'tab') {
      return 'prev-service';
    }
    if (key === 'm') {
      return 'toggle-dnd';
    }
    if (key === 'b') {
      return 'toggle-privacy-blur';
    }
    if (key === 'l') {
      return 'lock-app';
    }
    if (key === 's') {
      return 'toggle-shelf';
    }
    if (key === 'n') {
      return 'toggle-notifications';
    }
    if (key === 'p') {
      return 'toggle-snippets';
    }
    if (key === 'f') {
      return 'search-messages';
    }
    return null;
  }

  if (key === '=' || key === '+') {
    return 'zoom-in';
  }
  if (key === '-') {
    return 'zoom-out';
  }
  if (key === '0') {
    return 'zoom-reset';
  }
  const digitCommand = SWITCH_SERVICE_BY_DIGIT[key];
  if (digitCommand) {
    return digitCommand;
  }
  if (key === 'k') {
    return 'quick-switcher';
  }
  if (key === 'f') {
    return 'find-in-page';
  }
  if (key === '\\') {
    return 'toggle-split-view';
  }
  if (key === ',') {
    return 'open-settings';
  }
  if (key === '/') {
    return 'open-help';
  }
  if (key === 'r') {
    return 'reload-service';
  }
  if (key === 'tab') {
    return 'next-service';
  }

  return null;
}

/**
 * Attaches a `before-input-event` shortcut interceptor to a WebContents (main shell
 * or service WebContentsView) so global app shortcuts work even when a chat webview has focus.
 *
 * @param wc - Target Electron WebContents.
 * @param onCommand - Callback invoked with the matched ShortcutCommand.
 * @returns Cleanup function to detach the listener.
 */
export function attachShortcutListener(
  wc: WebContents,
  onCommand: (command: ShortcutCommand) => void,
): () => void {
  const handler = (event: Electron.Event, input: Input): void => {
    const command = mapInputToShortcutCommand(input);
    if (!command) {
      return;
    }
    event.preventDefault();
    onCommand(command);
  };

  wc.on('before-input-event', handler);
  return () => {
    if (!wc.isDestroyed()) {
      wc.removeListener('before-input-event', handler);
    }
  };
}
