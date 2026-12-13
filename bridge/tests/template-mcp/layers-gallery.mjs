// Layer-reader gallery test: every picture in the gallery folders is read as layers, then REBUILT from its
// layers alone (all layer SVGs stacked, drawn by resvg) and compared with the original:
//   error   mean absolute colour difference, % of full scale (lower is better)
//   layers  how many layers it was read as
// Writes <out>/gallery.png (original | rebuilt | stats per row) and <out>/gallery.json.
//   node bridge/tests/template-mcp/layers-gallery.mjs [folder or files…] [--out dir] [--method auto|trace]
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { spawnSync } from 'node:child_process';

const here = path.dirname(new URL(import.meta.url).pathname.replace(/^\/(\w:)/, '$1'));
const tpl = path.resolve(here, '..', '..', 'template-mcp');
const require = createRequire(path.join(tpl, 'package.json'));
const { Resvg } = require('@resvg/resvg-js');
const { readLayers } = await import(new URL(`file:///${path.join(tpl, 'layers.mjs').replace(/\\/g, '/')}`).href);

const args = process.argv.slice(2).filter((a) => a !== '--overview');
const opt = (k, d) => { const i = args.indexOf(k); if (i < 0) return d; const v = args[i + 1]; args.splice(i, 2); return v; };
const out = opt('--out', 'E:\\AI\\template-pack\\layers\\gallery'), method = opt('--method', 'auto');
const ffmpeg = process.env.FFMPEG_PATH || 'E:\\AI\\premation-dl\\app\\resources\\ffmpeg\\ffmpeg.exe';
const inputs = (args.length ? args : ['E:\\AI\\template-pack\\tests\\web', 'E:\\AI\\template-pack\\brand\\og-logo.jpg', 'E:\\AI\\template-pack\\tests\\layer-sources'])
  .flatMap((p) => (fs.statSync(p).isDirectory() ? fs.readdirSync(p).filter((f) => /\.(png|jpe?g|svg|psd)$/i.test(f)).map((f) => path.join(p, f)) : [p]));

