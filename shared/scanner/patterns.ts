import type { SecretCategory, Severity } from '../types';

export interface RegexDetectorSpec {
  category: SecretCategory;
  label: string;
  severity: Severity;
  priority: number;
  createRegex: () => RegExp;
  validate?: (
    match: string,
    fullText: string,
    startIndex: number,
  ) => { valid: boolean; verhoeffValid?: boolean };
}

/**
 * Curated NPCI / Indian bank PSP handles for UPI ID matching.
 * Restricting the post-@ suffix prevents false positives on strings like
 * `root@localhost`, `vite@latest`, or CSS/code decorators.
 */
export const KNOWN_UPI_HANDLES = [
  'okhdfcbank',
  'okicici',
  'okaxis',
  'oksbi',
  'okbizaxis',
  'ybl',
  'ibl',
  'axl',
  'paytm',
  'upi',
  'apl',
  'icici',
  'sbi',
  'hdfcbank',
  'kotak',
  'kotak811',
  'axisbank',
  'axisb',
  'axisgo',
  'fbl',
  'federal',
  'fifederal',
  'indus',
  'barodampay',
  'airtel',
  'airtelpaymentsbank',
  'jio',
  'jiopay',
  'freecharge',
  'pingpay',
  'waaxis',
  'wahdfcbank',
  'waicici',
  'wasbi',
  'sliceaxis',
  'jupiteraxis',
  'naviaxis',
  'niyoicici',
  'tapicici',
  'fam',
  'cred',
  'superyes',
  'timecosmos',
  'kmbl',
  'kbl',
  'idbi',
  'mahb',
  'cbin',
  'ucba',
  'sc',
  'rbl',
  'hsbc',
  'citi',
  'dbs',
  'kvb',
  'tmb',
  'cub',
  'sib',
  'ikwik',
  'payzapp',
  'postbank',
  'ippb',
  'aubank',
  'equitas',
  'bandhan',
  'ujjivan',
  'idfcbank',
  'idfc',
  'payu',
  'razorpay',
  'allbank',
  'andb',
  'corp',
  'denabank',
  'obc',
  'syndicate',
  'united',
  'vijb',
  'eazypay',
  'pockets',
  'kaypay',
  'abfspay',
  'bajaj',
  'pnb',
  'boi',
  'cnrb',
  'unionbank',
  'yesbank',
  'yesbankltd',
  'hdfc',
  'ptyes',
  'ptaxis',
  'pthdfc',
  'ptsbi',
  'shriramhdfcbank',
] as const;

const UPI_HANDLE_GROUP = KNOWN_UPI_HANDLES.join('|');

// Verhoeff checksum tables for 12-digit Indian Aadhaar verification
const VERHOEFF_D = [
  [0, 1, 2, 3, 4, 5, 6, 7, 8, 9],
  [1, 2, 3, 4, 0, 6, 7, 8, 9, 5],
  [2, 3, 4, 0, 1, 7, 8, 9, 5, 6],
  [3, 4, 0, 1, 2, 8, 9, 5, 6, 7],
  [4, 0, 1, 2, 3, 9, 5, 6, 7, 8],
  [5, 9, 8, 7, 6, 0, 4, 3, 2, 1],
  [6, 5, 9, 8, 7, 1, 0, 4, 3, 2],
  [7, 6, 5, 9, 8, 2, 1, 0, 4, 3],
  [8, 7, 6, 5, 9, 3, 2, 1, 0, 4],
  [9, 8, 7, 6, 5, 4, 3, 2, 1, 0],
];

const VERHOEFF_P = [
  [0, 1, 2, 3, 4, 5, 6, 7, 8, 9],
  [1, 5, 7, 6, 2, 8, 3, 0, 9, 4],
  [5, 8, 0, 3, 7, 9, 6, 1, 4, 2],
  [8, 9, 1, 6, 0, 4, 3, 5, 2, 7],
  [9, 4, 5, 3, 1, 2, 6, 8, 7, 0],
  [4, 2, 8, 6, 5, 7, 3, 9, 0, 1],
  [2, 7, 9, 3, 8, 0, 6, 4, 1, 5],
  [7, 0, 4, 6, 9, 1, 3, 2, 5, 8],
];

