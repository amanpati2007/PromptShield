import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import type { SecretCategory } from '@shared/types';

export const VAULT_MAGIC = Buffer.from('PSV1', 'ascii');
export const VAULT_FORMAT_VERSION = 1;
export const SALT_BYTES = 16;
export const IV_BYTES = 12;
export const TAG_BYTES = 16;
export const KEY_BYTES = 32;
export const PBKDF2_ITERATIONS = 600_000;
export const HEADER_BYTES = 4 + 1 + SALT_BYTES + IV_BYTES; // 33 bytes
export const MIN_VAULT_FILE_BYTES = HEADER_BYTES + TAG_BYTES; // 49 bytes

export interface VaultEntryRecord {
  id: string;
  category: SecretCategory;
  token: string;
  preview: string;
  label: string;
  sourceFile?: string;
  savedAt: number;
  rawValue: string;
}

export interface VaultPayload {
  version: 1;
  totpSecret: string;
  createdAt: number;
  updatedAt: number;
  categoryCounters: Partial<Record<SecretCategory, number>>;
  entries: VaultEntryRecord[];
}

export interface ParsedVaultHeader {
  version: number;
  header: Buffer;
  salt: Buffer;
  iv: Buffer;
  authTag: Buffer;
  ciphertext: Buffer;
}

export function zeroBuffer(buf: Buffer | null | undefined): void {
  if (buf && buf.byteLength > 0) {
    buf.fill(0);
  }
}

export function deriveVaultKey(
  passcode: string | Buffer,
  salt: Buffer,
  iterations = PBKDF2_ITERATIONS,
): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    crypto.pbkdf2(
      passcode,
      salt,
      iterations,
      KEY_BYTES,
      'sha256',
      (err, derivedKey) => {
        if (err) {
          reject(err);
          return;
        }
        resolve(derivedKey);
      },
    );
  });
}

export function parseVaultHeader(fileBytes: Buffer): ParsedVaultHeader {
  if (fileBytes.byteLength < MIN_VAULT_FILE_BYTES) {
    throw new Error('Corrupted vault file: invalid file length.');
  }
  if (!fileBytes.subarray(0, 4).equals(VAULT_MAGIC)) {
    throw new Error('Invalid vault file header.');
  }
  const version = fileBytes[4];
  if (version !== VAULT_FORMAT_VERSION) {
    throw new Error(`Unsupported vault version: ${version}.`);
  }

  const saltStart = 5;
  const ivStart = saltStart + SALT_BYTES;
  const tagStart = ivStart + IV_BYTES;
  const cipherStart = tagStart + TAG_BYTES;

  return {
    version,
    header: fileBytes.subarray(0, HEADER_BYTES),
    salt: fileBytes.subarray(saltStart, ivStart),
    iv: fileBytes.subarray(ivStart, tagStart),
    authTag: fileBytes.subarray(tagStart, cipherStart),
    ciphertext: fileBytes.subarray(cipherStart),
  };
}

export function encryptVaultPayload(
  payload: VaultPayload,
  key: Buffer,
  salt: Buffer,
): Buffer {
  if (key.byteLength !== KEY_BYTES) {
    throw new Error('Invalid AES-256 key length.');
  }
  if (salt.byteLength !== SALT_BYTES) {
    throw new Error('Invalid salt length.');
  }

  // Fresh random 12-byte IV on every save/re-encrypt
  const iv = crypto.randomBytes(IV_BYTES);
  const header = Buffer.concat([
    VAULT_MAGIC,
    Buffer.from([VAULT_FORMAT_VERSION]),
    salt,
    iv,
  ]);

  const jsonBytes = Buffer.from(JSON.stringify(payload), 'utf8');
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  cipher.setAAD(header);

  try {
    const ciphertext = Buffer.concat([cipher.update(jsonBytes), cipher.final()]);
    const authTag = cipher.getAuthTag();
    return Buffer.concat([header, authTag, ciphertext]);
  } finally {
    zeroBuffer(jsonBytes);
  }
}

export function decryptVaultWithKey(
  fileBytes: Buffer,
  key: Buffer,
): VaultPayload {
  if (key.byteLength !== KEY_BYTES) {
    throw new Error('Invalid AES-256 key length.');
  }

  const { header, iv, authTag, ciphertext } = parseVaultHeader(fileBytes);
  const decipher = crypto.createDecipheriv('aes-256-gcm', key, iv);
  decipher.setAAD(header);
  decipher.setAuthTag(authTag);

  const plaintext = Buffer.concat([
    decipher.update(ciphertext),
    decipher.final(),
  ]);

  try {
    const parsed = JSON.parse(plaintext.toString('utf8')) as Partial<VaultPayload>;
    if (
      !parsed ||
      parsed.version !== 1 ||
      typeof parsed.totpSecret !== 'string' ||
      !Array.isArray(parsed.entries) ||
      !parsed.categoryCounters ||
      typeof parsed.categoryCounters !== 'object'
    ) {
      throw new Error('Corrupted vault payload schema.');
    }

    return {
      version: 1,
      totpSecret: parsed.totpSecret,
      createdAt:
        typeof parsed.createdAt === 'number' ? parsed.createdAt : Date.now(),
      updatedAt:
        typeof parsed.updatedAt === 'number' ? parsed.updatedAt : Date.now(),
      categoryCounters: { ...parsed.categoryCounters },
      entries: parsed.entries.map((e) => ({ ...e })),
    };
  } finally {
    zeroBuffer(plaintext);
  }
}

function sleepMs(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/**
 * Atomically writes `vault.enc` via `vault.enc.tmp` (mode 0o600), fsync,
 * and bounded retry rename on Windows EPERM/EBUSY (e.g. Defender scanning).
 */
export async function atomicWriteVaultFile(
  vaultPath: string,
  encryptedBytes: Buffer,
): Promise<void> {
  await fs.mkdir(path.dirname(vaultPath), { recursive: true });
  const tmpPath = `${vaultPath}.tmp`;

  const handle = await fs.open(tmpPath, 'w', 0o600);
  try {
    await handle.writeFile(encryptedBytes);
    await handle.sync();
  } finally {
    await handle.close();
  }

  const maxAttempts = 4; // 1 initial attempt + 3 retries
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    try {
      await fs.rename(tmpPath, vaultPath);
      return;
    } catch (err) {
      const code = (err as NodeJS.ErrnoException)?.code;
      const isRetryable = code === 'EPERM' || code === 'EBUSY';
      if (isRetryable && attempt < maxAttempts) {
        await sleepMs(30);
        continue;
      }
      await fs.rm(tmpPath, { force: true }).catch(() => {});
      throw err;
    }
  }
}
