/* Draws the Kyoo app icons as PNG files: the slanted lime K (three cut pieces) on black.
   No dependencies: node scripts/make-icons.js  → assets/icon-*.png, assets/badge-96.png
   The K shape is shared with js/app.js (K_PIECES / K_SLANT): change both together. */
const fs = require('fs'), path = require('path'), zlib = require('zlib');

const LIME = [188, 250, 17], BLACK = [0, 0, 0], WHITE = [255, 255, 255];
// the K in a 100-unit box, before slanting: stem, upper arm, lower leg (gaps between them are the "cuts")
const K_PIECES = [
  [[20, 12], [38, 12], [38, 88], [20, 88]],
  [[44, 46], [66, 12], [88, 12], [56, 56]],
  [[50, 64], [61, 52], [90, 88], [68, 88]],
];
const K_SLANT = 0.18;                       // x shifts right by 0.18 per unit above the middle
const slant = ([x, y]) => [x + (50 - y) * K_SLANT, y];
const K = K_PIECES.map(p => p.map(slant));

const inPoly = (x, y, p) => { let c = false; for (let i = 0, j = p.length - 1; i < p.length; j = i++) { const [xi, yi] = p[i], [xj, yj] = p[j]; if ((yi > y) !== (yj > y) && x < (xj - xi) * (y - yi) / (yj - yi) + xi) c = !c; } return c; };
const inK = (u, v) => K.some(p => inPoly(u, v, p));
const inRound = (x, y, r) => {             // 0..100 square with corner radius r (0 = full square)
  if (x < 0 || y < 0 || x > 100 || y > 100) return false;
  const cx = Math.min(Math.max(x, r), 100 - r), cy = Math.min(Math.max(y, r), 100 - r);
  return (x - cx) ** 2 + (y - cy) ** 2 <= r * r;
};

// icon: black tile, lime K scaled by `scale` around the centre (maskable icons keep it in the safe zone)
function iconAt(x, y, { radius, scale }) {
  if (!inRound(x, y, radius)) return [0, 0, 0, 0];
  const u = 50 + (x - 50) / scale, v = 50 + (y - 50) / scale;
  return inK(u, v) ? [...LIME, 255] : [...BLACK, 255];
}
const badgeAt = (x, y) => inK(50 + (x - 50) / .9, 50 + (y - 50) / .9) ? [...WHITE, 255] : [0, 0, 0, 0];   // Android status bar: white on clear

function render(size, fn, ss = 4) {
  const px = Buffer.alloc(size * size * 4);
  for (let py = 0; py < size; py++) for (let qx = 0; qx < size; qx++) {
    let r = 0, g = 0, b = 0, a = 0;
    for (let sy = 0; sy < ss; sy++) for (let sx = 0; sx < ss; sx++) {
      const c = fn((qx + (sx + .5) / ss) * 100 / size, (py + (sy + .5) / ss) * 100 / size);
      r += c[0] * c[3]; g += c[1] * c[3]; b += c[2] * c[3]; a += c[3];
    }
    const o = (py * size + qx) * 4;
    if (a) { px[o] = Math.round(r / a); px[o + 1] = Math.round(g / a); px[o + 2] = Math.round(b / a); }
    px[o + 3] = Math.round(a / (ss * ss));
  }
  return png(size, px);
}

const CRC = new Int32Array(256).map((_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1; return c; });
const crc32 = buf => { let c = -1; for (const b of buf) c = CRC[(c ^ b) & 255] ^ (c >>> 8); return (c ^ -1) >>> 0; };
const chunk = (type, data) => { const len = Buffer.alloc(4); len.writeUInt32BE(data.length); const td = Buffer.concat([Buffer.from(type), data]); const crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(td)); return Buffer.concat([len, td, crc]); };
function png(size, px) {
  const raw = Buffer.alloc(size * (size * 4 + 1));
  for (let y = 0; y < size; y++) { raw[y * (size * 4 + 1)] = 0; px.copy(raw, y * (size * 4 + 1) + 1, y * size * 4, (y + 1) * size * 4); }
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(size, 0); ihdr.writeUInt32BE(size, 4); ihdr[8] = 8; ihdr[9] = 6;
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(raw, { level: 9 })), chunk('IEND', Buffer.alloc(0))]);
}

const out = path.join(__dirname, '..', 'assets');
const files = {
  'icon-512.png': render(512, (x, y) => iconAt(x, y, { radius: 22, scale: .78 })),
  'icon-192.png': render(192, (x, y) => iconAt(x, y, { radius: 22, scale: .78 })),
  'icon-maskable-512.png': render(512, (x, y) => iconAt(x, y, { radius: 0, scale: .62 })),  // Android crops to a circle/squircle
  'icon-180.png': render(180, (x, y) => iconAt(x, y, { radius: 0, scale: .78 })),           // iPhone rounds the corners itself
  'badge-96.png': render(96, badgeAt),
};
for (const [n, b] of Object.entries(files)) { fs.writeFileSync(path.join(out, n), b); console.log(n, b.length, 'bytes'); }
