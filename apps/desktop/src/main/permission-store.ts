import fs from 'fs';
import path from 'path';
import {
  OriginPermissionDecision,
  OriginPermissionRecord,
  OriginPermissionRecordSchema,
  SensitivePermissionType,
} from '@onechat/shared';

const PERMISSIONS_FILENAME = 'site-permissions.json';

/** Sensitive Chromium permissions gated behind explicit per-origin user consent. */
export const SENSITIVE_PERMISSIONS: ReadonlySet<SensitivePermissionType> = new Set([
  'media',
  'clipboard-read',
  'display-capture',
]);

/**
 * Type guard checking whether a Chromium permission name is classified as sensitive.
 *
 * @param permission - Raw Chromium permission string.
 * @returns True if the permission requires per-origin user consent.
 */
export function isSensitivePermission(permission: string): permission is SensitivePermissionType {
  return SENSITIVE_PERMISSIONS.has(permission as SensitivePermissionType);
}

/**
 * Normalizes a candidate HTTPS URL or origin string into a canonical `https://<host>[:port]`
 * origin key, returning `null` for non-HTTPS or malformed values.
 *
 * @param originOrUrl - Raw origin or page URL.
 * @returns Normalized HTTPS origin string or `null`.
 */
export function normalizePermissionOrigin(originOrUrl: string | undefined): string | null {
  if (!originOrUrl || typeof originOrUrl !== 'string') {
    return null;
  }
  try {
    const parsed = new URL(originOrUrl);
    if (parsed.protocol !== 'https:' || !parsed.hostname) {
      return null;
    }
    return parsed.origin.toLowerCase();
  } catch {
    return null;
  }
}

/**
 * Persists per-origin user decisions (`allow` / `deny`) for sensitive permissions
 * (`media`, `clipboard-read`, `display-capture`) in `<userDataDir>/site-permissions.json`.
 */
export class PermissionStore {
  private readonly filePath: string;

  private readonly records = new Map<string, OriginPermissionRecord>();

  /**
   * Creates a PermissionStore backed by `site-permissions.json` inside `userDataDir`.
   *
   * @param userDataDir - Electron userData directory path.
   */
  constructor(userDataDir: string) {
    this.filePath = path.join(userDataDir, PERMISSIONS_FILENAME);
    this.load();
  }

  /**
   * Looks up a persisted decision for `(origin, permission)`.
   *
   * @param originOrUrl - Requesting HTTPS origin or URL.
   * @param permission - Sensitive permission identifier.
   * @returns `'allow'`, `'deny'`, or `null` if no decision has been saved.
   */
  public getDecision(
    originOrUrl: string,
    permission: SensitivePermissionType,
  ): OriginPermissionDecision | null {
    const origin = normalizePermissionOrigin(originOrUrl);
    if (!origin) {
      return null;
    }
    const existing = this.records.get(PermissionStore.buildKey(origin, permission));
    return existing ? existing.decision : null;
  }

  /**
   * Saves or updates a persisted `(origin, permission)` decision atomically on disk.
   *
   * @param originOrUrl - Target HTTPS origin or URL.
   * @param permission - Sensitive permission identifier.
   * @param decision - User decision (`'allow'` or `'deny'`).
   * @returns Saved record, or `null` if the origin is not a valid HTTPS origin.
   */
  public setDecision(
    originOrUrl: string,
    permission: SensitivePermissionType,
    decision: OriginPermissionDecision,
  ): OriginPermissionRecord | null {
    const origin = normalizePermissionOrigin(originOrUrl);
    if (!origin || !isSensitivePermission(permission)) {
      return null;
    }
    const record: OriginPermissionRecord = {
      origin,
      permission,
      decision,
      updatedAt: new Date().toISOString(),
    };
    this.records.set(PermissionStore.buildKey(origin, permission), record);
    this.persist();
    return { ...record };
  }

  /**
   * Revokes a previously saved `(origin, permission)` decision and returns the remaining list.
   *
   * @param originOrUrl - Target HTTPS origin or URL.
   * @param permission - Sensitive permission identifier.
   * @returns Updated list of persisted permission records.
   */
  public revoke(
    originOrUrl: string,
    permission: SensitivePermissionType,
  ): OriginPermissionRecord[] {
    const origin = normalizePermissionOrigin(originOrUrl);
    if (origin) {
      const key = PermissionStore.buildKey(origin, permission);
      if (this.records.delete(key)) {
        this.persist();
      }
    }
    return this.list();
  }

  /** Clears all saved per-origin permission decisions from memory and disk. */
  public clear(): void {
    if (this.records.size === 0 && !fs.existsSync(this.filePath)) {
      return;
    }
    this.records.clear();
    this.persist();
  }

  /**
   * Lists all saved per-origin permission decisions sorted by origin then permission name.
   *
   * @returns Array of detached `OriginPermissionRecord` objects.
   */
  public list(): OriginPermissionRecord[] {
    return Array.from(this.records.values())
      .sort((a, b) => a.origin.localeCompare(b.origin) || a.permission.localeCompare(b.permission))
      .map((entry) => ({ ...entry }));
  }

  /** Builds a canonical composite map key for an origin + permission pair. */
  private static buildKey(origin: string, permission: SensitivePermissionType): string {
    return `${origin}|${permission}`;
  }

  /** Loads and validates saved permission records from disk. */
  private load(): void {
    if (!fs.existsSync(this.filePath)) {
      return;
    }
    try {
      const raw = fs.readFileSync(this.filePath, 'utf8');
      const parsed: unknown = JSON.parse(raw);
      if (!Array.isArray(parsed)) {
        return;
      }
      parsed.forEach((item) => {
        const result = OriginPermissionRecordSchema.safeParse(item);
        if (!result.success) {
          return;
        }
        const origin = normalizePermissionOrigin(result.data.origin);
        if (!origin) {
          return;
        }
        const normalized: OriginPermissionRecord = {
          ...result.data,
          origin,
        };
        this.records.set(PermissionStore.buildKey(origin, normalized.permission), normalized);
      });
    } catch {
      this.records.clear();
    }
  }

  /** Atomically writes the permission store to disk via `.tmp` + rename. */
  private persist(): void {
    try {
      const dir = path.dirname(this.filePath);
      fs.mkdirSync(dir, { recursive: true });
      const tmpPath = `${this.filePath}.tmp`;
      fs.writeFileSync(tmpPath, JSON.stringify(this.list(), null, 2), 'utf8');
      fs.renameSync(tmpPath, this.filePath);
    } catch {
      // Non-fatal: retain in-memory decisions if disk write fails.
    }
  }
}
