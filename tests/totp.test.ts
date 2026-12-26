import { describe, expect, it } from 'vitest';
import {
  buildOtpAuthUri,
  decodeBase32,
  encodeBase32,
  generateTotpCode,
  generateTotpQrDataUrl,
  generateTotpSecret,
  verifyTotpCode,
} from '../electron/security/totp';

describe('Offline RFC 6238 TOTP & QR Generation', () => {
  it('encodes and decodes Base32 secrets cleanly', () => {
    const raw = Buffer.from('12345678901234567890', 'ascii');
    const b32 = encodeBase32(raw);
    expect(b32).toBe('GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ');
    expect(decodeBase32(b32.toLowerCase()).equals(raw)).toBe(true);
    expect(decodeBase32('gezd gnbv-gy3t qojq gezd gnbv gy3t qojq').equals(raw)).toBe(
      true,
    );
  });

  it('matches RFC 6238 SHA-1 test vectors (6-digit truncation)', () => {
    // RFC 6238 Appendix B 20-byte ASCII secret "12345678901234567890"
    const rfcSecret = 'GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ';
    expect(generateTotpCode(rfcSecret, 59 * 1000)).toBe('287082');
    expect(generateTotpCode(rfcSecret, 1111111109 * 1000)).toBe('081804');
    expect(generateTotpCode(rfcSecret, 1234567890 * 1000)).toBe('005924');
  });

  it('accepts ±1 step (±30s) clock drift and rejects ±2 steps or malformed codes', () => {
    const secret = generateTotpSecret();
    const baseTimeMs = 1_700_000_010_000;

    const prevStepCode = generateTotpCode(secret, baseTimeMs - 30_000);
    const currStepCode = generateTotpCode(secret, baseTimeMs);
    const nextStepCode = generateTotpCode(secret, baseTimeMs + 30_000);
    const staleCode = generateTotpCode(secret, baseTimeMs - 60_000);
    const futureCode = generateTotpCode(secret, baseTimeMs + 60_000);

    expect(verifyTotpCode(secret, prevStepCode, baseTimeMs)).toBe(true);
    expect(verifyTotpCode(secret, currStepCode, baseTimeMs)).toBe(true);
    expect(verifyTotpCode(secret, nextStepCode, baseTimeMs)).toBe(true);
    expect(verifyTotpCode(secret, staleCode, baseTimeMs)).toBe(false);
    expect(verifyTotpCode(secret, futureCode, baseTimeMs)).toBe(false);
    expect(verifyTotpCode(secret, '12345', baseTimeMs)).toBe(false);
    expect(verifyTotpCode(secret, 'abcdef', baseTimeMs)).toBe(false);
  });

  it('builds otpauth URI and generates offline PNG Data URL QR code', async () => {
    const secret = 'JBSWY3DPEHPK3PXPJBSWY3DPEHPK3PXP';
    const uri = buildOtpAuthUri(secret);
    expect(uri).toContain('otpauth://totp/PromptShield:LocalVault');
    expect(uri).toContain(`secret=${secret}`);
    expect(uri).toContain('issuer=PromptShield');

    const dataUrl = await generateTotpQrDataUrl(uri);
    expect(dataUrl.startsWith('data:image/png;base64,')).toBe(true);
  });
});
