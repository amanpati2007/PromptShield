import crypto from 'node:crypto';
import QRCode from 'qrcode';

const BASE32_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
const TOTP_STEP_SECONDS = 30;
const TOTP_DIGITS = 6;

export function encodeBase32(bytes: Buffer): string {
  let bits = 0;
  let value = 0;
  let output = '';

  for (let i = 0; i < bytes.length; i++) {
    value = (value << 8) | bytes[i];
    bits += 8;

    while (bits >= 5) {
      output += BASE32_ALPHABET[(value >>> (bits - 5)) & 0x1f];
      bits -= 5;
    }
  }

  if (bits > 0) {
    output += BASE32_ALPHABET[(value << (5 - bits)) & 0x1f];
  }

  return output;
}

export function decodeBase32(input: string): Buffer {
  const cleaned = input.toUpperCase().replace(/[\s=-]+/g, '');
  if (!cleaned.length) {
    throw new Error('Base32 secret must not be empty.');
  }

  let bits = 0;
  let value = 0;
  const bytes: number[] = [];

  for (let i = 0; i < cleaned.length; i++) {
    const idx = BASE32_ALPHABET.indexOf(cleaned[i]);
    if (idx === -1) {
      throw new Error(`Invalid Base32 character at position ${i}.`);
    }
    value = (value << 5) | idx;
    bits += 5;

    if (bits >= 8) {
      bytes.push((value >>> (bits - 8)) & 0xff);
      bits -= 8;
    }
  }

  return Buffer.from(bytes);
}

/**
 * Generates a 160-bit (20-byte) random Base32 secret for RFC 6238 TOTP.
 */
export function generateTotpSecret(numBytes = 20): string {
  return encodeBase32(crypto.randomBytes(numBytes));
}

export function generateTotpForCounter(
  secretBytes: Buffer,
  counter: number | bigint,
  digits = TOTP_DIGITS,
): string {
  const counterBuf = Buffer.alloc(8);
  counterBuf.writeBigUInt64BE(BigInt(counter), 0);

  const hmac = crypto.createHmac('sha1', secretBytes).update(counterBuf).digest();
  const offset = hmac[hmac.length - 1] & 0x0f;
  const binary =
    ((hmac[offset] & 0x7f) << 24) |
    ((hmac[offset + 1] & 0xff) << 16) |
    ((hmac[offset + 2] & 0xff) << 8) |
    (hmac[offset + 3] & 0xff);

  const otp = binary % 10 ** digits;
  return otp.toString().padStart(digits, '0');
}

export function generateTotpCode(
  secretBase32: string,
  timestampMs = Date.now(),
  stepSeconds = TOTP_STEP_SECONDS,
  digits = TOTP_DIGITS,
): string {
  const secretBytes = decodeBase32(secretBase32);
  try {
    const counter = Math.floor(timestampMs / 1000 / stepSeconds);
    return generateTotpForCounter(secretBytes, counter, digits);
  } finally {
    secretBytes.fill(0);
  }
}

/**
 * Verifies a 6-digit RFC 6238 TOTP code with ±1 step (±30s) drift tolerance
 * using constant-time comparison across all evaluated windows.
 */
export function verifyTotpCode(
  secretBase32: string,
  candidateCode: string,
  timestampMs = Date.now(),
  window = 1,
  stepSeconds = TOTP_STEP_SECONDS,
  digits = TOTP_DIGITS,
): boolean {
  const normalized = candidateCode.trim();
  if (!new RegExp(`^\\d{${digits}}$`).test(normalized)) {
    return false;
  }

  let secretBytes: Buffer;
  try {
    secretBytes = decodeBase32(secretBase32);
  } catch {
    return false;
  }

  const candidateBuf = Buffer.from(normalized, 'ascii');
  const currentCounter = Math.floor(timestampMs / 1000 / stepSeconds);
  let matched = false;

  try {
    for (let offset = -window; offset <= window; offset++) {
      const counter = currentCounter + offset;
      if (counter < 0) continue;
      const expected = generateTotpForCounter(secretBytes, counter, digits);
      const expectedBuf = Buffer.from(expected, 'ascii');
      if (
        expectedBuf.length === candidateBuf.length &&
        crypto.timingSafeEqual(candidateBuf, expectedBuf)
      ) {
        matched = true;
      }
    }
  } finally {
    secretBytes.fill(0);
    candidateBuf.fill(0);
  }

  return matched;
}

export function buildOtpAuthUri(
  secretBase32: string,
  account = 'LocalVault',
  issuer = 'PromptShield',
): string {
  const label = `${encodeURIComponent(issuer)}:${encodeURIComponent(account)}`;
  const params = new URLSearchParams({
    secret: secretBase32,
    issuer,
    algorithm: 'SHA1',
    digits: String(TOTP_DIGITS),
    period: String(TOTP_STEP_SECONDS),
  });
  return `otpauth://totp/${label}?${params.toString()}`;
}

export async function generateTotpQrDataUrl(otpauthUri: string): Promise<string> {
  return QRCode.toDataURL(otpauthUri, {
    width: 220,
    margin: 2,
    errorCorrectionLevel: 'M',
    color: {
      dark: '#0f172a',
      light: '#ffffff',
    },
  });
}
