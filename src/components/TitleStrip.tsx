import { Shield, WifiOff } from 'lucide-react';
import type { SessionMode } from '@shared/types';

interface TitleStripProps {
  mode: SessionMode | null;
  active: boolean;
}

export function TitleStrip({ mode, active }: TitleStripProps) {
  const badge = !active
    ? {
        label: 'PRE-SESSION GATE',
        cls: 'border-slate-700/80 bg-slate-800/70 text-slate-300',
      }
    : mode === 'easy'
      ? {
          label: 'EASY MODE • ENCRYPTED VAULT',
          cls: 'border-sky-500/35 bg-sky-500/15 text-sky-200',
        }
      : {
          label: 'HARD MODE • ZERO-TRACE RAM',
          cls: 'border-rose-500/35 bg-rose-500/15 text-rose-200',
        };

  return (
    <div
      data-testid="window-title-strip"
      className="app-drag flex h-9 shrink-0 items-center justify-between border-b border-slate-800/80 bg-[#07090D] pr-[142px] pl-3.5 select-none"
    >
      <div className="flex items-center gap-2.5">
        <div
          className={`flex h-5 w-5 items-center justify-center rounded border ${
            !active
              ? 'border-sky-500/40 bg-sky-500/15'
              : mode === 'easy'
                ? 'border-teal-500/40 bg-teal-500/15'
                : 'border-rose-500/40 bg-rose-500/15'
          }`}
        >
          <Shield
            className={`h-3 w-3 ${
              !active
                ? 'text-sky-400'
                : mode === 'easy'
                  ? 'text-teal-300'
                  : 'text-rose-400'
            }`}
          />
        </div>
        <span className="text-xs font-semibold tracking-tight text-slate-200">
          PromptShield
        </span>
        <span
          className={`rounded border px-1.5 py-0.5 text-[10px] font-semibold tracking-wide ${badge.cls}`}
        >
          {badge.label}
        </span>
      </div>

      <div className="flex items-center gap-1.5 text-[10px] font-medium text-emerald-300/90">
        <WifiOff className="h-3 w-3" />
        <span className="hidden sm:inline">LOCAL • AIR-GAPPED</span>
      </div>
    </div>
  );
}
