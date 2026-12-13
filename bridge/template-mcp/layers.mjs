// Read any picture as LAYERS — one model for every source, the way After Effects / Illustrator work:
//   • PSD / PSB   → the file's real layers (ag-psd), each with its pixels, position, opacity, blend, visibility
//   • SVG         → the file's real groups and shapes (svgson); top-level groups are layers, as AI layers are in AE
//   • flat images → Image Trace (VTracer, stacked like Illustrator's Image Trace), then the traced paths are
//                   grouped into layers: big shapes stay apart, near-same colours next to each other in the
//                   stack (gradient bands) join, small specks gather per colour as "details"
// Every layer then gets the same description (layers.json): name, z, bounds, centre, area, dominant colour,
// fill (solid / gradient / image), opacity, blend, visibility, its own SVG (vector layers) and PNG.
// Bounds and pixels come from resvg (the SVG renderer), so they are what is actually drawn.
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { spawnSync } from 'node:child_process';

const require = createRequire(import.meta.url);
const { vectorize, ColorMode, Hierarchical, PathSimplifyMode } = require('@neplex/vectorizer');
const { Resvg } = require('@resvg/resvg-js');
const { parseSync, stringify } = require('svgson');
const agPsd = require('ag-psd');
// ag-psd only needs image-data buffers here (useImageData): a plain factory stands in for a canvas.
const imageData = (w, h) => ({ width: w, height: h, data: new Uint8ClampedArray(w * h * 4) });
agPsd.initializeCanvas((w, h) => ({ width: w, height: h, getContext: () => ({ createImageData: imageData, getImageData: () => imageData(w, h), putImageData() {}, drawImage() {} }) }), imageData);
const { readPsd } = agPsd;

// ── colour helpers ───────────────────────────────────────────────────────────
const hex = (r, g, b) => '#' + [r, g, b].map((v) => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, '0')).join('').toUpperCase();
const rgbOf = (h) => { const s = h.replace('#', ''); const f = s.length === 3 ? s.split('').map((c) => c + c).join('') : s.slice(0, 6); return [0, 2, 4].map((o) => parseInt(f.slice(o, o + 2), 16)); };
const lin = (c) => { c /= 255; return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; };
function lab([r, g, b]) {
  const R = lin(r), G = lin(g), B = lin(b), f = (t) => (t > 216 / 24389 ? Math.cbrt(t) : (24389 / 27 * t + 16) / 116);
  const x = f((0.4124 * R + 0.3576 * G + 0.1805 * B) / 0.95047), y = f(0.2126 * R + 0.7152 * G + 0.0722 * B), z = f((0.0193 * R + 0.1192 * G + 0.9505 * B) / 1.08883);
  return [116 * y - 16, 500 * (x - y), 200 * (y - z)];
}
export const deltaE = (a, b) => { const p = lab(rgbOf(a)), q = lab(rgbOf(b)); return Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]); };
export function colourName(h) {
  const [r, g, b] = rgbOf(h), mx = Math.max(r, g, b), mn = Math.min(r, g, b), l = (mx + mn) / 510, d = mx - mn, s = d === 0 ? 0 : d / (255 - Math.abs(mx + mn - 255) || 1);
  if (l < 0.12) return 'black';
  if (l > 0.9 && s < 0.35) return 'white';
  if (s < 0.15) return l < 0.5 ? 'dark grey' : 'grey';
  let hue = mx === r ? ((g - b) / d) % 6 : mx === g ? (b - r) / d + 2 : (r - g) / d + 4; hue = (hue * 60 + 360) % 360;
  const n = [[15, 'red'], [40, 'orange'], [65, 'yellow'], [160, 'green'], [195, 'cyan'], [255, 'blue'], [290, 'purple'], [335, 'magenta'], [360, 'red']].find(([x]) => hue < x)[1];
  return (l < 0.3 ? 'dark ' : l > 0.75 ? 'light ' : '') + n;
}
const where = (cx, cy, W, H) => `${cy < H / 3 ? 'top' : cy > (2 * H) / 3 ? 'bottom' : 'middle'} ${cx < W / 3 ? 'left' : cx > (2 * W) / 3 ? 'right' : 'centre'}`.replace('middle centre', 'centre');
const slug = (s) => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');

// ── rendering (resvg) ────────────────────────────────────────────────────────
const svgDoc = (W, H, body, defs = '') => `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">${defs ? `<defs>${defs}</defs>` : ''}${body}</svg>`;
/** Bounds, area and mean colour of what an SVG really draws. */
function measure(svg, W, H) {
  const r = new Resvg(svg, { fitTo: { mode: 'original' }, font: { loadSystemFonts: false } });
  const b = r.getBBox();
  if (!b || !(b.width > 0) || !(b.height > 0)) return null;
  const img = r.render(), px = img.pixels, k = img.width / W;
  let n = 0, cr = 0, cg = 0, cb = 0;
  for (let i = 0; i < px.length; i += 4) { const a = px[i + 3]; if (a < 128) continue; n++; cr += px[i]; cg += px[i + 1]; cb += px[i + 2]; }
  return { bbox: { x: b.x, y: b.y, width: b.width, height: b.height }, area: n / (k * k) / (W * H), colour: n ? hex(cr / n, cg / n, cb / n) : null };
}
function renderPng(svg, file) {
  // Cropped to what the layer draws (resvg's own bbox object, as cropByBBox wants it).
  const r = new Resvg(svg, { fitTo: { mode: 'original' }, font: { loadSystemFonts: false } }), b = r.getBBox();
  if (b && b.width > 0 && b.height > 0) r.cropByBBox(b);
  fs.writeFileSync(file, r.render().asPng());
}

