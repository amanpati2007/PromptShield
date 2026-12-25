import { describe, expect, it } from 'vitest';
import {
  createEphemeralAllocator,
  runScannerEngine,
} from '@shared/scanner/engine';
import { calculateShannonEntropy } from '@shared/scanner/entropy';
import { isValidVerhoeff } from '@shared/scanner/patterns';

function scan(text: string) {
  return runScannerEngine({
    text,
    maskingMode: 'reversible',
    allocator: createEphemeralAllocator(),
  });
}

describe('Hybrid Local Scanner Engine — Regex & Indian PII', () => {
  it('detects OpenAI, Stripe, GitHub, Google, AWS, and JWT secrets', () => {
    const payload = [
      'OPENAI=sk-proj-demoTestKey9182736455abcdef9x2A',
      `${'STRIPE=sk_'}live_demoStripeKey9876543210zyxwvu`,
      'GH=ghp_demoToken1234567890abcdefghijklmnopq',
      'GOOG=AIzaSyDemoFakeGoogleApiKey1234567890abc',
      'AWS=AKIAIOSFODNN7EXAMPLE',
      'JWT=eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJzdWIiOiIxMjM0NTY3ODkwIn0.SflKxwRJSMeKKF2QT4fwpMeJf36POk6yJV_adQssw5c',
    ].join('\n');

    const res = scan(payload);
    const categories = res.findings.map((f) => f.category);

    expect(categories).toContain('API_KEY');
    expect(categories).toContain('GITHUB_TOKEN');
    expect(categories).toContain('GOOGLE_KEY');
    expect(categories).toContain('AWS_KEY');
    expect(categories).toContain('JWT');
    expect(res.findings.filter((f) => f.category === 'API_KEY')).toHaveLength(2);
    expect(res.riskScore).toBe(100);
    expect(res.riskBand).toBe('CRITICAL');
  });

  it('detects multi-line PEM private key blocks as single PRIVATE_KEY spans', () => {
    const pem = [
      'config:',
      '-----BEGIN RSA PRIVATE KEY-----',
      'MIIEowIBAAKCAQEA7demoPrivateKeyMaterialForPromptShieldTestingOnly',
      'line2OfPrivateKeyDataWithHighEntropy1234567890ABCDEF',
      '-----END RSA PRIVATE KEY-----',
    ].join('\n');

    const res = scan(pem);
    expect(res.findings).toHaveLength(1);
    expect(res.findings[0].category).toBe('PRIVATE_KEY');
    expect(res.maskedText).toBe('config:\n[PRIVATE_KEY_1]');
  });

  it('detects Indian Aadhaar, PAN, and valid Indian UPI IDs while rejecting dev @localhost / @latest strings', () => {
    const input = [
      'Aadhaar spaced: 2345 6789 0123',
      'Aadhaar dashed: 9876-5432-1098',
      'Invalid leading zero: 0123 4567 8901',
      'PAN: ABCDE1234F',
      'UPI 1: aman.patel@okicici',
      'UPI 2: 9876543210@ybl',
      'UPI 3: merchant@paytm',
      'Dev strings: root@localhost and vite@latest and user@icici.com',
      'IP: 10.42.88.19 and version v1.2.3.4 and invalid 256.10.1.1',
    ].join('\n');

    const res = scan(input);
    const byCat = (cat: string) =>
      res.findings.filter((f) => f.category === cat);

    expect(byCat('AADHAAR')).toHaveLength(2);
    expect(byCat('PAN')).toHaveLength(1);
    expect(byCat('UPI_ID')).toHaveLength(3);
    expect(byCat('EMAIL')).toHaveLength(1);
    expect(byCat('IPV4')).toHaveLength(1);

    // Ensure root@localhost and vite@latest were NOT masked
    expect(res.maskedText).toContain('root@localhost');
    expect(res.maskedText).toContain('vite@latest');
    expect(res.maskedText).toContain('0123 4567 8901');
    expect(res.maskedText).toContain('v1.2.3.4');
    expect(res.maskedText).toContain('256.10.1.1');
  });

  it('validates Aadhaar Verhoeff checksums accurately', () => {
    // 234123412346 is a mathematically valid Verhoeff number starting with 2
    expect(isValidVerhoeff('2341 2341 2346')).toBe(true);
    expect(isValidVerhoeff('2345 6789 0123')).toBe(false);
  });

  it('detects unknown high-entropy secrets via Shannon entropy without flagging benign URLs or UUIDs', () => {
    const input = [
      'WEBHOOK_SECRET=9fK2mP8xQ4vL7nZ1wR6tY3bC5dH0jG',
      'ENDPOINT=https://api.example.com/v1/webhooks/receive',
      'REQUEST_ID=550e8400-e29b-41d4-a716-446655440000',
      'HANDLER=getAuthenticationMiddlewareConfig',
    ].join('\n');

    const res = scan(input);
    expect(calculateShannonEntropy('9fK2mP8xQ4vL7nZ1wR6tY3bC5dH0jG')).toBeGreaterThan(4);
    expect(res.findings).toHaveLength(1);
    expect(res.findings[0].category).toBe('HIGH_ENTROPY_SECRET');
    expect(res.findings[0].detector).toBe('entropy');
    expect(res.maskedText).toContain('https://api.example.com/v1/webhooks/receive');
    expect(res.maskedText).toContain('550e8400-e29b-41d4-a716-446655440000');
    expect(res.maskedText).toContain('getAuthenticationMiddlewareConfig');
  });

  it('returns riskScore 0 and LOW band when clean input has no findings', () => {
    const res = scan('Write a React component that sorts an array of numbers.');
    expect(res.findings).toHaveLength(0);
    expect(res.riskScore).toBe(0);
    expect(res.riskBand).toBe('LOW');
  });
});
