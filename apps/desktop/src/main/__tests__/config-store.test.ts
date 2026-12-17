import fs from 'fs';
import os from 'os';
import path from 'path';
import { createDefaultConfig } from '@onechat/shared';
import { ConfigStore, hashPin, verifyPinHash } from '../config-store';

describe('ConfigStore & App Lock PIN security', () => {
  let tmpDir: string;

  beforeEach(() => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'onechat-config-test-'));
  });

  afterEach(() => {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it('creates default config atomically when missing', () => {
    const store = new ConfigStore(tmpDir);
    const config = store.get();

    expect(config.version).toBe(1);
    expect(config.workspaces.length).toBeGreaterThanOrEqual(2);
    expect(fs.existsSync(store.getFilePath())).toBe(true);
    expect(fs.existsSync(`${store.getFilePath()}.tmp`)).toBe(false);
  });

  it('seeds a first-run Vietnamese config from the detected OS language', () => {
    const store = new ConfigStore(tmpDir, { defaultLanguage: 'vi' });
    const config = store.get();
    expect(config.settings.language).toBe('vi');
    expect(config.settings.onboardingCompleted).toBe(false);
    expect(config.workspaces[0].name).toBe('Công việc');

    // Existing installs never re-enter onboarding, whatever the OS language is.
    const reopened = new ConfigStore(tmpDir, { defaultLanguage: 'en' });
    expect(reopened.get().settings.language).toBe('vi');
  });

  it('accepts existing configs without a language and persists a selected language', () => {
    const legacy = createDefaultConfig();
    delete legacy.settings.language;
    fs.writeFileSync(path.join(tmpDir, 'onechat-config.json'), JSON.stringify(legacy), 'utf8');
    const store = new ConfigStore(tmpDir);
    expect(store.get().settings.language ?? 'en').toBe('en');
    const updated = store.getSanitized();
    updated.settings.language = 'vi';
    store.save(updated);
    expect(new ConfigStore(tmpDir).get().settings.language).toBe('vi');
  });

  it('migrates the legacy Messenger homepage and keeps its profile and custom URLs', () => {
    const config = createDefaultConfig();
    const messenger = config.services.find(({ recipeId }) => recipeId === 'messenger')!;
    messenger.url = 'https://www.messenger.com/';
    messenger.profileMode = 'workspace-shared';
    const customUrl = 'https://www.messenger.com/t/123';
    config.services.push({ ...messenger, id: 'svc-messenger-custom-url', url: customUrl });
    fs.writeFileSync(path.join(tmpDir, 'onechat-config.json'), JSON.stringify(config), 'utf8');

    const store = new ConfigStore(tmpDir);
    expect(store.get().services.find(({ id }) => id === messenger.id)).toEqual({
      ...messenger,
      url: 'https://www.facebook.com/messages/',
    });
    expect(store.get().services.find(({ id }) => id === 'svc-messenger-custom-url')?.url).toBe(
      customUrl,
    );
    expect(new ConfigStore(tmpDir).get()).toEqual(store.get());
  });

  it('falls back to default config on corrupt JSON or invalid schema', () => {
    const configPath = path.join(tmpDir, 'onechat-config.json');
    fs.writeFileSync(configPath, '{not-valid-json', 'utf8');

    const store = new ConfigStore(tmpDir);
    expect(store.get().version).toBe(1);

    fs.writeFileSync(configPath, JSON.stringify({ version: 999, broken: true }), 'utf8');
    const reloaded = store.load();
    expect(reloaded.version).toBe(1);
    expect(reloaded.workspaces.length).toBeGreaterThanOrEqual(1);
  });

  it('persists config changes atomically and preserves local PIN secrets on save', () => {
    const store = new ConfigStore(tmpDir);
    store.setPin('4829');

    const sanitized = store.getSanitized();
    expect(sanitized.settings.appLockEnabled).toBe(true);
    expect(sanitized.settings.lockHash).toBeUndefined();
    expect(sanitized.settings.lockSalt).toBeUndefined();

    // Saving a sanitized config from renderer must NOT wipe lockHash/lockSalt.
    sanitized.settings.theme = 'dark';
    sanitized.settings.appLockEnabled = false;
    const afterSave = store.save(sanitized);

    expect(afterSave.settings.theme).toBe('dark');
    expect(afterSave.settings.appLockEnabled).toBe(true);
    expect(afterSave.settings.lockHash).toBeUndefined();
    expect(store.verifyPin('4829')).toBe(true);
  });

  it('hashes and verifies PINs using scrypt + timingSafeEqual and requires PIN to disable', () => {
    const { hash, salt } = hashPin('987654');
    expect(salt).toHaveLength(32); // 16 random bytes in hex
    expect(hash).toHaveLength(128); // 64 derived bytes in hex
    expect(verifyPinHash('987654', hash, salt)).toBe(true);
    expect(verifyPinHash('111111', hash, salt)).toBe(false);
    expect(verifyPinHash('', hash, salt)).toBe(false);
    expect(verifyPinHash('987654', 'short', salt)).toBe(false);

    const store = new ConfigStore(tmpDir);
    expect(store.isLockEnabled()).toBe(false);
    expect(store.verifyPin('1234')).toBe(false);
    expect(() => store.setPin('12')).toThrow();

    store.setPin('2468');
    expect(store.isLockEnabled()).toBe(true);
    expect(store.verifyPin('2468')).toBe(true);
    expect(store.verifyPin('0000')).toBe(false);

    expect(store.disablePin('0000')).toBe(false);
    expect(store.isLockEnabled()).toBe(true);

    expect(store.disablePin('2468')).toBe(true);
    expect(store.isLockEnabled()).toBe(false);
    expect(store.get().settings.lockHash).toBeUndefined();
    expect(store.get().settings.lockSalt).toBeUndefined();
  });

  it('exports backup without lockHash/lockSalt and preserves local lock secrets on import', () => {
    const store = new ConfigStore(tmpDir);
    store.setPin('7744');
    const localFull = store.get();

    const rawBackup = store.exportBackup();
    expect(rawBackup).not.toContain(localFull.settings.lockHash as string);
    expect(rawBackup).not.toContain(localFull.settings.lockSalt as string);

    const parsedBackup = JSON.parse(rawBackup);
    expect(parsedBackup.format).toBe('onechat-backup');
    expect(parsedBackup.config.settings.lockHash).toBeUndefined();
    expect(parsedBackup.config.settings.lockSalt).toBeUndefined();

    // Modify exported backup and re-import; local PIN lock must remain intact.
    const modifiedConfig = createDefaultConfig();
    modifiedConfig.settings.theme = 'light';
    modifiedConfig.settings.globalDnd = true;
    const importPayload = JSON.stringify({
      format: 'onechat-backup',
      version: 1,
      exportedAt: new Date().toISOString(),
      config: modifiedConfig,
    });

    const imported = store.importBackup(importPayload);
    expect(imported.settings.theme).toBe('light');
    expect(imported.settings.globalDnd).toBe(true);
    expect(imported.settings.appLockEnabled).toBe(true);
    expect(imported.settings.lockHash).toBeUndefined();
    expect(store.verifyPin('7744')).toBe(true);
  });

  it('rejects malformed or schema-invalid backup payloads', () => {
    const store = new ConfigStore(tmpDir);
    expect(() => store.importBackup('not json')).toThrow('Backup payload is not valid JSON.');
    expect(() => store.importBackup(JSON.stringify({ format: 'wrong' }))).toThrow();
  });

  it('omits proxy passwords on exportBackup and restores local passwords on importBackup when omitted', () => {
    const store = new ConfigStore(tmpDir);
    const cfg = store.get();
    cfg.services[0].proxy = {
      mode: 'custom',
      protocol: 'http',
      host: 'proxy.local',
      port: 8080,
      username: 'svc-user',
      password: 'svc-secret-password',
    };
    cfg.profiles = [
      {
        id: 'prof-eu',
        name: 'EU Proxy',
        proxy: {
          mode: 'custom',
          protocol: 'socks5',
          host: 'eu.proxy.local',
          port: 1080,
          username: 'prof-user',
          password: 'prof-secret-password',
        },
      },
    ];
    store.save(cfg);

    const exportedRaw = store.exportBackup();
    expect(exportedRaw).not.toContain('svc-secret-password');
    expect(exportedRaw).not.toContain('prof-secret-password');

    const exportedParsed = JSON.parse(exportedRaw);
    expect(exportedParsed.config.services[0].proxy.password).toBeUndefined();
    expect(exportedParsed.config.profiles[0].proxy.password).toBeUndefined();
    expect(exportedParsed.config.services[0].proxy.username).toBe('svc-user');

    // Re-importing the sanitized backup preserves local passwords for matching service/profile IDs
    const reimported = store.importBackup(exportedRaw);
    expect(reimported.services[0].proxy?.password).toBe('svc-secret-password');
    expect(reimported.profiles?.[0].proxy?.password).toBe('prof-secret-password');
  });
});
