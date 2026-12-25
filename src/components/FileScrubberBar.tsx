import { useState, type DragEvent } from 'react';
import {
  FileCode2,
  FileUp,
  FolderOpen,
  Sparkles,
  Trash2,
} from 'lucide-react';
import type { MaskingMode } from '@shared/types';

const MAX_DROP_BYTES = 5 * 1024 * 1024;

interface FileScrubberBarProps {
  maskingMode: MaskingMode;
  activeFileName?: string;
  activeFileFormat?: string;
  busy: boolean;
  onOpenFileDialog: () => Promise<void>;
  onDropFileBytes: (fileName: string, bytes: Uint8Array) => Promise<void>;
  onLoadSample: (sampleText: string) => void;
  onClearEditor: () => void;
  onError: (message: string) => void;
}

const SAMPLE_PRESETS: { label: string; text: string }[] = [
  {
    label: 'Cloud & AI Keys + JWT',
    text: [
      'Debug this auth flow for root@localhost (vite@latest build):',
      'OPENAI_API_KEY=sk-proj-demoTestKey9182736455abcdef9x2A',
      'GITHUB_TOKEN=ghp_demoToken1234567890abcdefghijklmnopq',
      'GOOGLE_API_KEY=AIzaSyDemoFakeGoogleApiKey1234567890abc',
      'AWS_ACCESS_KEY_ID=AKIAIOSFODNN7EXAMPLE',
      'Authorization: Bearer eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJzdWIiOiIxMjM0NTY3ODkwIiwibmFtZSI6IkRldmVsb3BlciJ9.SflKxwRJSMeKKF2QT4fwpMeJf36POk6yJV_adQssw5c',
      'WEBHOOK_SECRET=9fK2mP8xQ4vL7nZ1wR6tY3bC5dH0jG',
    ].join('\n'),
  },
  {
    label: 'Indian PII (Aadhaar / PAN / UPI)',
    text: [
      'Customer KYC verification failed on node 10.42.88.19:',
      'Name: Aarav Sharma',
      'Email: aarav.sharma@example.com',
      'Aadhaar: 2345 6789 0123',
      'PAN: ABCDE1234F',
      'Primary UPI: aarav.sharma@okicici',
      'Backup UPI: 9876543210@ybl',
      'Dev host check: admin@localhost (do not flag as UPI)',
    ].join('\n'),
  },
  {
    label: 'Mixed .env + Private Key',
    text: [
      'NODE_ENV=production',
      `${'STRIPE_SECRET=sk_'}live_demoStripeKey9876543210zyxwvu`,
      'DB_URL=postgres://app:X9kL2mP8qR4vW7zN3bT6@192.168.10.45:5432/prod',
      'SIGNING_SECRET=aB3dE5fG7hJ9kL1mN3pQ5rS7tU9vW1xY',
      '-----BEGIN RSA PRIVATE KEY-----',
      'MIIEowIBAAKCAQEA7demoPrivateKeyMaterialForPromptShieldTestingOnly',
      '-----END RSA PRIVATE KEY-----',
    ].join('\n'),
  },
];

export function FileScrubberBar({
  activeFileName,
  activeFileFormat,
  busy,
  onOpenFileDialog,
  onDropFileBytes,
  onLoadSample,
  onClearEditor,
  onError,
}: FileScrubberBarProps) {
  const [dragging, setDragging] = useState(false);

  const handleDragOver = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.stopPropagation();
    if (!dragging) setDragging(true);
  };

  const handleDragLeave = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.stopPropagation();
    setDragging(false);
  };

  const handleDrop = async (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.stopPropagation();
    setDragging(false);

    const file = e.dataTransfer?.files?.[0];
    if (!file) return;

    if (file.size > MAX_DROP_BYTES) {
      onError(
        `File "${file.name}" exceeds the 5 MB in-memory safety limit.`,
      );
      return;
    }

    try {
      // Sandbox-safe IPC transfer via Uint8Array (avoids deprecated file.path)
      const buffer = await file.arrayBuffer();
      const bytes = new Uint8Array(buffer);
      await onDropFileBytes(file.name, bytes);
    } catch (err) {
      onError(
        err instanceof Error ? err.message : 'Failed to read dropped file.',
      );
    }
  };

  return (
    <div
      onDragOver={handleDragOver}
      onDragLeave={handleDragLeave}
      onDrop={(e) => void handleDrop(e)}
      className={`flex flex-wrap items-center justify-between gap-3 rounded-xl border px-4 py-2.5 transition ${
        dragging
          ? 'border-rose-400 bg-rose-950/35 shadow-inner shadow-rose-500/20'
          : 'border-slate-800 bg-[#0d1320]/90'
      }`}
    >
      <div className="flex flex-wrap items-center gap-2.5">
        <button
          type="button"
          disabled={busy}
          onClick={() => void onOpenFileDialog()}
          className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-800/90 px-3 py-1.5 text-xs font-medium text-slate-200 transition hover:border-slate-600 hover:bg-slate-800 disabled:opacity-50"
        >
          <FolderOpen className="h-3.5 w-3.5 text-rose-400" />
          <span>Scrub File (.env, .txt, .json, .csv)</span>
        </button>

        <div className="hidden items-center gap-1.5 text-xs text-slate-400 xl:flex">
          <FileUp className="h-3.5 w-3.5 text-slate-500" />
          <span>or drop file here (in-memory only, max 5 MB)</span>
        </div>

        {activeFileName && (
          <span className="inline-flex items-center gap-1.5 rounded-md border border-sky-500/30 bg-sky-500/10 px-2.5 py-1 text-xs font-medium text-sky-300">
            <FileCode2 className="h-3.5 w-3.5" />
            <span>{activeFileName}</span>
            {activeFileFormat && (
              <span className="rounded bg-sky-500/20 px-1 font-mono text-[10px] uppercase">
                .{activeFileFormat}
              </span>
            )}
          </span>
        )}
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <div className="flex items-center gap-1.5">
          <Sparkles className="h-3.5 w-3.5 text-amber-400" />
          <span className="text-[11px] font-medium text-slate-400">Samples:</span>
          {SAMPLE_PRESETS.map((sample) => (
            <button
              key={sample.label}
              type="button"
              onClick={() => onLoadSample(sample.text)}
              className="cursor-pointer rounded-md border border-slate-700/80 bg-slate-800/60 px-2 py-1 text-[11px] text-slate-300 transition hover:border-slate-600 hover:bg-slate-800 hover:text-white"
            >
              {sample.label}
            </button>
          ))}
        </div>

        <button
          type="button"
          onClick={onClearEditor}
          title="Clear workbench text only (keeps Hard Mode RAM vault active)"
          className="inline-flex cursor-pointer items-center gap-1 rounded-lg border border-slate-700/80 bg-slate-900 px-2.5 py-1.5 text-xs text-slate-300 transition hover:border-slate-600 hover:text-white"
        >
          <Trash2 className="h-3.5 w-3.5 text-slate-400" />
          <span>Clear Input</span>
        </button>
      </div>
    </div>
  );
}