// ── SVG → layers ─────────────────────────────────────────────────────────────
const SHAPES = new Set(['path', 'rect', 'circle', 'ellipse', 'polygon', 'polyline', 'line', 'text', 'image', 'use', 'g']);
const sizeOf = (root) => {
  const vb = (root.attributes.viewBox ?? '').split(/[\s,]+/).map(Number);
  const W = parseFloat(root.attributes.width) || vb[2] || 1000, H = parseFloat(root.attributes.height) || vb[3] || 1000;
  return { W, H, viewBox: vb.length === 4 && vb.every(Number.isFinite) ? vb : [0, 0, W, H] };
};
/** The SVG's own layers: top-level groups and shapes (one level deeper when everything sits in one wrapper group). */
function svgLayerNodes(root) {
  let top = root.children.filter((c) => SHAPES.has(c.name));
  const wrap = [];
  while (top.length === 1 && top[0].name === 'g' && top[0].children.some((c) => SHAPES.has(c.name))) { wrap.push(top[0]); top = top[0].children.filter((c) => SHAPES.has(c.name)); }
  return { nodes: top, wrap };
}
const wrapIn = (wrap, inner) => wrap.reduceRight((acc, g) => stringify({ ...g, children: [] }).replace(/<\/g>$|\/>$/, (m) => (m === '/>' ? `>${acc}</g>` : `${acc}</g>`)), inner);
const labelOf = (n) => n.attributes['inkscape:label'] ?? n.attributes['data-name'] ?? n.attributes.id ?? null;

