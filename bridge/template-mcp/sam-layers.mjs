// Picture → layers with Segment Anything + Depth Anything, the models Premation itself ships / pins:
//   • SAM (SlimSAM, resources/models/object-matte — the Object Matte / Find Objects model) proposes every
//     object and part, the way the engine's Find Objects does (native/engine/src/jobs/subject_edit.cpp
//     proposal_grid / select_proposals, sam_pipeline.hpp pre/post-processing): a grid of single clicks,
//     each answered with SAM's three masks (part / object / whole), kept when SAM rates it and the mask is
//     stable, duplicates removed;
//   • Depth Anything V2 Small (Premation's Make 3D model, electron/models.json `depth-anything`, when
//     installed) gives each layer its depth (median of the relative inverse depth over its pixels, 1 = near);
//     without it, depth comes from the stacking (a smaller mask on a larger one is in front);
//   • the part of each layer hidden behind the layers in front of it is filled (push-pull inpainting from
//     its own visible pixels), so a layer moved away shows a whole shape, not a hole.
// Output: per layer an RGBA PNG (picture size), bounds, depth, z, visible share; the caller traces / imports.
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { createRequire } from 'node:module';
import { spawnSync } from 'node:child_process';

const require = createRequire(import.meta.url);
const ort = require('onnxruntime-node');

const IN = 1024, MASK = 256, MEAN = [0.485, 0.456, 0.406], STD = [0.229, 0.224, 0.225];

export function samModelDir() {
  const app = process.env.PREMATION_APP_DIR || (process.platform === 'win32' ? 'E:\\AI\\premation-dl\\app' : '/home/user/premation-dl/squashfs-root');
  return path.join(app, 'resources', 'models', 'object-matte');
}
export function depthModelFile() {
  const dirs = [process.env.PREMATION_DEPTH_USER_DIR, path.join(os.homedir(), '.premation-bridge', 'userData', 'models', 'depth-anything'),
    process.env.APPDATA && path.join(process.env.APPDATA, 'Premation', 'models', 'depth-anything'), process.env.APPDATA && path.join(process.env.APPDATA, 'premation', 'models', 'depth-anything')].filter(Boolean);
  for (const d of dirs) { const f = path.join(d, 'depth_anything_v2_small.onnx'); if (fs.existsSync(f)) return f; }
  return null;
}

export function decodeRgba(file, ffmpeg, maxSide = 1024) {
  const probe = spawnSync(ffmpeg, ['-hide_banner', '-i', file], { encoding: 'utf8' });
  const m = /Video:.*?(\d{2,5})x(\d{2,5})/.exec(probe.stderr ?? '');
  if (!m) throw new Error(`ffmpeg could not read "${file}"`);
  const W0 = +m[1], H0 = +m[2], k = Math.min(1, maxSide / Math.max(W0, H0)), w = Math.round(W0 * k), h = Math.round(H0 * k);
  const r = spawnSync(ffmpeg, ['-v', 'error', '-i', file, '-frames:v', '1', '-vf', `scale=${w}:${h}:flags=area`, '-f', 'rawvideo', '-pix_fmt', 'rgba', '-'], { maxBuffer: w * h * 4 + 4096 });
  if (r.status !== 0) throw new Error(`ffmpeg decode failed: ${r.stderr}`);
  return { W0, H0, w, h, k, rgba: new Uint8Array(r.stdout.buffer, r.stdout.byteOffset, w * h * 4) };
}
export function writePng(file, w, h, rgba, ffmpeg) {
  const r = spawnSync(ffmpeg, ['-v', 'error', '-y', '-f', 'rawvideo', '-pix_fmt', 'rgba', '-s', `${w}x${h}`, '-i', '-', '-frames:v', '1', file], { input: Buffer.from(rgba.buffer, rgba.byteOffset, rgba.length) });
  if (r.status !== 0) throw new Error(`png write failed: ${r.stderr}`);
}

