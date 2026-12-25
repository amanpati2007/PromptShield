import type {
  Finding,
  MaskingMode,
  SecretCategory,
  Severity,
  SupportedFileFormat,
  UnmaskResult,
} from '../types';
import { findHighEntropyCandidates } from './entropy';
import { REGEX_DETECTORS } from './patterns';
import { computeRiskScore } from './riskScore';

interface RawCandidateSpan {
  start: number;
  end: number;
  rawValue: string;
  category: SecretCategory;
  label: string;
  severity: Severity;
  priority: number;
  confidence: 'high' | 'medium';
  detector: 'regex' | 'entropy';
  entropy?: number;
  metadata?: { verhoeffValid?: boolean };
}

export interface TokenAllocator {
  assignToken(rawValue: string, category: SecretCategory): string;
}

export interface EngineScanOptions {
  text: string;
  maskingMode: MaskingMode;
  allocator: TokenAllocator;
  sourceKind?: 'prompt' | 'file';
  fileName?: string;
  fileFormat?: SupportedFileFormat;
}

/**
 * Generates a truncated safe preview so raw full secrets are never displayed
 * in FindingsPanel or metadata views (e.g. `sk-proj-...9x2A`).
 */
export function truncateSecretPreview(
  rawValue: string,
  category: SecretCategory,
): string {
  if (category === 'PRIVATE_KEY') {
    const firstLineEnd = rawValue.indexOf('\n');
    const header = (firstLineEnd > 0 ? rawValue.slice(0, firstLineEnd) : rawValue.slice(0, 32)).trim();
    return `${header.slice(0, 28)}...`;
  }

  const clean = rawValue.replace(/\s+/g, ' ').trim();
  const len = clean.length;

  if (len <= 6) {
    return '••••';
  }
  if (len <= 14) {
    return `${clean.slice(0, 2)}•••${clean.slice(-2)}`;
  }
  if (len <= 24) {
    return `${clean.slice(0, 4)}...${clean.slice(-4)}`;
  }
  return `${clean.slice(0, 7)}...${clean.slice(-4)}`;
}

/**
 * Creates a standalone ephemeral TokenAllocator (useful for tests or non-session dry runs).
 */
export function createEphemeralAllocator(): TokenAllocator & {
  tokenToRaw: Map<string, string>;
  rawToToken: Map<string, string>;
} {
  const tokenToRaw = new Map<string, string>();
  const rawToToken = new Map<string, string>();
  const counters = new Map<SecretCategory, number>();

  return {
    tokenToRaw,
    rawToToken,
    assignToken(rawValue: string, category: SecretCategory): string {
      const existing = rawToToken.get(rawValue);
      if (existing) {
        return existing;
      }
      const nextNum = (counters.get(category) ?? 0) + 1;
      counters.set(category, nextNum);
      const token = `[${category}_${nextNum}]`;
      rawToToken.set(rawValue, token);
      tokenToRaw.set(token, rawValue);
      return token;
    },
  };
}

function collectCandidates(text: string): RawCandidateSpan[] {
  const candidates: RawCandidateSpan[] = [];

  for (const spec of REGEX_DETECTORS) {
    const regex = spec.createRegex();
    let match: RegExpExecArray | null;
    while ((match = regex.exec(text)) !== null) {
      const rawValue = match[0];
      if (!rawValue) {
        regex.lastIndex++;
        continue;
      }
      const check = spec.validate
        ? spec.validate(rawValue, text, match.index)
        : { valid: true };
      if (!check.valid) continue;

      candidates.push({
        start: match.index,
        end: match.index + rawValue.length,
        rawValue,
        category: spec.category,
        label: spec.label,
        severity: spec.severity,
        priority: spec.priority,
        confidence: 'high',
        detector: 'regex',
        metadata:
          check.verhoeffValid !== undefined
            ? { verhoeffValid: check.verhoeffValid }
            : undefined,
      });
    }
  }

  for (const ent of findHighEntropyCandidates(text)) {
    candidates.push({
      start: ent.start,
      end: ent.end,
      rawValue: ent.value,
      category: 'HIGH_ENTROPY_SECRET',
      label: 'High-Entropy Secret',
      severity: 'high',
      priority: 50,
      confidence: ent.isSecretContext ? 'high' : 'medium',
      detector: 'entropy',
      entropy: ent.entropy,
    });
  }

  return candidates;
}

function resolveOverlaps(candidates: RawCandidateSpan[]): RawCandidateSpan[] {
  // Rank by priority desc, then span length desc, then earliest position
  const ranked = [...candidates].sort((a, b) => {
    if (b.priority !== a.priority) return b.priority - a.priority;
    const lenDiff = b.end - b.start - (a.end - a.start);
    if (lenDiff !== 0) return lenDiff;
    return a.start - b.start;
  });

  const accepted: RawCandidateSpan[] = [];
  for (const cand of ranked) {
    const overlaps = accepted.some(
      (existing) => cand.start < existing.end && cand.end > existing.start,
    );
    if (!overlaps) {
      accepted.push(cand);
    }
  }

  // Return in ascending document order for clean left-to-right text replacement
  return accepted.sort((a, b) => a.start - b.start);
}

export function runScannerEngine(options: EngineScanOptions) {
  const { text, maskingMode, allocator } = options;
  const resolved = resolveOverlaps(collectCandidates(text));

  const findings: Finding[] = [];
  const categoryCounts: Partial<Record<SecretCategory, number>> = {};
  const chunks: string[] = [];
  let cursor = 0;

  resolved.forEach((span, idx) => {
    chunks.push(text.slice(cursor, span.start));

    const token =
      maskingMode === 'reversible'
        ? allocator.assignToken(span.rawValue, span.category)
        : '[REDACTED]';

    chunks.push(token);
    cursor = span.end;

    categoryCounts[span.category] = (categoryCounts[span.category] ?? 0) + 1;

    findings.push({
      id: `f_${idx + 1}_${span.start}`,
      category: span.category,
      label: span.label,
      severity: span.severity,
      start: span.start,
      end: span.end,
      token,
      preview: truncateSecretPreview(span.rawValue, span.category),
      confidence: span.confidence,
      detector: span.detector,
      entropy: span.entropy,
      metadata: span.metadata,
    });
  });

  chunks.push(text.slice(cursor));
  const maskedText = chunks.join('');
  const { riskScore, riskBand } = computeRiskScore(findings);

  return {
    maskedText,
    findings,
    riskScore,
    riskBand,
    categoryCounts,
  };
}

/**
 * Restores reversible tokens using a single exact regex pass (`/\[[A-Z0-9_]+_\d+\]/g`)
 * so `[TAG_1]` never collides with `[TAG_10]` and `$` patterns in secrets never interpolate.
 */
export function unmaskWithLookup(
  text: string,
  tokenToRaw: ReadonlyMap<string, string>,
): UnmaskResult {
  let restoredCount = 0;
  const unresolvedSet = new Set<string>();

  const unmaskedText = text.replace(/\[[A-Z0-9_]+_\d+\]/g, (token) => {
    const raw = tokenToRaw.get(token);
    if (raw !== undefined) {
      restoredCount++;
      return raw;
    }
    unresolvedSet.add(token);
    return token;
  });

  return {
    unmaskedText,
    restoredCount,
    unresolvedTokens: Array.from(unresolvedSet),
  };
}