const rgbaOf = (file, w, h) => {
  const r = spawnSync(ffmpeg, ['-v', 'error', '-i', file, '-frames:v', '1', '-vf', `scale=${w}:${h}:flags=area,format=rgba`, '-f', 'rawvideo', '-'], { maxBuffer: w * h * 4 + 4096 });
  return r.status === 0 ? r.stdout : null;
};
fs.mkdirSync(out, { recursive: true });
const overviewOnly = process.argv.includes('--overview');
const rows = overviewOnly ? JSON.parse(fs.readFileSync(path.join(out, 'gallery.json'), 'utf8')) : [];
for (const file of overviewOnly ? [] : inputs) {
  const slug = path.basename(file).replace(/\.[^.]+$/, '').replace(/[^\w-]+/g, '-');
  const dir = path.join(out, slug), t0 = Date.now();
  let doc;
  try { doc = await readLayers(file, { outDir: dir, ffmpeg, method }); } catch (e) { rows.push({ file, failed: e.message }); console.log(`${slug}: FAILED ${e.message}`); continue; }
  const ms = Date.now() - t0;
  // Rebuild: every layer's SVG (or PNG for raster layers) stacked bottom → top at the picture's size.
  const W = doc.width, H = doc.height, k = Math.min(1, 480 / Math.max(W, H)), tw = Math.round(W * k), th = Math.round(H * k);
  const parts = doc.layers.filter((l) => l.visible !== false).map((l) => {
    if (l.svg) { const s = fs.readFileSync(path.join(dir, l.svg), 'utf8'); return `<image width="${W}" height="${H}" href="data:image/svg+xml;base64,${Buffer.from(s).toString('base64')}"/>`; }
    return `<image x="${l.bbox.x}" y="${l.bbox.y}" width="${l.bbox.width}" height="${l.bbox.height}" opacity="${l.opacity ?? 1}" href="data:image/png;base64,${fs.readFileSync(path.join(dir, l.png)).toString('base64')}"/>`;
  }).join('');
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${tw}" height="${th}" viewBox="0 0 ${W} ${H}"><rect width="${W}" height="${H}" fill="#ffffff"/>${parts}</svg>`;
  const rebuiltPng = path.join(dir, 'rebuilt.png');
  fs.writeFileSync(rebuiltPng, new Resvg(svg, { font: { loadSystemFonts: false } }).render().asPng());
  // Compare with the original over white (transparent originals sit on white too).
  const a = rgbaOf(file, tw, th), b = rgbaOf(rebuiltPng, tw, th);
  let err = null;
  // ffmpeg cannot composite a layered PSD (it decodes black): no fair reference to compare with.
  if (a && b && doc.source !== 'psd') {
    let s = 0;
    for (let i = 0; i < tw * th; i++) { const al = a[i * 4 + 3] / 255; for (let c = 0; c < 3; c++) s += Math.abs(a[i * 4 + c] * al + 255 * (1 - al) - b[i * 4 + c]); }
    err = Math.round((s / (tw * th * 3 * 255)) * 1000) / 10;
  }
  const row = { file, slug, source: doc.source, layers: doc.layers.length, parts: doc.layers.filter((l) => l.part).length, depth: doc.layers.some((l) => l.depth != null), error: err, ms, names: doc.layers.map((l) => l.name), caption: doc.caption };
  rows.push(row);
  console.log(`${slug.padEnd(30)} ${doc.source.padEnd(5)} layers ${String(row.layers).padStart(3)}  parts ${row.parts}  depth ${row.depth ? 'yes' : 'no '}  error ${err}%  ${(ms / 1000).toFixed(1)}s`);
}
if (!overviewOnly) fs.writeFileSync(path.join(out, 'gallery.json'), JSON.stringify(rows, null, 1));
// Overview: original | rebuilt | stats.
const T = 260, ok = rows.filter((r) => !r.failed), body = ok.map((r, i) => {
  const y = i * (T + 10) + 10, dir = path.join(out, r.slug);
  const orig = spawnSync(ffmpeg, ['-v', 'error', '-i', r.file, '-frames:v', '1', '-vf', `scale=${T}:${T}:force_original_aspect_ratio=decrease`, '-f', 'image2pipe', '-vcodec', 'png', '-'], { maxBuffer: 1 << 26 }).stdout;
  const esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;');
  return `<image x="10" y="${y}" width="${T}" height="${T}" href="data:image/png;base64,${orig.toString('base64')}"/>` +
    `<image x="${T + 20}" y="${y}" width="${T}" height="${T}" href="data:image/png;base64,${fs.readFileSync(path.join(dir, 'rebuilt.png')).toString('base64')}"/>` +
    `<text x="${2 * T + 34}" y="${y + 24}" font-family="Arial" font-size="18" fill="#fff">${esc(r.slug)}</text>` +
    (r.caption ? `<text x="${2 * T + 34}" y="${y + 250}" font-family="Arial" font-size="13" fill="#7dd3fc">${esc(r.caption).slice(0, 90)}</text>` : '') + `<text x="${2 * T + 34}" y="${y + 50}" font-family="Arial" font-size="15" fill="#bbb">${r.source} · ${r.layers} layers · ${r.parts} parts · depth ${r.depth ? 'yes' : 'no'} · rebuild error ${r.error}% · ${(r.ms / 1000).toFixed(0)} s</text>` +
    r.names.slice(0, 9).map((n, j) => `<text x="${2 * T + 34}" y="${y + 80 + j * 19}" font-family="Arial" font-size="13" fill="#999">${esc(n)}</text>`).join('');
}).join('');
const SH = ok.length * (T + 10) + 10;
fs.writeFileSync(path.join(out, 'gallery.png'), new Resvg(`<svg xmlns="http://www.w3.org/2000/svg" width="1100" height="${SH}"><rect width="1100" height="${SH}" fill="#1E1E1E"/>${body}</svg>`, { font: { loadSystemFonts: true } }).render().asPng());
console.log(`\n${path.join(out, 'gallery.png')}`);
