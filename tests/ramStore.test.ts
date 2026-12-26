import { describe, expect, it } from 'vitest';
import { HardModeRamStore } from '../electron/security/ramStore';
import {
  MAX_FILE_BYTES,
  resolveSupportedFormat,
  scrubDroppedFileInMemory,
} from '../electron/files/scrubberCore';

describe('HardModeRamStore & In-Memory File Scrubber', () => {
  it('blocks scanning when no Hard Mode session is active', () => {
    const store = new HardModeRamStore();
    expect(() =>
      store.scanAndCommit({
        text: 'sk-proj-demoTestKey9182736455abcdef9x2A',
        maskingMode: 'reversible',
        sourceKind: 'prompt',
      }),
    ).toThrow(/No active Hard Mode session/i);
  });

  it('commits secrets only on explicit scanAndCommit and keeps metadata logs free of raw secrets', () => {
    const store = new HardModeRamStore();
    const initial = store.startHardSession();
    expect(initial.active).toBe(true);
    expect(initial.secretsInRam).toBe(0);

    const secret = 'sk-proj-demoTestKey9182736455abcdef9x2A';
    const { result, stats } = store.scanAndCommit({
      text: `TOKEN=${secret}`,
      maskingMode: 'reversible',
      sourceKind: 'prompt',
    });

    expect(result.maskedText).toBe('TOKEN=[API_KEY_1]');
    expect(stats.secretsInRam).toBe(1);
    expect(stats.totalScans).toBe(1);
    expect(stats.totalFindingsCaught).toBe(1);
    expect(JSON.stringify(stats)).not.toContain(secret);

    const unmasked = store.unmask('Testing [API_KEY_1]');
    expect(unmasked.result.unmaskedText).toBe(`Testing ${secret}`);
    expect(unmasked.stats.unmasksPerformed).toBe(1);
  });

  it('wipes all RAM maps and counters cleanly on nuke()', () => {
    const store = new HardModeRamStore();
    store.startHardSession();
    store.scanAndCommit({
      text: 'ghp_demoToken1234567890abcdefghijklmnopqr',
      maskingMode: 'reversible',
      sourceKind: 'prompt',
    });
    expect(store.getStats().secretsInRam).toBe(1);

    const nuked = store.nuke();
    expect(nuked.active).toBe(false);
    expect(nuked.mode).toBeNull();
    expect(nuked.secretsInRam).toBe(0);
    expect(nuked.totalScans).toBe(0);
    expect(nuked.totalFindingsCaught).toBe(0);
    expect(nuked.recentEvents).toHaveLength(0);
  });

  it('validates supported file formats, rejects binaries & >5 MB files, and scrubs dropped bytes in RAM', async () => {
    expect(resolveSupportedFormat('.env')).toBe('env');
    expect(resolveSupportedFormat('.env.production')).toBe('env');
    expect(resolveSupportedFormat('data.json')).toBe('json');
    expect(resolveSupportedFormat('users.csv')).toBe('csv');
    expect(resolveSupportedFormat('notes.txt')).toBe('txt');
    expect(resolveSupportedFormat('malware.exe')).toBeNull();

    const store = new HardModeRamStore();
    store.startHardSession();

    const envBytes = new TextEncoder().encode(
      'AWS_KEY=AKIAIOSFODNN7EXAMPLE\nPAN=ABCDE1234F\n',
    );
    const resp = await scrubDroppedFileInMemory(store, {
      fileName: '.env.local',
      bytes: envBytes,
      maskingMode: 'reversible',
    });

    expect(resp.error).toBeUndefined();
    expect(resp.scanResult?.fileFormat).toBe('env');
    expect(resp.scanResult?.maskedText).toBe('AWS_KEY=[AWS_KEY_1]\nPAN=[PAN_1]\n');
    expect(resp.stats.filesScrubbed).toBe(1);
    expect(resp.stats.secretsInRam).toBe(2);

    // Reject binary NUL bytes
    const binResp = await scrubDroppedFileInMemory(store, {
      fileName: 'binary.txt',
      bytes: new Uint8Array([0x41, 0x00, 0x42]),
      maskingMode: 'reversible',
    });
    expect(binResp.error).toMatch(/Binary file detected/i);

    // Reject oversized buffer (> 5 MB)
    const bigBuf = new Uint8Array(MAX_FILE_BYTES + 1);
    bigBuf.fill(0x61);
    const bigResp = await scrubDroppedFileInMemory(store, {
      fileName: 'huge.txt',
      bytes: bigBuf,
      maskingMode: 'reversible',
    });
    expect(bigResp.error).toMatch(/5 MB/i);
  });
});
