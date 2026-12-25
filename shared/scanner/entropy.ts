export interface EntropyCandidate {
  start: number;
  end: number;
  value: string;
  entropy: number;
  isSecretContext: boolean;
}

const SECRET_KEY_HINT = /(?:secret|token|key|password|passwd|pwd|auth|bearer|credential|salt|webhook|signing|api_?secret|client_?secret)/i;
const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const URL_LIKE_REGEX = /^(?:https?|wss?|ftp|file):\/\//i;
const PATH_LIKE_REGEX = /^(?:[A-Za-z]:\\|\/(?:usr|var|etc|home|opt|tmp|src|dist|app|Users)\b|\.{1,2}\/)/;
const CONSTANT_SNAKE_REGEX = /^[A-Z][A-Z0-9_]{12,}$/;
const PURE_CAMEL_WORDS_REGEX = /^[a-z]+(?:[A-Z][a-z]+){2,}$/;

export function calculateShannonEntropy(value: string): number {
  if (!value.length) return 0;
  const counts = new Map<string, number>();
  for (let i = 0; i < value.length; i++) {
    const ch = value[i];
    counts.set(ch, (counts.get(ch) ?? 0) + 1);
  }
  let entropy = 0;
  const len = value.length;
  for (const count of counts.values()) {
    const p = count / len;
    entropy -= p * Math.log2(p);
  }
  return entropy;
}

function countCharClasses(value: string): {
  hasLower: boolean;
  hasUpper: boolean;
  hasDigit: boolean;
  hasSymbol: boolean;
  classCount: number;
} {
  const hasLower = /[a-z]/.test(value);
  const hasUpper = /[A-Z]/.test(value);
  const hasDigit = /\d/.test(value);
  const hasSymbol = /[^a-zA-Z0-9]/.test(value);
  const classCount = [hasLower, hasUpper, hasDigit, hasSymbol].filter(Boolean).length;
  return { hasLower, hasUpper, hasDigit, hasSymbol, classCount };
}

function isLikelyBenignToken(value: string): boolean {
  if (URL_LIKE_REGEX.test(value)) return true;
  if (PATH_LIKE_REGEX.test(value)) return true;
  if (UUID_REGEX.test(value)) return true;
  if (CONSTANT_SNAKE_REGEX.test(value)) return true;
  if (PURE_CAMEL_WORDS_REGEX.test(value)) return true;
  // Avoid matching long domain names or dotted package identifiers like com.example.service.module
  if (/^[a-z0-9-]+(?:\.[a-z0-9-]+){2,}$/i.test(value) && !/\d{4,}/.test(value)) {
    return true;
  }
  // Avoid flagging repeated padding or single-char runs
  if (/^(.)\1+$/.test(value)) return true;
  return false;
}

