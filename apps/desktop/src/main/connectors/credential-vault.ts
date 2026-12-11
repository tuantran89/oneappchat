import fs from 'fs';
import path from 'path';
import { safeStorage } from 'electron';

const VAULT_FILENAME = 'connector-secrets.enc.json';

/** Minimal OS secret-encryption interface matching Electron `safeStorage`. */
export interface SecretProtector {
  isEncryptionAvailable(): boolean;
  encryptString(plainText: string): Buffer;
  decryptString(encrypted: Buffer): string;
}

const defaultSecretProtector: SecretProtector = {
  isEncryptionAvailable: () =>
    Boolean(safeStorage) &&
    typeof safeStorage.isEncryptionAvailable === 'function' &&
    safeStorage.isEncryptionAvailable(),
  encryptString: (plainText: string) => safeStorage.encryptString(plainText),
  decryptString: (encrypted: Buffer) => safeStorage.decryptString(encrypted),
};

/**
 * OS-encrypted credential vault persisting native connector secrets via Electron `safeStorage`
 * (Windows DPAPI / macOS Keychain / Linux libsecret). Fails closed if OS encryption is unavailable.
 */
export class CredentialVault {
  private readonly vaultPath: string;

  private readonly protector: SecretProtector;

  /**
   * Creates a new CredentialVault rooted in `userDataDir`.
   *
   * @param userDataDir - Electron userData directory.
   * @param protector - Optional injectable SecretProtector for unit testing.
   */
  constructor(userDataDir: string, protector: SecretProtector = defaultSecretProtector) {
    this.vaultPath = path.join(userDataDir, VAULT_FILENAME);
    this.protector = protector;
  }

  /**
   * Returns whether OS-level secret encryption is currently available.
   *
   * @returns `true` if secrets can be safely encrypted and decrypted.
   */
  public isAvailable(): boolean {
    try {
      return this.protector.isEncryptionAvailable();
    } catch {
      return false;
    }
  }

  /**
   * Encrypts and atomically stores a JSON-serializable credential payload under `key`.
   * Throws when OS encryption is unavailable so plaintext secrets are never written to disk.
   *
   * @param key - Logical connector key (e.g., `'telegram'`).
   * @param payload - Secret object to encrypt and persist.
   */
  public saveSecret<T>(key: string, payload: T): void {
    if (!this.isAvailable()) {
      throw new Error(
        'OS credential encryption is unavailable; refusing to store connector secrets in plaintext.',
      );
    }

    const encrypted = this.protector.encryptString(JSON.stringify(payload));
    const store = this.readVaultFile();
    store[key] = encrypted.toString('base64');
    this.writeVaultFile(store);
  }

  /**
   * Decrypts and parses a previously stored credential payload.
   *
   * @param key - Logical connector key.
   * @returns Parsed secret payload, or `null` if absent, corrupt, or OS encryption unavailable.
   */
  public readSecret<T>(key: string): T | null {
    if (!this.isAvailable()) {
      return null;
    }

    const store = this.readVaultFile();
    const encoded = store[key];
    if (typeof encoded !== 'string' || encoded.length === 0) {
      return null;
    }

    try {
      const decrypted = this.protector.decryptString(Buffer.from(encoded, 'base64'));
      return JSON.parse(decrypted) as T;
    } catch {
      return null;
    }
  }

  /**
   * Deletes an encrypted credential entry from disk.
   *
   * @param key - Logical connector key to remove.
   */
  public deleteSecret(key: string): void {
    const store = this.readVaultFile();
    if (!(key in store)) {
      return;
    }
    delete store[key];
    this.writeVaultFile(store);
  }

  /**
   * Checks whether an encrypted blob is currently stored for `key`.
   *
   * @param key - Logical connector key.
   * @returns `true` if an entry exists on disk.
   */
  public hasSecret(key: string): boolean {
    const store = this.readVaultFile();
    return typeof store[key] === 'string' && store[key].length > 0;
  }

  /** Reads the encrypted base64 map from disk, returning an empty object if absent or malformed. */
  private readVaultFile(): Record<string, string> {
    if (!fs.existsSync(this.vaultPath)) {
      return {};
    }
    try {
      const raw = fs.readFileSync(this.vaultPath, 'utf8');
      const parsed: unknown = JSON.parse(raw);
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        const result: Record<string, string> = {};
        Object.entries(parsed as Record<string, unknown>).forEach(([k, v]) => {
          if (typeof v === 'string') {
            result[k] = v;
          }
        });
        return result;
      }
      return {};
    } catch {
      return {};
    }
  }

  /** Atomically writes the encrypted vault map to disk with owner-only file permissions. */
  private writeVaultFile(store: Record<string, string>): void {
    fs.mkdirSync(path.dirname(this.vaultPath), { recursive: true });
    const tmpPath = `${this.vaultPath}.tmp`;
    fs.writeFileSync(tmpPath, JSON.stringify(store, null, 2), { encoding: 'utf8', mode: 0o600 });
    fs.renameSync(tmpPath, this.vaultPath);
  }
}
