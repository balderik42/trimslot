/* Draws the Ykyoo app icons as PNG files: the white Y with the orange tick dot on the indigo tile
   (final logo, 20 Dec 2026: ykyoo-logo/final/ykyoo-app-icon-512.svg).
   No dependencies: node scripts/make-icons.js  → assets/icon-*.png, assets/badge-96.png
   The shapes are shared with js/app.js (Y_SYMBOL): change both together. */
const fs = require('fs'), path = require('path'), zlib = require('zlib');

const TOP = [0x5A, 0x49, 0xF2], BOTTOM = [0x3D, 0x2B, 0xD6], ORANGE = [0xFF, 0x8A, 0x1E], WHITE = [255, 255, 255];
// the symbol in the 100-unit tile (the SVG's translate(0 4.5) already added): strokes are [x1, y1, x2, y2] with round ends
const Y_STROKES = [[29, 21.5, 50, 47.5], [71, 21.5, 50, 47.5], [50, 47.5, 50, 56.5]], Y_W = 11.5;
const DOT = { x: 50, y: 73.75, r: 10.5 };
const TICK = [[45.1, 74.1, 48.6, 77.6], [48.6, 77.6, 55.25, 70.25]], TICK_W = 2.94;

const segDist = (x, y, [x1, y1, x2, y2]) => {
  const dx = x2 - x1, dy = y2 - y1, t = Math.max(0, Math.min(1, ((x - x1) * dx + (y - y1) * dy) / (dx * dx + dy * dy)));
  return Math.hypot(x - (x1 + t * dx), y - (y1 + t * dy));
};
const inY = (u, v) => Y_STROKES.some(s => segDist(u, v, s) <= Y_W / 2);
const inDot = (u, v) => Math.hypot(u - DOT.x, v - DOT.y) <= DOT.r;
const inTick = (u, v) => TICK.some(s => segDist(u, v, s) <= TICK_W / 2);
const inRound = (x, y, r) => {             // 0..100 square with corner radius r (0 = full square)
  if (x < 0 || y < 0 || x > 100 || y > 100) return false;
  const cx = Math.min(Math.max(x, r), 100 - r), cy = Math.min(Math.max(y, r), 100 - r);
  return (x - cx) ** 2 + (y - cy) ** 2 <= r * r;
};
const tileAt = y => TOP.map((c, i) => Math.round(c + (BOTTOM[i] - c) * Math.min(1, Math.max(0, y / 100))));

// icon: indigo tile, symbol scaled by `scale` around the centre (maskable icons keep it in the safe zone)
function iconAt(x, y, { radius, scale }) {
  if (!inRound(x, y, radius)) return [0, 0, 0, 0];
  const u = 50 + (x - 50) / scale, v = 50 + (y - 50) / scale;
  if (inDot(u, v)) return inTick(u, v) ? [...WHITE, 255] : [...ORANGE, 255];
  return inY(u, v) ? [...WHITE, 255] : [...tileAt(y), 255];
}
// Android status bar: one colour (white) on clear; the tick is cut out of the dot so it still reads
const badgeAt = (x, y) => { const u = 50 + (x - 50) / 1.2, v = 50 + (y - 50) / 1.2; return (inY(u, v) || (inDot(u, v) && !inTick(u, v))) ? [...WHITE, 255] : [0, 0, 0, 0]; };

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
  'icon-512.png': render(512, (x, y) => iconAt(x, y, { radius: 23, scale: 1 })),
  'icon-192.png': render(192, (x, y) => iconAt(x, y, { radius: 23, scale: 1 })),
  'icon-maskable-512.png': render(512, (x, y) => iconAt(x, y, { radius: 0, scale: .82 })),  // Android crops to a circle/squircle
  'icon-180.png': render(180, (x, y) => iconAt(x, y, { radius: 0, scale: 1 })),           // iPhone rounds the corners itself
  'badge-96.png': render(96, badgeAt),
};
for (const [n, b] of Object.entries(files)) { fs.writeFileSync(path.join(out, n), b); console.log(n, b.length, 'bytes'); }
