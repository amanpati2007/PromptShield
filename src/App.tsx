import { useEffect, useState } from 'react';
import type {
  EasyVaultStatus,
  MaskingMode,
  ScanResult,
  SessionStats,
  UnmaskResult,
} from '@shared/types';
import { DiffWorkbench } from './components/DiffWorkbench';
import { FileScrubberBar } from './components/FileScrubberBar';
import { FindingsPanel } from './components/FindingsPanel';
import { PreSessionGate } from './components/PreSessionGate';
import { TitleStrip } from './components/TitleStrip';
import { VaultDrawer } from './components/VaultDrawer';
import { WorkbenchHeader } from './components/WorkbenchHeader';

const EMPTY_STATS: SessionStats = {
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

const DEFAULT_VAULT_STATUS: EasyVaultStatus = {
  exists: false,
  lockedOutUntil: null,
  failedAttempts: 0,
  maxAttempts: 5,
  hasPendingSetup: false,
};

export default function App() {
  const [stats, setStats] = useState<SessionStats>(EMPTY_STATS);
  const [vaultStatus, setVaultStatus] = useState<EasyVaultStatus>(
    DEFAULT_VAULT_STATUS,
  );
  const [booting, setBooting] = useState(true);
  const [busy, setBusy] = useState(false);
  const [justNuked, setJustNuked] = useState(false);
  const [justLocked, setJustLocked] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [statusBanner, setStatusBanner] = useState<string | null>(null);

  const [rawInput, setRawInput] = useState('');
  const [maskingMode, setMaskingMode] = useState<MaskingMode>('reversible');
  const [scanResult, setScanResult] = useState<ScanResult | null>(null);
  const [unmaskInput, setUnmaskInput] = useState('');
  const [unmaskResult, setUnmaskResult] = useState<UnmaskResult | null>(null);
  const [vaultOpen, setVaultOpen] = useState(false);

  useEffect(() => {
    let mounted = true;
    Promise.all([
      window.promptShield.getSessionStats(),
      window.promptShield.getEasyVaultStatus(),
    ])
      .then(([initialStats, initialVaultStatus]) => {
        if (mounted) {
          setStats(initialStats);
          setVaultStatus(initialVaultStatus);
        }
      })
      .catch((err) => {
        if (mounted) {
          setError(
            err instanceof Error
              ? err.message
              : 'Failed to connect to PromptShield IPC bridge.',
          );
        }
      })
      .finally(() => {
        if (mounted) setBooting(false);
      });
    return () => {
      mounted = false;
    };
  }, []);

  const clearWorkbenchState = () => {
    setRawInput('');
    setScanResult(null);
    setUnmaskInput('');
    setUnmaskResult(null);
    setStatusBanner(null);
    setVaultOpen(false);
  };

  const handleStartHardMode = async () => {
    setBusy(true);
    setError(null);
    setJustNuked(false);
    setJustLocked(false);
    try {
      const nextStats = await window.promptShield.startHardSession();
      setStats(nextStats);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Unable to start Hard Mode session.',
      );
    } finally {
      setBusy(false);
    }
  };

  const handleEasyUnlocked = (nextStats: SessionStats) => {
    setError(null);
    setJustNuked(false);
    setJustLocked(false);
    setStats(nextStats);
  };

  const handleNukeSession = async () => {
    setBusy(true);
    setError(null);
    try {
      const wipedStats = await window.promptShield.nukeSession();
      clearWorkbenchState();
      setStats(wipedStats);
      setJustLocked(false);
      setJustNuked(true);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Failed to wipe RAM session.',
      );
    } finally {
      setBusy(false);
    }
  };

  const handleLockEasySession = async () => {
    setBusy(true);
    setError(null);
    try {
      // Close drawer immediately before locking so VaultDrawer clears revealed secrets & timers
      setVaultOpen(false);
      const lockedStats = await window.promptShield.lockEasySession();
      const latestStatus = await window.promptShield.getEasyVaultStatus();
      clearWorkbenchState();
      setStats(lockedStats);
      setVaultStatus(latestStatus);
      setJustNuked(false);
      setJustLocked(true);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Failed to lock encrypted vault.',
      );
    } finally {
      setBusy(false);
    }
  };

  const handleScanAndMask = async () => {
    if (!rawInput.length) return;
    setBusy(true);
    setError(null);
    setStatusBanner(null);
    try {
      const { result, stats: nextStats } =
        await window.promptShield.scanAndMaskPrompt(rawInput, maskingMode);
      setScanResult(result);
      setStats(nextStats);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Scan failed.');
    } finally {
      setBusy(false);
    }
  };

  const handleOpenFileDialog = async () => {
    setBusy(true);
    setError(null);
    setStatusBanner(null);
    try {
      const resp = await window.promptShield.openAndScrubFile(maskingMode);
      setStats(resp.stats);
      if (resp.error) {
        setError(resp.error);
        return;
      }
      if (!resp.canceled && resp.scanResult) {
        setRawInput(resp.scanResult.rawText);
        setScanResult(resp.scanResult);
      }
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Failed to open and scrub file.',
      );
    } finally {
      setBusy(false);
    }
  };

  const handleDropFileBytes = async (fileName: string, bytes: Uint8Array) => {
    setBusy(true);
    setError(null);
    setStatusBanner(null);
    try {
      const resp = await window.promptShield.scrubDroppedFile({
        fileName,
        bytes,
        maskingMode,
      });
      setStats(resp.stats);
      if (resp.error) {
        setError(resp.error);
        return;
      }
      if (resp.scanResult) {
        setRawInput(resp.scanResult.rawText);
        setScanResult(resp.scanResult);
      }
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Failed to scrub dropped file.',
      );
    } finally {
      setBusy(false);
    }
  };

  const handleSaveMasked = async () => {
    if (!scanResult?.maskedText) return;
    setError(null);
    try {
      const resp = await window.promptShield.saveMaskedOutput(
        scanResult.maskedText,
        scanResult.fileName,
      );
      if (!resp.canceled && resp.savedFileName) {
        setStatusBanner(`Saved sanitized output to "${resp.savedFileName}".`);
      }
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Failed to save masked file.',
      );
    }
  };

  const handleUnmask = async () => {
    if (!unmaskInput.trim()) return;
    setError(null);
    try {
      const { result, stats: nextStats } =
        await window.promptShield.unmaskText(unmaskInput);
      setUnmaskResult(result);
      setStats(nextStats);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unmask failed.');
    }
  };

  const handleClearEditor = () => {
    setRawInput('');
    setScanResult(null);
    setError(null);
    setStatusBanner(null);
  };

  if (booting) {
    return (
      <div className="flex h-screen flex-col overflow-hidden bg-[#090d14]">
        <TitleStrip mode={null} active={false} />
        <div className="flex flex-1 items-center justify-center text-sm text-slate-400">
          Initializing PromptShield Zero-Trust Runtime...
        </div>
      </div>
    );
  }

  if (!stats.active) {
    return (
      <div className="flex h-screen flex-col overflow-hidden bg-[#090d14]">
        <TitleStrip mode={null} active={false} />
        <div className="min-h-0 flex-1 overflow-y-auto">
          <PreSessionGate
            vaultStatus={vaultStatus}
            onVaultStatusChange={setVaultStatus}
            onEasyUnlocked={handleEasyUnlocked}
            onStartHardMode={handleStartHardMode}
            loading={busy}
            justNuked={justNuked}
            justLocked={justLocked}
            error={error}
          />
        </div>
      </div>
    );
  }

  return (
    <div className="flex h-screen flex-col overflow-hidden bg-[#090d14] text-slate-100">
      <TitleStrip mode={stats.mode} active={stats.active} />
      <WorkbenchHeader
        stats={stats}
        busy={busy}
        onNukeSession={handleNukeSession}
        onLockEasySession={handleLockEasySession}
        onOpenVaultDrawer={() => setVaultOpen(true)}
      />

      <main className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto p-4 lg:overflow-hidden">
        <FileScrubberBar
          maskingMode={maskingMode}
          activeFileName={scanResult?.fileName}
          activeFileFormat={scanResult?.fileFormat}
          busy={busy}
          onOpenFileDialog={handleOpenFileDialog}
          onDropFileBytes={handleDropFileBytes}
          onLoadSample={(sample) => {
            setError(null);
            setStatusBanner(null);
            setRawInput(sample);
          }}
          onClearEditor={handleClearEditor}
          onError={(msg) => setError(msg)}
        />

        {error && (
          <div className="rounded-lg border border-rose-500/40 bg-rose-950/40 px-3.5 py-2 text-xs text-rose-200">
            {error}
          </div>
        )}

        {statusBanner && (
          <div className="rounded-lg border border-emerald-500/40 bg-emerald-950/40 px-3.5 py-2 text-xs text-emerald-200">
            {statusBanner}
          </div>
        )}

        <div className="flex min-h-0 flex-1 flex-col gap-3 lg:flex-row">
          <DiffWorkbench
            rawInput={rawInput}
            onRawInputChange={setRawInput}
            maskingMode={maskingMode}
            onMaskingModeChange={setMaskingMode}
            scanResult={scanResult}
            scanning={busy}
            onScanAndMask={handleScanAndMask}
            onSaveMasked={handleSaveMasked}
          />

          <FindingsPanel
            scanResult={scanResult}
            stats={stats}
            unmaskInput={unmaskInput}
            onUnmaskInputChange={setUnmaskInput}
            unmaskResult={unmaskResult}
            onUnmask={handleUnmask}
          />
        </div>
      </main>

      {stats.mode === 'easy' && (
        <VaultDrawer
          isOpen={vaultOpen}
          entriesCount={stats.vaultEntryCount}
          onClose={() => setVaultOpen(false)}
          onStatsUpdated={(_entries, nextStats) => setStats(nextStats)}
        />
      )}
    </div>
  );
}