export function isValidVerhoeff(rawDigits: string): boolean {
  const digits = rawDigits.replace(/[\s-]/g, '');
  if (!/^[2-9]\d{11}$/.test(digits)) {
    return false;
  }
  let c = 0;
  for (let i = 0; i < digits.length; i++) {
    const digit = Number(digits[digits.length - 1 - i]);
    c = VERHOEFF_D[c][VERHOEFF_P[i % 8][digit]];
  }
  return c === 0;
}

export const REGEX_DETECTORS: RegexDetectorSpec[] = [
  {
    category: 'PRIVATE_KEY',
    label: 'Private Key Block',
    severity: 'critical',
    priority: 100,
    createRegex: () =>
      /-----BEGIN (?:[A-Z0-9 ]+ )?PRIVATE KEY-----[\s\S]*?-----END (?:[A-Z0-9 ]+ )?PRIVATE KEY-----/g,
  },
  {
    category: 'JWT',
    label: 'JSON Web Token (JWT)',
    severity: 'critical',
    priority: 92,
    createRegex: () => /\beyJ[A-Za-z0-9_-]{8,}\.eyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\b/g,
  },
  {
    category: 'GITHUB_TOKEN',
    label: 'GitHub Access Token',
    severity: 'critical',
    priority: 90,
    createRegex: () =>
      /\b(?:(?:ghp|gho|ghu|ghs|ghr)_[A-Za-z0-9]{36,}|github_pat_[A-Za-z0-9_]{22,})\b/g,
  },
  {
    category: 'API_KEY',
    label: 'OpenAI / Stripe Secret Key',
    severity: 'critical',
    priority: 88,
    createRegex: () =>
      /\b(?:sk-(?:proj|svcacct|admin|live|test)?-?[A-Za-z0-9_-]{20,}|(?:sk|rk)_(?:live|test)_[A-Za-z0-9]{16,})\b/g,
  },
  {
    category: 'GOOGLE_KEY',
    label: 'Google API Key',
    severity: 'critical',
    priority: 86,
    createRegex: () => /\bAIza[0-9A-Za-z_-]{35}\b/g,
  },
  {
    category: 'AWS_KEY',
    label: 'AWS Access Key ID',
    severity: 'critical',
    priority: 84,
    createRegex: () =>
      /\b(?:A3T[A-Z0-9]|AKIA|AGPA|AIDA|AROA|AIPA|ANPA|ANVA|ASIA)[A-Z0-9]{16}\b/g,
  },
  {
    category: 'AADHAAR',
    label: 'Indian Aadhaar Number',
    severity: 'high',
    priority: 76,
    createRegex: () =>
      /(?<![\d.])\b[2-9]\d{3}(?: \d{4} \d{4}|-\d{4}-\d{4}|\d{8})\b(?![\d.])/g,
    validate: (match: string, fullText: string, startIndex: number) => {
      // Do not falsely match the trailing 12 digits of a UUID (xxxxxxxx-xxxx-xxxx-xxxx-xxxxxxxxxxxx)
      const uuidLookback = fullText.slice(Math.max(0, startIndex - 24), startIndex + match.length);
      if (/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i.test(uuidLookback)) {
        return { valid: false };
      }
      return {
        valid: true,
        verhoeffValid: isValidVerhoeff(match),
      };
    },
  },
  {
    category: 'PAN',
    label: 'Indian PAN Card Number',
    severity: 'high',
    priority: 74,
    createRegex: () => /\b[A-Z]{5}[0-9]{4}[A-Z]\b/g,
  },
  {
    category: 'UPI_ID',
    label: 'Indian UPI ID',
    severity: 'medium',
    priority: 70,
    createRegex: () =>
      new RegExp(
        `\\b[a-zA-Z0-9][a-zA-Z0-9._-]{1,63}@(?:${UPI_HANDLE_GROUP})(?![a-zA-Z0-9._-])`,
        'gi',
      ),
  },
  {
    category: 'EMAIL',
    label: 'Email Address',
    severity: 'medium',
    priority: 65,
    createRegex: () => /\b[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}\b/g,
  },
  {
    category: 'IPV4',
    label: 'IPv4 Address',
    severity: 'medium',
    priority: 60,
    createRegex: () =>
      /(?<![\d.])\b(?:25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)(?:\.(?:25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)){3}\b(?![\d.])/g,
  },
];
