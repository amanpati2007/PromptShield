import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import {
  runScannerEngine,
  unmaskWithLookup,
  type TokenAllocator,
} from '@shared/scanner/engine';
import type {
  AuditEvent,
  EasySetupChallenge,
  EasyUnlockResult,
  EasyVaultStatus,
  ScanResult,
  SecretCategory,
  SessionStats,
  UnmaskResult,
  VaultEntryMetadata,
  RevealVaultEntryResponse,
} from '@shared/types';
import type { CommitScanInput } from './ramStore';
import {
  buildOtpAuthUri,
  generateTotpQrDataUrl,
  generateTotpSecret,
  verifyTotpCode,
} from './totp';
import {
  PBKDF2_ITERATIONS,
  SALT_BYTES,
  atomicWriteVaultFile,
  decryptVaultWithKey,
  deriveVaultKey,
  encryptVaultPayload,
  parseVaultHeader,
  zeroBuffer,
  type VaultEntryRecord,
  type VaultPayload,
} from './vaultCrypto';

const MAX_RECENT_EVENTS = 50;
const DEFAULT_MAX_FAILED_ATTEMPTS = 5;
const DEFAULT_LOCKOUT_MS = 30_000;

export interface EasyVaultOptions {
  vaultPath: string;
  iterations?: number;
  maxFailedAttempts?: number;
  lockoutMs?: number;
}

export function inferSecretLabel(
  rawValue: string,
  category: SecretCategory,
  fallbackLabel: string,
): string {
  if (category === 'API_KEY') {
    if (rawValue.startsWith('sk-proj-')) return 'OpenAI Project Key';
    if (rawValue.startsWith('sk-svcacct-')) return 'OpenAI Service Account Key';
    if (rawValue.startsWith('sk-admin-')) return 'OpenAI Admin Key';
    if (rawValue.startsWith('sk_live_')) return 'Stripe Live Secret Key';
    if (rawValue.startsWith('sk_test_')) return 'Stripe Test Secret Key';
    if (rawValue.startsWith('rk_live_')) return 'Stripe Live Restricted Key';
    if (rawValue.startsWith('rk_test_')) return 'Stripe Test Restricted Key';
    if (rawValue.startsWith('sk-')) return 'OpenAI / Secret API Key';
  }
  if (category === 'GITHUB_TOKEN') {
    if (rawValue.startsWith('github_pat_')) return 'GitHub Fine-Grained PAT';
    if (rawValue.startsWith('ghp_')) return 'GitHub Personal Access Token';
    if (rawValue.startsWith('gho_')) return 'GitHub OAuth Token';
    if (rawValue.startsWith('ghs_')) return 'GitHub App Installation Token';
  }
  if (category === 'AWS_KEY') {
    if (rawValue.startsWith('ASIA')) return 'AWS Temporary Session Key';
    return 'AWS IAM Access Key';
  }
  return fallbackLabel;
}

async function fileExists(targetPath: string): Promise<boolean> {
  try {
    await fs.access(targetPath);
    return true;
  } catch {
    return false;
  }
}

export class EasyVaultStore {
  private readonly vaultPath: string;
  private readonly iterations: number;
  private readonly maxFailedAttempts: number;
  private readonly lockoutMs: number;

  private active = false;
  private derivedKey: Buffer | null = null;
  private salt: Buffer | null = null;
  private totpSecret: string | null = null;
  private createdAt = 0;
  private updatedAt = 0;

  private readonly entriesById = new Map<string, VaultEntryRecord>();
  private readonly rawToEntryId = new Map<string, string>();
  private readonly tokenToRaw = new Map<string, string>();
  private categoryCounters: Partial<Record<SecretCategory, number>> = {};

  // Pending first-time setup state (main-process RAM only)
  private pendingPasscodeBuf: Buffer | null = null;
  private pendingTotpSecret: string | null = null;

  // Failed unlock throttle state
  private failedAttempts = 0;
  private lockedOutUntil: number | null = null;

  // Metadata-only session counters
  private totalScans = 0;
  private totalFindingsCaught = 0;
  private filesScrubbed = 0;
  private unmasksPerformed = 0;
  private categoryTotals: Partial<Record<SecretCategory, number>> = {};
  private recentEvents: AuditEvent[] = [];
  private eventSeq = 0;

