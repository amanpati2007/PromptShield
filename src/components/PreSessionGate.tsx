import {
  Flame,
  KeyRound,
  Lock,
  Shield,
  ShieldAlert,
  ShieldCheck,
  WifiOff,
} from 'lucide-react';

interface PreSessionGateProps {
  onStartHardMode: () => Promise<void>;
  loading: boolean;
  justNuked: boolean;
  error: string | null;
}

export function PreSessionGate({
  onStartHardMode,
  loading,
  justNuked,
  error,
}: PreSessionGateProps) {
  return (
    <div className="workbench-grid relative flex min-h-full flex-col items-center justify-center overflow-y-auto px-6 py-10">
      <div className="pointer-events-none absolute inset-0 bg-radial from-rose-500/8 via-transparent to-transparent" />

      <div className="relative z-10 w-full max-w-5xl">
        {/* Top Trust Header */}
        <div className="mb-8 flex flex-col items-center text-center">
          <div className="mb-4 inline-flex items-center gap-2 rounded-full border border-emerald-500/25 bg-emerald-500/10 px-3.5 py-1 text-xs font-medium tracking-wide text-emerald-300">
            <WifiOff className="h-3.5 w-3.5" />
            <span>100% OFFLINE • ZERO NETWORK CALLS • ISOLATED IPC SANDBOX</span>
          </div>

          <div className="flex items-center gap-3">
            <div className="flex h-12 w-12 items-center justify-center rounded-xl border border-rose-500/35 bg-rose-500/15 shadow-lg shadow-rose-950/40">
              <Shield className="h-6 w-6 text-rose-400" />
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

        {error && (
          <div className="mb-6 rounded-xl border border-amber-500/40 bg-amber-950/40 px-4 py-3 text-sm text-amber-200">
            {error}
          </div>
        )}

        {/* Dual Mode Gate */}
        <div className="grid gap-6 md:grid-cols-2">
          {/* Easy Mode Card (Phase 2 Preview) */}
          <div className="relative flex flex-col justify-between rounded-2xl border border-sky-500/20 bg-slate-900/70 p-6 opacity-80 backdrop-blur">
            <div>
              <div className="mb-4 flex items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1.5 rounded-md border border-sky-400/30 bg-sky-500/10 px-2.5 py-1 text-xs font-semibold tracking-wider text-sky-300 uppercase">
                  <KeyRound className="h-3.5 w-3.5" />
                  Easy Mode
                </span>
                <span className="inline-flex items-center gap-1 rounded-full border border-slate-700 bg-slate-800/90 px-2.5 py-0.5 text-[11px] font-medium text-slate-300">
                  <Lock className="h-3 w-3 text-sky-400" />
                  Phase 2 — Vault &amp; 2FA Coming Next
                </span>
              </div>

              <h2 className="mb-2 text-xl font-semibold text-slate-100">
                Local Encrypted Vault
              </h2>
              <p className="mb-5 text-sm leading-relaxed text-slate-400">
                Persists reversible token mappings across sessions inside{' '}
                <code className="rounded bg-slate-800 px-1.5 py-0.5 text-xs text-sky-300">
                  vault.enc
                </code>{' '}
                using PBKDF2 + AES-256-GCM and local TOTP 2FA verification.
              </p>

              <ul className="space-y-2.5 text-xs text-slate-400">
                <li className="flex items-start gap-2">
                  <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-sky-400/80" />
                  <span>Master Passcode + offline 6-digit Authenticator TOTP unlock</span>
                </li>
                <li className="flex items-start gap-2">
                  <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-sky-400/80" />
                  <span>Vault Drawer for reviewing &amp; managing saved token mappings</span>
                </li>
                <li className="flex items-start gap-2">
                  <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-sky-400/80" />
                  <span>Locked in Phase 1 so zero unencrypted placeholders touch disk</span>
                </li>
              </ul>
            </div>

            <button
              type="button"
              disabled
              className="mt-6 flex w-full cursor-not-allowed items-center justify-center gap-2 rounded-xl border border-sky-500/20 bg-slate-800/70 px-4 py-3 text-sm font-medium text-slate-400"
            >
              <Lock className="h-4 w-4" />
              Available in Phase 2
            </button>
          </div>

          {/* Hard Mode Card (Active Phase 1) */}
          <div className="relative flex flex-col justify-between rounded-2xl border border-rose-500/45 bg-gradient-to-b from-slate-900/95 to-[#120b12]/95 p-6 shadow-xl shadow-rose-950/25">
            <div>
              <div className="mb-4 flex items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1.5 rounded-md border border-rose-500/40 bg-rose-500/15 px-2.5 py-1 text-xs font-semibold tracking-wider text-rose-300 uppercase">
                  <Flame className="h-3.5 w-3.5" />
                  Hard Mode
                </span>
                <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-500/35 bg-emerald-500/15 px-2.5 py-0.5 text-[11px] font-semibold text-emerald-300">
                  <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-emerald-400" />
                  Active • Phase 1 Ready
                </span>
              </div>

              <h2 className="mb-2 text-xl font-semibold text-white">
                Zero-Trace Burn (RAM-Only)
              </h2>
              <p className="mb-5 text-sm leading-relaxed text-slate-300">
                Maximum operational security. Secret mappings live strictly inside an
                in-memory <code className="rounded bg-rose-950/60 px-1.5 py-0.5 text-xs text-rose-200">Map</code> in
                Electron&apos;s main process—zero disk writes, zero temp files.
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
              disabled={loading}
              onClick={() => void onStartHardMode()}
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
