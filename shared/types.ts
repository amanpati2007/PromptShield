export type SessionMode = 'hard' | 'easy';

export type MaskingMode = 'reversible' | 'redact';

export type SupportedFileFormat = 'env' | 'txt' | 'json' | 'csv';

export type SecretCategory =
  | 'PRIVATE_KEY'
  | 'JWT'
  | 'GITHUB_TOKEN'
  | 'API_KEY'
  | 'GOOGLE_KEY'
  | 'AWS_KEY'
  | 'AADHAAR'
  | 'PAN'
  | 'UPI_ID'
  | 'EMAIL'
  | 'IPV4'
  | 'HIGH_ENTROPY_SECRET';

export type Severity = 'critical' | 'high' | 'medium';

export type RiskBand = 'LOW' | 'MODERATE' | 'HIGH' | 'CRITICAL';

export interface Finding {
  id: string;
  category: SecretCategory;
  label: string;
  severity: Severity;
  start: number;
  end: number;
  token: string;
  /** Truncated non-sensitive preview (e.g. sk-proj-...9x2A) — never raw full secret */
  preview: string;
  confidence: 'high' | 'medium';
  detector: 'regex' | 'entropy';
  entropy?: number;
  metadata?: {
    verhoeffValid?: boolean;
  };
}

export interface ScanResult {
  rawText: string;
  maskedText: string;
  findings: Finding[];
  riskScore: number;
  riskBand: RiskBand;
  categoryCounts: Partial<Record<SecretCategory, number>>;
  maskingMode: MaskingMode;
  secretsInRam: number;
  sourceKind: 'prompt' | 'file';
  fileName?: string;
  fileFormat?: SupportedFileFormat;
  scannedAt: number;
}

export interface UnmaskResult {
  unmaskedText: string;
  restoredCount: number;
  unresolvedTokens: string[];
}

export interface AuditEvent {
  id: string;
  timestamp: number;
  action:
    | 'SESSION_START'
    | 'SCAN_PROMPT'
    | 'SCRUB_FILE'
    | 'UNMASK'
    | 'NUKE'
    | 'LOCK'
    | 'VAULT_DELETE';
  sourceLabel: string;
  findingCount: number;
  riskScore: number;
  maskingMode?: MaskingMode;
}

export interface SessionStats {
  mode: SessionMode | null;
  active: boolean;
  secretsInRam: number;
  vaultEntryCount: number;
  totalScans: number;
  totalFindingsCaught: number;
  filesScrubbed: number;
  unmasksPerformed: number;
  categoryTotals: Partial<Record<SecretCategory, number>>;
  recentEvents: AuditEvent[];
}

export interface FileOpenScrubResponse {
  canceled: boolean;
  error?: string;
  scanResult?: ScanResult;
  stats: SessionStats;
}

export interface DroppedFilePayload {
  fileName: string;
  bytes: Uint8Array;
  maskingMode: MaskingMode;
}

export interface SaveMaskedResponse {
  canceled: boolean;
  savedFileName?: string;
  error?: string;
}

export interface EasyVaultStatus {
  exists: boolean;
  lockedOutUntil: number | null;
  failedAttempts: number;
  maxAttempts: number;
  hasPendingSetup: boolean;
}

export interface EasySetupChallenge {
  qrDataUrl: string;
  manualSecret: string;
  otpauthUri: string;
}

export interface EasyUnlockResult {
  ok: boolean;
  error?: string;
  retryAfterSeconds?: number;
  status: EasyVaultStatus;
  stats?: SessionStats;
}

export interface VaultEntryMetadata {
  id: string;
  category: SecretCategory;
  token: string;
  preview: string;
  label: string;
  sourceFile?: string;
  savedAt: number;
}

export interface RevealVaultEntryResponse {
  id: string;
  rawValue: string;
}

export interface PromptShieldApi {
  getSessionStats: () => Promise<SessionStats>;
  startHardSession: () => Promise<SessionStats>;
  nukeSession: () => Promise<SessionStats>;
  scanAndMaskPrompt: (text: string, maskingMode: MaskingMode) => Promise<{
    result: ScanResult;
    stats: SessionStats;
  }>;
  openAndScrubFile: (maskingMode: MaskingMode) => Promise<FileOpenScrubResponse>;
  scrubDroppedFile: (payload: DroppedFilePayload) => Promise<FileOpenScrubResponse>;
  saveMaskedOutput: (maskedText: string, suggestedName?: string) => Promise<SaveMaskedResponse>;
  unmaskText: (text: string) => Promise<{
    result: UnmaskResult;
    stats: SessionStats;
  }>;

  // Phase 2: Easy Mode Encrypted Vault & TOTP 2FA
  getEasyVaultStatus: () => Promise<EasyVaultStatus>;
  beginEasySetup: (
    passcode: string,
    confirmPasscode: string,
  ) => Promise<EasySetupChallenge>;
  cancelEasySetup: () => Promise<EasyVaultStatus>;
  completeEasySetup: (totpCode: string) => Promise<EasyUnlockResult>;
  unlockEasyVault: (
    passcode: string,
    totpCode: string,
  ) => Promise<EasyUnlockResult>;
  resetEasyVault: (confirmationText: string) => Promise<EasyVaultStatus>;
  lockEasySession: () => Promise<SessionStats>;
  listVaultEntries: () => Promise<VaultEntryMetadata[]>;
  revealVaultEntry: (id: string) => Promise<RevealVaultEntryResponse>;
  deleteVaultEntry: (
    id: string,
  ) => Promise<{ entries: VaultEntryMetadata[]; stats: SessionStats }>;
}
