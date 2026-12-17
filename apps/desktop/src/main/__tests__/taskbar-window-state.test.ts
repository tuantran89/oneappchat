import { EventEmitter } from 'events';
import fs from 'fs';
import os from 'os';
import path from 'path';
import type { BrowserWindow } from 'electron';
import { BADGE_SIZE, TaskbarBadge, formatBadgeLabel, renderBadgeBitmap } from '../taskbar-badge';
import { WindowStateStore, isRectVisibleOnDisplays, sanitizeWindowState } from '../window-state';

jest.mock('electron', () => ({
  nativeImage: {
    createFromBitmap: jest.fn((buffer: Buffer, size: { width: number }) => ({ buffer, size })),
  },
  screen: {
    getAllDisplays: jest.fn(() => [{ workArea: { x: 0, y: 0, width: 1920, height: 1040 } }]),
  },
}));

interface FakeWindow extends EventEmitter {
  setOverlayIcon: jest.Mock;
  flashFrame: jest.Mock;
  isFocused: jest.Mock;
  isDestroyed: jest.Mock;
  isMinimized: jest.Mock;
  isMaximized: jest.Mock;
  getBounds: jest.Mock;
  getNormalBounds: jest.Mock;
}

function createFakeWindow(focused = false): FakeWindow {
  const win = new EventEmitter() as FakeWindow;
  win.setOverlayIcon = jest.fn();
  win.flashFrame = jest.fn();
  win.isFocused = jest.fn(() => focused);
  win.isDestroyed = jest.fn(() => false);
  win.isMinimized = jest.fn(() => false);
  win.isMaximized = jest.fn(() => false);
  win.getBounds = jest.fn(() => ({ x: 100, y: 80, width: 1200, height: 800 }));
  win.getNormalBounds = jest.fn(() => ({ x: 10, y: 10, width: 1300, height: 900 }));
  return win;
}

describe('TaskbarBadge', () => {
  it('formats unread labels', () => {
    expect(formatBadgeLabel(0)).toBe('');
    expect(formatBadgeLabel(-3)).toBe('');
    expect(formatBadgeLabel(Number.NaN)).toBe('');
    expect(formatBadgeLabel(4.7)).toBe('4');
    expect(formatBadgeLabel(10)).toBe('9+');
  });

  it('renders a BGRA bitmap with a red disc and white glyph pixels', () => {
    const bitmap = renderBadgeBitmap('7');
    expect(bitmap.length).toBe(BADGE_SIZE * BADGE_SIZE * 4);
    const pixel = (x: number, y: number): number[] => {
      const offset = (y * BADGE_SIZE + x) * 4;
      return [bitmap[offset], bitmap[offset + 1], bitmap[offset + 2], bitmap[offset + 3]];
    };
    expect(pixel(0, 0)[3]).toBe(0);
    const whitePixels = [...Array(BADGE_SIZE * BADGE_SIZE).keys()].filter(
      (index) => bitmap[index * 4] === 255 && bitmap[index * 4 + 1] === 255,
    );
    expect(whitePixels.length).toBeGreaterThan(0);
    expect(renderBadgeBitmap('9+').equals(renderBadgeBitmap('9'))).toBe(false);
  });

  it('sets the overlay, flashes on increase while unfocused, and clears at zero', () => {
    const win = createFakeWindow(false);
    const badge = new TaskbarBadge(() => win as unknown as BrowserWindow, {
      badgeEnabled: () => true,
      flashEnabled: () => true,
      language: () => 'vi',
    });

    badge.update(3);
    expect(win.setOverlayIcon).toHaveBeenLastCalledWith(expect.anything(), '3 tin chưa đọc');
    expect(win.flashFrame).toHaveBeenLastCalledWith(true);

    win.flashFrame.mockClear();
    badge.update(2);
    expect(win.flashFrame).not.toHaveBeenCalled();

    badge.update(0);
    expect(win.setOverlayIcon).toHaveBeenLastCalledWith(null, '');
    expect(win.flashFrame).toHaveBeenLastCalledWith(false);
  });

  it('respects disabled badge and flash settings and never flashes on refresh', () => {
    const win = createFakeWindow(false);
    let enabled = false;
    const badge = new TaskbarBadge(() => win as unknown as BrowserWindow, {
      badgeEnabled: () => enabled,
      flashEnabled: () => false,
      language: () => 'en',
    });
    badge.update(5);
    expect(win.setOverlayIcon).toHaveBeenLastCalledWith(null, '');
    expect(win.flashFrame).not.toHaveBeenCalledWith(true);

    enabled = true;
    badge.refresh();
    expect(win.setOverlayIcon).toHaveBeenLastCalledWith(expect.anything(), '5');
    expect(win.flashFrame).not.toHaveBeenCalledWith(true);
  });
});

describe('WindowStateStore', () => {
  const displays = [{ x: 0, y: 0, width: 1920, height: 1040 }];

  it('detects off-screen rectangles', () => {
    expect(isRectVisibleOnDisplays({ x: 100, y: 100, width: 800, height: 600 }, displays)).toBe(
      true,
    );
    expect(isRectVisibleOnDisplays({ x: 5000, y: 100, width: 800, height: 600 }, displays)).toBe(
      false,
    );
  });

  it('sanitizes stored geometry', () => {
    expect(sanitizeWindowState(null, displays)).toBeNull();
    expect(sanitizeWindowState({ width: 'a' }, displays)).toBeNull();
    expect(sanitizeWindowState({ width: 300, height: 200, x: 10, y: 10 }, displays)).toEqual({
      width: 960,
      height: 620,
      x: 10,
      y: 10,
      isMaximized: false,
    });
    expect(
      sanitizeWindowState(
        { width: 1200, height: 800, x: 9000, y: 10, isMaximized: true },
        displays,
      ),
    ).toEqual({ width: 1200, height: 800, isMaximized: true });
  });

  it('persists bounds on close and restores them', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'onechat-winstate-'));
    const store = new WindowStateStore(dir);
    expect(store.load()).toBeNull();

    const win = createFakeWindow();
    store.track(win as unknown as BrowserWindow);
    win.emit('close');
    expect(store.load()).toEqual({ x: 100, y: 80, width: 1200, height: 800, isMaximized: false });

    win.isMaximized.mockReturnValue(true);
    win.emit('close');
    expect(store.load()).toEqual({ x: 10, y: 10, width: 1300, height: 900, isMaximized: true });
    fs.rmSync(dir, { recursive: true, force: true });
  });
});