// ── SAM ──────────────────────────────────────────────────────────────────────
/** sam_pipeline.hpp preprocess: letterbox into 1024² (area-filtered when larger, nearest when smaller), ImageNet-normalised, 0 padding after. */
function samInput(img) {
  const { w, h, rgba } = img, scale = IN / Math.max(w, h), rw = Math.round(w * scale), rh = Math.round(h * scale);
  const px = new Float32Array(3 * IN * IN);
  for (let y = 0; y < rh; y++) for (let x = 0; x < rw; x++) {
    let sx0 = x / scale, sx1 = (x + 1) / scale, sy0 = y / scale, sy1 = (y + 1) / scale;
    if (scale >= 1) { sx0 = sx1 = Math.min(w - 1, Math.floor((x + 0.5) / scale)); sy0 = sy1 = Math.min(h - 1, Math.floor((y + 0.5) / scale)); }
    let s = [0, 0, 0], n = 0;
    for (let yy = Math.floor(sy0); yy <= Math.min(h - 1, Math.ceil(sy1) - (scale >= 1 ? 0 : 1)); yy++) for (let xx = Math.floor(sx0); xx <= Math.min(w - 1, Math.ceil(sx1) - (scale >= 1 ? 0 : 1)); xx++) { const i = (yy * w + xx) * 4; s[0] += rgba[i]; s[1] += rgba[i + 1]; s[2] += rgba[i + 2]; n++; }
    for (let c = 0; c < 3; c++) px[c * IN * IN + y * IN + x] = (s[c] / Math.max(1, n) / 255 - MEAN[c]) / STD[c];
  }
  return { px, scale };
}
/** Bilinear in logit space from the 256² plane to frame pixels (sam_pipeline upsample), > 0 = in. */
function upsample(plane, w, h, scale) {
  const out = new Uint8Array(w * h), f = scale / 4;
  for (let y = 0; y < h; y++) {
    const gy = Math.min(MASK - 1, Math.max(0, (y + 0.5) * f - 0.5)), y0 = Math.floor(gy), y1 = Math.min(MASK - 1, y0 + 1), ty = gy - y0;
    for (let x = 0; x < w; x++) {
      const gx = Math.min(MASK - 1, Math.max(0, (x + 0.5) * f - 0.5)), x0 = Math.floor(gx), x1 = Math.min(MASK - 1, x0 + 1), tx = gx - x0;
      const v = (plane[y0 * MASK + x0] * (1 - tx) + plane[y0 * MASK + x1] * tx) * (1 - ty) + (plane[y1 * MASK + x0] * (1 - tx) + plane[y1 * MASK + x1] * tx) * ty;
      if (v > 0) out[y * w + x] = 1;
    }
  }
  return out;
}

export async function samSession(img) {
  const dir = samModelDir();
  const enc = await ort.InferenceSession.create(path.join(dir, 'vision_encoder_quantized.onnx'));
  const dec = await ort.InferenceSession.create(path.join(dir, 'prompt_encoder_mask_decoder_quantized.onnx'));
  const { px, scale } = samInput(img);
  const t0 = Date.now();
  const e = await enc.run({ pixel_values: new ort.Tensor('float32', px, [1, 3, IN, IN]) });
  const encMs = Date.now() - t0;
  /** points: [[x, y, label?]] in picture px (label 1 = on it, 0 = not it) → SAM's three answers. */
  const decode = async (points) => {
    const out = await dec.run({ input_points: new ort.Tensor('float32', Float32Array.from(points.flatMap((p) => [p[0] * scale, p[1] * scale])), [1, 1, points.length, 2]),
      input_labels: new ort.Tensor('int64', BigInt64Array.from(points.map((p) => BigInt(p[2] ?? 1))), [1, 1, points.length]), image_embeddings: e.image_embeddings, image_positional_embeddings: e.image_positional_embeddings });
    return { iou: out.iou_scores.data, logits: out.pred_masks.data };
  };
  return { decode, scale, encMs, mask: (logits, k) => upsample(logits.subarray(k * MASK * MASK, (k + 1) * MASK * MASK), img.w, img.h, scale) };
}

