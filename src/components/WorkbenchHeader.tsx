import {
  Cpu,
  Flame,
  KeyRound,
  Lock,
  Shield,
  Vault,
  WifiOff,
} from 'lucide-react';
import type { SessionStats } from '@shared/types';

interface WorkbenchHeaderProps {
  stats: SessionStats;
  busy: boolean;
  onNukeSession: () => Promise<void>;
  onLockEasySession: () => Promise<void>;
  onOpenVaultDrawer: () => void;
}

export function WorkbenchHeader({
  stats,
  busy,
  onNukeSession,
  onLockEasySession,
  onOpenVaultDrawer,
}: WorkbenchHeaderProps) {
  const isEasy = stats.mode === 'easy';

  return (
    <header className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-800/90 bg-[#0b101b]/95 px-5 py-3">
      <div className="flex items-center gap-3">
        <div
          className={`flex h-9 w-9 items-center justify-center rounded-lg border ${
            isEasy
              ? 'border-sky-500/40 bg-sky-500/15'
              : 'border-rose-500/40 bg-rose-500/15'
          }`}
        >
          <Shield
            className={`h-4 w-4 ${isEasy ? 'text-sky-400' : 'text-rose-400'}`}
          />
        </div>
        <div>
          <div className="flex items-center gap-2">
            <span className="text-sm font-bold tracking-tight text-slate-100">
              PromptShield
            </span>
            {isEasy ? (
              <span className="inline-flex items-center gap-1.5 rounded-full border border-teal-500/40 bg-sky-500/15 px-2.5 py-0.5 text-[11px] font-semibold tracking-wide text-sky-200">
                <KeyRound className="h-3 w-3 text-teal-300" />
                ENCRYPTED VAULT • 2FA ACTIVE
              </span>
            ) : (
              <span className="inline-flex items-center gap-1.5 rounded-full border border-rose-500/40 bg-rose-500/15 px-2 py-0.5 text-[11px] font-semibold tracking-wide text-rose-300">
                <span className="h-1.5 w-1.5 rounded-full bg-rose-400" />
                HARD MODE • ZERO-TRACE RAM
              </span>
            )}
          </div>
          <p className="text-[11px] text-slate-400">
            {isEasy
              ? 'AES-256-GCM vault.enc active • Reversible tokens saved securely on Scan & Mask'
              : 'Zero disk writes • Reversible maps live strictly in Main Process RAM'}
          </p>
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-2.5">
        <div
          title="Outbound requests blocked at Electron session layer"
          className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-2.5 py-1.5 text-xs font-medium text-emerald-300"
        >
          <WifiOff className="h-3.5 w-3.5" />
          <span>Offline Enforced</span>
        </div>

        {isEasy ? (
          <>
            <button
              type="button"
              onClick={onOpenVaultDrawer}
              data-testid="open-vault-drawer-btn"
              className="inline-flex cursor-pointer items-center gap-2 rounded-lg border border-sky-500/45 bg-sky-950/60 px-3 py-1.5 text-xs font-semibold text-sky-100 transition hover:border-teal-400/60 hover:bg-sky-900/60"
            >
              <Vault className="h-3.5 w-3.5 text-teal-300" />
              <span>Vault</span>
              <span className="rounded bg-sky-500/30 px-1.5 py-0.5 font-mono text-sky-100">
                {stats.vaultEntryCount}
              </span>
            </button>

            <button
              type="button"
              disabled={busy}
              onClick={() => void onLockEasySession()}
              className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-teal-500/50 bg-gradient-to-r from-sky-600 to-teal-600 px-3 py-1.5 text-xs font-semibold text-white shadow-sm shadow-sky-950/50 transition hover:from-sky-500 hover:to-teal-500 active:scale-[0.98] disabled:opacity-60"
            >
              <Lock className="h-3.5 w-3.5" />
              <span>{busy ? 'Locking...' : 'Lock & Exit'}</span>
            </button>
          </>
        ) : (
          <>
            <div
              data-testid="secrets-in-ram-badge"
              className="inline-flex items-center gap-2 rounded-lg border border-rose-500/35 bg-rose-950/50 px-3 py-1.5 text-xs font-semibold text-rose-200"
            >
              <Cpu className="h-3.5 w-3.5 text-rose-400" />
              <span>Secrets in RAM:</span>
              <span className="rounded bg-rose-500/25 px-1.5 py-0.5 font-mono text-rose-100">
                {stats.secretsInRam}
              </span>
            </div>

            <button
              type="button"
              disabled={busy}
              onClick={() => void onNukeSession()}
              className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-rose-500/60 bg-rose-600 px-3 py-1.5 text-xs font-semibold text-white shadow-sm shadow-rose-950/60 transition hover:bg-rose-500 active:scale-[0.98] disabled:opacity-60"
            >
              <Flame className="h-3.5 w-3.5" />
              <span>{busy ? 'Wiping RAM...' : 'Nuke Session'}</span>
            </button>
          </>
        )}
      </div>
    </header>
  );
}
