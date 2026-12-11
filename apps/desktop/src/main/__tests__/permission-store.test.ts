import fs from 'fs';
import os from 'os';
import path from 'path';
import {
  PermissionStore,
  SENSITIVE_PERMISSIONS,
  isSensitivePermission,
  normalizePermissionOrigin,
} from '../permission-store';

describe('PermissionStore', () => {
  let tmpDir: string;

  beforeEach(() => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'onechat-perm-store-test-'));
  });

  afterEach(() => {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it('normalizes HTTPS origins strictly and classifies sensitive permissions', () => {
    expect(normalizePermissionOrigin('https://Chat.Zalo.me/thread/123?a=1')).toBe(
      'https://chat.zalo.me',
    );
    expect(normalizePermissionOrigin('http://chat.zalo.me')).toBeNull();
    expect(normalizePermissionOrigin('file:///etc/passwd')).toBeNull();
    expect(normalizePermissionOrigin('not-a-url')).toBeNull();
    expect(normalizePermissionOrigin(undefined)).toBeNull();

    expect(SENSITIVE_PERMISSIONS.has('media')).toBe(true);
    expect(SENSITIVE_PERMISSIONS.has('clipboard-read')).toBe(true);
    expect(SENSITIVE_PERMISSIONS.has('display-capture')).toBe(true);
    expect(isSensitivePermission('media')).toBe(true);
    expect(isSensitivePermission('notifications')).toBe(false);
  });

  it('persists, reloads, revokes, and clears per-origin decisions atomically', () => {
    const store = new PermissionStore(tmpDir);
    expect(store.list()).toEqual([]);
    expect(store.getDecision('https://chat.zalo.me', 'media')).toBeNull();

    // Non-HTTPS origins are rejected
    expect(store.setDecision('http://insecure.example.com', 'media', 'allow')).toBeNull();

    const savedMedia = store.setDecision('https://chat.zalo.me/app', 'media', 'allow');
    expect(savedMedia?.origin).toBe('https://chat.zalo.me');
    expect(savedMedia?.decision).toBe('allow');

    store.setDecision('https://teams.cloud.microsoft/v2', 'display-capture', 'deny');

    // Reload from disk in a fresh PermissionStore instance
    const reloaded = new PermissionStore(tmpDir);
    expect(reloaded.getDecision('https://chat.zalo.me', 'media')).toBe('allow');
    expect(reloaded.getDecision('https://teams.cloud.microsoft', 'display-capture')).toBe('deny');
    expect(reloaded.list()).toHaveLength(2);

    // Revoke one decision
    const remaining = reloaded.revoke('https://chat.zalo.me', 'media');
    expect(remaining).toHaveLength(1);
    expect(reloaded.getDecision('https://chat.zalo.me', 'media')).toBeNull();

    // Clear all decisions
    reloaded.clear();
    expect(reloaded.list()).toEqual([]);
    expect(new PermissionStore(tmpDir).list()).toEqual([]);
  });

  it('recovers cleanly from malformed JSON or invalid records on disk', () => {
    const filePath = path.join(tmpDir, 'site-permissions.json');
    fs.writeFileSync(filePath, '{corrupted json', 'utf8');
    expect(new PermissionStore(tmpDir).list()).toEqual([]);

    fs.writeFileSync(
      filePath,
      JSON.stringify([
        {
          origin: 'http://not-https.example.com',
          permission: 'media',
          decision: 'allow',
          updatedAt: '2026-01-01T00:00:00.000Z',
        },
        {
          origin: 'https://web.whatsapp.com',
          permission: 'media',
          decision: 'allow',
          updatedAt: '2026-01-01T00:00:00.000Z',
        },
        { bad: true },
      ]),
      'utf8',
    );
    const store = new PermissionStore(tmpDir);
    expect(store.list()).toHaveLength(1);
    expect(store.getDecision('https://web.whatsapp.com', 'media')).toBe('allow');
  });
});