export async function samProposals(img, { grid = 24, minIou = 0.8, minStability = 0.85, dedupe = 0.75, session } = {}) {
  const S = session ?? await samSession(img), scale = S.scale, encMs = S.encMs;
  const { w, h } = img;
  // subject_edit.cpp proposal_grid: about `grid` along the long side, half a step in from the edges.
  const step = Math.max(w, h) / grid, nx = Math.max(1, Math.round(w / step)), ny = Math.max(1, Math.round(h / step));
  const fw = Math.min(MASK, Math.max(1, Math.round((w * scale) / 4))), fh = Math.min(MASK, Math.max(1, Math.round((h * scale) / 4)));
  const plane = MASK * MASK, found = [];
  for (let gy = 0; gy < ny; gy++) for (let gx = 0; gx < nx; gx++) {
    const p = [(gx + 0.5) * w / nx, (gy + 0.5) * h / ny];
    const out = await S.decode([p]);
    const iou = out.iou, lg = out.logits;
    for (let k = 0; k < 3; k++) {
      if (iou[k] < minIou) continue;
      // Stability (SAM's automatic mask generator): the mask barely changes between logit thresholds −1 and +1.
      let hi = 0, lo = 0, cnt = 0; const on = new Uint8Array(fw * fh);
      for (let y = 0; y < fh; y++) for (let x = 0; x < fw; x++) { const v = lg[k * plane + y * MASK + x]; if (v > 1) hi++; if (v > -1) lo++; if (v > 0) { on[y * fw + x] = 1; cnt++; } }
      if (!cnt || hi / Math.max(1, lo) < minStability) continue;
      // The clicked point must be inside its own mask.
      const cx = Math.min(fw - 1, Math.floor((p[0] * scale) / 4)), cy = Math.min(fh - 1, Math.floor((p[1] * scale) / 4));
      if (!on[cy * fw + cx]) continue;
      found.push({ point: p, k, iou: iou[k], stab: hi / lo, on, count: cnt, plane: Float32Array.from(lg.subarray(k * plane, (k + 1) * plane)) });
    }
  }
  // Best first (score), then duplicates (IoU ≥ dedupe) dropped.
  found.sort((a, b) => b.iou * b.stab - a.iou * a.stab || b.count - a.count);
  const kept = [];
  for (const f of found) {
    let dup = false;
    for (const [ki, k] of kept.entries()) {
      let inter = 0; for (let i = 0; i < f.on.length; i++) inter += f.on[i] & k.on[i];
      if (inter / (f.count + k.count - inter) >= dedupe) { dup = true; break; }
      if (inter / Math.min(f.count, k.count) >= 0.85) { if (f.count > k.count) kept[ki] = f; dup = true; break; } // subject_edit.cpp select_proposals
    }
    if (!dup) kept.push(f);
  }
  return { masks: kept.map((f) => ({ point: f.point, iou: f.iou, stability: f.stab, mask: upsample(f.plane, w, h, scale) })), encMs, clicks: nx * ny, scale };
}

// ── depth ────────────────────────────────────────────────────────────────────
export async function depthMap(img, file) {
  const s = await ort.InferenceSession.create(file);
  const N = 518, { w, h, rgba } = img, x = new Float32Array(3 * N * N);
  for (let y = 0; y < N; y++) for (let xx = 0; xx < N; xx++) {
    const sx = Math.min(w - 1, Math.max(0, ((xx + 0.5) * w) / N - 0.5)), sy = Math.min(h - 1, Math.max(0, ((y + 0.5) * h) / N - 0.5));
    const x0 = Math.floor(sx), y0 = Math.floor(sy), x1 = Math.min(w - 1, x0 + 1), y1 = Math.min(h - 1, y0 + 1), tx = sx - x0, ty = sy - y0;
    for (let c = 0; c < 3; c++) {
      const g = (X, Y) => rgba[(Y * w + X) * 4 + c];
      const v = (g(x0, y0) * (1 - tx) + g(x1, y0) * tx) * (1 - ty) + (g(x0, y1) * (1 - tx) + g(x1, y1) * tx) * ty;
      x[c * N * N + y * N + xx] = (v / 255 - MEAN[c]) / STD[c];
    }
  }
  const out = await s.run({ [s.inputNames[0]]: new ort.Tensor('float32', x, [1, 3, N, N]) });
  const d = out[s.outputNames[0]].data;
  let mn = Infinity, mx = -Infinity; for (const v of d) { if (v < mn) mn = v; if (v > mx) mx = v; }
  const map = new Float32Array(w * h);
  for (let y = 0; y < h; y++) for (let xx = 0; xx < w; xx++) map[y * w + xx] = (d[Math.min(N - 1, Math.floor(((y + 0.5) * N) / h)) * N + Math.min(N - 1, Math.floor(((xx + 0.5) * N) / w))] - mn) / (mx - mn || 1);
  return map; // 1 = near
}