  constructor(options: EasyVaultOptions) {
    this.vaultPath = options.vaultPath;
    this.iterations = options.iterations ?? PBKDF2_ITERATIONS;
    this.maxFailedAttempts =
      options.maxFailedAttempts ?? DEFAULT_MAX_FAILED_ATTEMPTS;
    this.lockoutMs = options.lockoutMs ?? DEFAULT_LOCKOUT_MS;
  }

  isActive(): boolean {
    return this.active;
  }

  async getStatus(now = Date.now()): Promise<EasyVaultStatus> {
    if (this.lockedOutUntil !== null && now >= this.lockedOutUntil) {
      this.lockedOutUntil = null;
      this.failedAttempts = 0;
    }

    return {
      exists: await fileExists(this.vaultPath),
      lockedOutUntil: this.lockedOutUntil,
      failedAttempts: this.failedAttempts,
      maxAttempts: this.maxFailedAttempts,
      hasPendingSetup:
        this.pendingPasscodeBuf !== null && this.pendingTotpSecret !== null,
    };
  }

  async beginSetup(
    passcode: string,
    confirmPasscode: string,
  ): Promise<EasySetupChallenge> {
    if (this.active) {
      throw new Error('Cannot set up vault while a session is active.');
    }
    if (await fileExists(this.vaultPath)) {
      throw new Error(
        'Encrypted vault already exists. Unlock or reset it before creating a new one.',
      );
    }
    if (typeof passcode !== 'string' || passcode.length < 8) {
      throw new Error('Master Passcode must be at least 8 characters long.');
    }
    if (passcode !== confirmPasscode) {
      throw new Error('Master Passcode and confirmation do not match.');
    }

    this.clearPendingSetup();

    const secret = generateTotpSecret();
    this.pendingPasscodeBuf = Buffer.from(passcode, 'utf8');
    this.pendingTotpSecret = secret;

    const otpauthUri = buildOtpAuthUri(secret);
    const qrDataUrl = await generateTotpQrDataUrl(otpauthUri);

    return {
      qrDataUrl,
      manualSecret: secret,
      otpauthUri,
    };
  }

  async cancelSetup(): Promise<EasyVaultStatus> {
    this.clearPendingSetup();
    return this.getStatus();
  }

  async completeSetup(
    totpCode: string,
    now = Date.now(),
  ): Promise<EasyUnlockResult> {
    if (this.active) {
      throw new Error('A session is already active.');
    }
    if (!this.pendingPasscodeBuf || !this.pendingTotpSecret) {
      return {
        ok: false,
        error: 'Setup session has expired. Please enter a Master Passcode again.',
        status: await this.getStatus(now),
      };
    }

    const validTotp = verifyTotpCode(this.pendingTotpSecret, totpCode, now);
    if (!validTotp) {
      return {
        ok: false,
        error:
          'Invalid 6-digit authenticator code. Verify your device clock and try again.',
        status: await this.getStatus(now),
      };
    }

    let salt: Buffer | null = crypto.randomBytes(SALT_BYTES);
    let derivedKey: Buffer | null = null;
    try {
      derivedKey = await deriveVaultKey(
        this.pendingPasscodeBuf,
        salt,
        this.iterations,
      );

      const initialPayload: VaultPayload = {
        version: 1,
        totpSecret: this.pendingTotpSecret,
        createdAt: now,
        updatedAt: now,
        categoryCounters: {},
        entries: [],
      };

      const encrypted = encryptVaultPayload(initialPayload, derivedKey, salt);
      await atomicWriteVaultFile(this.vaultPath, encrypted);

      this.hydrateUnlockedVault(initialPayload, derivedKey, salt);
      // Ownership transferred to EasyVaultStore; clear temporary refs
      derivedKey = null;
      salt = null;

      this.failedAttempts = 0;
      this.lockedOutUntil = null;
      this.pushEvent({
        action: 'SESSION_START',
        sourceLabel: 'Easy Mode Vault Created & Unlocked',
        findingCount: 0,
        riskScore: 0,
      });

      this.clearPendingSetup();

      return {
        ok: true,
        status: await this.getStatus(now),
        stats: this.getStats(),
      };
    } catch (err) {
      zeroBuffer(derivedKey);
      zeroBuffer(salt);
      this.clearPendingSetup();
      throw err;
    }
  }

