/* Cuts Dilshad's master logo (Kyoo logo.svg, 9 Dec 2026) into the pieces the app uses.
   Shapes are copied exactly from the master; only colours and the visible area change.
   Usage: node scripts/make-logo-files.js "path/to/Kyoo logo.svg"   → assets/kyoo-*.svg */
const fs = require('fs'), path = require('path');
const src = fs.readFileSync(process.argv[2], 'utf8').replace(/<metadata>[\s\S]*?<\/metadata>/, '');   // drop the 10 KB signing block
const out = path.join(__dirname, '..', 'assets');
const LIME = '#BCFA11';

// K mark: the three lime polygons
const polys = [...src.matchAll(/<polygon points="([^"]+)" fill="#BCFA11"\/>/g)].map(m => m[1]);
if (polys.length !== 3) throw new Error('expected 3 K polygons, found ' + polys.length);
const kSvg = fill => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="573.1 110 389.8 291.1">${polys.map(p => `<polygon points="${p}" fill="${fill}"/>`).join('')}</svg>\n`;

// KYOO wordmark: the white group placed at translate(294.7,455) scale(0.98); keep its own 0..966 × 0..160 box
const wStart = src.indexOf('<g transform="translate(294.7,455) scale(0.98)">');
const wEnd = src.indexOf('<path transform="translate(247.9,732)"');
if (wStart < 0 || wEnd < 0) throw new Error('wordmark not found');
const inner = src.slice(wStart, wEnd).replace('<g transform="translate(294.7,455) scale(0.98)">', '').replace(/<\/g>\s*$/, '');
const wordSvg = fill => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 966 160">${inner.split('#FFFFFF').join(fill)}</svg>\n`;

const files = {
  'kyoo-logo.svg': src.replace(/viewBox="0 0 1536 912"/, 'viewBox="220 80 1096 750"').replace(/width="1536" height="912" /, '').replace('<rect width="1536" height="912" rx="0" fill="#000000"/>', ''),  // full logo, clear background (white and lime parts: use on black), tighter crop
  'kyoo-k-lime.svg': kSvg(LIME),
  'kyoo-k-black.svg': kSvg('#000000'),
  'kyoo-word-white.svg': wordSvg('#FFFFFF'),
  'kyoo-word-black.svg': wordSvg('#000000'),
};
for (const [n, s] of Object.entries(files)) { fs.writeFileSync(path.join(out, n), s); console.log(n, s.length, 'bytes'); }
console.log('K polygons:', JSON.stringify(polys));