function fillOf(node, defsById) {
  // A group: the fill of its first painted descendant (layers usually hold one main shape).
  if (node.name === "g" && !node.attributes.fill) { for (const c of node.children ?? []) { const f = fillOf(c, defsById); if (f) return f; } return null; }
  const f = node.attributes.fill ?? (node.attributes.style?.match(/fill:\s*([^;]+)/)?.[1]);
  if (!f || f === 'none') return null;
  const ref = f.match(/url\(#([^)]+)\)/)?.[1];
  if (ref && defsById.get(ref)) { const g = defsById.get(ref); return { type: 'gradient', kind: g.name === 'radialGradient' ? 'radial' : 'linear', stops: g.children.filter((s) => s.name === 'stop').map((s) => ({ offset: parseFloat(s.attributes.offset) || 0, color: s.attributes['stop-color'] ?? s.attributes.style?.match(/stop-color:\s*([^;]+)/)?.[1] })) }; }
  return { type: 'solid', color: f.startsWith('#') ? f.toUpperCase() : f };
}

/** Group traced paths (VTracer stacked output, bottom → top) into layers. */
function groupTraced(items, W, H, { minArea = 0.004, joinDelta = 14 }) {
  const layers = [];
  const details = new Map();
  for (const it of items) {
    if (!it.m) continue;
    const big = it.m.area >= minArea;
    const last = layers[layers.length - 1];
    if (big && last && !last.details && deltaE(last.colour, it.colour) < joinDelta && overlaps(last.bbox, it.m.bbox)) { // a gradient band of the shape below
      last.items.push(it); last.bbox = union(last.bbox, it.m.bbox); last.area += it.m.area; continue;
    }
    if (big) { layers.push({ items: [it], colour: it.colour, bbox: it.m.bbox, area: it.m.area }); continue; }
    const fam = colourName(it.colour);
    let d = details.get(fam);
    if (!d) { d = { items: [], colour: it.colour, bbox: it.m.bbox, area: 0, details: true }; details.set(fam, d); layers.push(d); }
    d.items.push(it); d.bbox = union(d.bbox, it.m.bbox); d.area += it.m.area;
  }
  return layers.filter((l) => !(l.details && l.area < 0.00005));
}
const union = (a, b) => { const x = Math.min(a.x, b.x), y = Math.min(a.y, b.y); return { x, y, width: Math.max(a.x + a.width, b.x + b.width) - x, height: Math.max(a.y + a.height, b.y + b.height) - y }; };
const overlaps = (a, b) => a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;

// ── public: read ─────────────────────────────────────────────────────────────
export const TRACE_PRESETS = {
  // Illustrator-style Image Trace presets, VTracer settings.
  logo: { filterSpeckle: 4, colorPrecision: 6, layerDifference: 16, cornerThreshold: 60, lengthThreshold: 4, spliceThreshold: 45 },
  poster: { filterSpeckle: 4, colorPrecision: 7, layerDifference: 10, cornerThreshold: 60, lengthThreshold: 4, spliceThreshold: 45 },
  detailed: { filterSpeckle: 2, colorPrecision: 8, layerDifference: 6, cornerThreshold: 45, lengthThreshold: 3, spliceThreshold: 30 },
  flat: { filterSpeckle: 10, colorPrecision: 5, layerDifference: 28, cornerThreshold: 90, lengthThreshold: 6, spliceThreshold: 60 },
};

/**
 * Read a file as layers. Writes layers.json, one SVG + PNG per layer and sheet.png into outDir.
 * @returns the layers document (also in layers.json).
 */
export async function readLayers(file, { outDir, ffmpeg, trace = 'logo', minArea = 0.004, method = 'auto', semantic = true, maxLayers = 0, fold = false, mode = 'layers' } = {}) {
  const ext = path.extname(file).toLowerCase();
  fs.mkdirSync(outDir, { recursive: true });
  for (const f of fs.readdirSync(outDir)) if (/^layer-|^sheet\.png$|^layers\.json$|^traced\.svg$/.test(f)) fs.rmSync(path.join(outDir, f));
  let doc, pic = null;
  const sam = await import('./sam-layers.mjs');
  if (mode === 'flat') {
    // The whole picture as one layer of real pixels (Ken Burns, a backdrop): no segmentation.
    const img = await sam.decodeRgba(file, ffmpeg, 100000), id = 'layer-01-picture';
    await sam.writePng(path.join(outDir, `${id}.png`), img.w, img.h, img.rgba, ffmpeg);
    fs.writeFileSync(path.join(outDir, `${id}.svg`), svgDoc(img.w, img.h, `<rect width="${img.w}" height="${img.h}" fill="#000"/>`));
    doc = { source: 'flat', photo: true, width: img.W0, height: img.H0, layers: [{ id, name: 'Picture', z: 0, type: 'raster', source: 'flat', bbox: { x: 0, y: 0, width: img.W0, height: img.H0 }, center: { x: img.W0 / 2, y: img.H0 / 2 }, area: 1, colour: null, fill: { type: 'photo' }, opacity: 1, blendMode: 'normal', visible: true, svg: `${id}.svg`, png: `${id}.png` }] };
    semantic = false;
  } else if (ext === '.psd' || ext === '.psb') doc = await readPsdLayers(file, outDir, ffmpeg);
  else if (ext !== '.svg' && method !== 'trace' && fs.existsSync(path.join(sam.samModelDir(), 'vision_encoder_quantized.onnx'))) {
    // Detect first (Florence-2): its boxes become SAM box prompts for the subjects, and name the layers after.
    if (semantic) { try { pic = await (await import('./semantic.mjs')).describePicture(file); } catch { pic = null; } }
    doc = await samDoc(file, outDir, ffmpeg, sam, trace, maxLayers, fold, pic?.objects ?? [], mode);
  }
  else {
    let svgText, source;
    if (ext === '.svg') { svgText = fs.readFileSync(file, 'utf8'); source = 'svg'; }
    else {
      const cfg = { colorMode: ColorMode.Color, hierarchical: Hierarchical.Stacked, mode: PathSimplifyMode.Spline, maxIterations: 10, pathPrecision: 2, ...(TRACE_PRESETS[trace] ?? TRACE_PRESETS.logo) };
      svgText = await vectorize(fs.readFileSync(file), cfg);
      fs.writeFileSync(path.join(outDir, 'traced.svg'), svgText);
      source = 'trace';
    }
    doc = svgLayers(svgText, source, outDir, { minArea });
  }
  doc.file = file;
  doc.sheet = path.join(outDir, 'sheet.png');
  // Names by meaning for pictures read from pixels (PSD / SVG keep their authors' names).
  if (semantic && (doc.source === 'sam' || doc.source === 'trace')) {
    try { await (await import('./semantic.mjs')).nameLayers(doc, outDir, { pic }); } catch (e) { doc.namingError = String(e.message ?? e).slice(0, 200); }
  }
  await writeSheet(doc, file, ffmpeg);
  fs.writeFileSync(path.join(outDir, 'layers.json'), JSON.stringify(doc, null, 1));
  return doc;
}

function svgLayers(svgText, source, outDir, { minArea }) {
  const root = parseSync(svgText);
  const { W, H, viewBox } = sizeOf(root);
  const defsNodes = [];
  const defsById = new Map();
  const walk = (n) => { if (n.name === 'defs') defsNodes.push(n); if (n.attributes?.id) defsById.set(n.attributes.id, n); (n.children ?? []).forEach(walk); };
  walk(root);
  const defs = defsNodes.map((d) => d.children.map(stringify).join('')).join('');
  const vb = viewBox;
  const ns = Object.entries(root.attributes).filter(([k]) => k.startsWith("xmlns:") && k !== "xmlns:xlink").map(([k, v]) => ` ${k}="${v}"`).join("");
  const doc0 = (body) => `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink"${ns} width="${W}" height="${H}" viewBox="${vb.join(' ')}">${defs ? `<defs>${defs}</defs>` : ''}${body}</svg>`;
  const { nodes, wrap } = svgLayerNodes(root);
  let groups;
  if (source === 'trace') {
    // Strip VTracer's translate() per path into the measurement; keep the markup as is.
    const items = nodes.map((n) => { const markup = stringify(n); return { markup, colour: (n.attributes.fill ?? '#000000').toUpperCase(), m: measure(doc0(markup), W, H) }; });
    groups = groupTraced(items, W, H, { minArea }).map((g) => ({ markup: g.items.map((i) => i.markup).join(''), count: g.items.length, details: !!g.details, fills: [...new Set(g.items.map((i) => i.colour))] }));
  } else {
    groups = nodes.map((n) => ({ markup: wrapIn(wrap, stringify(n)), count: 1, node: n, label: labelOf(n), fill: fillOf(n, defsById) }));
  }
  const layers = [], used = new Map();
  groups.forEach((g, z) => {
    const svg = doc0(g.markup), m = measure(svg, W, H);
    if (!m) return;
    const cx = m.bbox.x + m.bbox.width / 2, cy = m.bbox.y + m.bbox.height / 2, cname = colourName(m.colour ?? '#000000');
    const full = m.bbox.width >= W * 0.98 && m.bbox.height >= H * 0.98;
    let name = g.label ?? (full && z === 0 ? 'Background' : `${cname[0].toUpperCase() + cname.slice(1)} ${g.details ? 'details' : 'shape'} (${where(cx, cy, W, H)})`);
    used.set(name, (used.get(name) ?? 0) + 1); if (used.get(name) > 1) name += ` ${used.get(name)}`;
    const fill = g.fill ?? (g.fills ? (g.fills.length === 1 ? { type: 'solid', color: g.fills[0] } : { type: 'bands', colors: g.fills }) : { type: 'solid', color: m.colour });
    const id = `layer-${String(layers.length + 1).padStart(2, '0')}-${slug(name)}`;
    fs.writeFileSync(path.join(outDir, `${id}.svg`), svg);
    renderPng(svg, path.join(outDir, `${id}.png`));
    layers.push({ id, name, z: layers.length, type: 'vector', source, bbox: round(m.bbox), center: { x: r2(cx), y: r2(cy) }, area: r4(m.area), colour: m.colour, colourName: cname, fill, opacity: 1, blendMode: 'normal', visible: true, paths: g.count, ...(g.details ? { details: true } : {}), svg: `${id}.svg`, png: `${id}.png` });
  });
  return { source, width: W, height: H, layers };
}

async function readPsdLayers(file, outDir, ffmpeg) {
  const { writePng } = await import('./sam-layers.mjs'), pending = [];
  const psd = readPsd(fs.readFileSync(file), { useImageData: true, skipThumbnail: true });
  const W = psd.width, H = psd.height, layers = [];
  const visit = (nodes, parents) => {
    for (const l of nodes ?? []) {
      if (l.children) { visit(l.children, [...parents, l.name]); continue; }
      const img = l.imageData;
      if (!img || !img.width || !img.height) continue;
      let n = 0, cr = 0, cg = 0, cb = 0; for (let i = 0; i < img.data.length; i += 4) { if (img.data[i + 3] < 128) continue; n++; cr += img.data[i]; cg += img.data[i + 1]; cb += img.data[i + 2]; }
      const colour = n ? hex(cr / n, cg / n, cb / n) : '#000000';
      const bbox = { x: l.left ?? 0, y: l.top ?? 0, width: img.width, height: img.height };
      const id = `layer-${String(layers.length + 1).padStart(2, '0')}-${slug(l.name ?? 'layer')}`;
      pending.push(writePng(path.join(outDir, `${id}.png`), img.width, img.height, img.data instanceof Uint8Array ? img.data : new Uint8Array(img.data.buffer, img.data.byteOffset, img.data.length)));
      layers.push({ id, name: l.name ?? id, group: parents.join(' / ') || undefined, z: layers.length, type: 'raster', source: 'psd', bbox, center: { x: bbox.x + bbox.width / 2, y: bbox.y + bbox.height / 2 }, area: r4(n / (W * H)), colour, colourName: colourName(colour), fill: { type: 'image' }, opacity: r2((l.opacity ?? 1) * (l.fillOpacity ?? 1)), blendMode: l.blendMode ?? 'normal', visible: !l.hidden, clipping: !!l.clipping || undefined, png: `${id}.png` });
    }
  };
  visit(psd.children, []);
  await Promise.all(pending);
  return { source: 'psd', width: W, height: H, layers };
}
const r2 = (v) => Math.round(v * 100) / 100, r4 = (v) => Math.round(v * 10000) / 10000;
const round = (b) => ({ x: r2(b.x), y: r2(b.y), width: r2(b.width), height: r2(b.height) });

/** Contact sheet: the original, every layer on its own (labelled with z and name), drawn by resvg. */
async function writeSheet(doc, file, ffmpeg) {
  const dir = path.dirname(doc.sheet), T = 220, cols = 4, pad = 10, lab = 34;
  const rows = Math.ceil((doc.layers.length + 1) / cols), SW = cols * (T + pad) + pad, SH = rows * (T + lab + pad) + pad;
  const dataUri = (f) => { const b = fs.readFileSync(f); return `data:image/png;base64,${b.toString('base64')}`; };
  let orig;
  const ext = path.extname(file).toLowerCase();
  if (ext === '.svg') orig = `data:image/svg+xml;base64,${Buffer.from(fs.readFileSync(file)).toString('base64')}`;
  else if (ext === '.png' || ext === '.jpg' || ext === '.jpeg') orig = `data:image/${ext === '.png' ? 'png' : 'jpeg'};base64,${fs.readFileSync(file).toString('base64')}`;
  else { try { const sharp = (await import('sharp')).default; orig = `data:image/png;base64,${(await sharp(file, { limitInputPixels: false }).png().toBuffer()).toString('base64')}`; } catch { orig = null; } }
  const k = Math.min(T / doc.width, T / doc.height), cw = doc.width * k, ch = doc.height * k;
  const cell = (i, inner, label) => { const x = pad + (i % cols) * (T + pad), y = pad + Math.floor(i / cols) * (T + lab + pad);
    return `<g transform="translate(${x},${y})"><rect width="${T}" height="${T}" fill="url(#chk)"/>${inner}<text x="2" y="${T + 14}" font-family="Arial" font-size="12" fill="#EEE">${label.replace(/&/g, '&amp;').replace(/</g, '&lt;')}</text></g>`; };
  const esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;');
  let body = '';
  if (orig) body += cell(0, `<image x="${(T - cw) / 2}" y="${(T - ch) / 2}" width="${cw}" height="${ch}" href="${orig}"/>`, 'original');
  doc.layers.forEach((l, i) => {
    const b = l.bbox, inner = `<image x="${(T - cw) / 2 + b.x * k}" y="${(T - ch) / 2 + b.y * k}" width="${Math.max(1, b.width * k)}" height="${Math.max(1, b.height * k)}" preserveAspectRatio="none" href="${dataUri(path.join(dir, l.png))}"/>` +
      `<rect x="${(T - cw) / 2 + b.x * k}" y="${(T - ch) / 2 + b.y * k}" width="${b.width * k}" height="${b.height * k}" fill="none" stroke="#22D3EE" stroke-width="1" stroke-dasharray="3 2"/>`;
    body += cell(i + 1, inner, `${l.z} ${esc(l.name)}`.slice(0, 34));
  });
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${SW}" height="${SH}"><defs><pattern id="chk" width="16" height="16" patternUnits="userSpaceOnUse"><rect width="16" height="16" fill="#3A3A3A"/><rect width="8" height="8" fill="#4A4A4A"/><rect x="8" y="8" width="8" height="8" fill="#4A4A4A"/></pattern></defs><rect width="${SW}" height="${SH}" fill="#1E1E1E"/>${body}</svg>`;
  fs.writeFileSync(doc.sheet, new Resvg(svg, { font: { loadSystemFonts: true, defaultFontFamily: 'Arial' } }).render().asPng());
}

// ── flat picture → layers with Segment Anything (+ Depth Anything when installed) ─
async function samDoc(file, outDir, ffmpeg, sam, trace, maxLayers, fold, subjects, mode) {
  const r = await sam.samLayers(file, { ffmpeg, maxLayers, fold, subjects, mode });
  const { img } = r, W = img.W0, H = img.H0, layers = [], used = new Map();
  for (const L of r.layers) {
    // The layer's own pixels (hidden part filled), cropped to its bounds, traced to vector.
    const bx = Math.round(L.bbox.x * img.k), by = Math.round(L.bbox.y * img.k), bw = Math.max(1, Math.round(L.bbox.width * img.k)), bh = Math.max(1, Math.round(L.bbox.height * img.k));
    const crop = new Uint8Array(bw * bh * 4), cleanCrop = L.clean ? new Uint8Array(bw * bh * 4) : null;
    for (let y = 0; y < bh; y++) { crop.set(L.rgba.subarray(((by + y) * img.w + bx) * 4, ((by + y) * img.w + bx + bw) * 4), y * bw * 4); if (cleanCrop) cleanCrop.set(L.clean.subarray(((by + y) * img.w + bx) * 4, ((by + y) * img.w + bx + bw) * 4), y * bw * 4); }
    const cname = colourName(L.colour ?? '#000000'), cx = L.bbox.x + L.bbox.width / 2, cy = L.bbox.y + L.bbox.height / 2;
    const planesBy = r.layers.filter((x) => x.plane != null).sort((a, b) => a.planeDepth - b.planeDepth);
    const planeName = L.plane != null ? (planesBy.length === 1 ? 'Middle plane' : planesBy.indexOf(L) === 0 ? 'Far plane' : planesBy.indexOf(L) === planesBy.length - 1 ? 'Near plane' : 'Middle plane') : null;
    let name = L.subject ? L.subject[0].toUpperCase() + L.subject.slice(1) : planeName ? planeName : L.details ? 'Line art and details' : L.base ? 'Base' : L.background ? 'Background' : `${cname[0].toUpperCase() + cname.slice(1)} ${L.part ? 'part' : 'object'} (${where(cx, cy, W, H)})`;
    used.set(name, (used.get(name) ?? 0) + 1); if (used.get(name) > 1) name += ` ${used.get(name)}`;
    const id = `layer-${String(layers.length + 1).padStart(2, '0')}-${slug(name)}`;
    await sam.writePng(path.join(outDir, `${id}.png`), bw, bh, crop, ffmpeg);
    if (L.background && L.visible > 0 && img.rgba && (() => { let t0 = 0; for (let i = 3; i < img.rgba.length; i += 4) if (img.rgba[i] < 128) t0++; return t0 < 0.02 * img.w * img.h; })()) {
      // The background as a smooth gradient: colour = a + b·x + c·y fitted (least squares) to 16×16 cell means.
      const G = 16, cells = [];
      for (let gy = 0; gy < G; gy++) for (let gx = 0; gx < G; gx++) { let r0 = 0, g0 = 0, b0 = 0, c = 0; for (let y = Math.floor(gy * img.h / G); y < Math.floor((gy + 1) * img.h / G); y++) for (let x = Math.floor(gx * img.w / G); x < Math.floor((gx + 1) * img.w / G); x++) { const i = (y * img.w + x) * 4; r0 += L.rgba[i]; g0 += L.rgba[i + 1]; b0 += L.rgba[i + 2]; c++; } if (c) cells.push([(gx + 0.5) / G, (gy + 0.5) / G, r0 / c, g0 / c, b0 / c]); }
      const fit = [2, 3, 4].map((ch) => { let sx = 0, sy = 0, sxx = 0, syy = 0, sxy = 0, sv = 0, sxv = 0, syv = 0; const N = cells.length; for (const c of cells) { sx += c[0]; sy += c[1]; sxx += c[0] * c[0]; syy += c[1] * c[1]; sxy += c[0] * c[1]; sv += c[ch]; sxv += c[0] * c[ch]; syv += c[1] * c[ch]; } const mx = sx / N, my = sy / N, cxx = sxx / N - mx * mx, cyy = syy / N - my * my, cxy = sxy / N - mx * my, vx = sxv / N - mx * sv / N, vy = syv / N - my * sv / N, det = cxx * cyy - cxy * cxy || 1e-9; const bx = (vx * cyy - vy * cxy) / det, by = (vy * cxx - vx * cxy) / det; return { a: sv / N - bx * mx - by * my, bx, by }; });
      let dx = fit.reduce((s0, f) => s0 + f.bx * Math.sign(f.bx + f.by || 1) * Math.abs(f.bx), 0), dy = fit.reduce((s0, f) => s0 + f.by * Math.sign(f.bx + f.by || 1) * Math.abs(f.by), 0); const dl = Math.hypot(dx, dy) || 1; dx /= dl; dy /= dl;
      const ts = [0, 0.5, 1].map((t) => [0.5 + (t - 0.5) * dx * 1.2, 0.5 + (t - 0.5) * dy * 1.2]);
      const stops = ts.map(([u, v]) => hex(...fit.map((f) => f.a + f.bx * u + f.by * v)));
      // How far the plane gradient is from the real background (a photo backdrop has light falloff, texture, bokeh).
      let gradErr = 0; { let d = 0, c = 0; for (let y = 0; y < img.h; y += 3) for (let x = 0; x < img.w; x += 3) { const i = (y * img.w + x) * 4; if (!L.rgba[i + 3]) continue; const u = (x + 0.5) / img.w, v = (y + 0.5) / img.h; for (let ch = 0; ch < 3; ch++) d += Math.abs(fit[ch].a + fit[ch].bx * u + fit[ch].by * v - L.rgba[i + ch]); c++; } gradErr = c ? d / (c * 3 * 255) : 0; }
      const svgBg = svgDoc(W, H, `<rect width="${W}" height="${H}" fill="url(#bg)"/>`, `<linearGradient id="bg" x1="${r2(ts[0][0])}" y1="${r2(ts[0][1])}" x2="${r2(ts[2][0])}" y2="${r2(ts[2][1])}">${stops.map((c, k) => `<stop offset="${k / 2}" stop-color="${c}"/>`).join('')}</linearGradient>`);
      fs.writeFileSync(path.join(outDir, `${id}.svg`), svgBg);
      layers.push({ id, name, z: layers.length, type: 'vector', source: 'sam', bbox: round(L.bbox), center: { x: r2(cx), y: r2(cy) }, area: 1, visibleShare: r2(L.visible), colour: L.colour, colourName: cname, fill: { type: gradErr > 0.03 ? 'photo' : 'gradient', kind: 'linear', stops: stops.map((c, k) => ({ offset: k / 2, color: c })) }, vectorError: r4(gradErr), opacity: 1, blendMode: 'normal', visible: true, ...(L.depth != null ? { depth: r4(L.depth) } : {}), svg: `${id}.svg`, png: `${id}.png` });
      continue;
    }
    // The trace reads the clean version (flat colours, no fringes) when there is one.
    if (cleanCrop) await sam.writePng(path.join(outDir, `${id}.clean.png`), bw, bh, cleanCrop, ffmpeg);
    const traced = await vectorize(fs.readFileSync(path.join(outDir, cleanCrop ? `${id}.clean.png` : `${id}.png`)), { colorMode: ColorMode.Color, hierarchical: Hierarchical.Stacked, mode: PathSimplifyMode.Spline, maxIterations: 10, pathPrecision: 2, ...(TRACE_PRESETS[L.photo ? 'detailed' : L.details || L.hasDetail ? 'poster' : trace] ?? TRACE_PRESETS.logo), ...(L.details ? { filterSpeckle: 1 } : {}) });
    const paths = traced.replace(/<\?xml[^>]*>|<!--[^>]*-->/g, '').replace(/<\/?svg[^>]*>/g, '');
    const svg = svgDoc(W, H, `<g transform="translate(${L.bbox.x},${L.bbox.y}) scale(${1 / img.k})">${paths}</g>`);
    // What tracing would lose: the traced layer drawn at the crop's size against the layer's real pixels
    // (mean absolute colour difference inside the layer). Visible loss (gradients banding, photo texture) → real pixels.
    let vectorError = 0;
    { const rs = new Resvg(svgDoc(bw, bh, `<g transform="translate(${-bx},${-by})"><g transform="scale(${img.k})"><g transform="translate(${L.bbox.x},${L.bbox.y}) scale(${1 / img.k})">${paths}</g></g></g>`), { fitTo: { mode: 'original' }, font: { loadSystemFonts: false } }).render().pixels;
      let d = 0, c = 0; for (let i = 0; i < bw * bh; i++) { if (crop[i * 4 + 3] < 128) continue; c++; d += Math.abs(rs[i * 4] - crop[i * 4]) + Math.abs(rs[i * 4 + 1] - crop[i * 4 + 1]) + Math.abs(rs[i * 4 + 2] - crop[i * 4 + 2]); }
      vectorError = c ? d / (c * 3 * 255) : 0; }
    const realPixels = !L.details && (L.photo || vectorError > 0.02);
    fs.writeFileSync(path.join(outDir, `${id}.svg`), svg);
    layers.push({ id, name, z: layers.length, type: 'vector', source: 'sam', bbox: round(L.bbox), center: { x: r2(cx), y: r2(cy) }, area: r4(L.area), visibleShare: r2(L.visible), colour: L.colour, colourName: cname,
      fill: { type: realPixels ? 'photo' : 'solid', color: L.colour }, vectorError: r4(vectorError), ...(L.details ? { details: true } : {}), ...(L.plane != null ? { plane: true } : {}), opacity: 1, blendMode: 'normal', visible: true, ...(L.depth != null ? { depth: r4(L.depth) } : {}),
      ...(L.part ? { part: true, parent: r.layers.find((p) => p.index === L.parentIndex)?.z } : {}), ...(L.iou ? { confidence: r2(L.iou) } : {}), ...(L.pivot ? { pivot: { x: r2(L.pivot[0]), y: r2(L.pivot[1]), kind: L.pivotKind } } : {}), ...(L.holder ? { holderZ: L.holder.z } : {}), svg: `${id}.svg`, png: `${id}.png` });
  }
  for (const l of layers) if (l.holderZ != null) { l.holder = layers.find((x) => x.z === l.holderZ)?.name; delete l.holderZ; }
  // parent: z of the parent layer → its name
  for (const l of layers) if (l.part && l.parent != null) l.parent = layers[l.parent]?.name;
  return { source: 'sam', photo: !!r.photoLike, width: W, height: H, depth: r.depthUsed ? 'Depth Anything V2 Small (1 = near)' : 'not installed: z from stacking', segmentation: `SlimSAM-77, ${r.sam.clicks} grid clicks, ${r.sam.objects} objects, ${r.sam.parts} parts`, layers };
}

// ── public: a layer as standalone markup for import_svg ─────────────────────
/** The layer's SVG cropped to its bounds (viewBox = bbox), so it imports at its own size. */
export function layerMarkup(doc, layer, outDir, pad = 1) {
  const b = layer.bbox, svg = fs.readFileSync(path.join(outDir, layer.svg), 'utf8');
  return svg.replace(/<svg([^>]*?)\swidth="[^"]*"\s+height="[^"]*"\s+viewBox="[^"]*"/, `<svg$1 width="${r2(b.width + pad * 2)}" height="${r2(b.height + pad * 2)}" viewBox="${r2(b.x - pad)} ${r2(b.y - pad)} ${r2(b.width + pad * 2)} ${r2(b.height + pad * 2)}"`);
}

/** Trace a raster layer's PNG (a PSD layer) to vector markup, so it imports without a media import. */
export async function traceToMarkup(pngFile, bbox, trace = 'poster') {
  const svg = await vectorize(fs.readFileSync(pngFile), { colorMode: ColorMode.Color, hierarchical: Hierarchical.Stacked, mode: PathSimplifyMode.Spline, maxIterations: 10, pathPrecision: 2, ...(TRACE_PRESETS[trace] ?? TRACE_PRESETS.poster) });
  return svg.replace(/<\?xml[^>]*>|<!--[^>]*-->/g, '').replace(/<svg[^>]*>/, `<svg xmlns="http://www.w3.org/2000/svg" width="${bbox.width}" height="${bbox.height}" viewBox="0 0 ${bbox.width} ${bbox.height}">`);
}

// ── public: split a layer along a polygon (After Effects' duplicate + mask, done on the layer's file) ─
/** Point in polygon (even-odd). */
const inPoly = (x, y, poly) => { let c = false; for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) { const [xi, yi] = poly[i], [xj, yj] = poly[j]; if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi || 1e-9) + xi) c = !c; } return c; };
async function tracePng(pngFile, bbox, k, W, H, trace) {
  const traced = await vectorize(fs.readFileSync(pngFile), { colorMode: ColorMode.Color, hierarchical: Hierarchical.Stacked, mode: PathSimplifyMode.Spline, maxIterations: 10, pathPrecision: 2, ...(TRACE_PRESETS[trace] ?? TRACE_PRESETS.logo) });
  const paths = traced.replace(/<\?xml[^>]*>|<!--[^>]*-->/g, '').replace(/<\/?svg[^>]*>/g, '');
  return svgDoc(W, H, `<g transform="translate(${bbox.x},${bbox.y}) scale(${1 / k})">${paths}</g>`);
}
/**
 * Cut layer `name` of a read picture (outDir holds its layers.json) along `polygon` (picture px): what lies inside
 * becomes a new layer `newName` right above it, the rest stays. Both are re-traced; layers.json is updated.
 */