  async unlock(
    passcode: string,
    totpCode: string,
    now = Date.now(),
  ): Promise<EasyUnlockResult> {
    if (this.active) {
      throw new Error('A session is already active.');
    }

    if (!(await fileExists(this.vaultPath))) {
      return {
        ok: false,
        error: 'No encrypted vault found. Complete first-time setup first.',
        status: await this.getStatus(now),
      };
    }

    if (this.lockedOutUntil !== null && now < this.lockedOutUntil) {
      const retryAfterSeconds = Math.max(
        1,
        Math.ceil((this.lockedOutUntil - now) / 1000),
      );
      return {
        ok: false,
        error: `Too many failed unlock attempts. Try again in ${retryAfterSeconds}s.`,
        retryAfterSeconds,
        status: await this.getStatus(now),
      };
    }

    if (this.lockedOutUntil !== null && now >= this.lockedOutUntil) {
      this.lockedOutUntil = null;
      this.failedAttempts = 0;
    }

    let candidateKey: Buffer | null = null;
    let saltCopy: Buffer | null = null;

    try {
      const fileBytes = await fs.readFile(this.vaultPath);
      const { salt } = parseVaultHeader(fileBytes);
      saltCopy = Buffer.from(salt);

      candidateKey = await deriveVaultKey(passcode, saltCopy, this.iterations);
      const payload = decryptVaultWithKey(fileBytes, candidateKey);

      const totpValid = verifyTotpCode(payload.totpSecret, totpCode, now);
      if (!totpValid) {
        throw new Error('Invalid TOTP code.');
      }

      this.hydrateUnlockedVault(payload, candidateKey, saltCopy);
      candidateKey = null;
      saltCopy = null;

      this.failedAttempts = 0;
      this.lockedOutUntil = null;
      this.pushEvent({
        action: 'SESSION_START',
        sourceLabel: `Easy Mode Unlocked (${this.entriesById.size} saved)`,
        findingCount: this.entriesById.size,
        riskScore: 0,
      });

      return {
        ok: true,
        status: await this.getStatus(now),
        stats: this.getStats(),
      };
    } catch {
      zeroBuffer(candidateKey);
      zeroBuffer(saltCopy);

      this.failedAttempts += 1;
      let retryAfterSeconds: number | undefined;
      if (this.failedAttempts >= this.maxFailedAttempts) {
        this.lockedOutUntil = now + this.lockoutMs;
        retryAfterSeconds = Math.ceil(this.lockoutMs / 1000);
      }

      const status = await this.getStatus(now);
      return {
        ok: false,
        error: retryAfterSeconds
          ? `Too many failed unlock attempts. Cooldown active for ${retryAfterSeconds}s.`
          : 'Invalid Master Passcode or 6-digit authenticator code.',
        retryAfterSeconds,
        status,
      };
    }
  }

