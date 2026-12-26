import fs from 'node:fs/promises';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const rootDir = path.resolve(import.meta.dirname, '..');

describe('Generated Windows App Icons (build/icon.png & build/icon.ico)', () => {
  it('produces valid 256x256 PNG and 6-layer ICO with proper DIB headers and PNG frame', async () => {
    const pngBuf = await fs.readFile(path.join(rootDir, 'build', 'icon.png'));
    const icoBuf = await fs.readFile(path.join(rootDir, 'build', 'icon.ico'));

    // Verify PNG signature & IHDR dimensions (256x256)
    expect(pngBuf.subarray(0, 8)).toEqual(
      Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    );
    expect(pngBuf.subarray(12, 16).toString('ascii')).toBe('IHDR');
    expect(pngBuf.readUInt32BE(16)).toBe(256);
    expect(pngBuf.readUInt32BE(20)).toBe(256);

    // Verify ICONDIR header: reserved=0, type=1, count=6
    expect(icoBuf.readUInt16LE(0)).toBe(0);
    expect(icoBuf.readUInt16LE(2)).toBe(1);
    expect(icoBuf.readUInt16LE(4)).toBe(6);

    const expectedSizes = [16, 32, 48, 64, 128, 256];
    for (let i = 0; i < expectedSizes.length; i++) {
      const size = expectedSizes[i];
      const entryOff = 6 + i * 16;
      const w = icoBuf[entryOff] === 0 ? 256 : icoBuf[entryOff];
      const h = icoBuf[entryOff + 1] === 0 ? 256 : icoBuf[entryOff + 1];
      const bytesInRes = icoBuf.readUInt32LE(entryOff + 8);
      const imageOffset = icoBuf.readUInt32LE(entryOff + 12);

      expect(w).toBe(size);
      expect(h).toBe(size);

      const frame = icoBuf.subarray(imageOffset, imageOffset + bytesInRes);
      if (size === 256) {
        // PNG-in-ICO frame
        expect(frame.subarray(0, 8)).toEqual(
          Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
        );
      } else {
        // Classic 32-bit DIB BMP header (biSize=40, biHeight = size * 2, biBitCount=32)
        expect(frame.readUInt32LE(0)).toBe(40);
        expect(frame.readInt32LE(4)).toBe(size);
        expect(frame.readInt32LE(8)).toBe(size * 2);
        expect(frame.readUInt16LE(14)).toBe(32);

        const xorSize = size * size * 4;
        const andRowStride = Math.ceil(size / 32) * 4;
        const andSize = andRowStride * size;
        expect(bytesInRes).toBe(40 + xorSize + andSize);
      }
    }
  });
});
