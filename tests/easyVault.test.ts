import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { EasyVaultStore } from '../electron/security/easyVault';
import { HardModeRamStore } from '../electron/security/ramStore';
import { SessionController } from '../electron/security/sessionController';
import { generateTotpCode } from '../electron/security/totp';

const tempDirs: string[] = [];

async function makeTempUserData(): Promise<string> {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'promptshield-easy-'));
  tempDirs.push(dir);
  return dir;
}

afterEach(async () => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop()!;
    await fs.rm(dir, { recursive: true, force: true });
  }
});

describe('EasyVaultStore — 2FA Setup, Unlock Throttle, Persistence & Isolation', () => {
  it('completes setup only after valid TOTP verification, persists reversible scans across lock/unlock, and ignores [REDACTED] writes', async () => {
    const dir = await makeTempUserData();
    const vaultPath = path.join(dir, 'vault.enc');
    const easy = new EasyVaultStore({ vaultPath, iterations: 10_000 });

    const initialStatus = await easy.getStatus();
    expect(initialStatus.exists).toBe(false);

    // Begin + cancel cleans pending state
    await easy.beginSetup('my-passphrase-1', 'my-passphrase-1');
    expect((await easy.getStatus()).hasPendingSetup).toBe(true);
    await easy.cancelSetup();
    expect((await easy.getStatus()).hasPendingSetup).toBe(false);

    // Begin real setup
    const challenge = await easy.beginSetup('my-passphrase-1', 'my-passphrase-1');
    expect(challenge.qrDataUrl.startsWith('data:image/png;base64,')).toBe(true);

    // Wrong TOTP fails without creating vault.enc
    const badVerify = await easy.completeSetup('000000');
    expect(badVerify.ok).toBe(false);
    expect((await easy.getStatus()).exists).toBe(false);

    // Valid TOTP creates vault.enc and activates Easy Mode
    const now = Date.now();
    const validCode = generateTotpCode(challenge.manualSecret, now);
    const created = await easy.completeSetup(validCode, now);
    expect(created.ok).toBe(true);
    expect(created.stats?.mode).toBe('easy');
    expect((await easy.getStatus()).exists).toBe(true);

    // Reversible scan persists to vault.enc
    const fakeOpenAi = `${'sk-'}proj-alphaTestKey9988776655443322`;
    const fakeGithub = `${'ghp_'}alphaGitHubToken1234567890abcdef123456`;
    const scan1 = await easy.scanAndCommit({
      text: `OPENAI=${fakeOpenAi}\nGH=${fakeGithub}`,
      maskingMode: 'reversible',
      sourceKind: 'prompt',
    });
    expect(scan1.result.maskedText).toBe('OPENAI=[API_KEY_1]\nGH=[GITHUB_TOKEN_1]');
    expect(scan1.stats.vaultEntryCount).toBe(2);

    // One-Way [REDACTED] scan must NOT write to vault.enc
    const fakeStripe = `${'sk_'}live_redactedOnlyStripe1234567890abcd`;
    const diskBeforeRedact = await fs.readFile(vaultPath);
    const scan2 = await easy.scanAndCommit({
      text: `STRIPE=${fakeStripe}`,
      maskingMode: 'redact',
      sourceKind: 'prompt',
    });
    const diskAfterRedact = await fs.readFile(vaultPath);
    expect(scan2.result.maskedText).toBe('STRIPE=[REDACTED]');
    expect(scan2.stats.vaultEntryCount).toBe(2);
    expect(diskAfterRedact.equals(diskBeforeRedact)).toBe(true);

    // Lock wipes RAM, then unlock restores persisted entries & supports Local Unmask
    const lockedStats = easy.lock();
    expect(lockedStats.active).toBe(false);
    expect(lockedStats.vaultEntryCount).toBe(0);
    expect(() => easy.listEntries()).toThrow();

    const unlockTime = now + 30_000;
    const nextCode = generateTotpCode(challenge.manualSecret, unlockTime);
    const unlocked = await easy.unlock('my-passphrase-1', nextCode, unlockTime);
    expect(unlocked.ok).toBe(true);
    expect(unlocked.stats?.vaultEntryCount).toBe(2);

    const unmasked = easy.unmask('Restore [API_KEY_1] and [GITHUB_TOKEN_1]');
    expect(unmasked.result.restoredCount).toBe(2);
    expect(unmasked.result.unmaskedText).toBe(`Restore ${fakeOpenAi} and ${fakeGithub}`);

    // listEntries never contains rawValue; revealVaultEntry fetches single rawValue
    const entries = easy.listEntries();
    expect(JSON.stringify(entries)).not.toContain(fakeOpenAi);
    const apiEntry = entries.find((e) => e.token === '[API_KEY_1]')!;
    expect(easy.revealEntry(apiEntry.id).rawValue).toBe(fakeOpenAi);

    // Delete highest API_KEY_1 and scan a new key -> monotonic counter allocates [API_KEY_2], never [API_KEY_1]
    const afterDelete = await easy.deleteEntry(apiEntry.id);
    expect(afterDelete.entries).toHaveLength(1);
    expect(afterDelete.stats.vaultEntryCount).toBe(1);

    const secondOpenAi = `${'sk-'}proj-secondKey112233445566778899`;
    const scan3 = await easy.scanAndCommit({
      text: `NEW=${secondOpenAi}`,
      maskingMode: 'reversible',
      sourceKind: 'prompt',
    });
    expect(scan3.result.maskedText).toBe('NEW=[API_KEY_2]');

    // Reset requires exact "DELETE"
    await expect(easy.resetVault('delete')).rejects.toThrow(/DELETE/);
    const resetStatus = await easy.resetVault('DELETE');
    expect(resetStatus.exists).toBe(false);
  });

  it('enforces 5-attempt failed unlock throttle with 30-second cooldown', async () => {
    const dir = await makeTempUserData();
    const vaultPath = path.join(dir, 'vault.enc');
    const easy = new EasyVaultStore({
      vaultPath,
      iterations: 5_000,
      maxFailedAttempts: 5,
      lockoutMs: 30_000,
    });

    const challenge = await easy.beginSetup('strong-pass-99', 'strong-pass-99');
    const t0 = 1_700_000_000_000;
    await easy.completeSetup(generateTotpCode(challenge.manualSecret, t0), t0);
    easy.lock();

    for (let i = 1; i <= 4; i++) {
      const attempt = await easy.unlock('wrong-pass', '000000', t0 + i * 100);
      expect(attempt.ok).toBe(false);
      expect(attempt.status.failedAttempts).toBe(i);
      expect(attempt.retryAfterSeconds).toBeUndefined();
    }

    // 5th failed attempt triggers 30s cooldown
    const fifth = await easy.unlock('wrong-pass', '000000', t0 + 500);
    expect(fifth.ok).toBe(false);
    expect(fifth.retryAfterSeconds).toBe(30);
    expect(fifth.status.lockedOutUntil).toBe(t0 + 500 + 30_000);

    // Even valid credentials are rejected while inside cooldown window
    const validMidCooldown = await easy.unlock(
      'strong-pass-99',
      generateTotpCode(challenge.manualSecret, t0 + 10_000),
      t0 + 10_000,
    );
    expect(validMidCooldown.ok).toBe(false);
    expect(validMidCooldown.retryAfterSeconds).toBeGreaterThan(0);

    // After 30s cooldown expires, valid unlock succeeds
    const afterCooldown = t0 + 31_000;
    const recovered = await easy.unlock(
      'strong-pass-99',
      generateTotpCode(challenge.manualSecret, afterCooldown),
      afterCooldown,
    );
    expect(recovered.ok).toBe(true);
    expect(recovered.status.failedAttempts).toBe(0);
  });

  it('guarantees Hard Mode leaves zero files in userData directory', async () => {
    const dir = await makeTempUserData();
    const vaultPath = path.join(dir, 'vault.enc');
    const controller = new SessionController(
      new HardModeRamStore(),
      new EasyVaultStore({ vaultPath, iterations: 5_000 }),
    );

    controller.startHardSession();
    const fakeKey = `${'sk-'}proj-hardModeRamOnly1234567890abcd`;
    const scanOut = await controller.scanAndCommit({
      text: `KEY=${fakeKey}`,
      maskingMode: 'reversible',
      sourceKind: 'prompt',
    });
    expect(scanOut.result.maskedText).toBe('KEY=[API_KEY_1]');
    expect(scanOut.stats.mode).toBe('hard');

    controller.nukeHardOrReset();
    const files = await fs.readdir(dir);
    expect(files).toEqual([]);
  });
});