  async scanAndCommit(input: CommitScanInput): Promise<{
    result: ScanResult;
    stats: SessionStats;
  }> {
    if (!this.active || !this.derivedKey || !this.salt) {
      throw new Error('Easy Mode vault is locked.');
    }

    const pendingNewEntries: VaultEntryRecord[] = [];
    const nextCounters: Partial<Record<SecretCategory, number>> = {
      ...this.categoryCounters,
    };

    const allocator: TokenAllocator = {
      assignToken: (rawValue: string, category: SecretCategory): string => {
        const existingId = this.rawToEntryId.get(rawValue);
        if (existingId) {
          const existing = this.entriesById.get(existingId);
          if (existing) {
            return existing.token;
          }
        }

        const alreadyQueued = pendingNewEntries.find(
          (entry) => entry.rawValue === rawValue,
        );
        if (alreadyQueued) {
          return alreadyQueued.token;
        }

        let nextNum = (nextCounters[category] ?? 0) + 1;
        while (this.tokenToRaw.has(`[${category}_${nextNum}]`)) {
          nextNum += 1;
        }
        nextCounters[category] = nextNum;
        const token = `[${category}_${nextNum}]`;

        const record: VaultEntryRecord = {
          id: crypto.randomUUID(),
          category,
          token,
          preview: '',
          label: '',
          sourceFile: input.fileName,
          savedAt: Date.now(),
          rawValue,
        };
        pendingNewEntries.push(record);
        return token;
      },
    };

    const engineOut = runScannerEngine({
      text: input.text,
      maskingMode: input.maskingMode,
      allocator,
      sourceKind: input.sourceKind,
      fileName: input.fileName,
      fileFormat: input.fileFormat,
    });

    // Only persist new entries when maskingMode === 'reversible'
    if (input.maskingMode === 'reversible' && pendingNewEntries.length > 0) {
      // Enrich queued entries with finding metadata (label, safe truncated preview)
      for (const record of pendingNewEntries) {
        const matchedFinding = engineOut.findings.find(
          (f) => f.token === record.token,
        );
        record.preview = matchedFinding?.preview ?? '••••';
        record.label = inferSecretLabel(
          record.rawValue,
          record.category,
          matchedFinding?.label ?? record.category,
        );
      }

      // Commit to in-memory vault and persist atomically to vault.enc
      const prevCounters = this.categoryCounters;
      this.categoryCounters = nextCounters;
      for (const record of pendingNewEntries) {
        this.entriesById.set(record.id, record);
        this.rawToEntryId.set(record.rawValue, record.id);
        this.tokenToRaw.set(record.token, record.rawValue);
      }

      try {
        await this.persistVault();
      } catch (err) {
        // Roll back uncommitted in-memory records if atomic write fails
        this.categoryCounters = prevCounters;
        for (const record of pendingNewEntries) {
          this.entriesById.delete(record.id);
          this.rawToEntryId.delete(record.rawValue);
          this.tokenToRaw.delete(record.token);
        }
        throw err;
      }
    }

    this.totalScans += 1;
    this.totalFindingsCaught += engineOut.findings.length;
    if (input.sourceKind === 'file') {
      this.filesScrubbed += 1;
    }

    for (const [category, count] of Object.entries(engineOut.categoryCounts) as [
      SecretCategory,
      number,
    ][]) {
      this.categoryTotals[category] = (this.categoryTotals[category] ?? 0) + count;
    }

    this.pushEvent({
      action: input.sourceKind === 'file' ? 'SCRUB_FILE' : 'SCAN_PROMPT',
      sourceLabel:
        input.sourceKind === 'file' && input.fileName
          ? input.fileName
          : 'Prompt Workbench',
      findingCount: engineOut.findings.length,
      riskScore: engineOut.riskScore,
      maskingMode: input.maskingMode,
    });

    const result: ScanResult = {
      rawText: input.text,
      maskedText: engineOut.maskedText,
      findings: engineOut.findings,
      riskScore: engineOut.riskScore,
      riskBand: engineOut.riskBand,
      categoryCounts: engineOut.categoryCounts,
      maskingMode: input.maskingMode,
      secretsInRam: this.entriesById.size,
      sourceKind: input.sourceKind,
      fileName: input.fileName,
      fileFormat: input.fileFormat,
      scannedAt: Date.now(),
    };

    return {
      result,
      stats: this.getStats(),
    };
  }

  unmask(text: string): { result: UnmaskResult; stats: SessionStats } {
    if (!this.active) {
      throw new Error('Easy Mode vault is locked.');
    }

    const result = unmaskWithLookup(text, this.tokenToRaw);
    this.unmasksPerformed += 1;
    this.pushEvent({
      action: 'UNMASK',
      sourceLabel: `Restored ${result.restoredCount} token(s)`,
      findingCount: result.restoredCount,
      riskScore: 0,
    });

    return {
      result,
      stats: this.getStats(),
    };
  }

  listEntries(): VaultEntryMetadata[] {
    if (!this.active) {
      throw new Error('Easy Mode vault is locked.');
    }

    return Array.from(this.entriesById.values())
      .sort((a, b) => b.savedAt - a.savedAt)
      .map((entry) => ({
        id: entry.id,
        category: entry.category,
        token: entry.token,
        preview: entry.preview,
        label: entry.label,
        sourceFile: entry.sourceFile,
        savedAt: entry.savedAt,
      }));
  }

  revealEntry(id: string): RevealVaultEntryResponse {
    if (!this.active) {
      throw new Error('Easy Mode vault is locked.');
    }
    const entry = this.entriesById.get(id);
    if (!entry) {
      throw new Error('Vault entry not found.');
    }
    return {
      id: entry.id,
      rawValue: entry.rawValue,
    };
  }

