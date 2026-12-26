import fs from 'node:fs/promises';
import path from 'node:path';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');
const buildDir = path.join(rootDir, 'build');

// CRC32 table for PNG chunks
const CRC_TABLE = new Uint32Array(256);
for (let n = 0; n < 256; n++) {
  let c = n;
  for (let k = 0; k < 8; k++) {
    c = (c & 1) ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  }
  CRC_TABLE[n] = c >>> 0;
}

function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

function makePngChunk(type, data) {
  const typeBuf = Buffer.from(type, 'ascii');
  const lenBuf = Buffer.alloc(4);
  lenBuf.writeUInt32BE(data.length, 0);
  const crcInput = Buffer.concat([typeBuf, data]);
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crc32(crcInput), 0);
  return Buffer.concat([lenBuf, typeBuf, data, crcBuf]);
}

function encodePngRgba(width, height, rgba) {
  const sig = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  ihdr[10] = 0; // deflate
  ihdr[11] = 0; // standard filter
  ihdr[12] = 0; // no interlace

  const stride = width * 4;
  const rawScanlines = Buffer.alloc((stride + 1) * height);
  for (let y = 0; y < height; y++) {
    const rowOff = y * (stride + 1);
    rawScanlines[rowOff] = 0; // filter type None
    rgba.copy(rawScanlines, rowOff + 1, y * stride, (y + 1) * stride);
  }

  const compressed = zlib.deflateSync(rawScanlines, { level: 9 });
  return Buffer.concat([
    sig,
    makePngChunk('IHDR', ihdr),
    makePngChunk('IDAT', compressed),
    makePngChunk('IEND', Buffer.alloc(0)),
  ]);
}

function clamp01(v) {
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

function lerp(a, b, t) {
  return a + (b - a) * t;
}

function blendPixel(dst, idx, r, g, b, alpha) {
  const a = clamp01(alpha);
  if (a <= 0) return;
  const srcA = dst[idx + 3] / 255;
  const outA = a + srcA * (1 - a);
  if (outA <= 0) return;
  dst[idx] = Math.round((r * a + dst[idx] * srcA * (1 - a)) / outA);
  dst[idx + 1] = Math.round((g * a + dst[idx + 1] * srcA * (1 - a)) / outA);
  dst[idx + 2] = Math.round((b * a + dst[idx + 2] * srcA * (1 - a)) / outA);
  dst[idx + 3] = Math.round(outA * 255);
}

/**
 * Signed distance to a rounded rectangle centered at (0,0) with half-extents (hx, hy) and radius r.
 */
function sdRoundedBox(px, py, hx, hy, r) {
  const qx = Math.abs(px) - (hx - r);
  const qy = Math.abs(py) - (hy - r);
  const ox = Math.max(qx, 0);
  const oy = Math.max(qy, 0);
  return Math.hypot(ox, oy) + Math.min(Math.max(qx, qy), 0) - r;
}

/**
 * Exact point-in-polygon + distance-to-edges for the PromptShield geometric crest.
 * Coordinates normalized in [-1, 1].
 */
function sdShield(px, py, scale = 1) {
  const x = px / scale;
  const y = py / scale;
  // Classic heraldic polygon (8 vertices, symmetric)
  const poly = [
    [0, -0.66],
    [0.54, -0.46],
    [0.52, 0.04],
    [0.34, 0.42],
    [0, 0.68],
    [-0.34, 0.42],
    [-0.52, 0.04],
    [-0.54, -0.46],
  ];

  let minDistSq = Infinity;
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [ax, ay] = poly[j];
    const [bx, by] = poly[i];
    const intersect =
      ay > y !== by > y && x < ((bx - ax) * (y - ay)) / (by - ay) + ax;
    if (intersect) inside = !inside;

    const ex = bx - ax;
    const ey = by - ay;
    const wx = x - ax;
    const wy = y - ay;
    const t = clamp01((wx * ex + wy * ey) / (ex * ex + ey * ey));
    const dx = wx - ex * t;
    const dy = wy - ey * t;
    const dSq = dx * dx + dy * dy;
    if (dSq < minDistSq) minDistSq = dSq;
  }

  const dist = Math.sqrt(minDistSq) * scale;
  return inside ? -dist : dist;
}

/**
 * Renders the PromptShield icon at `size x size` using 4x4 supersampling.
 */