// ── fill what is hidden (push-pull inpainting) ──────────────────────────────
/** Fill pixels where known=0 from the known ones (Gortler et al. push-pull): average down a pyramid, pull back up bilinearly. */
function pushPull(rgb, known, w, h) {
  const levels = [{ w, h, c: Float32Array.from(rgb), a: Float32Array.from(known) }];
  while (levels[levels.length - 1].w > 1 || levels[levels.length - 1].h > 1) {
    const p = levels[levels.length - 1], W = Math.max(1, Math.ceil(p.w / 2)), H = Math.max(1, Math.ceil(p.h / 2)), c = new Float32Array(W * H * 3), a = new Float32Array(W * H);
    for (let y = 0; y < p.h; y++) for (let x = 0; x < p.w; x++) { const i = y * p.w + x, j = (y >> 1) * W + (x >> 1), wt = p.a[i]; a[j] += wt; for (let k = 0; k < 3; k++) c[j * 3 + k] += p.c[i * 3 + k] * wt; }
    for (let j = 0; j < W * H; j++) if (a[j] > 0) { for (let k = 0; k < 3; k++) c[j * 3 + k] /= a[j]; a[j] = Math.min(1, a[j]); }
    levels.push({ w: W, h: H, c, a });
  }
  for (let l = levels.length - 2; l >= 0; l--) {
    const p = levels[l], q = levels[l + 1];
    for (let y = 0; y < p.h; y++) for (let x = 0; x < p.w; x++) {
      const i = y * p.w + x; if (p.a[i] >= 1) continue;
      const gx = Math.min(q.w - 1, Math.max(0, (x + 0.5) / 2 - 0.5)), gy = Math.min(q.h - 1, Math.max(0, (y + 0.5) / 2 - 0.5));
      const x0 = Math.floor(gx), y0 = Math.floor(gy), x1 = Math.min(q.w - 1, x0 + 1), y1 = Math.min(q.h - 1, y0 + 1), tx = gx - x0, ty = gy - y0, t = p.a[i];
      for (let k = 0; k < 3; k++) {
        const v = (q.c[(y0 * q.w + x0) * 3 + k] * (1 - tx) + q.c[(y0 * q.w + x1) * 3 + k] * tx) * (1 - ty) + (q.c[(y1 * q.w + x0) * 3 + k] * (1 - tx) + q.c[(y1 * q.w + x1) * 3 + k] * tx) * ty;
        p.c[i * 3 + k] = p.c[i * 3 + k] * t + v * (1 - t);
      }
      p.a[i] = 1;
    }
  }
  return levels[0].c;
}

// ── mask clean-up: morphological closing, small islands removed ─────────────
function dilate(m, w, h, r) { const d = distanceInside(m.map((v) => (v ? 0 : 1)), w, h); return m.map((v, i) => (v || d[i] <= r ? 1 : 0)); }
function erode(m, w, h, r) { const d = distanceInside(m, w, h); return m.map((v, i) => (v && d[i] > r ? 1 : 0)); }
export function closeMask(m, w, h, r, within) { const c = erode(dilate(m, w, h, r), w, h, r); return within ? c.map((v, i) => (v && within[i] ? 1 : 0)) : c; }
export function dropIslands(m, w, h, share = 0.05) {
  const comps = components(m, w, h); if (comps.length < 2) return m;
  const big = Math.max(...comps.map((c) => c.length)), out = new Uint8Array(m.length);
  for (const c of comps) if (c.length >= share * big) for (const i of c) out[i] = 1;
  return out;
}