  async deleteEntry(
    id: string,
  ): Promise<{ entries: VaultEntryMetadata[]; stats: SessionStats }> {
    if (!this.active) {
      throw new Error('Easy Mode vault is locked.');
    }
    const entry = this.entriesById.get(id);
    if (!entry) {
      throw new Error('Vault entry not found.');
    }

    this.entriesById.delete(id);
    this.rawToEntryId.delete(entry.rawValue);
    this.tokenToRaw.delete(entry.token);

    try {
      await this.persistVault();
    } catch (err) {
      // Restore on write failure
      this.entriesById.set(entry.id, entry);
      this.rawToEntryId.set(entry.rawValue, entry.id);
      this.tokenToRaw.set(entry.token, entry.rawValue);
      throw err;
    }

    this.pushEvent({
      action: 'VAULT_DELETE',
      sourceLabel: `Deleted ${entry.token}`,
      findingCount: 1,
      riskScore: 0,
    });

    return {
      entries: this.listEntries(),
      stats: this.getStats(),
    };
  }

  lock(): SessionStats {
    this.wipeSessionMemory();
    return this.getStats();
  }

  async resetVault(confirmationText: string): Promise<EasyVaultStatus> {
    if (confirmationText !== 'DELETE') {
      throw new Error('Confirmation text must match "DELETE" verbatim.');
    }

    this.wipeSessionMemory();
    this.clearPendingSetup();
    this.failedAttempts = 0;
    this.lockedOutUntil = null;

    await fs.rm(this.vaultPath, { force: true });
    await fs.rm(`${this.vaultPath}.tmp`, { force: true });

    return this.getStatus();
  }

  wipeAllMemory(): void {
    this.wipeSessionMemory();
    this.clearPendingSetup();
  }

  getStats(): SessionStats {
    return {
      mode: this.active ? 'easy' : null,
      active: this.active,
      secretsInRam: this.active ? this.entriesById.size : 0,
      vaultEntryCount: this.active ? this.entriesById.size : 0,
      totalScans: this.totalScans,
      totalFindingsCaught: this.totalFindingsCaught,
      filesScrubbed: this.filesScrubbed,
      unmasksPerformed: this.unmasksPerformed,
      categoryTotals: { ...this.categoryTotals },
      recentEvents: [...this.recentEvents],
    };
  }

  private hydrateUnlockedVault(
    payload: VaultPayload,
    derivedKey: Buffer,
    salt: Buffer,
  ): void {
    this.wipeSessionMemory();

    this.derivedKey = derivedKey;
    this.salt = salt;
    this.totpSecret = payload.totpSecret;
    this.createdAt = payload.createdAt;
    this.updatedAt = payload.updatedAt;
    this.categoryCounters = { ...payload.categoryCounters };

    for (const entry of payload.entries) {
      this.entriesById.set(entry.id, entry);
      this.rawToEntryId.set(entry.rawValue, entry.id);
      this.tokenToRaw.set(entry.token, entry.rawValue);
    }

    this.active = true;
  }

  private async persistVault(): Promise<void> {
    if (!this.derivedKey || !this.salt || !this.totpSecret) {
      throw new Error('Cannot persist vault without an unlocked session.');
    }

    this.updatedAt = Date.now();
    const payload: VaultPayload = {
      version: 1,
      totpSecret: this.totpSecret,
      createdAt: this.createdAt,
      updatedAt: this.updatedAt,
      categoryCounters: { ...this.categoryCounters },
      entries: Array.from(this.entriesById.values()),
    };

    const encrypted = encryptVaultPayload(payload, this.derivedKey, this.salt);
    await atomicWriteVaultFile(this.vaultPath, encrypted);
  }

  private clearPendingSetup(): void {
    zeroBuffer(this.pendingPasscodeBuf);
    this.pendingPasscodeBuf = null;
    this.pendingTotpSecret = null;
  }

  private wipeSessionMemory(): void {
    zeroBuffer(this.derivedKey);
    zeroBuffer(this.salt);
    this.derivedKey = null;
    this.salt = null;
    this.totpSecret = null;
    this.createdAt = 0;
    this.updatedAt = 0;

    this.entriesById.clear();
    this.rawToEntryId.clear();
    this.tokenToRaw.clear();
    this.categoryCounters = {};

    this.active = false;
    this.totalScans = 0;
    this.totalFindingsCaught = 0;
    this.filesScrubbed = 0;
    this.unmasksPerformed = 0;
    this.categoryTotals = {};
    this.recentEvents = [];
  }

  private pushEvent(
    partial: Omit<AuditEvent, 'id' | 'timestamp'>,
  ): void {
    this.eventSeq += 1;
    const event: AuditEvent = {
      id: `evt_${this.eventSeq}`,
      timestamp: Date.now(),
      ...partial,
    };
    this.recentEvents = [event, ...this.recentEvents].slice(0, MAX_RECENT_EVENTS);
  }
}