function renderPromptShieldRgba(size) {
  const out = Buffer.alloc(size * size * 4);
  const samples = 4;
  const aa = 1.5 / size;

  for (let py = 0; py < size; py++) {
    for (let px = 0; px < size; px++) {
      let sumR = 0;
      let sumG = 0;
      let sumB = 0;
      let sumA = 0;

      for (let sy = 0; sy < samples; sy++) {
        for (let sx = 0; sx < samples; sx++) {
          const u = ((px + (sx + 0.5) / samples) / size) * 2 - 1;
          const v = ((py + (sy + 0.5) / samples) / size) * 2 - 1;

          // Outer squircle badge
          const dBadge = sdRoundedBox(u, v, 0.90, 0.90, 0.24);
          if (dBadge > aa) continue;
          const badgeAlpha = clamp01(0.5 - dBadge / aa);

          // Base dark obsidian gradient + radial cyan glow
          const rad = clamp01(1 - Math.hypot(u, v + 0.15) * 0.85);
          const sub = [
            Math.round(lerp(9, 18, rad)),
            Math.round(lerp(13, 30, rad)),
            Math.round(lerp(22, 48, rad)),
            255,
          ];

          // Subtle squircle rim stroke
          if (dBadge > -0.045) {
            const rimAlpha = clamp01((dBadge + 0.045) / 0.025) * 0.6;
            const rimT = clamp01((u + v + 1.4) / 2.8);
            const rr = Math.round(lerp(56, 20, rimT));
            const rg = Math.round(lerp(189, 184, rimT));
            const rb = Math.round(lerp(248, 166, rimT));
            sub[0] = Math.round(lerp(sub[0], rr, rimAlpha));
            sub[1] = Math.round(lerp(sub[1], rg, rimAlpha));
            sub[2] = Math.round(lerp(sub[2], rb, rimAlpha));
          }

          // Outer glowing shield gradient (#0EA5E9 -> #14B8A6)
          const dShieldOuter = sdShield(u, v + 0.01, 0.96);
          if (dShieldOuter < aa) {
            const shieldCov = clamp01(0.5 - dShieldOuter / aa);
            const gradT = clamp01((u + 0.55) / 1.1 + (v + 0.6) * 0.35);
            const sr = Math.round(lerp(14, 20, clamp01(gradT * 0.7)));
            const sg = Math.round(lerp(165, 198, clamp01(gradT * 0.8)));
            const sb = Math.round(lerp(245, 178, clamp01(gradT * 0.85)));
            sub[0] = Math.round(lerp(sub[0], sr, shieldCov));
            sub[1] = Math.round(lerp(sub[1], sg, shieldCov));
            sub[2] = Math.round(lerp(sub[2], sb, shieldCov));
          }

          // Inner dark shield cavity
          const dShieldInner = sdShield(u, v + 0.01, 0.72);
          if (dShieldInner < aa) {
            const innerCov = clamp01(0.5 - dShieldInner / aa);
            sub[0] = Math.round(lerp(sub[0], 10, innerCov));
            sub[1] = Math.round(lerp(sub[1], 16, innerCov));
            sub[2] = Math.round(lerp(sub[2], 29, innerCov));
          }

          // Minimalist keyhole / firewall core inside cavity
          const dRing = Math.abs(Math.hypot(u, v + 0.06) - 0.14) - 0.04;
          const dStem = sdRoundedBox(u, v - 0.13, 0.055, 0.13, 0.035);
          const dCore = Math.min(dRing, dStem);
          if (dCore < aa) {
            const coreCov = clamp01(0.5 - dCore / aa);
            sub[0] = Math.round(lerp(sub[0], 224, coreCov));
            sub[1] = Math.round(lerp(sub[1], 242, coreCov));
            sub[2] = Math.round(lerp(sub[2], 254, coreCov));
          }

          // Crimson zero-trust dot at keyhole center
          const dDot = Math.hypot(u, v + 0.06) - 0.058;
          if (dDot < aa) {
            const dotCov = clamp01(0.5 - dDot / aa);
            sub[0] = Math.round(lerp(sub[0], 244, dotCov));
            sub[1] = Math.round(lerp(sub[1], 63, dotCov));
            sub[2] = Math.round(lerp(sub[2], 94, dotCov));
          }

          sumR += sub[0] * badgeAlpha;
          sumG += sub[1] * badgeAlpha;
          sumB += sub[2] * badgeAlpha;
          sumA += badgeAlpha;
        }
      }

      const n = samples * samples;
      const idx = (py * size + px) * 4;
      const avgA = sumA / n;
      if (avgA > 0) {
        out[idx] = Math.min(255, Math.round(sumR / sumA));
        out[idx + 1] = Math.min(255, Math.round(sumG / sumA));
        out[idx + 2] = Math.min(255, Math.round(sumB / sumA));
        out[idx + 3] = Math.min(255, Math.round(avgA * 255));
      } else {
        blendPixel(out, idx, 0, 0, 0, 0);
      }
    }
  }

  return out;
}

