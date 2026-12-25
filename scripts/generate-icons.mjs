// Genera los iconos de la PWA sin dependencias: dibuja las mismas formas que
// public/favicon.svg con un rasterizador mínimo (supermuestreo 4×4) y escribe
// PNG RGBA válidos usando solo `node:zlib`. Uso: `npm run icons`.
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { deflateSync } from 'node:zlib';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const outDir = join(root, 'public', 'icons');
mkdirSync(outDir, { recursive: true });

const GREEN = [0x1f, 0x4d, 0x3a];
const CREAM = [0xf4, 0xf1, 0xea];
const GOLD = [0xd9, 0xa4, 0x41];

/** Formas en coordenadas 0..1 (las mismas que el SVG, viewBox 100). */
const BARS = [
  { x: 0.24, y: 0.56, w: 0.12, h: 0.18 },
  { x: 0.44, y: 0.44, w: 0.12, h: 0.3 },
  { x: 0.64, y: 0.3, w: 0.12, h: 0.44 },
];
const BAR_RADIUS = 0.03;
const COIN = { cx: 0.3, cy: 0.36, r: 0.07 };

function inRoundedRect(px, py, x, y, w, h, r) {
  if (px < x || px > x + w || py < y || py > y + h) return false;
  const cx = Math.min(Math.max(px, x + r), x + w - r);
  const cy = Math.min(Math.max(py, y + r), y + h - r);
  const dx = px - cx;
  const dy = py - cy;
  return dx * dx + dy * dy <= r * r;
}

/** Devuelve [r, g, b, a] para un punto en coordenadas 0..1. */
function sample(u, v, { maskable }) {
  const bgRadius = maskable ? 0 : 0.22;
  if (!inRoundedRect(u, v, 0, 0, 1, 1, bgRadius)) return [0, 0, 0, 0];
  // En el icono «maskable» el dibujo se reduce al 72 % para caber en la zona segura.
  const scale = maskable ? 0.72 : 1;
  const x = (u - 0.5) / scale + 0.5;
  const y = (v - 0.5) / scale + 0.5;
  const dx = x - COIN.cx;
  const dy = y - COIN.cy;
  if (dx * dx + dy * dy <= COIN.r * COIN.r) return [...GOLD, 255];
  for (const b of BARS) {
    if (inRoundedRect(x, y, b.x, b.y, b.w, b.h, BAR_RADIUS)) return [...CREAM, 255];
  }
  return [...GREEN, 255];
}

function render(size, options) {
  const SS = 4;
  const pixels = Buffer.alloc(size * size * 4);
  for (let py = 0; py < size; py++) {
    for (let px = 0; px < size; px++) {
      let r = 0;
      let g = 0;
      let b = 0;
      let a = 0;
      for (let sy = 0; sy < SS; sy++) {
        for (let sx = 0; sx < SS; sx++) {
          const u = (px + (sx + 0.5) / SS) / size;
          const v = (py + (sy + 0.5) / SS) / size;
          const [sr, sg, sb, sa] = sample(u, v, options);
          r += sr * sa;
          g += sg * sa;
          b += sb * sa;
          a += sa;
        }
      }
      const i = (py * size + px) * 4;
      if (a > 0) {
        pixels[i] = Math.round(r / a);
        pixels[i + 1] = Math.round(g / a);
        pixels[i + 2] = Math.round(b / a);
      }
      pixels[i + 3] = Math.round(a / (SS * SS));
    }
  }
  return pixels;
}

const CRC_TABLE = new Uint32Array(256).map((_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});

function crc32(buffer) {
  let c = 0xffffffff;
  for (const byte of buffer) c = CRC_TABLE[(c ^ byte) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function chunk(type, data) {
  const length = Buffer.alloc(4);
  length.writeUInt32BE(data.length);
  const body = Buffer.concat([Buffer.from(type, 'ascii'), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(body));
  return Buffer.concat([length, body, crc]);
}

function encodePng(size, rgba) {
  const header = Buffer.alloc(13);
  header.writeUInt32BE(size, 0);
  header.writeUInt32BE(size, 4);
  header[8] = 8; // profundidad de bits
  header[9] = 6; // RGBA
  const stride = size * 4;
  const raw = Buffer.alloc((stride + 1) * size);
  for (let y = 0; y < size; y++) {
    raw[y * (stride + 1)] = 0; // filtro «None»
    rgba.copy(raw, y * (stride + 1) + 1, y * stride, (y + 1) * stride);
  }
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', header),
    chunk('IDAT', deflateSync(raw, { level: 9 })),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

const targets = [
  { file: 'icon-192.png', size: 192, maskable: false },
  { file: 'icon-512.png', size: 512, maskable: false },
  { file: 'icon-maskable-192.png', size: 192, maskable: true },
  { file: 'icon-maskable-512.png', size: 512, maskable: true },
  // iOS aplica su propia máscara: fondo a sangre, dibujo a tamaño completo.
  { file: 'apple-touch-icon.png', size: 180, maskable: true },
];

for (const { file, size, maskable } of targets) {
  writeFileSync(join(outDir, file), encodePng(size, render(size, { maskable })));
}

const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100" role="img" aria-label="Organizador financiero">
  <rect width="100" height="100" rx="22" fill="#1f4d3a"/>
  <circle cx="30" cy="36" r="7" fill="#d9a441"/>
  <rect x="24" y="56" width="12" height="18" rx="3" fill="#f4f1ea"/>
  <rect x="44" y="44" width="12" height="30" rx="3" fill="#f4f1ea"/>
  <rect x="64" y="30" width="12" height="44" rx="3" fill="#f4f1ea"/>
</svg>
`;
writeFileSync(join(root, 'public', 'favicon.svg'), svg);
writeFileSync(join(outDir, 'icon.svg'), svg);
