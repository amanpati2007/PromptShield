import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import {
  HEADER_BYTES,
  IV_BYTES,
  PBKDF2_ITERATIONS,
  SALT_BYTES,
  VAULT_MAGIC,
  atomicWriteVaultFile,
  decryptVaultWithKey,
  deriveVaultKey,
  encryptVaultPayload,
  parseVaultHeader,
  type VaultPayload,
} from '../electron/security/vaultCrypto';

const tempDirs: string[] = [];

async function makeTempDir(): Promise<string> {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'promptshield-crypto-'));
  tempDirs.push(dir);
  return dir;
}

afterEach(async () => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop()!;
    await fs.rm(dir, { recursive: true, force: true });
  }
});

describe('vaultCrypto — PSV1 Format, PBKDF2 + AES-256-GCM, and Atomic Writes', () => {
  it('encrypts with PSV1 binary layout, fresh 12-byte IV per save, and decrypts cleanly', async () => {
    const salt = crypto.randomBytes(SALT_BYTES);
    const key = await deriveVaultKey('correct-horse-battery', salt, PBKDF2_ITERATIONS);

    const dynamicKey = `${'sk-'}proj-testVaultKey1234567890abcdef9x2A`;
    const payload: VaultPayload = {
      version: 1,
      totpSecret: 'JBSWY3DPEHPK3PXPJBSWY3DPEHPK3PXP',
      createdAt: 1000,
      updatedAt: 2000,
      categoryCounters: { API_KEY: 1 },
      entries: [
        {
          id: 'entry-1',
          category: 'API_KEY',
          token: '[API_KEY_1]',
          preview: 'sk-proj...9x2A',
          label: 'OpenAI Project Key',
          savedAt: 2000,
          rawValue: dynamicKey,
        },
      ],
    };

    const blob1 = encryptVaultPayload(payload, key, salt);
    const blob2 = encryptVaultPayload(payload, key, salt);

    expect(blob1.subarray(0, 4).equals(VAULT_MAGIC)).toBe(true);
    expect(blob1[4]).toBe(1);

    const h1 = parseVaultHeader(blob1);
    const h2 = parseVaultHeader(blob2);
    expect(h1.salt.equals(salt)).toBe(true);
    expect(h1.iv.byteLength).toBe(IV_BYTES);
    expect(h1.header.byteLength).toBe(HEADER_BYTES);
    expect(h1.iv.equals(h2.iv)).toBe(false);

    const decrypted = decryptVaultWithKey(blob1, key);
    expect(decrypted.totpSecret).toBe(payload.totpSecret);
    expect(decrypted.entries[0].rawValue).toBe(dynamicKey);
    expect(decrypted.categoryCounters.API_KEY).toBe(1);
    key.fill(0);
  });

  it('rejects wrong passcode, tampered ciphertext, tampered authTag, and tampered header', async () => {
    const salt = crypto.randomBytes(SALT_BYTES);
    const rightKey = await deriveVaultKey('right-passcode-123', salt, 10_000);
    const wrongKey = await deriveVaultKey('wrong-passcode-123', salt, 10_000);

    const payload: VaultPayload = {
      version: 1,
      totpSecret: 'JBSWY3DPEHPK3PXPJBSWY3DPEHPK3PXP',
      createdAt: 1000,
      updatedAt: 1000,
      categoryCounters: {},
      entries: [],
    };

    const validBlob = encryptVaultPayload(payload, rightKey, salt);

    expect(() => decryptVaultWithKey(validBlob, wrongKey)).toThrow();

    // Tamper ciphertext byte
    const tamperedCipher = Buffer.from(validBlob);
    tamperedCipher[tamperedCipher.length - 1] ^= 0xff;
    expect(() => decryptVaultWithKey(tamperedCipher, rightKey)).toThrow();

    // Tamper GCM authTag byte
    const tamperedTag = Buffer.from(validBlob);
    tamperedTag[35] ^= 0xff;
    expect(() => decryptVaultWithKey(tamperedTag, rightKey)).toThrow();

    // Tamper AAD header byte (salt)
    const tamperedSalt = Buffer.from(validBlob);
    tamperedSalt[10] ^= 0xff;
    expect(() => decryptVaultWithKey(tamperedSalt, rightKey)).toThrow();

    rightKey.fill(0);
    wrongKey.fill(0);
  });

  it('writes atomically via .tmp without leaving stale temp files', async () => {
    const dir = await makeTempDir();
    const vaultPath = path.join(dir, 'vault.enc');

    const data1 = Buffer.from('PSV1-first-write');
    const data2 = Buffer.from('PSV1-second-write');
    await atomicWriteVaultFile(vaultPath, data1);
    await atomicWriteVaultFile(vaultPath, data2);

    const files = await fs.readdir(dir);
    expect(files).toEqual(['vault.enc']);
    const saved = await fs.readFile(vaultPath);
    expect(saved.equals(data2)).toBe(true);
  });
});