// ── shape analysis for the part pass ─────────────────────────────────────────
/** Chamfer (3-4) distance to the nearest pixel NOT in `mask`, in px. */
function distanceInside(mask, w, h) {
  const d = new Float32Array(w * h), INF = 1e9;
  for (let i = 0; i < w * h; i++) d[i] = mask[i] ? INF : 0;
  const at = (x, y) => (x < 0 || y < 0 || x >= w || y >= h ? 0 : d[y * w + x]);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const i = y * w + x; if (!d[i]) continue; d[i] = Math.min(d[i], at(x - 1, y) + 3, at(x, y - 1) + 3, at(x - 1, y - 1) + 4, at(x + 1, y - 1) + 4); }
  for (let y = h - 1; y >= 0; y--) for (let x = w - 1; x >= 0; x--) { const i = y * w + x; if (!d[i]) continue; d[i] = Math.min(d[i], at(x + 1, y) + 3, at(x, y + 1) + 3, at(x + 1, y + 1) + 4, at(x - 1, y + 1) + 4); }
  for (let i = 0; i < w * h; i++) d[i] /= 3;
  return d;
}
function components(mask, w, h) {
  const lab = new Int32Array(w * h).fill(-1), comps = [];
  for (let s = 0; s < w * h; s++) {
    if (!mask[s] || lab[s] >= 0) continue;
    const idx = [s]; lab[s] = comps.length;
    for (let k = 0; k < idx.length; k++) { const i = idx[k], x = i % w; for (const j of [i - 1, i + 1, i - w, i + w]) { if (j < 0 || j >= w * h || lab[j] >= 0 || !mask[j] || (j === i - 1 && x === 0) || (j === i + 1 && x === w - 1)) continue; lab[j] = comps.length; idx.push(j); } }
    comps.push(idx);
  }
  return comps;
}
/**
 * Parts of one layer that SAM did not hand out on its own (a brim on a head, an arm, a tail): the layer's
 * thin protrusions — pixels far from its thick core — each prompted with points along it and a "not"
 * point on the core (the add / subtract refinement of refine_subject), kept when SAM answers with a
 * part inside the layer that covers the protrusion.
 */
