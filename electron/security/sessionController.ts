import type {
  EasySetupChallenge,
  EasyUnlockResult,
  EasyVaultStatus,
  ScanResult,
  SessionStats,
  UnmaskResult,
  VaultEntryMetadata,
  RevealVaultEntryResponse,
} from '@shared/types';
import type { EasyVaultStore } from './easyVault';
import type { CommitScanInput, HardModeRamStore } from './ramStore';

export interface SessionScannerTarget {
  scanAndCommit(
    input: CommitScanInput,
  ): Promise<{ result: ScanResult; stats: SessionStats }> | { result: ScanResult; stats: SessionStats };
  getStats(): SessionStats;
}

const INACTIVE_STATS: SessionStats = {
  mode: null,
  active: false,
  secretsInRam: 0,
  vaultEntryCount: 0,
  totalScans: 0,
  totalFindingsCaught: 0,
  filesScrubbed: 0,
  unmasksPerformed: 0,
  categoryTotals: {},
  recentEvents: [],
};

/**
 * Coordinates strict isolation between Hard Mode (RAM-only, zero disk footprint)
 * and Easy Mode (encrypted `vault.enc` + 2FA). Only one mode may be active at a time.
 */
export class SessionController implements SessionScannerTarget {
  private readonly ramStore: HardModeRamStore;
  private readonly easyVault: EasyVaultStore;

  constructor(ramStore: HardModeRamStore, easyVault: EasyVaultStore) {
    this.ramStore = ramStore;
    this.easyVault = easyVault;
  }

  getStats(): SessionStats {
    if (this.ramStore.isActive()) {
      return this.ramStore.getStats();
    }
    if (this.easyVault.isActive()) {
      return this.easyVault.getStats();
    }
    return { ...INACTIVE_STATS, categoryTotals: {}, recentEvents: [] };
  }

  startHardSession(): SessionStats {
    if (this.easyVault.isActive()) {
      this.easyVault.lock();
    }
    this.easyVault.wipeAllMemory();
    return this.ramStore.startHardSession();
  }

  nukeHardOrReset(): SessionStats {
    if (this.easyVault.isActive()) {
      this.easyVault.lock();
    }
    return this.ramStore.nuke();
  }

  async scanAndCommit(input: CommitScanInput): Promise<{
    result: ScanResult;
    stats: SessionStats;
  }> {
    if (this.ramStore.isActive()) {
      return this.ramStore.scanAndCommit(input);
    }
    if (this.easyVault.isActive()) {
      return this.easyVault.scanAndCommit(input);
    }
    throw new Error('No active PromptShield session. Select a mode first.');
  }

  unmask(text: string): { result: UnmaskResult; stats: SessionStats } {
    if (this.ramStore.isActive()) {
      return this.ramStore.unmask(text);
    }
    if (this.easyVault.isActive()) {
      return this.easyVault.unmask(text);
    }
    throw new Error('No active PromptShield session.');
  }

  // Easy Mode operations (strictly isolated from HardModeRamStore)
  getEasyStatus(): Promise<EasyVaultStatus> {
    return this.easyVault.getStatus();
  }

  beginEasySetup(
    passcode: string,
    confirmPasscode: string,
  ): Promise<EasySetupChallenge> {
    if (this.ramStore.isActive()) {
      throw new Error('Cannot set up Easy Mode while Hard Mode is active.');
    }
    return this.easyVault.beginSetup(passcode, confirmPasscode);
  }

  cancelEasySetup(): Promise<EasyVaultStatus> {
    return this.easyVault.cancelSetup();
  }

  completeEasySetup(totpCode: string): Promise<EasyUnlockResult> {
    if (this.ramStore.isActive()) {
      throw new Error('Cannot activate Easy Mode while Hard Mode is active.');
    }
    return this.easyVault.completeSetup(totpCode);
  }

  unlockEasyVault(
    passcode: string,
    totpCode: string,
  ): Promise<EasyUnlockResult> {
    if (this.ramStore.isActive()) {
      throw new Error('Cannot unlock Easy Mode while Hard Mode is active.');
    }
    return this.easyVault.unlock(passcode, totpCode);
  }

  resetEasyVault(confirmationText: string): Promise<EasyVaultStatus> {
    return this.easyVault.resetVault(confirmationText);
  }

  lockEasySession(): SessionStats {
    return this.easyVault.lock();
  }

  listVaultEntries(): VaultEntryMetadata[] {
    return this.easyVault.listEntries();
  }

  revealVaultEntry(id: string): RevealVaultEntryResponse {
    return this.easyVault.revealEntry(id);
  }

  deleteVaultEntry(
    id: string,
  ): Promise<{ entries: VaultEntryMetadata[]; stats: SessionStats }> {
    return this.easyVault.deleteEntry(id);
  }

  wipeAllMemory(): void {
    this.ramStore.nuke();
    this.easyVault.wipeAllMemory();
  }
}
