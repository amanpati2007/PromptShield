import { useState, type KeyboardEvent, type ReactNode } from 'react';
import {
  AlertCircle,
  Check,
  Copy,
  Download,
  Eye,
  Lock,
  Pencil,
  RefreshCw,
  ShieldCheck,
} from 'lucide-react';
import type { Finding, MaskingMode, ScanResult, Severity } from '@shared/types';

interface DiffWorkbenchProps {
  rawInput: string;
  onRawInputChange: (value: string) => void;
  maskingMode: MaskingMode;
  onMaskingModeChange: (mode: MaskingMode) => void;
  scanResult: ScanResult | null;
  scanning: boolean;
  onScanAndMask: () => Promise<void>;
  onSaveMasked: () => Promise<void>;
}

const SEVERITY_RAW_CLASSES: Record<Severity, string> = {
  critical: 'rounded bg-rose-500/25 px-0.5 text-rose-200 ring-1 ring-rose-500/50',
  high: 'rounded bg-amber-500/25 px-0.5 text-amber-200 ring-1 ring-amber-500/50',
  medium: 'rounded bg-sky-500/25 px-0.5 text-sky-200 ring-1 ring-sky-500/50',
};

const SEVERITY_TOKEN_CLASSES: Record<Severity, string> = {
  critical:
    'inline-block rounded border border-rose-500/50 bg-rose-500/20 px-1.5 py-0.5 font-semibold text-rose-200',
  high: 'inline-block rounded border border-amber-500/50 bg-amber-500/20 px-1.5 py-0.5 font-semibold text-amber-200',
  medium:
    'inline-block rounded border border-sky-500/50 bg-sky-500/20 px-1.5 py-0.5 font-semibold text-sky-200',
};

function renderHighlightedRaw(text: string, findings: Finding[]): ReactNode {
  if (findings.length === 0) {
    return text || <span className="text-slate-500">No text scanned yet.</span>;
  }
  const nodes: ReactNode[] = [];
  let cursor = 0;

  findings.forEach((finding, idx) => {
    if (finding.start > cursor) {
      nodes.push(text.slice(cursor, finding.start));
    }
    nodes.push(
      <mark
        key={`${finding.id}_${idx}`}
        title={`${finding.label} (${finding.token})`}
        className={SEVERITY_RAW_CLASSES[finding.severity]}
      >
        {text.slice(finding.start, finding.end)}
      </mark>,
    );
    cursor = finding.end;
  });

  if (cursor < text.length) {
    nodes.push(text.slice(cursor));
  }
  return nodes;
}

function renderHighlightedMasked(text: string, findings: Finding[]): ReactNode {
  if (!scanHasText(text)) {
    return (
      <span className="text-slate-500">
        Masked output will appear here after you click &ldquo;Scan &amp; Mask&rdquo;.
      </span>
    );
  }
  if (findings.length === 0) {
    return text;
  }

  // Reconstruct masked view directly from original spans using findings' positions
  // Wait: maskedText can be tokenized cleanly with findings aligned against rawText!
  const nodes: ReactNode[] = [];
  let rawCursor = 0;

  // Use rawText from scanResult? Actually pass scanResult.rawText when synced;
  // fallback to plain token highlighting when rawText isn't passed directly.
  const tokenSeverity = new Map<string, Severity>();
  for (const f of findings) {
    tokenSeverity.set(f.token, f.severity);
  }

  const parts = text.split(/(\[[A-Z0-9_]+_\d+\]|\[REDACTED\])/g);
  parts.forEach((part, idx) => {
    if (!part) return;
    if (part === '[REDACTED]') {
      nodes.push(
        <span
          key={`tok_${idx}`}
          className="inline-block rounded border border-rose-500/50 bg-rose-500/20 px-1.5 py-0.5 font-semibold text-rose-200"
        >
          {part}
        </span>,
      );
      return;
    }
    const sev = tokenSeverity.get(part);
    if (sev) {
      nodes.push(
        <span key={`tok_${idx}`} className={SEVERITY_TOKEN_CLASSES[sev]}>
          {part}
        </span>,
      );
      return;
    }
    nodes.push(part);
    rawCursor += part.length;
  });

  void rawCursor;
  return nodes;
}

function scanHasText(text: string): boolean {
  return text.length > 0;
}