/**
 * Encodes a 32-bit RGBA buffer into an ICO DIB entry with bottom-up BGRA scanlines,
 * biHeight = size * 2, and 4-byte aligned 1-bit AND mask.
 */
function encodeBmpDibForIco(size, rgba) {
  const headerSize = 40;
  const xorSize = size * size * 4;
  const andRowStride = Math.ceil(size / 32) * 4;
  const andSize = andRowStride * size;

  const buf = Buffer.alloc(headerSize + xorSize + andSize);
  buf.writeUInt32LE(headerSize, 0); // biSize
  buf.writeInt32LE(size, 4); // biWidth
  buf.writeInt32LE(size * 2, 8); // biHeight (XOR + AND)
  buf.writeUInt16LE(1, 12); // biPlanes
  buf.writeUInt16LE(32, 14); // biBitCount
  buf.writeUInt32LE(0, 16); // biCompression (BI_RGB)
  buf.writeUInt32LE(xorSize + andSize, 20); // biSizeImage

  // Bottom-up BGRA XOR mask
  let xorCursor = headerSize;
  for (let y = size - 1; y >= 0; y--) {
    for (let x = 0; x < size; x++) {
      const srcIdx = (y * size + x) * 4;
      buf[xorCursor] = rgba[srcIdx + 2]; // B
      buf[xorCursor + 1] = rgba[srcIdx + 1]; // G
      buf[xorCursor + 2] = rgba[srcIdx]; // R
      buf[xorCursor + 3] = rgba[srcIdx + 3]; // A
      xorCursor += 4;
    }
  }

  // Bottom-up 1-bit AND mask (4-byte padded per row)
  const andBase = headerSize + xorSize;
  for (let row = 0; row < size; row++) {
    const srcY = size - 1 - row;
    const rowStart = andBase + row * andRowStride;
    for (let x = 0; x < size; x++) {
      const alpha = rgba[(srcY * size + x) * 4 + 3];
      if (alpha < 128) {
        buf[rowStart + (x >> 3)] |= 1 << (7 - (x & 7));
      }
    }
  }

  return buf;
}

function buildMultiResIco(layers) {
  const count = layers.length;
  const header = Buffer.alloc(6);
  header.writeUInt16LE(0, 0); // reserved
  header.writeUInt16LE(1, 2); // type = 1 (ICO)
  header.writeUInt16LE(count, 4);

  const dirEntries = [];
  let offset = 6 + count * 16;

  for (const layer of layers) {
    const entry = Buffer.alloc(16);
    entry[0] = layer.size >= 256 ? 0 : layer.size;
    entry[1] = layer.size >= 256 ? 0 : layer.size;
    entry[2] = 0; // palette count
    entry[3] = 0; // reserved
    entry.writeUInt16LE(1, 4); // color planes
    entry.writeUInt16LE(32, 6); // bits per pixel
    entry.writeUInt32LE(layer.data.length, 8);
    entry.writeUInt32LE(offset, 12);
    dirEntries.push(entry);
    offset += layer.data.length;
  }

  return Buffer.concat([header, ...dirEntries, ...layers.map((l) => l.data)]);
}

await fs.mkdir(buildDir, { recursive: true });

const sizes = [16, 32, 48, 64, 128, 256];
const icoLayers = [];
let png256 = null;

for (const size of sizes) {
  const rgba = renderPromptShieldRgba(size);
  if (size === 256) {
    png256 = encodePngRgba(256, 256, rgba);
    icoLayers.push({ size: 256, data: png256 });
  } else {
    icoLayers.push({ size, data: encodeBmpDibForIco(size, rgba) });
  }
}

const icoBuffer = buildMultiResIco(icoLayers);
const pngOut = path.join(buildDir, 'icon.png');
const icoOut = path.join(buildDir, 'icon.ico');

await fs.writeFile(pngOut, png256);
await fs.writeFile(icoOut, icoBuffer);

console.log(
  `Generated PromptShield icons: ${path.relative(rootDir, pngOut)} (${png256.length}B), ${path.relative(rootDir, icoOut)} (${icoBuffer.length}B, layers: ${sizes.join(',')})`,
);
