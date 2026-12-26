import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Check,
  Copy,
  Eye,
  EyeOff,
  FileCode2,
  Search,
  Trash2,
  Vault,
  X,
} from 'lucide-react';
import type { SecretCategory, VaultEntryMetadata } from '@shared/types';

interface VaultDrawerProps {
  isOpen: boolean;
  entriesCount: number;
  onClose: () => void;
  onStatsUpdated: (
    entries: VaultEntryMetadata[],
    stats: import('@shared/types').SessionStats,
  ) => void;
}

const REVEAL_DURATION_SEC = 15;

export function VaultDrawer({
  isOpen,
  entriesCount,
  onClose,
  onStatsUpdated,
}: VaultDrawerProps) {
  const [entries, setEntries] = useState<VaultEntryMetadata[]>([]);
  const [loading, setLoading] = useState(false);
  const [drawerError, setDrawerError] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [categoryFilter, setCategoryFilter] = useState<SecretCategory | 'ALL'>(
    'ALL',
  );

  // Single-entry timed reveal state (Adjustment #4)
  const [revealed, setRevealed] = useState<{
    id: string;
    rawValue: string;
    secondsLeft: number;
  } | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const timerRef = useRef<ReturnType<typeof setInterval> | null>(null);

  const clearRevealState = () => {
    if (timerRef.current) {
      clearInterval(timerRef.current);
      timerRef.current = null;
    }
    setRevealed(null);
  };

  // Clear revealed secret & timer whenever drawer closes or unmounts
  useEffect(() => {
    if (!isOpen) {
      clearRevealState();
      return;
    }

    let cancelled = false;
    setLoading(true);
    setDrawerError(null);
    window.promptShield
      .listVaultEntries()
      .then((list) => {
        if (!cancelled) setEntries(list);
      })
      .catch((err) => {
        if (!cancelled) {
          setDrawerError(
            err instanceof Error ? err.message : 'Failed to load vault entries.',
          );
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [isOpen, entriesCount]);

  useEffect(() => {
    return () => {
      clearRevealState();
    };
  }, []);

  useEffect(() => {
    if (!isOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        clearRevealState();
        onClose();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [isOpen, onClose]);

  const categories = useMemo(() => {
    const set = new Set<SecretCategory>();
    for (const item of entries) set.add(item.category);
    return Array.from(set).sort();
  }, [entries]);

  const filteredEntries = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return entries.filter((entry) => {
      if (categoryFilter !== 'ALL' && entry.category !== categoryFilter) {
        return false;
      }
      if (!q) return true;
      return (
        entry.label.toLowerCase().includes(q) ||
        entry.token.toLowerCase().includes(q) ||
        entry.category.toLowerCase().includes(q) ||
        entry.preview.toLowerCase().includes(q) ||
        (entry.sourceFile?.toLowerCase().includes(q) ?? false)
      );
    });
  }, [entries, searchQuery, categoryFilter]);

  const handleReveal = async (id: string) => {
    if (revealed?.id === id) {
      clearRevealState();
      return;
    }

    clearRevealState();
    setDrawerError(null);
    try {
      const resp = await window.promptShield.revealVaultEntry(id);
      setRevealed({
        id: resp.id,
        rawValue: resp.rawValue,
        secondsLeft: REVEAL_DURATION_SEC,
      });

      timerRef.current = setInterval(() => {
        setRevealed((prev) => {
          if (!prev) return null;
          if (prev.secondsLeft <= 1) {
            if (timerRef.current) {
              clearInterval(timerRef.current);
              timerRef.current = null;
            }
            return null;
          }
          return { ...prev, secondsLeft: prev.secondsLeft - 1 };
        });
      }, 1000);
    } catch (err) {
      setDrawerError(
        err instanceof Error ? err.message : 'Unable to reveal secret.',
      );
    }
  };

  const handleCopy = async (id: string) => {
    setDrawerError(null);
    try {
      let secretToCopy =
        revealed?.id === id ? revealed.rawValue : undefined;
      if (secretToCopy === undefined) {
        const resp = await window.promptShield.revealVaultEntry(id);
        secretToCopy = resp.rawValue;
      }
      await navigator.clipboard.writeText(secretToCopy);
      secretToCopy = '';
      setCopiedId(id);
      setTimeout(() => {
        setCopiedId((cur) => (cur === id ? null : cur));
      }, 1600);
    } catch (err) {
      setDrawerError(
        err instanceof Error ? err.message : 'Failed to copy secret.',
      );
    }
  };

  const handleDelete = async (id: string) => {
    setDrawerError(null);
    if (revealed?.id === id) {
      clearRevealState();
    }
    try {
      const { entries: nextEntries, stats } =
        await window.promptShield.deleteVaultEntry(id);
      setEntries(nextEntries);
      onStatsUpdated(nextEntries, stats);
    } catch (err) {
      setDrawerError(
        err instanceof Error ? err.message : 'Failed to delete vault entry.',
      );
    }
  };

  const handleClose = () => {
    clearRevealState();
    onClose();
  };

  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 top-9 z-50 flex justify-end bg-black/60 backdrop-blur-xs">
      <div
        className="flex h-full w-full max-w-lg flex-col border-l border-sky-500/30 bg-[#0b111e] shadow-2xl"
        role="dialog"
        aria-label="Encrypted Vault Drawer"
      >
        {/* Header */}
        <div className="flex items-center justify-between border-b border-slate-800 bg-slate-900/80 px-5 py-4">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-lg border border-sky-500/40 bg-sky-500/15">
              <Vault className="h-4 w-4 text-teal-300" />
            </div>
            <div>
              <h2 className="text-sm font-bold text-slate-100">
                Encrypted Vault ({entries.length})
              </h2>
              <p className="text-[11px] text-slate-400">
                Stored in <code className="text-sky-300">vault.enc</code> • On-demand reveal auto-hides after 15s
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={handleClose}
            aria-label="Close Vault Drawer"
            className="cursor-pointer rounded-lg border border-slate-700 bg-slate-800 p-1.5 text-slate-300 hover:bg-slate-700 hover:text-white"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Search & Category Filters */}
        <div className="space-y-2.5 border-b border-slate-800/80 bg-slate-900/40 px-5 py-3">
          <div className="relative">
            <Search className="pointer-events-none absolute top-2.5 left-3 h-3.5 w-3.5 text-slate-500" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search by label, token ([API_KEY_1]), category, or file..."
              className="w-full rounded-lg border border-slate-700/90 bg-slate-950/80 py-2 pr-3 pl-9 text-xs text-slate-100 placeholder:text-slate-600 focus:border-sky-400 focus:outline-none"
            />
          </div>

          {categories.length > 0 && (
            <div className="flex flex-wrap gap-1.5">
              <button
                type="button"
                onClick={() => setCategoryFilter('ALL')}
                className={`cursor-pointer rounded-md border px-2 py-0.5 text-[11px] font-medium transition ${
                  categoryFilter === 'ALL'
                    ? 'border-sky-400/50 bg-sky-500/20 text-sky-200'
                    : 'border-slate-800 bg-slate-900 text-slate-400 hover:text-slate-200'
                }`}
              >
                All ({entries.length})
              </button>
              {categories.map((cat) => (
                <button
                  key={cat}
                  type="button"
                  onClick={() => setCategoryFilter(cat)}
                  className={`cursor-pointer rounded-md border px-2 py-0.5 font-mono text-[10px] transition ${
                    categoryFilter === cat
                      ? 'border-teal-400/50 bg-teal-500/20 text-teal-200'
                      : 'border-slate-800 bg-slate-900 text-slate-400 hover:text-slate-200'
                  }`}
                >
                  {cat}
                </button>
              ))}
            </div>
          )}
        </div>

        {/* Entries List */}
        <div className="min-h-0 flex-1 space-y-2.5 overflow-y-auto p-5">
          {drawerError && (
            <div className="rounded-lg border border-rose-500/40 bg-rose-950/40 px-3 py-2 text-xs text-rose-200">
              {drawerError}
            </div>
          )}

          {loading ? (
            <p className="py-10 text-center text-xs text-slate-400">
              Loading decrypted vault index...
            </p>
          ) : filteredEntries.length === 0 ? (
            <div className="rounded-xl border border-dashed border-slate-800 px-4 py-12 text-center">
              <Vault className="mx-auto mb-2 h-8 w-8 text-sky-500/60" />
              <p className="text-sm font-medium text-slate-300">
                {entries.length === 0
                  ? 'No secrets saved in vault yet'
                  : 'No matching vault entries'}
              </p>
              <p className="mt-1 text-xs text-slate-500">
                {entries.length === 0
                  ? 'Run Scan & Mask in Reversible mode to store entries securely in vault.enc.'
                  : 'Try clearing the search query or category filter.'}
              </p>
            </div>
          ) : (
            filteredEntries.map((entry) => {
              const isRevealed = revealed?.id === entry.id;
              return (
                <div
                  key={entry.id}
                  data-testid={`vault-entry-${entry.token}`}
                  className="rounded-xl border border-slate-800 bg-slate-900/70 p-3.5"
                >
                  <div className="mb-2 flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="text-xs font-semibold text-slate-100">
                          {entry.label}
                        </span>
                        <span className="rounded bg-sky-500/20 px-1.5 py-0.5 font-mono text-[11px] text-sky-300">
                          {entry.token}
                        </span>
                      </div>
                      <div className="mt-1 flex flex-wrap items-center gap-2 text-[11px] text-slate-500">
                        <span>{new Date(entry.savedAt).toLocaleString()}</span>
                        {entry.sourceFile && (
                          <span className="inline-flex items-center gap-1 text-sky-300/80">
                            <FileCode2 className="h-3 w-3" />
                            {entry.sourceFile}
                          </span>
                        )}
                      </div>
                    </div>

                    <div className="flex shrink-0 items-center gap-1">
                      <button
                        type="button"
                        onClick={() => void handleReveal(entry.id)}
                        title={isRevealed ? 'Hide secret' : 'Reveal for 15s'}
                        className="inline-flex cursor-pointer items-center gap-1 rounded-md border border-slate-700 bg-slate-800 px-2 py-1 text-[11px] font-medium text-slate-200 hover:bg-slate-700"
                      >
                        {isRevealed ? (
                          <>
                            <EyeOff className="h-3 w-3 text-amber-300" />
                            <span>Hide</span>
                          </>
                        ) : (
                          <>
                            <Eye className="h-3 w-3 text-sky-300" />
                            <span>Reveal</span>
                          </>
                        )}
                      </button>

                      <button
                        type="button"
                        onClick={() => void handleCopy(entry.id)}
                        title="Copy secret value"
                        className="inline-flex cursor-pointer items-center gap-1 rounded-md border border-slate-700 bg-slate-800 px-2 py-1 text-[11px] font-medium text-slate-200 hover:bg-slate-700"
                      >
                        {copiedId === entry.id ? (
                          <>
                            <Check className="h-3 w-3 text-emerald-400" />
                            <span className="text-emerald-300">Copied</span>
                          </>
                        ) : (
                          <>
                            <Copy className="h-3 w-3" />
                            <span>Copy</span>
                          </>
                        )}
                      </button>

                      <button
                        type="button"
                        onClick={() => void handleDelete(entry.id)}
                        title="Delete entry from vault.enc"
                        className="inline-flex cursor-pointer items-center rounded-md border border-rose-500/35 bg-rose-950/50 p-1 text-rose-300 hover:bg-rose-900/60"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>

                  {isRevealed && revealed ? (
                    <div className="space-y-1.5 rounded-lg border border-amber-500/40 bg-amber-950/30 p-2.5">
                      <div className="flex items-center justify-between text-[10px] font-semibold text-amber-300 uppercase">
                        <span>Revealed Plaintext</span>
                        <span>Auto-hides in {revealed.secondsLeft}s</span>
                      </div>
                      <pre className="max-h-28 overflow-auto font-mono text-xs whitespace-pre-wrap break-all text-amber-100">
                        {revealed.rawValue}
                      </pre>
                    </div>
                  ) : (
                    <div className="flex items-center justify-between rounded-lg border border-slate-800/80 bg-slate-950/70 px-2.5 py-1.5 font-mono text-[11px]">
                      <span className="tracking-widest text-slate-500">
                        ••••••••••••
                      </span>
                      <span className="text-slate-400">{entry.preview}</span>
                    </div>
                  )}
                </div>
              );
            })
          )}
        </div>
      </div>
    </div>
  );
}
