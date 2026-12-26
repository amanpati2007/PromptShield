import { useState } from 'react';
import {
  Activity,
  Check,
  Copy,
  KeyRound,
  ShieldAlert,
  ShieldCheck,
  Unlock,
} from 'lucide-react';
import type {
  RiskBand,
  ScanResult,
  SessionStats,
  Severity,
  UnmaskResult,
} from '@shared/types';

interface FindingsPanelProps {
  scanResult: ScanResult | null;
  stats: SessionStats;
  unmaskInput: string;
  onUnmaskInputChange: (val: string) => void;
  unmaskResult: UnmaskResult | null;
  onUnmask: () => Promise<void>;
}

const BAND_STYLES: Record<RiskBand, string> = {
  LOW: 'border-emerald-500/40 bg-emerald-500/15 text-emerald-300',
  MODERATE: 'border-amber-500/40 bg-amber-500/15 text-amber-300',
  HIGH: 'border-orange-500/40 bg-orange-500/15 text-orange-300',
  CRITICAL: 'border-rose-500/50 bg-rose-500/20 text-rose-200',
};

const BAND_BAR_COLORS: Record<RiskBand, string> = {
  LOW: 'bg-emerald-500',
  MODERATE: 'bg-amber-400',
  HIGH: 'bg-orange-500',
  CRITICAL: 'bg-rose-500',
};

const SEVERITY_PILLS: Record<Severity, string> = {
  critical: 'border-rose-500/40 bg-rose-500/15 text-rose-300',
  high: 'border-amber-500/40 bg-amber-500/15 text-amber-300',
  medium: 'border-sky-500/40 bg-sky-500/15 text-sky-300',
};

