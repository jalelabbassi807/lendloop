// Font metrics from the font files Premation ships (fontkit; no engine round trip): how wide a text will render, where
// its caps sit, what size fits a width. Replaces every "length × 0.5 × size" guess in the kits.
//
// Measured against Premation's renderer (bridge/tests/template-mcp/fonts.test.mjs keeps the numbers):
// - advance = Σ glyph advances × size / unitsPerEm + tracking px PER LETTER (the last letter's too);
// - LEFT-aligned text: x is the start of the advance, y is the BASELINE;
// - CENTRED text: x is the centre of the advance, the baseline is y + size × (asc − |desc|) / (2 × (asc + |desc|))
//   (hhea ascent / descent: the middle of the font's own line box);
// - caps rise capHeight × size above the baseline.
import fs from 'node:fs';
import path from 'node:path';
import * as fontkit from 'fontkit';
import { fileURLToPath } from 'node:url';

// The one font folder: Premation's manifest when set, else the repo's resources/fonts, else the installed app's.
const DEFAULT_DIR = () => {
  if (process.env.PREMATION_FONTS_MANIFEST) return path.dirname(process.env.PREMATION_FONTS_MANIFEST);
  const repo = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..', 'resources', 'fonts');
  if (fs.existsSync(path.join(repo, 'fonts.json'))) return repo;
  return path.join(process.env.PREMATION_APP_DIR || (process.platform === 'win32' ? 'E:\\AI\\premation-dl\\app' : '/home/user/premation-dl/squashfs-root'), 'resources', 'fonts');
};
let manifest = null;
const faces = new Map();

function loadManifest(dir = DEFAULT_DIR()) {
  if (manifest?.dir === dir) return manifest;
  const m = JSON.parse(fs.readFileSync(path.join(dir, 'fonts.json'), 'utf8'));
  manifest = { dir, faces: m.faces ?? Object.values(m).find(Array.isArray) ?? [] };
  return manifest;
}

/** The families that ship. design: true leaves out the per-script fallback faces (Inter and the Noto set), which are still usable by name. */
export function families(dir, { design = false } = {}) {
  return [...new Set(loadManifest(dir).faces.filter((f) => !design || !f.fallback).map((f) => f.family))];
}

/** The fontkit face for a family at a weight: a variable font set to that weight, else the nearest static file. */
export function face(family, weight = 400, dir, size) {
  // optical size follows the text size, as the renderer's automatic optical sizing does (Fraunces, Bodoni Moda… narrow as they grow)
  const key = `${family}|${weight}|${size ? Math.round(size) : ''}`;
  if (faces.has(key)) return faces.get(key);
  const m = loadManifest(dir), cands = m.faces.filter((f) => f.family.toLowerCase() === String(family).toLowerCase() && (f.style ?? 'normal') === 'normal');
  if (!cands.length) throw new Error(`No font "${family}". Fonts: ${families(dir).join(', ')}.`);
  const variable = cands.find((f) => f.axes?.some((a) => a.tag === 'wght'));
  const pick = variable ?? cands.reduce((p, q) => (Math.abs((q.weight ?? 400) - weight) < Math.abs((p.weight ?? 400) - weight) ? q : p));
  let f = fontkit.openSync(path.join(m.dir, pick.file));
  if (variable) { const ax = variable.axes.find((a) => a.tag === 'wght'), op = variable.axes.find((a) => a.tag === 'opsz');
    f = f.getVariation({ wght: Math.max(ax.min, Math.min(ax.max, weight)), ...(op && size ? { opsz: Math.max(op.min, Math.min(op.max, size)) } : {}) }); }
  faces.set(key, f);
  return f;
}

const r2 = (v) => Math.round(v * 100) / 100;

/**
 * How a text renders: width (advance, with tracking), cap / x height, and its vertical box relative to the text's y
 * for the given alignment (capTop / baseline, plus descent for lowercase). Multi-line text: the widest line.
 */
export function measure(text, { font = 'Inter', weight = 400, size = 100, tracking = 0, align = 'center' } = {}, dir) {
  const f = face(font, weight, dir, size), u = f.unitsPerEm, k = size / u;
  const lines = String(text).split('\n');
  const widths = lines.map((ln) => { const run = f.layout(ln); return run.glyphs.reduce((s, g) => s + g.advanceWidth, 0) * k + tracking * run.glyphs.length; });
  const asc = f.ascent / u, desc = Math.abs(f.descent / u), cap = (f.capHeight || f.ascent * 0.7) / u, xh = (f.xHeight || f.capHeight * 0.7) / u;
  const baseline = align === 'center' ? (size * (asc - desc)) / (2 * (asc + desc)) : 0; // offset of the baseline from y
  return { width: r2(Math.max(...widths)), lines: lines.length, capHeight: r2(cap * size), xHeight: r2(xh * size), ascent: r2(asc * size), descent: r2(desc * size),
    baseline: r2(baseline), capTop: r2(baseline - cap * size), bottom: r2(baseline + desc * size) };
}

/** The on-screen box of a text's capitals: { x0, y0, x1, y1 } for a text placed at (x, y) with an alignment. */
export function capBox(text, x, y, o = {}, dir) {
  const m = measure(text, o, dir), align = o.align ?? 'center';
  const x0 = align === 'left' ? x : align === 'right' ? x - m.width : x - m.width / 2;
  return { x0: r2(x0), x1: r2(x0 + m.width), y0: r2(y + m.capTop), y1: r2(y + m.baseline), width: m.width, height: m.capHeight };
}

/** The y to give a text so its capitals are vertically centred on cy (what "put the title here" means). */
export function yForCapCentre(cy, o = {}, dir) {
  const m = measure('H', o, dir);
  return r2(cy - (m.capTop + m.baseline) / 2);
}

/** The largest size (≤ maxSize, ≥ minSize) at which the text is no wider than maxWidth (tracking in px stays as given). */
export function fitSize(text, { maxWidth, maxSize = 400, minSize = 8, maxCapHeight, ...o } = {}, dir) {
  const at1 = measure(text, { ...o, size: 1000, tracking: 0 }, dir), n = Math.max(...String(text).split('\n').map((l) => [...l].length));
  let size = maxSize;
  if (maxWidth) size = Math.min(size, ((maxWidth - (o.tracking ?? 0) * n) * 1000) / at1.width);
  if (maxCapHeight) size = Math.min(size, (maxCapHeight * 1000) / at1.capHeight);
  return Math.max(minSize, Math.floor(size));
}
