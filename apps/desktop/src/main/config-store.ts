import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import {
  AppConfig,
  AppConfigSchema,
  BackupPayloadSchema,
  createDefaultConfig,
  resolveEffectiveRecipe,
} from '@onechat/shared';

/** Number of random bytes generated for each scrypt PIN salt. */
export const PIN_SALT_BYTES = 16;

/** Derived scrypt key length in bytes. */
export const PIN_KEY_LENGTH = 64;

/** Minimum allowed length for an App Lock PIN. */
export const MIN_PIN_LENGTH = 4;

/** Maximum allowed length for an App Lock PIN. */
export const MAX_PIN_LENGTH = 32;

/**
 * Derives a hex-encoded scrypt hash for a PIN using an existing or newly generated random salt.
 *
 * @param pin - Plaintext PIN provided by the user.
 * @param existingSalt - Optional hex salt; if omitted a fresh 16-byte salt is created.
 * @returns The derived hex hash and hex salt.
 */
export function hashPin(pin: string, existingSalt?: string): { hash: string; salt: string } {
  const salt = existingSalt ?? crypto.randomBytes(PIN_SALT_BYTES).toString('hex');
  const derived = crypto.scryptSync(pin, salt, PIN_KEY_LENGTH).toString('hex');
  return { hash: derived, salt };
}

/**
 * Verifies a plaintext PIN against a stored hex scrypt hash using constant-time comparison.
 *
 * @param pin - Plaintext PIN to check.
 * @param expectedHash - Stored hex-encoded scrypt hash.
 * @param salt - Stored hex-encoded salt.
 * @returns True if the PIN matches the expected hash.
 */
export function verifyPinHash(pin: string, expectedHash: string, salt: string): boolean {
  if (!pin || !expectedHash || !salt) {
    return false;
  }

  try {
    const expectedBuf = Buffer.from(expectedHash, 'hex');
    const actualBuf = crypto.scryptSync(pin, salt, PIN_KEY_LENGTH);
    if (expectedBuf.length !== actualBuf.length) {
      return false;
    }
    return crypto.timingSafeEqual(expectedBuf, actualBuf);
  } catch {
    return false;
  }
}

/**
 * Produces a deep clone of an AppConfig object so callers cannot mutate internal state.
 *
 * @param config - Config object to clone.
 * @returns A detached deep copy.
 */
function cloneConfig(config: AppConfig): AppConfig {
  return JSON.parse(JSON.stringify(config)) as AppConfig;
}

function migrateMessengerUrl(
  service: AppConfig['services'][number],
): AppConfig['services'][number] {
  if (
    service.recipeId === 'messenger' &&
    /^https:\/\/(?:www\.)?messenger\.com\/?$/i.test(service.url)
  ) {
    return { ...service, url: resolveEffectiveRecipe(service).defaultUrl };
  }
  return service;
}

/**
 * Strips lock secret fields (`lockHash` and `lockSalt`) from an AppConfig copy.
 *
 * @param config - Source AppConfig.
 * @returns Config without persisted lock hash or salt.
 */
function omitLockSecrets(config: AppConfig): AppConfig {
  const copy = cloneConfig(config);
  delete copy.settings.lockHash;
  delete copy.settings.lockSalt;
  return copy;
}

/**
 * Strips lock secrets (`lockHash`, `lockSalt`) and proxy passwords from a backup export copy.
 *
 * @param config - Source AppConfig.
 * @returns Sanitized AppConfig safe for portable backup export.
 */
function omitBackupSecrets(config: AppConfig): AppConfig {
  const copy = omitLockSecrets(config);
  copy.settings.appLockEnabled = false;
  copy.services = copy.services.map((service) => {
    if (!service.proxy || service.proxy.password === undefined) {
      return service;
    }
    const nextProxy = { ...service.proxy };
    delete nextProxy.password;
    return { ...service, proxy: nextProxy };
  });
  if (copy.profiles) {
    copy.profiles = copy.profiles.map((profile) => {
      if (!profile.proxy || profile.proxy.password === undefined) {
        return profile;
      }
      const nextProxy = { ...profile.proxy };
      delete nextProxy.password;
      return { ...profile, proxy: nextProxy };
    });
  }
  return copy;
}
/**
 * Persistent JSON configuration store with atomic writes, backup export/import,
 * and scrypt-backed App Lock PIN management.
 */
export class ConfigStore {
  private readonly filePath: string;

  private config: AppConfig;

  private readonly defaultLanguage: 'en' | 'vi';

  /**
   * Creates a new ConfigStore rooted inside the Electron userData directory.
   *
   * @param userDataDir - Absolute directory path for persisted app state.
   * @param options - Optional first-run defaults (e.g. UI language detected from the OS locale).
   */
  constructor(userDataDir: string, options: { defaultLanguage?: 'en' | 'vi' } = {}) {
    this.filePath = path.join(userDataDir, 'onechat-config.json');
    this.defaultLanguage = options.defaultLanguage ?? 'en';
    this.config = this.load();
  }

