import { nativeImage, type BrowserWindow, type NativeImage } from 'electron';

/** Overlay badge bitmap edge length in pixels (Windows renders taskbar overlays at 16x16 DIP). */
export const BADGE_SIZE = 32;

/** 3x5 pixel glyphs for the digits and "+" drawn onto the overlay badge. */
const GLYPHS: Record<string, string[]> = {
  '0': ['111', '101', '101', '101', '111'],
  '1': ['010', '110', '010', '010', '111'],
  '2': ['111', '001', '111', '100', '111'],
  '3': ['111', '001', '111', '001', '111'],
  '4': ['101', '101', '111', '001', '001'],
  '5': ['111', '100', '111', '001', '111'],
  '6': ['111', '100', '111', '101', '111'],
  '7': ['111', '001', '010', '010', '010'],
  '8': ['111', '101', '111', '101', '111'],
  '9': ['111', '101', '111', '001', '111'],
  '+': ['000', '010', '111', '010', '000'],
};

/**
 * Formats an unread count into the short label drawn on the badge ("1".."9", "9+").
 *
 * @param count - Total direct unread count.
 * @returns Badge label, or an empty string when there is nothing unread.
 */
export function formatBadgeLabel(count: number): string {
  const safe = Math.max(0, Math.floor(Number.isFinite(count) ? count : 0));
  if (safe === 0) {
    return '';
  }
  return safe > 9 ? '9+' : String(safe);
}

/**
 * Renders a red circular unread badge with white pixel digits into a raw BGRA bitmap buffer.
 *
 * @param label - Short badge label produced by {@link formatBadgeLabel}.
 * @returns BGRA pixel buffer of {@link BADGE_SIZE} x {@link BADGE_SIZE}.
 */
export function renderBadgeBitmap(label: string): Buffer {
  const size = BADGE_SIZE;
  const buffer = Buffer.alloc(size * size * 4, 0);
  const center = (size - 1) / 2;
  const radius = size / 2 - 0.5;

  const setPixel = (x: number, y: number, r: number, g: number, b: number, a: number): void => {
    if (x < 0 || y < 0 || x >= size || y >= size) {
      return;
    }
    const offset = (y * size + x) * 4;
    buffer[offset] = b;
    buffer[offset + 1] = g;
    buffer[offset + 2] = r;
    buffer[offset + 3] = a;
  };

  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      const distance = Math.hypot(x - center, y - center);
      if (distance <= radius) {
        // Soft 1px anti-aliased edge keeps the circle smooth at 125–200% display scaling.
        const alpha = Math.round(255 * Math.min(1, radius - distance + 0.5));
        setPixel(x, y, 220, 38, 38, alpha);
      }
    }
  }

  const glyphs = label.split('').filter((char) => GLYPHS[char]);
  if (glyphs.length === 0) {
    return buffer;
  }
  const scale = glyphs.length > 1 ? 3 : 4;
  const glyphWidth = 3 * scale;
  const gap = scale;
  const totalWidth = glyphs.length * glyphWidth + (glyphs.length - 1) * gap;
  const totalHeight = 5 * scale;
  const startX = Math.round((size - totalWidth) / 2);
  const startY = Math.round((size - totalHeight) / 2);

  glyphs.forEach((char, index) => {
    const rows = GLYPHS[char];
    const originX = startX + index * (glyphWidth + gap);
    rows.forEach((row, rowIndex) => {
      row.split('').forEach((cell, colIndex) => {
        if (cell !== '1') {
          return;
        }
        for (let dy = 0; dy < scale; dy += 1) {
          for (let dx = 0; dx < scale; dx += 1) {
            setPixel(
              originX + colIndex * scale + dx,
              startY + rowIndex * scale + dy,
              255,
              255,
              255,
              255,
            );
          }
        }
      });
    });
  });

  return buffer;
}

/** Options controlling the taskbar unread badge behaviour. */
export interface TaskbarBadgeOptions {
  /** Whether to draw the overlay count on the taskbar button. */
  badgeEnabled: () => boolean;
  /** Whether to flash the taskbar button when the unread count rises while unfocused. */
  flashEnabled: () => boolean;
  /** Current UI language for the accessible overlay description. */
  language: () => 'en' | 'vi' | undefined;
}

/**
 * Mirrors the aggregated direct unread count onto the Windows taskbar button:
 * a red numeric overlay icon plus an attention flash when new messages arrive in the background.
 */
export class TaskbarBadge {
  private lastCount = 0;

  private readonly cache = new Map<string, NativeImage>();

  constructor(
    private readonly getWindow: () => BrowserWindow | null,
    private readonly options: TaskbarBadgeOptions,
  ) {}

  /**
   * Updates the overlay badge and flashes the taskbar button when the count increases.
   *
   * @param count - Total direct unread count across all services.
   */
  public update(count: number): void {
    const win = this.getWindow();
    const safe = Math.max(0, Math.floor(Number.isFinite(count) ? count : 0));
    const increased = safe > this.lastCount;
    this.lastCount = safe;
    if (!win || win.isDestroyed()) {
      return;
    }

    const label = this.options.badgeEnabled() ? formatBadgeLabel(safe) : '';
    if (typeof win.setOverlayIcon === 'function') {
      if (label) {
        const description =
          this.options.language() === 'vi' ? `${safe} tin chưa đọc` : `${safe} unread messages`;
        win.setOverlayIcon(this.getImage(label), description);
      } else {
        win.setOverlayIcon(null, '');
      }
    }

    if (typeof win.flashFrame === 'function') {
      if (safe === 0) {
        win.flashFrame(false);
      } else if (increased && this.options.flashEnabled() && !win.isFocused()) {
        win.flashFrame(true);
      }
    }
  }

  /** Re-applies the last known count (e.g. after settings or language change). */
  public refresh(): void {
    const count = this.lastCount;
    this.lastCount = count; // keep "increased" false so a refresh never flashes
    const win = this.getWindow();
    if (!win || win.isDestroyed()) {
      return;
    }
    const label = this.options.badgeEnabled() ? formatBadgeLabel(count) : '';
    if (typeof win.setOverlayIcon === 'function') {
      win.setOverlayIcon(label ? this.getImage(label) : null, label ? `${count}` : '');
    }
  }

  private getImage(label: string): NativeImage {
    const cached = this.cache.get(label);
    if (cached) {
      return cached;
    }
    const image = nativeImage.createFromBitmap(renderBadgeBitmap(label), {
      width: BADGE_SIZE,
      height: BADGE_SIZE,
    });
    this.cache.set(label, image);
    return image;
  }
}