export function DiffWorkbench({
  rawInput,
  onRawInputChange,
  maskingMode,
  onMaskingModeChange,
  scanResult,
  scanning,
  onScanAndMask,
  onSaveMasked,
}: DiffWorkbenchProps) {
  const [rawViewMode, setRawViewMode] = useState<'edit' | 'highlight'>('edit');
  const [copied, setCopied] = useState(false);

  const isSynced =
    scanResult !== null &&
    scanResult.rawText === rawInput &&
    scanResult.maskingMode === maskingMode;

  const isModified = rawInput.length > 0 && !isSynced;

  const handleKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
      e.preventDefault();
      void onScanAndMask();
    }
  };

  const handleCopyMasked = async () => {
    if (!scanResult?.maskedText) return;
    await navigator.clipboard.writeText(scanResult.maskedText);
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  };

  return (
    <section className="flex min-h-0 flex-1 flex-col gap-3">
      {/* Workbench Action & Strategy Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-800 bg-[#0d1320] px-4 py-2.5">
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-xs font-medium text-slate-400">Masking Mode:</span>
          <div className="inline-flex rounded-lg border border-slate-700/80 bg-slate-900/90 p-0.5">
            <button
              type="button"
              onClick={() => onMaskingModeChange('reversible')}
              className={`inline-flex cursor-pointer items-center gap-1.5 rounded-md px-3 py-1 text-xs font-medium transition ${
                maskingMode === 'reversible'
                  ? 'bg-sky-500/20 text-sky-200 ring-1 ring-sky-500/40'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              <RefreshCw className="h-3 w-3" />
              <span>Reversible ([TAG_N])</span>
            </button>
            <button
              type="button"
              onClick={() => onMaskingModeChange('redact')}
              className={`inline-flex cursor-pointer items-center gap-1.5 rounded-md px-3 py-1 text-xs font-medium transition ${
                maskingMode === 'redact'
                  ? 'bg-rose-500/20 text-rose-200 ring-1 ring-rose-500/40'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              <Lock className="h-3 w-3" />
              <span>One-Way ([REDACTED])</span>
            </button>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          {isModified && (
            <span className="inline-flex items-center gap-1.5 rounded-md border border-amber-500/35 bg-amber-500/10 px-2.5 py-1 text-[11px] font-medium text-amber-300">
              <AlertCircle className="h-3.5 w-3.5" />
              Modified — click Scan &amp; Mask to commit
            </span>
          )}

          <button
            type="button"
            disabled={scanning || rawInput.length === 0}
            onClick={() => void onScanAndMask()}
            className="inline-flex cursor-pointer items-center gap-2 rounded-lg bg-emerald-600 px-4 py-1.5 text-xs font-semibold text-white shadow-sm shadow-emerald-950/50 transition hover:bg-emerald-500 active:scale-[0.99] disabled:cursor-not-allowed disabled:opacity-50"
          >
            <ShieldCheck className="h-4 w-4" />
            <span>{scanning ? 'Scanning...' : 'Scan & Mask'}</span>
            <kbd className="hidden rounded bg-emerald-700/80 px-1.5 py-0.5 font-mono text-[10px] text-emerald-100 sm:inline">
              Ctrl+Enter
            </kbd>
          </button>
        </div>
      </div>

      {/* Side-by-Side Raw vs Masked Diff Grid */}
      <div className="grid min-h-0 flex-1 grid-cols-1 gap-3 lg:grid-cols-2">
        {/* Raw Input Pane */}
        <div className="flex min-h-[320px] flex-col overflow-hidden rounded-xl border border-slate-800 bg-[#0b101b]">
          <div className="flex items-center justify-between border-b border-slate-800/90 bg-slate-900/60 px-3.5 py-2">
            <div className="flex items-center gap-2">
              <span className="h-2 w-2 rounded-full bg-rose-400" />
              <span className="text-xs font-semibold tracking-wider text-slate-200 uppercase">
                Raw Input
              </span>
              <span className="text-[11px] text-slate-500">
                ({rawInput.length.toLocaleString()} chars)
              </span>
            </div>

            <div className="inline-flex rounded-md border border-slate-700/80 bg-slate-900 p-0.5">
              <button
                type="button"
                onClick={() => setRawViewMode('edit')}
                className={`inline-flex cursor-pointer items-center gap-1 rounded px-2 py-0.5 text-[11px] font-medium transition ${
                  rawViewMode === 'edit'
                    ? 'bg-slate-700 text-white'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                <Pencil className="h-3 w-3" />
                Edit
              </button>
              <button
                type="button"
                disabled={!isSynced}
                onClick={() => setRawViewMode('highlight')}
                title={
                  isSynced
                    ? 'Inspect inline detected spans'
                    : 'Run Scan & Mask first to highlight detected spans'
                }
                className={`inline-flex cursor-pointer items-center gap-1 rounded px-2 py-0.5 text-[11px] font-medium transition disabled:cursor-not-allowed disabled:opacity-40 ${
                  rawViewMode === 'highlight' && isSynced
                    ? 'bg-rose-500/25 text-rose-200'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                <Eye className="h-3 w-3" />
                Highlights
              </button>
            </div>
          </div>

          {rawViewMode === 'highlight' && isSynced && scanResult ? (
            <div
              onClick={() => setRawViewMode('edit')}
              title="Click to edit raw text"
              className="flex-1 cursor-text overflow-auto p-4 font-mono text-[13px] leading-6 whitespace-pre-wrap break-words text-slate-200"
            >
              {renderHighlightedRaw(scanResult.rawText, scanResult.findings)}
            </div>
          ) : (
            <textarea
              value={rawInput}
              onChange={(e) => onRawInputChange(e.target.value)}
              onKeyDown={handleKeyDown}
              spellCheck={false}
              placeholder="Paste AI prompt, logs, JSON, or .env snippets here, or drop a file above — then click Scan & Mask (Ctrl+Enter)..."
              className="flex-1 resize-none bg-transparent p-4 font-mono text-[13px] leading-6 text-slate-100 placeholder:text-slate-600 focus:outline-none"
            />
          )}
        </div>

        {/* Masked Output Pane */}
        <div className="flex min-h-[320px] flex-col overflow-hidden rounded-xl border border-slate-800 bg-[#0b101b]">
          <div className="flex items-center justify-between border-b border-slate-800/90 bg-slate-900/60 px-3.5 py-2">
            <div className="flex items-center gap-2">
              <span className="h-2 w-2 rounded-full bg-emerald-400" />
              <span className="text-xs font-semibold tracking-wider text-slate-200 uppercase">
                Masked Output
              </span>
              {scanResult && (
                <span className="rounded bg-slate-800 px-1.5 py-0.5 text-[10px] font-medium text-slate-300">
                  {scanResult.findings.length} masked
                </span>
              )}
            </div>

            <div className="flex items-center gap-1.5">
              <button
                type="button"
                disabled={!scanResult?.maskedText}
                onClick={() => void handleCopyMasked()}
                className="inline-flex cursor-pointer items-center gap-1 rounded-md border border-slate-700 bg-slate-800/90 px-2.5 py-1 text-[11px] font-medium text-slate-200 transition hover:bg-slate-700 disabled:cursor-not-allowed disabled:opacity-40"
              >
                {copied ? (
                  <>
                    <Check className="h-3 w-3 text-emerald-400" />
                    <span className="text-emerald-300">Copied</span>
                  </>
                ) : (
                  <>
                    <Copy className="h-3 w-3" />
                    <span>Copy Masked</span>
                  </>
                )}
              </button>

              <button
                type="button"
                disabled={!scanResult?.maskedText}
                onClick={() => void onSaveMasked()}
                className="inline-flex cursor-pointer items-center gap-1 rounded-md border border-slate-700 bg-slate-800/90 px-2.5 py-1 text-[11px] font-medium text-slate-200 transition hover:bg-slate-700 disabled:cursor-not-allowed disabled:opacity-40"
              >
                <Download className="h-3 w-3" />
                <span>Save Masked</span>
              </button>
            </div>
          </div>

          <div className="flex-1 overflow-auto p-4 font-mono text-[13px] leading-6 whitespace-pre-wrap break-words text-slate-200">
            {renderHighlightedMasked(
              scanResult?.maskedText ?? '',
              scanResult?.findings ?? [],
            )}
          </div>
        </div>
      </div>
    </section>
  );
}