  /**
   * Returns the absolute path to the JSON config file.
   *
   * @returns File path of `onechat-config.json`.
   */
  public getFilePath(): string {
    return this.filePath;
  }

  /**
   * Loads and validates configuration from disk, falling back to `createDefaultConfig()`
   * if the file does not exist or fails schema validation.
   *
   * @returns The loaded or default AppConfig.
   */
  public load(): AppConfig {
    if (!fs.existsSync(this.filePath)) {
      const defaults = createDefaultConfig({ language: this.defaultLanguage, firstRun: true });
      this.config = defaults;
      this.persist(defaults);
      return cloneConfig(defaults);
    }

    try {
      const raw = fs.readFileSync(this.filePath, 'utf8');
      const parsedJson: unknown = JSON.parse(raw);
      const validated = AppConfigSchema.safeParse(parsedJson);
      if (validated.success) {
        let migrated = false;
        const normalizedServices = validated.data.services.map((svc) => {
          if (svc.recipeId === 'custom') {
            const effective = resolveEffectiveRecipe(svc);
            if (effective.id !== 'custom') {
              migrated = true;
              return migrateMessengerUrl({
                ...svc,
                recipeId: effective.id,
                name: svc.name === 'Custom Web App' ? effective.name : svc.name,
              });
            }
          }
          const normalized = migrateMessengerUrl(svc);
          migrated ||= normalized !== svc;
          return normalized;
        });
        this.config = migrated
          ? { ...validated.data, services: normalizedServices }
          : validated.data;
        if (migrated) {
          this.persist(this.config);
        }
        return cloneConfig(this.config);
      }
    } catch {
      // Corrupt or unreadable config falls back safely to defaults below.
    }

    const fallback = createDefaultConfig({ language: this.defaultLanguage });
    this.config = fallback;
    this.persist(fallback);
    return cloneConfig(fallback);
  }

  /**
   * Returns a deep copy of the full in-memory configuration (including lock metadata).
   *
   * @returns Current AppConfig.
   */
  public get(): AppConfig {
    return cloneConfig(this.config);
  }

  /**
   * Returns a sanitized copy of the configuration safe to send to the renderer process
   * (omits `lockHash` and `lockSalt`).
   *
   * @returns Sanitized AppConfig without lock secrets.
   */
  public getSanitized(): AppConfig {
    return omitLockSecrets(this.config);
  }

  /**
   * Validates and atomically saves an updated configuration while preserving local
   * PIN lock credentials so renderer updates cannot overwrite or clear lock secrets.
   *
   * @param nextConfig - Candidate AppConfig to persist.
   * @returns Sanitized copy of the persisted configuration.
   */
  public save(nextConfig: AppConfig): AppConfig {
    const validated = AppConfigSchema.parse(nextConfig);
    const localSettings = this.config.settings;
    const hasLocalPin = Boolean(
      localSettings.appLockEnabled && localSettings.lockHash && localSettings.lockSalt,
    );

    const merged: AppConfig = {
      ...validated,
      services: validated.services.map(migrateMessengerUrl),
      settings: {
        ...validated.settings,
        appLockEnabled: hasLocalPin,
        lockHash: localSettings.lockHash,
        lockSalt: localSettings.lockSalt,
      },
    };

    if (!merged.settings.lockHash) {
      delete merged.settings.lockHash;
    }
    if (!merged.settings.lockSalt) {
      delete merged.settings.lockSalt;
    }

    this.config = merged;
    this.persist(merged);
    return omitLockSecrets(merged);
  }

  /**
   * Exports the current configuration wrapped in a schema-valid `BackupPayload` JSON string
   * with `lockHash`, `lockSalt`, and proxy passwords omitted.
   *
   * @returns Serialized JSON backup payload.
   */
  public exportBackup(): string {
    const sanitized = omitBackupSecrets(this.config);
    const envelope = BackupPayloadSchema.parse({
      format: 'onechat-backup',
      version: 1,
      exportedAt: new Date().toISOString(),
      config: sanitized,
    });
    return JSON.stringify(envelope, null, 2);
  }

