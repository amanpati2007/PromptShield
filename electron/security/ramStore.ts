import {
  runScannerEngine,
  unmaskWithLookup,
  type TokenAllocator,
} from '@shared/scanner/engine';
import type {
  AuditEvent,
  MaskingMode,
  ScanResult,
  SecretCategory,
  SessionMode,
  SessionStats,
  SupportedFileFormat,
  UnmaskResult,
} from '@shared/types';

const MAX_RECENT_EVENTS = 50;

export interface CommitScanInput {
  text: string;
  maskingMode: MaskingMode;
  sourceKind: 'prompt' | 'file';
  fileName?: string;
  fileFormat?: SupportedFileFormat;
}

/**
 * Hard Mode RAM-only vault & metadata store.
 * Lives exclusively in Electron's main process memory — zero disk writes, zero temp files.
 */
export class HardModeRamStore {
  private active = false;
  private mode: SessionMode | null = null;
  private readonly tokenToRaw = new Map<string, string>();
  private readonly rawToToken = new Map<string, string>();
  private readonly categoryCounters = new Map<SecretCategory, number>();

  private totalScans = 0;
  private totalFindingsCaught = 0;
  private filesScrubbed = 0;
  private unmasksPerformed = 0;
  private categoryTotals: Partial<Record<SecretCategory, number>> = {};
  private recentEvents: AuditEvent[] = [];
  private eventSeq = 0;

  private readonly allocator: TokenAllocator = {
    assignToken: (rawValue: string, category: SecretCategory): string => {
      const existing = this.rawToToken.get(rawValue);
      if (existing) {
        return existing;
      }
      const next = (this.categoryCounters.get(category) ?? 0) + 1;
      this.categoryCounters.set(category, next);
      const token = `[${category}_${next}]`;
      this.rawToToken.set(rawValue, token);
      this.tokenToRaw.set(token, rawValue);
      return token;
    },
  };

  startHardSession(): SessionStats {
    this.resetAllState();
    this.active = true;
    this.mode = 'hard';
    this.pushEvent({
      action: 'SESSION_START',
      sourceLabel: 'Hard Mode (Zero-Trace RAM)',
      findingCount: 0,
      riskScore: 0,
    });
    return this.getStats();
  }

  scanAndCommit(input: CommitScanInput): {
    result: ScanResult;
    stats: SessionStats;
  } {
    if (!this.active || this.mode !== 'hard') {
      throw new Error('No active Hard Mode session. Unlock session first.');
    }

    const engineOut = runScannerEngine({
      text: input.text,
      maskingMode: input.maskingMode,
      allocator: this.allocator,
      sourceKind: input.sourceKind,
      fileName: input.fileName,
      fileFormat: input.fileFormat,
    });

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
      secretsInRam: this.tokenToRaw.size,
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
    if (!this.active || this.mode !== 'hard') {
      throw new Error('No active Hard Mode session.');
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

  /**
   * Immediately wipes all RAM secret mappings, counters, and audit metadata.
   */
  nuke(): SessionStats {
    this.resetAllState();
    return this.getStats();
  }

  isActive(): boolean {
    return this.active;
  }

  getStats(): SessionStats {
    return {
      mode: this.mode,
      active: this.active,
      secretsInRam: this.tokenToRaw.size,
      vaultEntryCount: 0,
      totalScans: this.totalScans,
      totalFindingsCaught: this.totalFindingsCaught,
      filesScrubbed: this.filesScrubbed,
      unmasksPerformed: this.unmasksPerformed,
      categoryTotals: { ...this.categoryTotals },
      recentEvents: [...this.recentEvents],
    };
  }

  private resetAllState(): void {
    this.tokenToRaw.clear();
    this.rawToToken.clear();
    this.categoryCounters.clear();
    this.active = false;
    this.mode = null;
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
