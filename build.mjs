import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.dirname(fileURLToPath(import.meta.url));
let template = fs.readFileSync(path.join(root, 'src/template.html'), 'utf8');
const overrides = fs.readFileSync(path.join(root, 'src/overrides.css'), 'utf8');
const cssMarker = '/* ── 麻将首版：牌面、牌河、四座与操作';
const cssStart = template.indexOf(cssMarker);
const cssEnd = template.indexOf('</style>', cssStart);
if (cssStart >= 0 && cssEnd > cssStart) {
  template = template.slice(0, cssStart) + overrides + '\n' + template.slice(cssEnd);
}
const files = {
  '/*__ENGINE__*/': 'src/mahjong-engine.js',
  '/*__ENGINE_APP__*/': 'src/engine.js',
  '/*__AUDIO__*/': 'src/audio.js',
  '/*__UI__*/': 'src/ui.js',
};
let out = template;
for (const [marker, file] of Object.entries(files)) {
  const code = fs.readFileSync(path.join(root, file), 'utf8');
  out = out.replace(marker, () => code);
}
const dest = path.join(root, 'majiang.html');
fs.writeFileSync(dest, out);
console.log(`built ${path.relative(process.cwd(), dest)} (${(Buffer.byteLength(out) / 1024).toFixed(1)} kB)`);