async function partsOf(L, S, w, h) {
  const n = w * h, dt = distanceInside(L.mask, w, h);
  let mx = 0, core = 0; for (let i = 0; i < n; i++) if (dt[i] > mx) { mx = dt[i]; core = i; }
  if (mx < 6) return [];
  const thr = mx * 0.35, coreMask = new Uint8Array(n); for (let i = 0; i < n; i++) coreMask[i] = dt[i] > thr ? 1 : 0;
  const notCore = new Uint8Array(n); for (let i = 0; i < n; i++) notCore[i] = coreMask[i] ? 0 : 1;
  const toCore = distanceInside(notCore, w, h); // distance to the nearest core pixel
  const prot = new Uint8Array(n); for (let i = 0; i < n; i++) prot[i] = L.mask[i] && toCore[i] > thr ? 1 : 0;
  const total = L.mask.reduce((s, v) => s + v, 0), parts = [];
  const comps = components(prot, w, h).filter((c) => c.length >= 0.008 * total).sort((p, q) => q.length - p.length).slice(0, 4);
  const pointsOf = (comp) => {
    let mx0 = 0, my0 = 0; for (const i of comp) { mx0 += i % w; my0 += Math.floor(i / w); } mx0 /= comp.length; my0 /= comp.length;
    let sxx = 0, syy = 0, sxy = 0; for (const i of comp) { const dx = (i % w) - mx0, dy = Math.floor(i / w) - my0; sxx += dx * dx; syy += dy * dy; sxy += dx * dy; }
    const ang = 0.5 * Math.atan2(2 * sxy, sxx - syy), ux = Math.cos(ang), uy = Math.sin(ang);
    let lo = comp[0], hi = comp[0], lv = Infinity, hv = -Infinity;
    for (const i of comp) { const t = ((i % w) - mx0) * ux + (Math.floor(i / w) - my0) * uy; if (t < lv) { lv = t; lo = i; } if (t > hv) { hv = t; hi = i; } }
    const inward = (i) => { let best = i, bd = dt[i]; const x = i % w, y = Math.floor(i / w); for (let dy = -4; dy <= 4; dy++) for (let dx = -4; dx <= 4; dx++) { const j = (y + dy) * w + x + dx; if (j >= 0 && j < n && prot[j] && dt[j] > bd) { bd = dt[j]; best = j; } } return [best % w, Math.floor(best / w), 1]; };
    return { pts: comp.length > 40 ? [inward(lo), inward(hi)] : [inward(comp[comp.length >> 1])], centre: [mx0, my0] };
  };
  // Each protrusion alone, and every pair (two ends of one brim make one part), with a "not" point on the core.
  const tries = [];
  comps.forEach((c, i) => { tries.push([i]); for (let j = i + 1; j < comps.length; j++) tries.push([i, j]); });
  const results = [];
  for (const set of tries) {
    const P = set.map((i) => pointsOf(comps[i]));
    const out = await S.decode([...P.flatMap((p) => p.pts), [core % w, Math.floor(core / w), 0]]);
    for (let k = 0; k < 3; k++) {
      if (out.iou[k] < 0.7) continue;
      const m = S.mask(out.logits, k);
      let a = 0, inside = 0; for (let i = 0; i < n; i++) if (m[i]) { a++; if (L.mask[i]) inside++; }
      if (!a || inside / a < 0.75 || a > 0.35 * total) continue;
      // A part is THIN next to its parent (a brim, an arm, a strap): its own thickness under 45 % of the parent's.
      const pm = m.map((v, i) => (v && L.mask[i] ? 1 : 0)), pdt = distanceInside(pm, w, h); let pmx = 0; for (let i = 0; i < n; i++) if (pdt[i] > pmx) pmx = pdt[i];
      if (pmx > 0.45 * mx) continue;
      const cover = set.map((i) => comps[i].filter((p) => m[p]).length / comps[i].length);
      if (Math.min(...cover) < 0.6) continue;
      results.push({ set, k, iou: out.iou[k], score: out.iou[k] * set.reduce((s2, i, t) => s2 + comps[i].length * cover[t], 0), mask: m.map((v, i) => (v && L.mask[i] ? 1 : 0)), point: P[0].centre });
    }
  }
  // Greedy: best first, each protrusion used once.
  const used = new Set();
  for (const r of results.sort((p, q) => q.score - p.score)) {
    if (r.set.some((i) => used.has(i))) continue;
    r.set.forEach((i) => used.add(i));
    parts.push({ mask: dropIslands(closeMask(r.mask, w, h, 4, L.mask), w, h, 0.15), iou: r.iou, point: r.point });
  }
  return parts;
}

