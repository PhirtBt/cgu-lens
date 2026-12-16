/**
 * Icônes PNG de l'extension, dessinées par programme au moment du build (aucune image binaire
 * versionnée) : un document blanc sur fond bleu, avec une loupe.
 */
import { deflateSync } from 'node:zlib';

const CRC_TABLE = Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});

export function crc32(bytes) {
  let crc = 0xffffffff;
  for (const byte of bytes) crc = CRC_TABLE[(crc ^ byte) & 0xff] ^ (crc >>> 8);
  return (crc ^ 0xffffffff) >>> 0;
}

function chunk(type, data) {
  const length = Buffer.alloc(4);
  length.writeUInt32BE(data.length);
  const body = Buffer.concat([Buffer.from(type, 'ascii'), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(body));
  return Buffer.concat([length, body, crc]);
}

/** Couleur (RVBA, 0–1) du point (x, y) dans un carré unité. */
function shade(x, y) {
  const inRoundedSquare = (() => {
    const r = 0.18;
    const cx = Math.min(Math.max(x, r), 1 - r);
    const cy = Math.min(Math.max(y, r), 1 - r);
    return (x - cx) ** 2 + (y - cy) ** 2 <= r * r;
  })();
  if (!inRoundedSquare) return [0, 0, 0, 0];
  const blue = [0.114, 0.306, 0.847, 1];
  const white = [1, 1, 1, 1];
  // Loupe : anneau et manche, en blanc, devant le document.
  const lx = 0.62;
  const ly = 0.6;
  const d = Math.hypot(x - lx, y - ly);
  if (d >= 0.15 && d <= 0.21) return white;
  const along = (x - lx + (y - ly)) / Math.SQRT2;
  const across = (x - lx - (y - ly)) / Math.SQRT2;
  if (along >= 0.2 && along <= 0.36 && Math.abs(across) <= 0.045) return white;
  // Document : rectangle blanc avec des lignes bleues.
  if (x >= 0.22 && x <= 0.6 && y >= 0.17 && y <= 0.72) {
    const line = [0.28, 0.38, 0.48, 0.58].some((ly2) => Math.abs(y - ly2) <= 0.025);
    if (line && x >= 0.28 && x <= 0.54) return blue;
    return white;
  }
  return blue;
}

export function iconPng(size) {
  const samples = 4;
  const rows = [];
  for (let py = 0; py < size; py++) {
    const row = Buffer.alloc(1 + size * 4);
    for (let px = 0; px < size; px++) {
      const acc = [0, 0, 0, 0];
      for (let sy = 0; sy < samples; sy++) {
        for (let sx = 0; sx < samples; sx++) {
          const [r, g, b, a] = shade(
            (px + (sx + 0.5) / samples) / size,
            (py + (sy + 0.5) / samples) / size,
          );
          acc[0] += r * a;
          acc[1] += g * a;
          acc[2] += b * a;
          acc[3] += a;
        }
      }
      const n = samples * samples;
      const alpha = acc[3] / n;
      const offset = 1 + px * 4;
      for (let c = 0; c < 3; c++)
        row[offset + c] = alpha === 0 ? 0 : Math.round((acc[c] / acc[3]) * 255);
      row[offset + 3] = Math.round(alpha * 255);
    }
    rows.push(row);
  }
  const header = Buffer.alloc(13);
  header.writeUInt32BE(size, 0);
  header.writeUInt32BE(size, 4);
  header[8] = 8; // profondeur
  header[9] = 6; // RVBA
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', header),
    chunk('IDAT', deflateSync(Buffer.concat(rows), { level: 9 })),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

export const ICON_SIZES = [16, 32, 48, 128];
