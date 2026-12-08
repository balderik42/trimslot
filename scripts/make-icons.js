/* Draws the Kyoo app icons (logo 3C: amber token with 1 on Kyoo green) as PNG files.
   No dependencies: node scripts/make-icons.js  → assets/icon-*.png, assets/badge-96.png */
const fs = require('fs'), path = require('path'), zlib = require('zlib');

const GREEN = [14, 124, 102], AMBER = [245, 165, 36], INK = [17, 24, 39], WHITE = [255, 255, 255];
// the "1" on the token, in a 96-unit box (geometric, like Outfit Bold)
const ONE = [[45.6, 33], [53.4, 33], [53.4, 64], [46.4, 64], [46.4, 42.2], [41.2, 45.2], [38.6, 39.6]];

const inPoly = (x, y, p) => { let c = false; for (let i = 0, j = p.length - 1; i < p.length; j = i++) { const [xi, yi] = p[i], [xj, yj] = p[j]; if ((yi > y) !== (yj > y) && x < (xj - xi) * (y - yi) / (yj - yi) + xi) c = !c; } return c; };
const inRound = (x, y, r) => { // 0..96 square with corner radius r (0 = full square)
  if (x < 0 || y < 0 || x > 96 || y > 96) return false;
  const cx = Math.min(Math.max(x, r), 96 - r), cy = Math.min(Math.max(y, r), 96 - r);
  return (x - cx) ** 2 + (y - cy) ** 2 <= r * r;
};

// returns [r,g,b,a] for a point in 96-unit space
function iconAt(x, y, { radius, scale }) {
  // scale < 1 shrinks the token toward the centre (maskable safe zone)
  const u = 48 + (x - 48) / scale, v = 48 + (y - 48) / scale;
  if (!inRound(x, y, radius)) return [0, 0, 0, 0];
  if ((u - 48) ** 2 + (v - 48) ** 2 <= 28 * 28) return inPoly(u, v, ONE) ? [...INK, 255] : [...AMBER, 255];
  return [...GREEN, 255];
}
function badgeAt(x, y) { // white token with the 1 cut out, on transparent (Android status bar)
  const u = 48 + (x - 48) / 1.45, v = 48 + (y - 48) / 1.45;
  if ((u - 48) ** 2 + (v - 48) ** 2 > 28 * 28 || inPoly(u, v, ONE)) return [0, 0, 0, 0];
  return [...WHITE, 255];
}

function render(size, fn, ss = 4) {
  const px = Buffer.alloc(size * size * 4);
  for (let py = 0; py < size; py++) for (let qx = 0; qx < size; qx++) {
    let r = 0, g = 0, b = 0, a = 0;
    for (let sy = 0; sy < ss; sy++) for (let sx = 0; sx < ss; sx++) {
      const c = fn((qx + (sx + .5) / ss) * 96 / size, (py + (sy + .5) / ss) * 96 / size);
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
  'icon-512.png': render(512, (x, y) => iconAt(x, y, { radius: 22, scale: 1 })),
  'icon-192.png': render(192, (x, y) => iconAt(x, y, { radius: 22, scale: 1 })),
  'icon-maskable-512.png': render(512, (x, y) => iconAt(x, y, { radius: 0, scale: .8 })), // Android crops to a circle/squircle
  'icon-180.png': render(180, (x, y) => iconAt(x, y, { radius: 0, scale: 1 })),            // iPhone rounds the corners itself
  'badge-96.png': render(96, badgeAt),
};
for (const [n, b] of Object.entries(files)) { fs.writeFileSync(path.join(out, n), b); console.log(n, b.length, 'bytes'); }