  /**
   * Imports a JSON backup after validating it with `BackupPayloadSchema`, preserving
   * the local device's existing App Lock hash, salt, enabled state, and local proxy
   * passwords whenever matching service/profile IDs omit `proxy.password`.
   *
   * @param rawJson - Raw JSON string from a backup file.
   * @returns Sanitized copy of the newly active configuration.
   */
  public importBackup(rawJson: string): AppConfig {
    let parsedJson: unknown;
    try {
      parsedJson = JSON.parse(rawJson);
    } catch {
      throw new Error('Backup payload is not valid JSON.');
    }

    const validated = BackupPayloadSchema.parse(parsedJson);
    const localSettings = this.config.settings;
    const hasLocalPin = Boolean(
      localSettings.appLockEnabled && localSettings.lockHash && localSettings.lockSalt,
    );

    const importedSettings = {
      ...validated.config.settings,
      appLockEnabled: hasLocalPin,
    };

    if (localSettings.lockHash && localSettings.lockSalt) {
      importedSettings.lockHash = localSettings.lockHash;
      importedSettings.lockSalt = localSettings.lockSalt;
    } else {
      delete importedSettings.lockHash;
      delete importedSettings.lockSalt;
    }

    const localServicePasswords = new Map<string, string>();
    this.config.services.forEach((svc) => {
      if (svc.proxy?.password) {
        localServicePasswords.set(svc.id, svc.proxy.password);
      }
    });

    const mergedServices = validated.config.services.map((svc) => {
      if (!svc.proxy || svc.proxy.password) {
        return svc;
      }
      const localPassword = localServicePasswords.get(svc.id);
      if (!localPassword) {
        return svc;
      }
      return {
        ...svc,
        proxy: {
          ...svc.proxy,
          password: localPassword,
        },
      };
    });

    const localProfilePasswords = new Map<string, string>();
    (this.config.profiles ?? []).forEach((prof) => {
      if (prof.proxy?.password) {
        localProfilePasswords.set(prof.id, prof.proxy.password);
      }
    });

    const mergedProfiles = validated.config.profiles?.map((prof) => {
      if (!prof.proxy || prof.proxy.password) {
        return prof;
      }
      const localPassword = localProfilePasswords.get(prof.id);
      if (!localPassword) {
        return prof;
      }
      return {
        ...prof,
        proxy: {
          ...prof.proxy,
          password: localPassword,
        },
      };
    });

    const merged: AppConfig = AppConfigSchema.parse({
      ...validated.config,
      services: mergedServices.map(migrateMessengerUrl),
      ...(mergedProfiles ? { profiles: mergedProfiles } : {}),
      settings: importedSettings,
    });

    this.config = merged;
    this.persist(merged);
    return omitLockSecrets(merged);
  }

  /**
   * Returns whether App Lock is currently configured and enabled.
   *
   * @returns True if a PIN hash and salt are stored and lock is enabled.
   */
  public isLockEnabled(): boolean {
    const { appLockEnabled, lockHash, lockSalt } = this.config.settings;
    return Boolean(appLockEnabled && lockHash && lockSalt);
  }

  /**
   * Configures or rotates the App Lock PIN using scrypt with a fresh 16-byte random salt.
   *
   * @param pin - New plaintext PIN (4 to 32 characters).
   * @returns Sanitized copy of the updated configuration.
   */
  public setPin(pin: string): AppConfig {
    const trimmed = pin.trim();
    if (trimmed.length < MIN_PIN_LENGTH || trimmed.length > MAX_PIN_LENGTH) {
      throw new Error(`PIN must be between ${MIN_PIN_LENGTH} and ${MAX_PIN_LENGTH} characters.`);
    }

    const { hash, salt } = hashPin(trimmed);
    const next: AppConfig = cloneConfig(this.config);
    next.settings.appLockEnabled = true;
    next.settings.lockHash = hash;
    next.settings.lockSalt = salt;

    this.config = next;
    this.persist(next);
    return omitLockSecrets(next);
  }

  /**
   * Verifies a candidate PIN against the stored scrypt hash using `crypto.timingSafeEqual`.
   *
   * @param pin - Plaintext PIN to verify.
   * @returns True if App Lock is enabled and the PIN matches.
   */
  public verifyPin(pin: string): boolean {
    const { appLockEnabled, lockHash, lockSalt } = this.config.settings;
    if (!appLockEnabled || !lockHash || !lockSalt) {
      return false;
    }
    return verifyPinHash(pin.trim(), lockHash, lockSalt);
  }

  /**
   * Disables App Lock after verifying the current PIN first.
   *
   * @param currentPin - Current plaintext PIN required to authorize disabling lock.
   * @returns True if the PIN was valid and App Lock was disabled; false otherwise.
   */
  public disablePin(currentPin: string): boolean {
    if (!this.verifyPin(currentPin)) {
      return false;
    }

    const next: AppConfig = cloneConfig(this.config);
    next.settings.appLockEnabled = false;
    delete next.settings.lockHash;
    delete next.settings.lockSalt;

    this.config = next;
    this.persist(next);
    return true;
  }

  /**
   * Atomically writes the configuration file via a `.tmp` sibling file followed by rename.
   *
   * @param config - Validated AppConfig to persist.
   */
  private persist(config: AppConfig): void {
    const dir = path.dirname(this.filePath);
    fs.mkdirSync(dir, { recursive: true });
    const tmpPath = `${this.filePath}.tmp`;
    const serialized = JSON.stringify(config, null, 2);
    fs.writeFileSync(tmpPath, serialized, 'utf8');
    fs.renameSync(tmpPath, this.filePath);
  }
}
