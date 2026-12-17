import fs from 'fs';
import path from 'path';
import { screen, type BrowserWindow, type Rectangle } from 'electron';

/** Persisted main-window geometry. */
export interface WindowState {
  x?: number;
  y?: number;
  width: number;
  height: number;
  isMaximized: boolean;
}

const MIN_WIDTH = 960;
const MIN_HEIGHT = 620;

/**
 * Returns true when at least a 100x60 grab area of the rectangle is visible on a connected display,
 * so a window is never restored onto a monitor that has since been unplugged.
 */
export function isRectVisibleOnDisplays(rect: Rectangle, displays: Rectangle[]): boolean {
  return displays.some((area) => {
    const overlapW = Math.min(rect.x + rect.width, area.x + area.width) - Math.max(rect.x, area.x);
    const overlapH =
      Math.min(rect.y + rect.height, area.y + area.height) - Math.max(rect.y, area.y);
    return overlapW >= 100 && overlapH >= 60;
  });
}

/**
 * Parses and sanitizes raw persisted window state.
 *
 * @param raw - Untrusted JSON value read from disk.
 * @param displays - Work areas of currently connected displays.
 * @returns A safe WindowState, or null when nothing usable was stored.
 */
export function sanitizeWindowState(raw: unknown, displays: Rectangle[]): WindowState | null {
  if (!raw || typeof raw !== 'object') {
    return null;
  }
  const value = raw as Record<string, unknown>;
  const num = (key: string): number | undefined =>
    typeof value[key] === 'number' && Number.isFinite(value[key])
      ? Math.round(value[key] as number)
      : undefined;
  const width = num('width');
  const height = num('height');
  if (width === undefined || height === undefined) {
    return null;
  }
  const state: WindowState = {
    width: Math.max(MIN_WIDTH, Math.min(width, 10_000)),
    height: Math.max(MIN_HEIGHT, Math.min(height, 10_000)),
    isMaximized: value.isMaximized === true,
  };
  const x = num('x');
  const y = num('y');
  if (
    x !== undefined &&
    y !== undefined &&
    isRectVisibleOnDisplays({ x, y, width: state.width, height: state.height }, displays)
  ) {
    state.x = x;
    state.y = y;
  }
  return state;
}

/**
 * Remembers the main window's size, position and maximized state between launches.
 */
export class WindowStateStore {
  private readonly filePath: string;

  private saveTimer: NodeJS.Timeout | null = null;

  constructor(userDataDir: string) {
    this.filePath = path.join(userDataDir, 'window-state.json');
  }

  /** Loads the last saved geometry, validated against the currently connected displays. */
  public load(): WindowState | null {
    try {
      if (!fs.existsSync(this.filePath)) {
        return null;
      }
      const raw: unknown = JSON.parse(fs.readFileSync(this.filePath, 'utf8'));
      const displays = screen.getAllDisplays().map((display) => display.workArea);
      return sanitizeWindowState(raw, displays);
    } catch {
      return null;
    }
  }

  /** Persists geometry whenever the window is moved, resized, maximized or closed. */
  public track(win: BrowserWindow): void {
    const schedule = (): void => {
      if (this.saveTimer) {
        clearTimeout(this.saveTimer);
      }
      this.saveTimer = setTimeout(() => this.save(win), 400);
    };
    win.on('resize', schedule);
    win.on('move', schedule);
    win.on('maximize', schedule);
    win.on('unmaximize', schedule);
    win.on('close', () => {
      if (this.saveTimer) {
        clearTimeout(this.saveTimer);
        this.saveTimer = null;
      }
      this.save(win);
    });
  }

  private save(win: BrowserWindow): void {
    if (win.isDestroyed() || win.isMinimized()) {
      return;
    }
    const bounds = win.isMaximized() ? win.getNormalBounds() : win.getBounds();
    const state: WindowState = { ...bounds, isMaximized: win.isMaximized() };
    try {
      fs.writeFileSync(this.filePath, JSON.stringify(state), 'utf8');
    } catch {
      // Window geometry is a convenience; failing to persist it must never break the app.
    }
  }
}