export function FindingsPanel({
  scanResult,
  stats,
  unmaskInput,
  onUnmaskInputChange,
  unmaskResult,
  onUnmask,
}: FindingsPanelProps) {
  const [activeTab, setActiveTab] = useState<'findings' | 'unmask' | 'stats'>(
    'findings',
  );
  const [copiedUnmasked, setCopiedUnmasked] = useState(false);

  const riskScore = scanResult?.riskScore ?? 0;
  const riskBand: RiskBand = scanResult?.riskBand ?? 'LOW';
  const findings = scanResult?.findings ?? [];

  const handleCopyUnmasked = async () => {
    if (!unmaskResult?.unmaskedText) return;
    await navigator.clipboard.writeText(unmaskResult.unmaskedText);
    setCopiedUnmasked(true);
    setTimeout(() => setCopiedUnmasked(false), 1600);
  };

  return (
    <aside className="flex w-full shrink-0 flex-col overflow-hidden rounded-xl border border-slate-800 bg-[#0b101b] lg:w-[390px]">
      {/* Risk Score Header Card */}
      <div className="border-b border-slate-800 bg-slate-900/50 p-4">
        <div className="mb-2 flex items-center justify-between">
          <span className="text-xs font-semibold tracking-wider text-slate-400 uppercase">
            Privacy Risk Score
          </span>
          <span
            className={`rounded-full border px-2.5 py-0.5 text-[11px] font-bold tracking-wide ${BAND_STYLES[riskBand]}`}
          >
            {riskBand}
          </span>
        </div>

        <div className="mb-2 flex items-baseline justify-between">
          <div className="flex items-baseline gap-1">
            <span className="font-mono text-3xl font-bold text-slate-50">
              {riskScore}
            </span>
            <span className="text-xs text-slate-500">/ 100</span>
          </div>
          <span className="text-xs text-slate-400">
            {findings.length} finding{findings.length === 1 ? '' : 's'} in active scan
          </span>
        </div>

        <div className="h-2 w-full overflow-hidden rounded-full bg-slate-800">
          <div
            className={`h-full transition-all duration-300 ${BAND_BAR_COLORS[riskBand]}`}
            style={{ width: `${riskScore}%` }}
          />
        </div>
      </div>

      {/* Inspector Tabs */}
      <div className="grid grid-cols-3 border-b border-slate-800 bg-slate-900/30 text-xs font-medium">
        <button
          type="button"
          onClick={() => setActiveTab('findings')}
          className={`flex cursor-pointer items-center justify-center gap-1.5 border-b-2 px-2 py-2.5 transition ${
            activeTab === 'findings'
              ? 'border-rose-500 text-white'
              : 'border-transparent text-slate-400 hover:text-slate-200'
          }`}
        >
          <ShieldAlert className="h-3.5 w-3.5" />
          <span>Findings ({findings.length})</span>
        </button>

        <button
          type="button"
          onClick={() => setActiveTab('unmask')}
          className={`flex cursor-pointer items-center justify-center gap-1.5 border-b-2 px-2 py-2.5 transition ${
            activeTab === 'unmask'
              ? 'border-sky-400 text-white'
              : 'border-transparent text-slate-400 hover:text-slate-200'
          }`}
        >
          <Unlock className="h-3.5 w-3.5" />
          <span>Local Unmask</span>
        </button>

        <button
          type="button"
          onClick={() => setActiveTab('stats')}
          className={`flex cursor-pointer items-center justify-center gap-1.5 border-b-2 px-2 py-2.5 transition ${
            activeTab === 'stats'
              ? 'border-emerald-400 text-white'
              : 'border-transparent text-slate-400 hover:text-slate-200'
          }`}
        >
          <Activity className="h-3.5 w-3.5" />
          <span>Stats</span>
        </button>
      </div>

      {/* Tab Body */}
      <div className="min-h-0 flex-1 overflow-y-auto p-3.5">
        {activeTab === 'findings' && (
          <div className="space-y-2.5">
            {findings.length === 0 ? (
              <div className="flex flex-col items-center justify-center rounded-xl border border-dashed border-slate-800 px-4 py-10 text-center">
                <ShieldCheck className="mb-2 h-8 w-8 text-emerald-500/70" />
                <p className="text-sm font-medium text-slate-300">
                  {scanResult ? 'No Secrets Detected' : 'Ready to Scan'}
                </p>
                <p className="mt-1 text-xs text-slate-500">
                  {scanResult
                    ? 'This payload cleared all regex & Shannon entropy checks.'
                    : 'Paste text or drop a file and run Scan & Mask.'}
                </p>
              </div>
            ) : (
              findings.map((finding) => (
                <div
                  key={finding.id}
                  className="rounded-xl border border-slate-800/90 bg-slate-900/65 p-3"
                >
                  <div className="mb-1.5 flex items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-slate-100">
                      {finding.label}
                    </span>
                    <span
                      className={`rounded border px-1.5 py-0.5 text-[10px] font-semibold uppercase ${SEVERITY_PILLS[finding.severity]}`}
                    >
                      {finding.severity}
                    </span>
                  </div>

                  <div className="mb-2 flex flex-wrap items-center gap-1.5 font-mono text-[11px]">
                    <span className="rounded bg-slate-800 px-1.5 py-0.5 text-sky-300">
                      {finding.token}
                    </span>
                    <span className="rounded bg-slate-950/90 px-1.5 py-0.5 text-slate-400">
                      {finding.preview}
                    </span>
                  </div>

                  <div className="flex items-center justify-between text-[11px] text-slate-500">
                    <span>
                      Detector:{' '}
                      <strong className="font-medium text-slate-300">
                        {finding.detector === 'entropy'
                          ? `Shannon (H=${finding.entropy?.toFixed(2) ?? '?'})`
                          : 'Pattern'}
                      </strong>
                    </span>
                    {finding.metadata?.verhoeffValid !== undefined && (
                      <span
                        className={
                          finding.metadata.verhoeffValid
                            ? 'text-emerald-400'
                            : 'text-amber-400'
                        }
                      >
                        {finding.metadata.verhoeffValid
                          ? 'Verhoeff valid'
                          : 'Format match'}
                      </span>
                    )}
                  </div>
                </div>
              ))
            )}
          </div>
        )}

        {activeTab === 'unmask' && (
          <div className="flex flex-col gap-3">
            <p className="text-xs leading-relaxed text-slate-400">
              Paste an AI assistant&apos;s reply containing tokens like{' '}
              <code className="rounded bg-slate-800 px-1 text-sky-300">
                [API_KEY_1]
              </code>{' '}
              to restore original values locally from{' '}
              {stats.mode === 'easy'
                ? 'your unlocked Encrypted Vault.'
                : 'Main Process RAM.'}
            </p>

            <textarea
              value={unmaskInput}
              onChange={(e) => onUnmaskInputChange(e.target.value)}
              rows={5}
              spellCheck={false}
              placeholder="Paste AI response containing [TAG_N] placeholders..."
              className="w-full resize-y rounded-lg border border-slate-700/80 bg-slate-950/70 p-2.5 font-mono text-xs text-slate-200 placeholder:text-slate-600 focus:border-sky-500/60 focus:outline-none"
            />

            <button
              type="button"
              disabled={!unmaskInput.trim() || stats.secretsInRam === 0}
              onClick={() => void onUnmask()}
              className="inline-flex cursor-pointer items-center justify-center gap-1.5 rounded-lg bg-sky-600 px-3 py-2 text-xs font-semibold text-white transition hover:bg-sky-500 disabled:cursor-not-allowed disabled:opacity-50"
            >
              <KeyRound className="h-3.5 w-3.5" />
              <span>
                {stats.secretsInRam === 0
                  ? 'No Reversible Secrets in RAM'
                  : 'Unmask Locally from RAM'}
              </span>
            </button>

            {unmaskResult && (
              <div className="space-y-2 rounded-xl border border-slate-800 bg-slate-950/80 p-3">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-medium text-emerald-300">
                    Restored {unmaskResult.restoredCount} token(s)
                  </span>
                  <button
                    type="button"
                    onClick={() => void handleCopyUnmasked()}
                    className="inline-flex cursor-pointer items-center gap-1 rounded border border-slate-700 bg-slate-800 px-2 py-0.5 text-[11px] text-slate-200 hover:bg-slate-700"
                  >
                    {copiedUnmasked ? (
                      <>
                        <Check className="h-3 w-3 text-emerald-400" />
                        <span>Copied</span>
                      </>
                    ) : (
                      <>
                        <Copy className="h-3 w-3" />
                        <span>Copy</span>
                      </>
                    )}
                  </button>
                </div>

                {unmaskResult.unresolvedTokens.length > 0 && (
                  <p className="text-[11px] text-amber-300">
                    Unresolved tokens:{' '}
                    {unmaskResult.unresolvedTokens.join(', ')}
                  </p>
                )}

                <pre className="max-h-48 overflow-auto rounded-lg bg-slate-900 p-2.5 font-mono text-xs whitespace-pre-wrap break-words text-slate-200">
                  {unmaskResult.unmaskedText}
                </pre>
              </div>
            )}
          </div>
        )}

        {activeTab === 'stats' && (
          <div className="space-y-4">
            <div className="rounded-lg border border-slate-800 bg-slate-900/50 p-3 text-[11px] text-slate-400">
              Metadata-only telemetry. Raw secret strings are never recorded in
              event logs.
            </div>

            <div className="grid grid-cols-2 gap-2.5">
              <StatTile label="Secrets in RAM" value={stats.secretsInRam} />
              <StatTile label="Total Scans" value={stats.totalScans} />
              <StatTile label="Findings Caught" value={stats.totalFindingsCaught} />
              <StatTile label="Files Scrubbed" value={stats.filesScrubbed} />
            </div>

            <div>
              <h3 className="mb-2 text-[11px] font-semibold tracking-wider text-slate-400 uppercase">
                Category Breakdown
              </h3>
              {Object.keys(stats.categoryTotals).length === 0 ? (
                <p className="text-xs text-slate-500">No findings recorded yet.</p>
              ) : (
                <div className="flex flex-wrap gap-1.5">
                  {Object.entries(stats.categoryTotals).map(([cat, count]) => (
                    <span
                      key={cat}
                      className="rounded-md border border-slate-800 bg-slate-900 px-2 py-1 font-mono text-[11px] text-slate-300"
                    >
                      {cat}: <strong className="text-white">{count}</strong>
                    </span>
                  ))}
                </div>
              )}
            </div>

            <div>
              <h3 className="mb-2 text-[11px] font-semibold tracking-wider text-slate-400 uppercase">
                Session Audit Trail (Metadata Only)
              </h3>
              <div className="space-y-1.5">
                {stats.recentEvents.map((evt) => (
                  <div
                    key={evt.id}
                    className="flex items-center justify-between rounded-lg border border-slate-800/80 bg-slate-900/40 px-2.5 py-1.5 text-[11px]"
                  >
                    <div className="min-w-0 truncate">
                      <span className="mr-1.5 font-mono text-[10px] text-slate-500">
                        {new Date(evt.timestamp).toLocaleTimeString()}
                      </span>
                      <span className="font-medium text-slate-200">
                        {evt.action}
                      </span>
                      <span className="ml-1.5 text-slate-400">
                        ({evt.sourceLabel})
                      </span>
                    </div>
                    <span className="ml-2 shrink-0 font-mono text-slate-300">
                      {evt.findingCount} hit{evt.findingCount === 1 ? '' : 's'}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          </div>
        )}
      </div>
    </aside>
  );
}

function StatTile({ label, value }: { label: string; value: number }) {
  return (
    <div className="rounded-lg border border-slate-800 bg-slate-900/60 p-2.5">
      <div className="text-[11px] text-slate-400">{label}</div>
      <div className="mt-0.5 font-mono text-lg font-bold text-slate-100">
        {value}
      </div>
    </div>
  );
}
