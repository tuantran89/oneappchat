import {
  LanPairingPayloadSchema,
  type BadgeCount,
  type BadgeMap,
  type LanPairingPayload,
  type ResolvedMobileDisplayMode,
  type ServiceInstance,
} from '@onechat/shared';

/**
 * Generates a short collision-resistant unique identifier for client-side entities.
 *
 * @param prefix - Entity prefix such as `'svc'` or `'ws'`.
 * @returns Unique identifier string.
 */
export function createMobileId(prefix: string): string {
  const randomPart = Math.random().toString(36).slice(2, 9);
  return `${prefix}_${Date.now().toString(36)}_${randomPart}`;
}

/**
 * Formats byte counts into compact human-readable strings (e.g., `"1.4 MB"`).
 *
 * @param bytes - Raw byte size.
 * @returns Human-readable byte string.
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
 * Formats an ISO timestamp into a concise relative age label.
 *
 * @param isoTimestamp - ISO-8601 timestamp string.
 * @returns Short human-readable relative label.
 */
export function formatShortTime(isoTimestamp: string): string {
  const parsed = new Date(isoTimestamp);
  if (Number.isNaN(parsed.getTime())) {
    return '';
  }
  const diffSec = Math.floor((Date.now() - parsed.getTime()) / 1000);
  if (diffSec < 60) {
    return 'Just now';
  }
  if (diffSec < 3600) {
    return `${Math.floor(diffSec / 60)}m ago`;
  }
  if (diffSec < 86400) {
    return `${Math.floor(diffSec / 3600)}h ago`;
  }
  return parsed.toLocaleDateString();
}

/**
 * Cycles through the three mobile WebView display modes starting from default responsive:
 * `'mobile-responsive'` -> `'desktop-pan'` -> `'desktop-focus'` -> `'mobile-responsive'`.
 *
 * @param current - Currently resolved mobile display mode.
 * @returns Next resolved mobile display mode in the cycle.
 */
export function cycleMobileDisplayMode(
  current: ResolvedMobileDisplayMode,
): ResolvedMobileDisplayMode {
  if (current === 'mobile-responsive') {
    return 'desktop-pan';
  }
  if (current === 'desktop-pan') {
    return 'desktop-focus';
  }
  return 'mobile-responsive';
}

/**
 * Returns a short button label for a resolved mobile display mode.
 *
 * @param mode - Concrete resolved mobile display mode.
 * @returns Concise display label (`'Focus'`, `'Desktop'`, or `'Responsive'`).
 */
export function getDisplayModeLabel(mode: ResolvedMobileDisplayMode): string {
  if (mode === 'desktop-focus') {
    return 'Focus';
  }
  if (mode === 'desktop-pan') {
    return 'Desktop';
  }
  return 'Responsive';
}

/**
 * Aggregates direct and indirect unread badge counts across services in a workspace.
 *
 * @param workspaceId - Workspace ID to aggregate.
 * @param services - Full list of configured services.
 * @param badges - Active badge map keyed by service ID.
 * @returns Combined direct and indirect unread counts.
 */
export function computeWorkspaceBadges(
  workspaceId: string,
  services: ServiceInstance[],
  badges: BadgeMap,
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
 * Parses and schema-validates a QR or pasted Desktop LAN Sync pairing JSON payload.
 *
 * @param rawJson - Raw JSON text scanned from QR or pasted by user.
 * @returns Validated `LanPairingPayload` or user-facing validation error.
 */
export function parseLanPairingInput(
  rawJson: string,
): { ok: true; payload: LanPairingPayload } | { ok: false; error: string } {
  const trimmed = rawJson.trim();
  if (!trimmed) {
    return { ok: false, error: 'Paste a pairing JSON payload or scan a Desktop QR code.' };
  }
  let rawObject: unknown;
  try {
    rawObject = JSON.parse(trimmed);
  } catch {
    return { ok: false, error: 'Invalid JSON format in pairing code.' };
  }
  const parsed = LanPairingPayloadSchema.safeParse(rawObject);
  if (!parsed.success) {
    const firstIssue = parsed.error.issues[0];
    return {
      ok: false,
      error: firstIssue?.message || 'Invalid OneChatApp LAN pairing payload.',
    };
  }
  return { ok: true, payload: parsed.data };
}