function hasSecretAssignmentContext(text: string, tokenStart: number): boolean {
  const lookbackStart = Math.max(0, tokenStart - 64);
  const preceding = text.slice(lookbackStart, tokenStart);
  const lastNewline = preceding.lastIndexOf('\n');
  const linePrefix = lastNewline >= 0 ? preceding.slice(lastNewline + 1) : preceding;

  if (/Bearer\s+["']?$/i.test(linePrefix)) return true;
  if (/Basic\s+["']?$/i.test(linePrefix)) return true;
  if (/[=:]\s*["']?$/.test(linePrefix) && SECRET_KEY_HINT.test(linePrefix)) return true;
  return false;
}

const URL_SPAN_REGEX = /\b(?:https?|wss?|ftp|file):\/\/[^\s"'`<>()[\]{}]+/gi;
const FILESYSTEM_PATH_SPAN_REGEX = /(?:[A-Za-z]:\\[^\s"'`<>|]+|(?:^|[\s"'=(])\/(?:usr|var|etc|home|opt|tmp|src|dist|app|Users|api|v\d+)\/[^\s"'`<>()[\]{}]+)/gm;

function collectExcludedRanges(text: string): Array<{ start: number; end: number }> {
  const ranges: Array<{ start: number; end: number }> = [];

  for (const regex of [URL_SPAN_REGEX, FILESYSTEM_PATH_SPAN_REGEX]) {
    regex.lastIndex = 0;
    let m: RegExpExecArray | null;
    while ((m = regex.exec(text)) !== null) {
      const full = m[0];
      // If a URL carries embedded user:password@host credentials, do not blank out the credential substring
      const atIdx = full.indexOf('@');
      const schemeIdx = full.indexOf('://');
      if (schemeIdx >= 0 && atIdx > schemeIdx) {
        const afterHostStart = m.index + atIdx + 1;
        ranges.push({ start: m.index, end: m.index + schemeIdx + 3 });
        ranges.push({ start: afterHostStart, end: m.index + full.length });
      } else {
        ranges.push({ start: m.index, end: m.index + full.length });
      }
    }
  }

  return ranges;
}

function overlapsExcludedRange(
  start: number,
  end: number,
  excluded: Array<{ start: number; end: number }>,
): boolean {
  return excluded.some((r) => start < r.end && end > r.start);
}

/**
 * Extracts unknown high-entropy strings (API tokens, webhook secrets, random passwords)
 * while guarding against common false positives in code, URLs, and English prose.
 */
export function findHighEntropyCandidates(text: string): EntropyCandidate[] {
  const candidates: EntropyCandidate[] = [];
  const excludedRanges = collectExcludedRanges(text);
  // Match contiguous token spans without quotes, whitespace, or structural delimiters
  const tokenRegex = /[A-Za-z0-9+/=_~!$@#%^&*-]{14,}/g;

  let match: RegExpExecArray | null;
  while ((match = tokenRegex.exec(text)) !== null) {
    const raw = match[0];
    const start = match.index;
    const end = start + raw.length;

    // Trim trailing '=' only when it looks like key=val without quotes (split on '=')
    if (raw.includes('=') && !raw.endsWith('=') && !raw.endsWith('==')) {
      const eqIdx = raw.indexOf('=');
      const rhs = raw.slice(eqIdx + 1);
      if (rhs.length >= 14) {
        const rhsStart = start + eqIdx + 1;
        const rhsEnd = rhsStart + rhs.length;
        if (!overlapsExcludedRange(rhsStart, rhsEnd, excludedRanges)) {
          evaluateCandidate(text, rhs, rhsStart, rhsEnd, candidates);
        }
      }
      continue;
    }

    if (overlapsExcludedRange(start, end, excludedRanges)) {
      continue;
    }

    evaluateCandidate(text, raw, start, end, candidates);
  }

  return candidates;
}

function evaluateCandidate(
  fullText: string,
  value: string,
  start: number,
  end: number,
  out: EntropyCandidate[],
): void {
  if (value.length < 14 || isLikelyBenignToken(value)) {
    return;
  }

  const isSecretContext = hasSecretAssignmentContext(fullText, start);
  const { hasDigit, hasSymbol, classCount } = countCharClasses(value);
  const isPureHex = /^[0-9a-fA-F]{24,}$/.test(value);

  if (!isSecretContext) {
    if (value.length < 20) return;
    if (!isPureHex && !hasDigit && !hasSymbol) return;
    if (!isPureHex && classCount < 3 && value.length < 28) return;
  } else {
    // Even in a secret key assignment, require meaningful diversity (avoid plain words like "changeme_placeholder")
    if (classCount < 2) return;
    if (!hasDigit && !hasSymbol && value.length < 20) return;
  }

  const entropy = calculateShannonEntropy(value);

  let threshold = 4.05;
  if (isPureHex) {
    threshold = isSecretContext ? 3.2 : 3.45;
  } else if (isSecretContext) {
    threshold = 3.5;
  } else if (value.length >= 32) {
    threshold = 3.85;
  }

  if (entropy >= threshold) {
    out.push({
      start,
      end,
      value,
      entropy: Number(entropy.toFixed(2)),
      isSecretContext,
    });
  }
}
