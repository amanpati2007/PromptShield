import { describe, expect, it } from 'vitest';
import {
  createEphemeralAllocator,
  runScannerEngine,
  truncateSecretPreview,
  unmaskWithLookup,
} from '@shared/scanner/engine';

describe('Masking Modes, Truncated Previews & Exact Local Unmasking', () => {
  it('reuses identical tokens for duplicate secrets in reversible mode and masks with [REDACTED] in one-way mode', () => {
    const text =
      'key1=sk-proj-demoTestKey9182736455abcdef9x2A and key2=sk-proj-demoTestKey9182736455abcdef9x2A';

    const allocator = createEphemeralAllocator();
    const reversible = runScannerEngine({
      text,
      maskingMode: 'reversible',
      allocator,
    });
    expect(reversible.maskedText).toBe('key1=[API_KEY_1] and key2=[API_KEY_1]');
    expect(allocator.tokenToRaw.size).toBe(1);

    const redactedAllocator = createEphemeralAllocator();
    const oneWay = runScannerEngine({
      text,
      maskingMode: 'redact',
      allocator: redactedAllocator,
    });
    expect(oneWay.maskedText).toBe('key1=[REDACTED] and key2=[REDACTED]');
    expect(redactedAllocator.tokenToRaw.size).toBe(0);
  });

  it('truncates secret previews safely so full raw values never leak to UI findings', () => {
    const apiKey = 'sk-proj-demoTestKey9182736455abcdef9x2A';
    const preview = truncateSecretPreview(apiKey, 'API_KEY');
    expect(preview).toBe('sk-proj...9x2A');
    expect(preview).not.toContain('demoTestKey');

    const panPreview = truncateSecretPreview('ABCDE1234F', 'PAN');
    expect(panPreview).toBe('AB•••4F');
    expect(panPreview).not.toBe('ABCDE1234F');
  });

  it('unmasks [TAG_1] and [TAG_10] without prefix collision and preserves $ characters verbatim', () => {
    const tokenMap = new Map<string, string>([
      ['[API_KEY_1]', 'sk-first-$&-secret'],
      ['[API_KEY_10]', 'sk-tenth-$$-secret'],
    ]);

    const aiReply =
      'Use [API_KEY_10] for staging, [API_KEY_1] for dev, and [API_KEY_99] if configured.';
    const res = unmaskWithLookup(aiReply, tokenMap);

    expect(res.restoredCount).toBe(2);
    expect(res.unresolvedTokens).toEqual(['[API_KEY_99]']);
    expect(res.unmaskedText).toBe(
      'Use sk-tenth-$$-secret for staging, sk-first-$&-secret for dev, and [API_KEY_99] if configured.',
    );
  });

  it('preserves valid JSON structure when scrubbing JSON payloads', () => {
    const jsonPayload = JSON.stringify(
      {
        service: 'payments',
        apiKey: 'sk-proj-demoTestKey9182736455abcdef9x2A',
        upi: 'shop@okicici',
        host: 'root@localhost',
      },
      null,
      2,
    );

    const allocator = createEphemeralAllocator();
    const res = runScannerEngine({
      text: jsonPayload,
      maskingMode: 'reversible',
      allocator,
      sourceKind: 'file',
      fileName: 'config.json',
      fileFormat: 'json',
    });

    const parsed = JSON.parse(res.maskedText) as Record<string, string>;
    expect(parsed.apiKey).toBe('[API_KEY_1]');
    expect(parsed.upi).toBe('[UPI_ID_1]');
    expect(parsed.host).toBe('root@localhost');
  });
});