// ── layers ───────────────────────────────────────────────────────────────────
export async function samLayers(file, { ffmpeg, minVisible = 0.003, grid = 24, parts = true }) {
  const img = decodeRgba(file, ffmpeg);
  const { w, h, rgba } = img, n = w * h;
  const S = await samSession(img);
  const sam = await samProposals(img, { grid, session: S });
  const dm = depthModelFile();
  const depth = dm ? await depthMap(img, dm) : null;
  // Objects, largest first (a later, smaller mask lies on top of an earlier, larger one).
  let objs = sam.masks.map((m) => ({ ...m, area: m.mask.reduce((s, v) => s + v, 0) / n })).filter((m) => m.area < 0.98 && m.area >= minVisible).sort((a, b) => b.area - a.area);
  // Part pass on the big objects: their parts become layers above them, cut out of them.
  let partCount = 0;
  if (parts) {
    const extra = [];
    for (const [oi, o] of objs.entries()) {
      if (o.area < 0.04) continue;
      for (const p of await partsOf(o, S, w, h)) { extra.push({ ...p, parent: oi, area: p.mask.reduce((s, v) => s + v, 0) / n, part: true }); partCount++; }
    }
    for (const p of extra) { const par = objs[p.parent]; par.mask = par.mask.map((v, i) => (v && !p.mask[i] ? 1 : 0)); }
    objs = [...objs, ...extra];
  }
  for (const o of objs) if (!o.part) o.mask = dropIslands(o.mask, w, h, 0.05);
  const owner = new Int32Array(n).fill(-1);
  objs.forEach((m, i) => { for (let p = 0; p < n; p++) if (m.mask[p]) owner[p] = i; });
  // The background's own pixels: owned by nothing and 2 px clear of every object (no edge fringes).
  const nearObj = new Uint8Array(n);
  for (let p = 0; p < n; p++) if (owner[p] >= 0) { const x = p % w, y = (p - x) / w; for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) { const xx = x + dx, yy = y + dy; if (xx >= 0 && yy >= 0 && xx < w && yy < h) nearObj[yy * w + xx] = 1; } }
  const all = [{ background: true, mask: new Uint8Array(n).fill(1), visibleOf: (p) => owner[p] < 0 && !nearObj[p] }, ...objs.map((m, i) => ({ ...m, index: i, visibleOf: (p) => owner[p] === i }))];
  const layers = [];
  for (const L of all) {
    let vis = 0, tot = 0, x0 = w, y0 = h, x1 = -1, y1 = -1, cr = 0, cg = 0, cb = 0; const ds = [];
    const known = new Float32Array(n), rgb = new Float32Array(n * 3);
    for (let p = 0; p < n; p++) {
      if (!L.mask[p]) continue;
      tot++;
      const x = p % w, y = (p - x) / w; if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
      if (!L.visibleOf(p)) continue;
      vis++; known[p] = 1; rgb[p * 3] = rgba[p * 4]; rgb[p * 3 + 1] = rgba[p * 4 + 1]; rgb[p * 3 + 2] = rgba[p * 4 + 2];
      cr += rgba[p * 4]; cg += rgba[p * 4 + 1]; cb += rgba[p * 4 + 2];
      if (depth && p % 3 === 0) ds.push(depth[p]);
    }
    if (!L.background && vis / n < minVisible * 0.5) continue;
    const filled = vis < tot ? pushPull(rgb, known, w, h) : rgb;
    const out = new Uint8Array(n * 4);
    for (let p = 0; p < n; p++) if (L.mask[p]) { out[p * 4] = filled[p * 3]; out[p * 4 + 1] = filled[p * 3 + 1]; out[p * 4 + 2] = filled[p * 3 + 2]; out[p * 4 + 3] = 255; }
    ds.sort((a, b) => a - b);
    layers.push({ background: !!L.background, part: !!L.part, parentIndex: L.part ? L.parent : undefined, index: L.index, rgba: out,
      bbox: { x: x0 / img.k, y: y0 / img.k, width: (x1 - x0 + 1) / img.k, height: (y1 - y0 + 1) / img.k }, visible: vis / Math.max(1, tot), area: tot / n,
      colour: vis ? '#' + [cr, cg, cb].map((v) => Math.round(v / vis).toString(16).padStart(2, '0')).join('').toUpperCase() : null, depth: ds.length ? ds[ds.length >> 1] : null, iou: L.iou, point: L.point && L.point.map((v) => v / img.k) });
  }
  // Stack: with depth, far → near (a part never below its parent); without, background, larger → smaller, parts last.
  if (depth) layers.sort((a, b) => (a.background ? -1 : b.background ? 1 : a.depth - b.depth));
  layers.forEach((l, z) => { l.z = z; });
  return { img, layers, depthUsed: !!depth, sam: { clicks: sam.clicks, objects: sam.masks.length, parts: partCount, encoderMs: S.encMs } };
}
