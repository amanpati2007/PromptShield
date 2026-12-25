import { Cpu, Flame, Shield, WifiOff } from 'lucide-react';
import type { SessionStats } from '@shared/types';

interface WorkbenchHeaderProps {
  stats: SessionStats;
  nuking: boolean;
  onNukeSession: () => Promise<void>;
}

export function WorkbenchHeader({
  stats,
  nuking,
  onNukeSession,
}: WorkbenchHeaderProps) {
  return (
    <header className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-800/90 bg-[#0b101b]/95 px-5 py-3">
      <div className="flex items-center gap-3">
        <div className="flex h-9 w-9 items-center justify-center rounded-lg border border-rose-500/40 bg-rose-500/15">
          <Shield className="h-4 w-4 text-rose-400" />
        </div>
        <div>
          <div className="flex items-center gap-2">
            <span className="text-sm font-bold tracking-tight text-slate-100">
              PromptShield
            </span>
            <span className="inline-flex items-center gap-1.5 rounded-full border border-rose-500/40 bg-rose-500/15 px-2 py-0.5 text-[11px] font-semibold tracking-wide text-rose-300">
              <span className="h-1.5 w-1.5 rounded-full bg-rose-400" />
              HARD MODE • ZERO-TRACE RAM
            </span>
          </div>
          <p className="text-[11px] text-slate-400">
            Zero disk writes • Reversible maps live strictly in Main Process RAM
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
          disabled={nuking}
          onClick={() => void onNukeSession()}
          className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-rose-500/60 bg-rose-600 px-3 py-1.5 text-xs font-semibold text-white shadow-sm shadow-rose-950/60 transition hover:bg-rose-500 active:scale-[0.98] disabled:opacity-60"
        >
          <Flame className="h-3.5 w-3.5" />
          <span>{nuking ? 'Wiping RAM...' : 'Nuke Session'}</span>
        </button>
      </div>
    </header>
  );
}
