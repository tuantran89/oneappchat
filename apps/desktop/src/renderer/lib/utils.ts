import type { AppSettings, BadgeCount, ServiceInstance } from '@onechat/shared';

/**
 * Supported zoom factors cycled from the context toolbar.
 */
export const ZOOM_PRESETS = [0.9, 1, 1.1, 1.25] as const;

/**
 * Minimum and maximum allowed WebContentsView zoom factors.
 */
export const MIN_ZOOM_FACTOR = 0.5;
export const MAX_ZOOM_FACTOR = 2.5;

/**
 * Estimated RAM saved per hibernated Chromium WebContentsView (in MB).
 */
export const RAM_SAVED_PER_VIEW_MB = 185;

/**
 * Generates a short collision-resistant unique identifier for renderer-created items.
 */
export function createId(prefix: string): string {
  const randomPart = Math.random().toString(36).slice(2, 9);
  return `${prefix}_${Date.now().toString(36)}_${randomPart}`;
}

/**
 * Normalizes Vietnamese and accented strings for diacritic-insensitive search matching.
 */
export function normalizeSearchText(input: string): string {
  return input
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'D')
    .toLowerCase();
}

/**
 * Clamps a zoom factor to `[0.5, 2.5]` rounded to 2 decimal places.
 */
export function clampZoomFactor(factor: number): number {
  if (!Number.isFinite(factor)) {
    return 1;
  }
  const clamped = Math.min(MAX_ZOOM_FACTOR, Math.max(MIN_ZOOM_FACTOR, factor));
  return Math.round(clamped * 100) / 100;
}

/**
 * Steps a zoom factor up or down by 10% (`0.1`) within `[0.5, 2.5]`.
 */
export function stepZoomFactor(current: number, direction: 'in' | 'out'): number {
  const delta = direction === 'in' ? 0.1 : -0.1;
  return clampZoomFactor(current + delta);
}

/**
 * Formats byte counts into compact human-readable strings (e.g., "1.4 MB").
 */
export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) {
    return '0 B';
  }
  const units = ['B', 'KB', 'MB', 'GB'];
  const exponent = Math.min(Math.floor(Math.log(bytes) / Math.log(1024)), units.length - 1);
  const value = bytes / 1024 ** exponent;
  const formatted = exponent === 0 ? Math.round(value).toString() : value.toFixed(1);
  return `${formatted} ${units[exponent]}`;
}

/**
 * Formats an ISO timestamp into a concise relative Vietnamese or clock label.
 */
export function formatShortTime(isoTimestamp: string): string {
  const parsed = new Date(isoTimestamp);
  if (Number.isNaN(parsed.getTime())) {
    return '';
  }
  const diffSec = Math.floor((Date.now() - parsed.getTime()) / 1000);
  if (diffSec < 60) {
    return 'Vừa xong';
  }
  if (diffSec < 3600) {
    return `${Math.floor(diffSec / 60)} phút trước`;
  }
  if (diffSec < 86400) {
    return `${Math.floor(diffSec / 3600)} giờ trước`;
  }
  return parsed.toLocaleDateString('vi-VN');
}

/**
 * Checks whether global Do Not Disturb is currently active (either toggle or timed).
 */
export function isDndCurrentlyActive(settings: AppSettings, nowMs = Date.now()): boolean {
  if (settings.globalDnd) {
    return true;
  }
  if (!settings.dndUntil) {
    return false;
  }
  const untilMs = new Date(settings.dndUntil).getTime();
  return !Number.isNaN(untilMs) && untilMs > nowMs;
}

/**
 * Computes the next zoom factor in the toolbar cycle.
 */
export function getNextZoomFactor(current: number): number {
  const currentIndex = ZOOM_PRESETS.findIndex((preset) => Math.abs(preset - current) < 0.01);
  if (currentIndex === -1) {
    return 1;
  }
  return ZOOM_PRESETS[(currentIndex + 1) % ZOOM_PRESETS.length];
}

/**
 * Aggregates direct and indirect unread badge counts across all services in a workspace.
 */
export function computeWorkspaceBadges(
  workspaceId: string,
  services: ServiceInstance[],
  badges: Record<string, BadgeCount>,
): BadgeCount {
  return services
    .filter((svc) => svc.workspaceId === workspaceId)
    .reduce<BadgeCount>(
      (acc, svc) => {
        const badge = badges[svc.id];
        if (!badge) {
          return acc;
        }
        return {
          direct: acc.direct + badge.direct,
          indirect: acc.indirect + badge.indirect,
        };
      },
      { direct: 0, indirect: 0 },
    );
}

/**
 * Performs diacritic- and case-insensitive fuzzy subsequence matching for the Quick Switcher.
 */
export function fuzzyMatch(query: string, candidate: string): boolean {
  const trimmed = normalizeSearchText(query.trim());
  if (!trimmed) {
    return true;
  }
  const target = normalizeSearchText(candidate);
  if (target.includes(trimmed)) {
    return true;
  }
  let qIdx = 0;
  for (let i = 0; i < target.length && qIdx < trimmed.length; i += 1) {
    if (target[i] === trimmed[qIdx]) {
      qIdx += 1;
    }
  }
  return qIdx === trimmed.length;
}

/**
 * Computes an ISO timestamp for a timed Do Not Disturb preset.
 */
export function computeDndUntil(preset: '30m' | '1h' | 'tomorrow', now = new Date()): string {
  if (preset === '30m') {
    return new Date(now.getTime() + 30 * 60 * 1000).toISOString();
  }
  if (preset === '1h') {
    return new Date(now.getTime() + 60 * 60 * 1000).toISOString();
  }
  const tomorrow = new Date(now);
  tomorrow.setDate(tomorrow.getDate() + 1);
  tomorrow.setHours(9, 0, 0, 0);
  return tomorrow.toISOString();
}