export async function splitLayer(outDir, name, polygon, newName, { ffmpeg, trace = 'logo' }) {
  const file = path.join(outDir, 'layers.json'), doc = JSON.parse(fs.readFileSync(file, 'utf8'));
  const L = findLayer(doc, name);
  if (!L) throw new Error(`No layer "${name}". Layers: ${doc.layers.map((l) => l.name).join(', ')}`);
  if (doc.layers.some((l) => l.name === newName)) throw new Error(`A layer "${newName}" exists already.`);
  const { decodeRgba, writePng } = await import('./sam-layers.mjs');
  const img = await decodeRgba(path.join(outDir, L.png), ffmpeg, 100000), k = img.w / L.bbox.width;
  const a = new Uint8Array(img.rgba), b = new Uint8Array(img.rgba.length);
  let nIn = 0, nOut = 0;
  const boxIn = [Infinity, Infinity, -Infinity, -Infinity], boxOut = [Infinity, Infinity, -Infinity, -Infinity];
  for (let y = 0; y < img.h; y++) for (let x = 0; x < img.w; x++) {
    const i = (y * img.w + x) * 4; if (img.rgba[i + 3] < 128) continue;
    const px = L.bbox.x + (x + 0.5) / k, py = L.bbox.y + (y + 0.5) / k;
    if (inPoly(px, py, polygon)) { for (let c = 0; c < 4; c++) b[i + c] = img.rgba[i + c]; a[i + 3] = 0; nIn++; boxIn[0] = Math.min(boxIn[0], x); boxIn[1] = Math.min(boxIn[1], y); boxIn[2] = Math.max(boxIn[2], x); boxIn[3] = Math.max(boxIn[3], y); }
    else { nOut++; boxOut[0] = Math.min(boxOut[0], x); boxOut[1] = Math.min(boxOut[1], y); boxOut[2] = Math.max(boxOut[2], x); boxOut[3] = Math.max(boxOut[3], y); }
  }
  if (!nIn) throw new Error(`The polygon holds none of "${name}" (its bounds: ${JSON.stringify(L.bbox)}).`);
  // Write each half cropped to what it holds.
  const save = async (rgbaFull, box, id) => {
    const cw = box[2] - box[0] + 1, ch = box[3] - box[1] + 1, crop = new Uint8Array(cw * ch * 4);
    for (let y = 0; y < ch; y++) crop.set(rgbaFull.subarray(((box[1] + y) * img.w + box[0]) * 4, ((box[1] + y) * img.w + box[2] + 1) * 4), y * cw * 4);
    await writePng(path.join(outDir, `${id}.png`), cw, ch, crop, ffmpeg);
    const bbox = { x: r2(L.bbox.x + box[0] / k), y: r2(L.bbox.y + box[1] / k), width: r2(cw / k), height: r2(ch / k) };
    fs.writeFileSync(path.join(outDir, `${id}.svg`), await tracePng(path.join(outDir, `${id}.png`), bbox, k, doc.width, doc.height, trace));
    return bbox;
  };
  const newId = `${L.id}-${slug(newName)}`;
  const nb = await save(b, boxIn, newId);
  const total = nIn + nOut;
  const part = { ...L, id: newId, name: newName, bbox: nb, center: { x: r2(nb.x + nb.width / 2), y: r2(nb.y + nb.height / 2) }, area: r4((L.area * nIn) / total), type: 'vector', svg: `${newId}.svg`, png: `${newId}.png`, splitFrom: L.name, polygon };
  if (nOut) { const ob = await save(a, boxOut, L.id); Object.assign(L, { bbox: ob, center: { x: r2(ob.x + ob.width / 2), y: r2(ob.y + ob.height / 2) }, area: r4((L.area * nOut) / total), type: 'vector', svg: `${L.id}.svg`, png: `${L.id}.png` }); }
  const at = doc.layers.indexOf(L);
  if (nOut) doc.layers.splice(at + 1, 0, part); else doc.layers[at] = part;
  doc.layers.forEach((l, z) => { l.z = z; });
  fs.writeFileSync(file, JSON.stringify(doc, null, 1));
  return { doc, part, kept: nOut ? L : null };
}

/** A layer by its name, or by the description it had before it was named by meaning (recipes keep working). */
export function findLayer(doc, name) { return doc.layers.find((l) => l.name === name) ?? doc.layers.find((l) => l.description === name); }
