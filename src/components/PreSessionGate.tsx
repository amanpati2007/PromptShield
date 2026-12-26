import { useEffect, useState, type FormEvent } from 'react';
import {
  AlertTriangle,
  Check,
  Copy,
  Flame,
  KeyRound,
  Lock,
  QrCode,
  Shield,
  ShieldAlert,
  ShieldCheck,
  Trash2,
  Unlock,
  WifiOff,
} from 'lucide-react';
import type {
  EasySetupChallenge,
  EasyVaultStatus,
  SessionStats,
} from '@shared/types';

interface PreSessionGateProps {
  vaultStatus: EasyVaultStatus;
  onVaultStatusChange: (status: EasyVaultStatus) => void;
  onEasyUnlocked: (stats: SessionStats) => void;
  onStartHardMode: () => Promise<void>;
  loading: boolean;
  justNuked: boolean;
  justLocked: boolean;
  error: string | null;
}

export function PreSessionGate({
  vaultStatus,
  onVaultStatusChange,
  onEasyUnlocked,
  onStartHardMode,
  loading,
  justNuked,
  justLocked,
  error,
}: PreSessionGateProps) {
  const [easyBusy, setEasyBusy] = useState(false);
  const [easyError, setEasyError] = useState<string | null>(null);

  // Setup state
  const [setupPasscode, setSetupPasscode] = useState('');
  const [confirmPasscode, setConfirmPasscode] = useState('');
  const [setupChallenge, setSetupChallenge] =
    useState<EasySetupChallenge | null>(null);
  const [setupTotp, setSetupTotp] = useState('');
  const [copiedSecret, setCopiedSecret] = useState(false);

  // Returning unlock state
  const [unlockPasscode, setUnlockPasscode] = useState('');
  const [unlockTotp, setUnlockTotp] = useState('');
  const [cooldownSeconds, setCooldownSeconds] = useState(0);

  // Reset / Delete vault state
  const [showResetBox, setShowResetBox] = useState(false);
  const [resetConfirmText, setResetConfirmText] = useState('');

  useEffect(() => {
    const updateCooldown = () => {
      if (!vaultStatus.lockedOutUntil) {
        setCooldownSeconds(0);
        return;
      }
      const remaining = Math.ceil(
        (vaultStatus.lockedOutUntil - Date.now()) / 1000,
      );
      if (remaining <= 0) {
        setCooldownSeconds(0);
        void window.promptShield
          .getEasyVaultStatus()
          .then(onVaultStatusChange)
          .catch(() => {});
      } else {
        setCooldownSeconds(remaining);
      }
    };

    updateCooldown();
    if (!vaultStatus.lockedOutUntil) return;
    const timer = setInterval(updateCooldown, 500);
    return () => clearInterval(timer);
  }, [vaultStatus.lockedOutUntil, onVaultStatusChange]);

  const handleBeginSetup = async (e: FormEvent) => {
    e.preventDefault();
    setEasyError(null);
    if (setupPasscode.length < 8) {
      setEasyError('Master Passcode must be at least 8 characters.');
      return;
    }
    if (setupPasscode !== confirmPasscode) {
      setEasyError('Passcode and confirmation do not match.');
      return;
    }

    setEasyBusy(true);
    try {
      const challenge = await window.promptShield.beginEasySetup(
        setupPasscode,
        confirmPasscode,
      );
      setSetupChallenge(challenge);
      setSetupTotp('');
    } catch (err) {
      setEasyError(
        err instanceof Error ? err.message : 'Unable to start vault setup.',
      );
    } finally {
      setEasyBusy(false);
    }
  };

  const handleCancelSetup = async () => {
    setEasyBusy(true);
    setEasyError(null);
    try {
      const nextStatus = await window.promptShield.cancelEasySetup();
      onVaultStatusChange(nextStatus);
    } catch {
      // ignore
    } finally {
      setSetupChallenge(null);
      setSetupTotp('');
      setSetupPasscode('');
      setConfirmPasscode('');
      setEasyBusy(false);
    }
  };

  const handleCompleteSetup = async (e: FormEvent) => {
    e.preventDefault();
    setEasyError(null);
    setEasyBusy(true);
    try {
      const res = await window.promptShield.completeEasySetup(setupTotp);
      onVaultStatusChange(res.status);
      if (!res.ok || !res.stats) {
        setEasyError(res.error ?? 'Failed to verify 2FA code.');
        return;
      }
      setSetupPasscode('');
      setConfirmPasscode('');
      setSetupChallenge(null);
      setSetupTotp('');
      onEasyUnlocked(res.stats);
    } catch (err) {
      setEasyError(
        err instanceof Error ? err.message : 'Failed to create encrypted vault.',
      );
    } finally {
      setEasyBusy(false);
    }
  };

  const handleUnlock = async (e: FormEvent) => {
    e.preventDefault();
    setEasyError(null);
    setEasyBusy(true);
    try {
      const res = await window.promptShield.unlockEasyVault(
        unlockPasscode,
        unlockTotp,
      );
      onVaultStatusChange(res.status);
      if (!res.ok || !res.stats) {
        setEasyError(res.error ?? 'Unlock failed.');
        setUnlockTotp('');
        return;
      }
      setUnlockPasscode('');
      setUnlockTotp('');
      onEasyUnlocked(res.stats);
    } catch (err) {
      setEasyError(err instanceof Error ? err.message : 'Unlock failed.');
    } finally {
      setEasyBusy(false);
    }
  };

  const handleResetVault = async (e: FormEvent) => {
    e.preventDefault();
    setEasyError(null);
    if (resetConfirmText !== 'DELETE') {
      setEasyError('Type DELETE in all caps to confirm vault deletion.');
      return;
    }

    setEasyBusy(true);
    try {
      const nextStatus =
        await window.promptShield.resetEasyVault(resetConfirmText);
      onVaultStatusChange(nextStatus);
      setShowResetBox(false);
      setResetConfirmText('');
      setUnlockPasscode('');
      setUnlockTotp('');
      setSetupChallenge(null);
      setSetupPasscode('');
      setConfirmPasscode('');
    } catch (err) {
      setEasyError(
        err instanceof Error ? err.message : 'Failed to delete vault.',
      );
    } finally {
      setEasyBusy(false);
    }
  };

  const handleCopyManualSecret = async () => {
    if (!setupChallenge?.manualSecret) return;
    await navigator.clipboard.writeText(setupChallenge.manualSecret);
    setCopiedSecret(true);
    setTimeout(() => setCopiedSecret(false), 1800);
  };

  const handleHardModeClick = async () => {
    if (setupChallenge) {
      await handleCancelSetup();
    }
    await onStartHardMode();
  };

  return (
    <div className="workbench-grid relative flex min-h-full flex-col items-center justify-center overflow-y-auto px-6 py-10">
      <div className="pointer-events-none absolute inset-0 bg-radial from-sky-500/8 via-transparent to-transparent" />

      <div className="relative z-10 w-full max-w-5xl">
        {/* Top Trust Header */}
        <div className="mb-8 flex flex-col items-center text-center">
          <div className="mb-4 inline-flex items-center gap-2 rounded-full border border-emerald-500/25 bg-emerald-500/10 px-3.5 py-1 text-xs font-medium tracking-wide text-emerald-300">
            <WifiOff className="h-3.5 w-3.5" />
            <span>100% OFFLINE • ZERO NETWORK CALLS • ISOLATED IPC SANDBOX</span>
          </div>

          <div className="flex items-center gap-3">
            <div className="flex h-12 w-12 items-center justify-center rounded-xl border border-sky-500/35 bg-sky-500/15 shadow-lg shadow-sky-950/40">
              <Shield className="h-6 w-6 text-sky-400" />
            </div>
            <div className="text-left">
              <h1 className="text-3xl font-bold tracking-tight text-slate-50">
                PromptShield
              </h1>
              <p className="text-sm text-slate-400">
                Local Zero-Trust PII &amp; Secret Firewall for AI Prompts and Config Files
              </p>
            </div>
          </div>
        </div>

        {justNuked && (
          <div className="mb-6 flex items-center justify-center gap-2.5 rounded-xl border border-rose-500/40 bg-rose-950/45 px-4 py-3 text-sm text-rose-200">
            <Flame className="h-4 w-4 shrink-0 text-rose-400" />
            <span>
              <strong>Zero-Trace Burn complete:</strong> RAM secret map wiped, counters
              reset to 0, and workbench cleared.
            </span>
          </div>
        )}

        {justLocked && (
          <div className="mb-6 flex items-center justify-center gap-2.5 rounded-xl border border-sky-500/40 bg-sky-950/45 px-4 py-3 text-sm text-sky-200">
            <Lock className="h-4 w-4 shrink-0 text-sky-400" />
            <span>
              <strong>Vault Locked:</strong> Decryption key zeroed from RAM and session cleared.
            </span>
          </div>
        )}

        {error && (
          <div className="mb-6 rounded-xl border border-amber-500/40 bg-amber-950/40 px-4 py-3 text-sm text-amber-200">
            {error}
          </div>
        )}

        {/* Dual Mode Gate */}
        <div className="grid gap-6 md:grid-cols-2">
          {/* Easy Mode Card (Active Phase 2) */}
          <div className="relative flex flex-col justify-between rounded-2xl border border-sky-500/45 bg-gradient-to-b from-slate-900/95 to-[#0b1623]/95 p-6 shadow-xl shadow-sky-950/25">
            <div>
              <div className="mb-4 flex items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1.5 rounded-md border border-sky-400/40 bg-sky-500/15 px-2.5 py-1 text-xs font-semibold tracking-wider text-sky-300 uppercase">
                  <KeyRound className="h-3.5 w-3.5" />
                  Easy Mode
                </span>
                <span className="inline-flex items-center gap-1.5 rounded-full border border-teal-500/35 bg-teal-500/15 px-2.5 py-0.5 text-[11px] font-semibold text-teal-300">
                  <span className="h-1.5 w-1.5 rounded-full bg-teal-400" />
                  {vaultStatus.exists ? 'Vault Encrypted • 2FA' : 'First-Time Setup'}
                </span>
              </div>

              <h2 className="mb-1.5 text-xl font-semibold text-white">
                Local Encrypted Vault
              </h2>
              <p className="mb-4 text-xs leading-relaxed text-slate-300">
                Encrypts reversible secrets in{' '}
                <code className="rounded bg-sky-950/60 px-1.5 py-0.5 text-sky-200">
                  vault.enc
                </code>{' '}
                using PBKDF2 + AES-256-GCM and offline Google Authenticator TOTP 2FA.
              </p>

              {easyError && (
                <div className="mb-4 rounded-lg border border-rose-500/40 bg-rose-950/40 px-3 py-2 text-xs text-rose-200">
                  {easyError}
                </div>
              )}

              {/* First-time Setup Step 1: Master Passcode */}
              {!vaultStatus.exists && !setupChallenge && (
                <form onSubmit={(e) => void handleBeginSetup(e)} className="space-y-3">
                  <div>
                    <label className="mb-1 block text-[11px] font-medium text-slate-300">
                      Create Master Passcode (min 8 characters)
                    </label>
                    <input
                      type="password"
                      value={setupPasscode}
                      onChange={(e) => setSetupPasscode(e.target.value)}
                      placeholder="Enter Master Passcode"
                      autoComplete="new-password"
                      className="w-full rounded-lg border border-slate-700 bg-slate-950/80 px-3 py-2 text-xs text-slate-100 placeholder:text-slate-600 focus:border-sky-400 focus:outline-none"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-[11px] font-medium text-slate-300">
                      Confirm Master Passcode
                    </label>
                    <input
                      type="password"
                      value={confirmPasscode}
                      onChange={(e) => setConfirmPasscode(e.target.value)}
                      placeholder="Confirm Master Passcode"
                      autoComplete="new-password"
                      className="w-full rounded-lg border border-slate-700 bg-slate-950/80 px-3 py-2 text-xs text-slate-100 placeholder:text-slate-600 focus:border-sky-400 focus:outline-none"
                    />
                  </div>
                  <button
                    type="submit"
                    disabled={easyBusy || loading}
                    className="mt-2 flex w-full cursor-pointer items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-sky-600 to-teal-600 px-4 py-2.5 text-sm font-semibold text-white shadow-lg shadow-sky-950/40 transition hover:from-sky-500 hover:to-teal-500 disabled:opacity-60"
                  >
                    <QrCode className="h-4 w-4" />
                    <span>
                      {easyBusy ? 'Generating 2FA Secret...' : 'Generate 2FA QR Code'}
                    </span>
                  </button>
                </form>
              )}

              {/* First-time Setup Step 2: Offline QR Scan & TOTP Verify */}
              {!vaultStatus.exists && setupChallenge && (
                <form onSubmit={(e) => void handleCompleteSetup(e)} className="space-y-3">
                  <div className="flex flex-col items-center gap-3 rounded-xl border border-sky-500/30 bg-slate-950/75 p-3 sm:flex-row">
                    <img
                      src={setupChallenge.qrDataUrl}
                      alt="PromptShield Authenticator QR Code"
                      className="h-32 w-32 shrink-0 rounded-lg border border-slate-700 bg-white p-1"
                    />
                    <div className="min-w-0 flex-1 space-y-2 text-xs">
                      <p className="font-medium text-sky-200">
                        Scan with Google Authenticator (offline)
                      </p>
                      <p className="text-[11px] text-slate-400">
                        Or enter this Base32 backup key manually:
                      </p>
                      <div className="flex items-center gap-1.5">
                        <code
                          data-testid="setup-manual-secret"
                          className="block truncate rounded border border-slate-800 bg-slate-900 px-2 py-1 font-mono text-[11px] text-teal-300"
                        >
                          {setupChallenge.manualSecret}
                        </code>
                        <button
                          type="button"
                          onClick={() => void handleCopyManualSecret()}
                          className="inline-flex shrink-0 cursor-pointer items-center gap-1 rounded border border-slate-700 bg-slate-800 px-2 py-1 text-[11px] text-slate-200 hover:bg-slate-700"
                        >
                          {copiedSecret ? (
                            <Check className="h-3 w-3 text-emerald-400" />
                          ) : (
                            <Copy className="h-3 w-3" />
                          )}
                        </button>
                      </div>
                    </div>
                  </div>

                  <div>
                    <label className="mb-1 block text-[11px] font-medium text-slate-300">
                      Enter 6-Digit Code from Authenticator to Verify
                    </label>
                    <input
                      type="text"
                      inputMode="numeric"
                      maxLength={6}
                      value={setupTotp}
                      onChange={(e) =>
                        setSetupTotp(e.target.value.replace(/\D/g, '').slice(0, 6))
                      }
                      placeholder="123456"
                      className="w-full rounded-lg border border-slate-700 bg-slate-950/80 px-3 py-2 text-center font-mono text-base tracking-[0.35em] text-slate-100 placeholder:text-slate-600 focus:border-teal-400 focus:outline-none"
                    />
                  </div>

                  <div className="flex gap-2">
                    <button
                      type="button"
                      disabled={easyBusy}
                      onClick={() => void handleCancelSetup()}
                      className="cursor-pointer rounded-xl border border-slate-700 bg-slate-800/80 px-3.5 py-2.5 text-xs font-medium text-slate-300 hover:bg-slate-800"
                    >
                      Back
                    </button>
                    <button
                      type="submit"
                      disabled={easyBusy || setupTotp.length !== 6}
                      className="flex flex-1 cursor-pointer items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-sky-600 to-teal-600 px-4 py-2.5 text-sm font-semibold text-white transition hover:from-sky-500 hover:to-teal-500 disabled:cursor-not-allowed disabled:opacity-50"
                    >
                      <ShieldCheck className="h-4 w-4" />
                      <span>
                        {easyBusy ? 'Encrypting Vault...' : 'Verify & Create Vault'}
                      </span>
                    </button>
                  </div>
                </form>
              )}

              {/* Returning Unlock Flow */}
              {vaultStatus.exists && (
                <div className="space-y-3">
                  <form onSubmit={(e) => void handleUnlock(e)} className="space-y-3">
                    <div>
                      <label className="mb-1 block text-[11px] font-medium text-slate-300">
                        Master Passcode
                      </label>
                      <input
                        type="password"
                        value={unlockPasscode}
                        onChange={(e) => setUnlockPasscode(e.target.value)}
                        placeholder="Enter Master Passcode"
                        autoComplete="current-password"
                        disabled={cooldownSeconds > 0}
                        className="w-full rounded-lg border border-slate-700 bg-slate-950/80 px-3 py-2 text-xs text-slate-100 placeholder:text-slate-600 focus:border-sky-400 focus:outline-none disabled:opacity-50"
                      />
                    </div>
                    <div>
                      <label className="mb-1 flex items-center justify-between text-[11px] font-medium text-slate-300">
                        <span>6-Digit Google Authenticator Code</span>
                        {vaultStatus.failedAttempts > 0 && cooldownSeconds === 0 && (
                          <span className="text-amber-300">
                            {vaultStatus.failedAttempts}/{vaultStatus.maxAttempts} failed
                          </span>
                        )}
                      </label>
                      <input
                        type="text"
                        inputMode="numeric"
                        maxLength={6}
                        value={unlockTotp}
                        onChange={(e) =>
                          setUnlockTotp(e.target.value.replace(/\D/g, '').slice(0, 6))
                        }
                        placeholder="000000"
                        disabled={cooldownSeconds > 0}
                        className="w-full rounded-lg border border-slate-700 bg-slate-950/80 px-3 py-2 text-center font-mono text-base tracking-[0.35em] text-slate-100 placeholder:text-slate-600 focus:border-teal-400 focus:outline-none disabled:opacity-50"
                      />
                    </div>

                    <button
                      type="submit"
                      disabled={
                        easyBusy ||
                        loading ||
                        cooldownSeconds > 0 ||
                        !unlockPasscode ||
                        unlockTotp.length !== 6
                      }
                      className="flex w-full cursor-pointer items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-sky-600 to-teal-600 px-4 py-2.5 text-sm font-semibold text-white shadow-lg shadow-sky-950/40 transition hover:from-sky-500 hover:to-teal-500 disabled:cursor-not-allowed disabled:opacity-50"
                    >
                      <Unlock className="h-4 w-4" />
                      <span>
                        {cooldownSeconds > 0
                          ? `Locked Out — Retry in ${cooldownSeconds}s`
                          : easyBusy
                            ? 'Decrypting & Verifying 2FA...'
                            : 'Unlock Encrypted Vault'}
                      </span>
                    </button>
                  </form>

                  <div className="pt-1">
                    {!showResetBox ? (
                      <button
                        type="button"
                        onClick={() => {
                          setShowResetBox(true);
                          setEasyError(null);
                        }}
                        className="cursor-pointer text-[11px] font-medium text-slate-400 underline underline-offset-2 hover:text-rose-300"
                      >
                        Lost passcode or 2FA device? Reset / Delete Vault
                      </button>
                    ) : (
                      <form
                        onSubmit={(e) => void handleResetVault(e)}
                        className="space-y-2 rounded-xl border border-rose-500/35 bg-rose-950/35 p-3"
                      >
                        <div className="flex items-start gap-2 text-[11px] text-rose-200">
                          <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-rose-400" />
                          <span>
                            Permanently deletes <code className="text-rose-100">vault.enc</code> and
                            all saved secrets. Type <strong>DELETE</strong> below to confirm.
                          </span>
                        </div>
                        <input
                          type="text"
                          value={resetConfirmText}
                          onChange={(e) => setResetConfirmText(e.target.value)}
                          placeholder="Type DELETE"
                          className="w-full rounded-lg border border-rose-500/40 bg-slate-950/80 px-2.5 py-1.5 font-mono text-xs text-rose-100 placeholder:text-slate-600 focus:outline-none"
                        />
                        <div className="flex gap-2">
                          <button
                            type="button"
                            onClick={() => {
                              setShowResetBox(false);
                              setResetConfirmText('');
                            }}
                            className="cursor-pointer rounded-lg border border-slate-700 bg-slate-800 px-2.5 py-1 text-[11px] text-slate-300"
                          >
                            Cancel
                          </button>
                          <button
                            type="submit"
                            disabled={easyBusy || resetConfirmText !== 'DELETE'}
                            className="inline-flex flex-1 cursor-pointer items-center justify-center gap-1 rounded-lg bg-rose-600 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-rose-500 disabled:cursor-not-allowed disabled:opacity-50"
                          >
                            <Trash2 className="h-3 w-3" />
                            <span>Delete Vault</span>
                          </button>
                        </div>
                      </form>
                    )}
                  </div>
                </div>
              )}
            </div>

            <div className="mt-4 border-t border-sky-500/15 pt-3 text-[11px] text-slate-400">
              Vault entries stay encrypted at rest; only Reversible scans save to disk.
            </div>
          </div>

          {/* Hard Mode Card (Zero-Trace Burn) */}
          <div className="relative flex flex-col justify-between rounded-2xl border border-rose-500/45 bg-gradient-to-b from-slate-900/95 to-[#120b12]/95 p-6 shadow-xl shadow-rose-950/25">
            <div>
              <div className="mb-4 flex items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1.5 rounded-md border border-rose-500/40 bg-rose-500/15 px-2.5 py-1 text-xs font-semibold tracking-wider text-rose-300 uppercase">
                  <Flame className="h-3.5 w-3.5" />
                  Hard Mode
                </span>
                <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-500/35 bg-emerald-500/15 px-2.5 py-0.5 text-[11px] font-semibold text-emerald-300">
                  <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-emerald-400" />
                  Active • Zero Disk
                </span>
              </div>

              <h2 className="mb-2 text-xl font-semibold text-white">
                Zero-Trace Burn (RAM-Only)
              </h2>
              <p className="mb-5 text-sm leading-relaxed text-slate-300">
                Maximum operational security. Secret mappings live strictly inside an
                in-memory <code className="rounded bg-rose-950/60 px-1.5 py-0.5 text-xs text-rose-200">Map</code> in
                Electron&apos;s main process—zero disk writes, zero <code className="text-rose-200">vault.enc</code> access.
              </p>

              <ul className="space-y-2.5 text-xs text-slate-300">
                <li className="flex items-start gap-2">
                  <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-rose-400" />
                  <span>
                    Hybrid Regex + Shannon Entropy Scanner (API keys, JWT, PEM, Aadhaar, PAN, UPI)
                  </span>
                </li>
                <li className="flex items-start gap-2">
                  <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-rose-400" />
                  <span>
                    Reversible <code className="text-rose-200">[TAG_N]</code> masking + Local Unmask or One-Way <code className="text-rose-200">[REDACTED]</code>
                  </span>
                </li>
                <li className="flex items-start gap-2">
                  <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-rose-400" />
                  <span>
                    Instant <strong>Nuke Session</strong> wipes RAM map &amp; resets all state
                  </span>
                </li>
              </ul>
            </div>

            <button
              type="button"
              disabled={loading || easyBusy}
              onClick={() => void handleHardModeClick()}
              className="mt-6 flex w-full cursor-pointer items-center justify-center gap-2 rounded-xl bg-rose-600 px-4 py-3 text-sm font-semibold text-white shadow-lg shadow-rose-950/50 transition hover:bg-rose-500 active:scale-[0.99] disabled:cursor-wait disabled:opacity-60"
            >
              <Flame className="h-4 w-4" />
              {loading ? 'Initializing RAM Firewall...' : 'Enter Hard Mode (Zero-Trace Burn)'}
            </button>
          </div>
        </div>

        <p className="mt-6 text-center text-xs text-slate-500">
          Security Guarantee: Renderer runs with <code className="text-slate-400">contextIsolation: true</code>,{' '}
          <code className="text-slate-400">nodeIntegration: false</code>, and <code className="text-slate-400">sandbox: true</code>.
          Zero telemetry or localStorage secret persistence.
        </p>
      </div>
    </div>
  );
}
