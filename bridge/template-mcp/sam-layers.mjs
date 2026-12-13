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

// Model sessions load once per process (the template server lives for the whole session).
const sessions = new Map();
const session = (file) => { if (!sessions.has(file)) sessions.set(file, ort.InferenceSession.create(file)); return sessions.get(file); };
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
// Two models behind one session: SAM 2.1 tiny (sam2-video, Premation's tracking model — preferred: 1024² masks)
// and SlimSAM-77 (object-matte, bundled). Each decode answers candidates {iou, plane (R×R logits)}; `at`
// maps a picture pixel into a plane (SlimSAM letterboxes into 1024², SAM 2 squashes the frame to 1024²).
export function sam2ModelDir() {
  for (const d of [process.env.PREMATION_SAM2_USER_DIR, path.join(os.homedir(), '.premation-bridge', 'userData', 'models', 'sam2-video'), process.env.APPDATA && path.join(process.env.APPDATA, 'Premation', 'models', 'sam2-video')].filter(Boolean))
    if (fs.existsSync(path.join(d, 'vision_encoder.onnx')) && fs.existsSync(path.join(d, 'mask_decoder.onnx'))) return d;
  return null;
}
function normalised(img, size, letterbox) {
  const { w, h, rgba } = img, px = new Float32Array(3 * size * size);
  const sx = letterbox ? size / Math.max(w, h) : size / w, sy = letterbox ? size / Math.max(w, h) : size / h;
  const rw = Math.round(w * sx), rh = Math.round(h * sy);
  for (let y = 0; y < rh; y++) for (let x = 0; x < rw; x++) {
    const fx = Math.min(w - 1, Math.max(0, (x + 0.5) / sx - 0.5)), fy = Math.min(h - 1, Math.max(0, (y + 0.5) / sy - 0.5));
    const x0 = Math.floor(fx), y0 = Math.floor(fy), x1 = Math.min(w - 1, x0 + 1), y1 = Math.min(h - 1, y0 + 1), tx = fx - x0, ty = fy - y0;
    for (let c = 0; c < 3; c++) {
      const g = (X, Y) => rgba[(Y * w + X) * 4 + c];
      const v = (g(x0, y0) * (1 - tx) + g(x1, y0) * tx) * (1 - ty) + (g(x0, y1) * (1 - tx) + g(x1, y1) * tx) * ty;
      px[c * size * size + y * size + x] = (v / 255 - MEAN[c]) / STD[c];
    }
  }
  return { px, sx, sy };
}
const sample = (plane, R, gx, gy) => {
  gx = Math.min(R - 1, Math.max(0, gx)); gy = Math.min(R - 1, Math.max(0, gy));
  const x0 = Math.floor(gx), y0 = Math.floor(gy), x1 = Math.min(R - 1, x0 + 1), y1 = Math.min(R - 1, y0 + 1), tx = gx - x0, ty = gy - y0;
  return (plane[y0 * R + x0] * (1 - tx) + plane[y0 * R + x1] * tx) * (1 - ty) + (plane[y1 * R + x0] * (1 - tx) + plane[y1 * R + x1] * tx) * ty;
};

export async function samSession(img, which = 'auto') {
  const s2 = which === 'slim' ? null : sam2ModelDir(), t0 = Date.now();
  if (which === 'sam2' && !s2) return null;
  if (s2) {
    const enc = await session(path.join(s2, 'vision_encoder.onnx')), dec = await session(path.join(s2, 'mask_decoder.onnx'));
    const { px, sx, sy } = normalised(img, IN, false);
    const e = await enc.run({ pixel_values: new ort.Tensor('float32', px, [1, 3, IN, IN]) });
    const decode = async (points) => {
      const o = await dec.run({ feats0: e.feats0, feats1: e.feats1, feats2_cond: e.feats2_no_mem,
        input_points: new ort.Tensor('float32', Float32Array.from(points.flatMap((p) => [p[0] * sx, p[1] * sy])), [1, 1, points.length, 2]),
        input_labels: new ort.Tensor('int32', Int32Array.from(points.map((p) => p[2] ?? 1)), [1, 1, points.length]) });
      return [{ iou: o.iou.data[0], low: o.low_res_mask.data, high: o.high_res_mask.data }];
    };
    return { model: 'SAM 2.1 tiny', encMs: Date.now() - t0, decode,
      lowAt: (x, y) => [((x + 0.5) * sx) / 4 - 0.5, ((y + 0.5) * sy) / 4 - 0.5], highAt: (x, y) => [(x + 0.5) * sx - 0.5, (y + 0.5) * sy - 0.5], highR: IN };
  }
  const dir = samModelDir();
  const enc = await session(path.join(dir, 'vision_encoder_quantized.onnx')), dec = await session(path.join(dir, 'prompt_encoder_mask_decoder_quantized.onnx'));
  const { px, sx } = normalised(img, IN, true);
  const e = await enc.run({ pixel_values: new ort.Tensor('float32', px, [1, 3, IN, IN]) });
  const decode = async (points) => {
    const o = await dec.run({ input_points: new ort.Tensor('float32', Float32Array.from(points.flatMap((p) => [p[0] * sx, p[1] * sx])), [1, 1, points.length, 2]),
      input_labels: new ort.Tensor('int64', BigInt64Array.from(points.map((p) => BigInt(p[2] ?? 1))), [1, 1, points.length]), image_embeddings: e.image_embeddings, image_positional_embeddings: e.image_positional_embeddings });
    return [0, 1, 2].map((k) => { const pl = o.pred_masks.data.subarray(k * MASK * MASK, (k + 1) * MASK * MASK); return { iou: o.iou_scores.data[k], low: pl, high: pl }; });
  };
  const at = (x, y) => [((x + 0.5) * sx) / 4 - 0.5, ((y + 0.5) * sx) / 4 - 0.5];
  return { model: 'SlimSAM-77', encMs: Date.now() - t0, decode, lowAt: at, highAt: at, highR: MASK };
}
/** A candidate's mask in picture pixels (bilinear in logit space, > 0). */
export function maskOf(S, cand, w, h) {
  const out = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const [gx, gy] = S.highAt(x, y); if (sample(cand.high, S.highR, gx, gy) > 0) out[y * w + x] = 1; }
  return out;
}

export async function samProposals(img, { grid = 24, minIou = 0.8, minStability = 0.85, dedupe = 0.75, session, wholeOverParts = true, prune = true } = {}) {
  const S = session ?? await samSession(img);
  const { w, h } = img;
  // subject_edit.cpp proposal_grid: about `grid` along the long side, half a step in from the edges.
  const step = Math.max(w, h) / grid, nx = Math.max(1, Math.round(w / step)), ny = Math.max(1, Math.round(h / step));
  const f = Math.min(1, 160 / Math.max(w, h)), fw = Math.max(1, Math.round(w * f)), fh = Math.max(1, Math.round(h * f));
  const found = [];
  // Point pruning: a click on a spot already covered by three stable masks (part, object, whole) would only
  // answer the same masks again — skipped. Clicks go coarse-to-fine (every other point first) so early
  // masks cover the big regions.
  const cover = new Uint8Array(fw * fh); let skipped = 0;
  const order = []; for (let pass = 0; pass < 2; pass++) for (let gy = 0; gy < ny; gy++) for (let gx = 0; gx < nx; gx++) if (((gx + gy) % 2 === 0) === (pass === 0)) order.push([gx, gy]);
  for (const [gx, gy] of order) {
    const p = [(gx + 0.5) * w / nx, (gy + 0.5) * h / ny];
    if (prune && cover[Math.min(fh - 1, Math.floor(p[1] * f)) * fw + Math.min(fw - 1, Math.floor(p[0] * f))] >= 3) { skipped++; continue; }
    for (const c of await S.decode([p])) {
      if (c.iou < minIou) continue;
      // Stability (SAM's automatic mask generator): the mask barely changes between logit thresholds −1 and +1.
      let hi = 0, lo = 0, cnt = 0; const on = new Uint8Array(fw * fh);
      for (let y = 0; y < fh; y++) for (let x = 0; x < fw; x++) { const [ux, uy] = S.lowAt((x + 0.5) / f - 0.5, (y + 0.5) / f - 0.5), v = sample(c.low, MASK, ux, uy); if (v > 1) hi++; if (v > -1) lo++; if (v > 0) { on[y * fw + x] = 1; cnt++; } }
      if (!cnt || hi / Math.max(1, lo) < minStability) continue;
      if (!on[Math.min(fh - 1, Math.floor(p[1] * f)) * fw + Math.min(fw - 1, Math.floor(p[0] * f))]) continue; // the click is inside its own mask
      found.push({ point: p, iou: c.iou, stab: hi / lo, on, count: cnt, cand: c });
      for (let i = 0; i < on.length; i++) if (on[i] && cover[i] < 255) cover[i]++;
    }
  }
  found.sort((a, b) => b.iou * b.stab - a.iou * a.stab || b.count - a.count);
  const kept = [];
  for (const fd of found) {
    let dup = false;
    for (const [ki, k] of kept.entries()) {
      let inter = 0; for (let i = 0; i < fd.on.length; i++) inter += fd.on[i] & k.on[i];
      if (inter / (fd.count + k.count - inter) >= dedupe) { dup = true; break; }
      if (wholeOverParts && inter / Math.min(fd.count, k.count) >= 0.85) { if (fd.count > k.count) kept[ki] = fd; dup = true; break; } // subject_edit.cpp select_proposals
    }
    if (!dup) kept.push(fd);
  }
  const uniq = [...new Set(kept)];
  return { masks: uniq.map((k) => ({ point: k.point, iou: k.iou, stability: k.stab, mask: maskOf(S, k.cand, w, h) })), encMs: S.encMs, clicks: nx * ny - skipped, skipped, model: S.model };
}

// ── depth ────────────────────────────────────────────────────────────────────
export async function depthMap(img, file) {
  const s = await session(file);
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
    const cands = await S.decode([...P.flatMap((p) => p.pts), [core % w, Math.floor(core / w), 0]]);
    for (const cand of cands) {
      if (cand.iou < 0.7) continue;
      const m = maskOf(S, cand, w, h);
      let a = 0, inside = 0; for (let i = 0; i < n; i++) if (m[i]) { a++; if (L.mask[i]) inside++; }
      if (!a || inside / a < 0.75 || a > 0.35 * total) continue;
      // A part is THIN next to its parent (a brim, an arm, a strap): its own thickness under 45 % of the parent's.
      const pm = m.map((v, i) => (v && L.mask[i] ? 1 : 0)), pdt = distanceInside(pm, w, h); let pmx = 0; for (let i = 0; i < n; i++) if (pdt[i] > pmx) pmx = pdt[i];
      if (pmx > 0.45 * mx) continue;
      const cover = set.map((i) => comps[i].filter((p) => m[p]).length / comps[i].length);
      if (Math.min(...cover) < 0.6) continue;
      results.push({ set, iou: cand.iou, score: cand.iou * set.reduce((s2, i, t) => s2 + comps[i].length * cover[t], 0), mask: m.map((v, i) => (v && L.mask[i] ? 1 : 0)), point: P[0].centre });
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

// ── SAM 2.1 redraws a proposal ───────────────────────────────────────────────
/** Points inside a mask (its deepest spots, spread out) and just outside it (a ring 4–14 px out, spread out). */
function promptsFor(mask, w, h) {
  const inD = distanceInside(mask, w, h), outD = distanceInside(mask.map((v) => (v ? 0 : 1)), w, h), n = w * h;
  const spread = (cands, k, minGap) => { const out = []; for (const c of cands) { if (out.length >= k) break; const x = c % w, y = (c - x) / w; if (out.every(([ox, oy]) => (ox - x) ** 2 + (oy - y) ** 2 >= minGap * minGap)) out.push([x, y]); } return out; };
  const ins = [...Array(n).keys()].filter((i) => inD[i] > 1.5).sort((a, b) => inD[b] - inD[a]);
  const size = Math.sqrt(mask.reduce((s2, v) => s2 + v, 0));
  const pos = spread(ins, 3, Math.max(6, size * 0.35)).map(([x, y]) => [x, y, 1]);
  const ring = [...Array(n).keys()].filter((i) => !mask[i] && outD[i] >= 4 && outD[i] <= 14);
  // farthest-point sampling round the ring
  const neg = []; if (ring.length) { neg.push(ring[0]); while (neg.length < 4) { let best = -1, bd = -1; for (let t = 0; t < ring.length; t += 3) { const i = ring[t], x = i % w, y = (i - x) / w; const d = Math.min(...neg.map((j) => ((j % w) - x) ** 2 + (Math.floor(j / w) - y) ** 2)); if (d > bd) { bd = d; best = i; } } if (best < 0 || bd < 64) break; neg.push(best); } }
  return [...pos, ...neg.map((i) => [i % w, Math.floor(i / w), 0])];
}
async function redraw(S2, mask, w, h) {
  const pts = promptsFor(mask, w, h);
  if (!pts.some((p) => p[2] === 1)) return null;
  const [c] = await S2.decode(pts), m = maskOf(S2, c, w, h);
  let inter = 0, a = 0, b = 0; for (let i = 0; i < m.length; i++) { a += m[i]; b += mask[i]; inter += m[i] & mask[i]; }
  return a && inter / (a + b - inter) >= 0.6 ? { mask: m, iou: c.iou } : null;
}

// ── layers ───────────────────────────────────────────────────────────────────
export async function samLayers(file, { ffmpeg, minVisible = 0.003, grid = 24, parts = true, crops = false, details = true, maxLayers = 0, fold = false }) {
  const img = decodeRgba(file, ffmpeg);
  const { w, h, rgba } = img, n = w * h;
  const tm = {}; let tmark = Date.now(); const lap = (k) => { const t = Date.now(); tm[k] = (tm[k] ?? 0) + t - tmark; tmark = t; };
  const S = await samSession(img, 'slim');
  const S2 = await samSession(img, 'sam2');
  lap('encode');
  const sam = await samProposals(img, { grid, session: S, wholeOverParts: false });
  lap('proposals');
  const dm = depthModelFile();
  const depth = dm ? await depthMap(img, dm) : null;
  lap('depth');
  // Objects, largest first (a later, smaller mask lies on top of an earlier, larger one). A mask spanning
  // three frame edges and a third of the frame is the background itself, not an object on it.
  const edgesOf = (m) => { let t = 0, b = 0, l = 0, r = 0; for (let x = 0; x < w; x++) { t += m[x]; b += m[(h - 1) * w + x]; } for (let y = 0; y < h; y++) { l += m[y * w]; r += m[y * w + w - 1]; } return [t / w, b / w, l / h, r / h].filter((v) => v > 0.5).length; };
  const opaque = new Uint8Array(n); let opaqueCount = 0; for (let p = 0; p < n; p++) if (rgba[p * 4 + 3] >= 128) { opaque[p] = 1; opaqueCount++; }
  for (const m of sam.masks) for (let p = 0; p < n; p++) if (!opaque[p]) m.mask[p] = 0;
  let objs = sam.masks.map((m) => ({ ...m, area: m.mask.reduce((s, v) => s + v, 0) / n })).filter((m) => m.area < 0.98 && m.area >= minVisible && !(m.area > 0.3 && edgesOf(m.mask) >= 2)).sort((a, b) => b.area - a.area);
  // Texture is not a layer: a proposal whose colour hardly differs from the ring just outside it (ΔE < 10).
  const labOf = (r0, g0, b0) => { const L = [r0, g0, b0].map((c) => { c /= 255; return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; }); const fl = (t) => (t > 216 / 24389 ? Math.cbrt(t) : (24389 / 27 * t + 16) / 116); const X = fl((0.4124 * L[0] + 0.3576 * L[1] + 0.1805 * L[2]) / 0.95047), Y = fl(0.2126 * L[0] + 0.7152 * L[1] + 0.0722 * L[2]), Z = fl((0.0193 * L[0] + 0.1192 * L[1] + 0.9505 * L[2]) / 1.08883); return [116 * Y - 16, 500 * (X - Y), 200 * (Y - Z)]; };
  const meanLab = (sel) => { let r0 = 0, g0 = 0, b0 = 0, c = 0; for (let p = 0; p < n; p++) if (sel(p)) { r0 += rgba[p * 4]; g0 += rgba[p * 4 + 1]; b0 += rgba[p * 4 + 2]; c++; } return c ? labOf(r0 / c, g0 / c, b0 / c) : null; };
  objs = objs.filter((o) => {
    const outD = distanceInside(o.mask.map((v) => (v ? 0 : 1)), w, h);
    const a = meanLab((p) => o.mask[p]), b = meanLab((p) => !o.mask[p] && outD[p] >= 3 && outD[p] <= 8);
    return !a || !b || Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]) >= 10;
  });
  // Layer cap (busy photos): keep the largest objects; the rest melt into what lies under them.
  if (maxLayers && objs.length > maxLayers) objs = [...objs].sort((a, b) => b.area - a.area).slice(0, maxLayers).sort((a, b) => b.area - a.area);
  // Wholes and their pieces, as a layer stack: a piece (≥ 85 % inside a larger mask) lies on it; tiny sub-bits
  // (under 5 % of the whole) go; a whole its pieces cover (under 15 % of it left showing) goes.
  const inside = (a, b) => { let i = 0, c = 0; for (let p = 0; p < n; p++) if (a.mask[p]) { c++; if (b.mask[p]) i++; } return c ? i / c : 0; };
  objs = objs.filter((o, i) => !objs.some((W, j) => j < i && W.area > o.area && inside(o, W) >= 0.85 && o.area < 0.05 * W.area));
  objs = objs.filter((W, j) => {
    const pieces = objs.filter((o, i) => i > j && inside(o, W) >= 0.85);
    if (!pieces.length) return true;
    let showing = 0, tot = 0; for (let p = 0; p < n; p++) if (W.mask[p]) { tot++; if (!pieces.some((o) => o.mask[p])) showing++; }
    return showing / tot >= 0.15;
  });
  // Crop layers (SAM's automatic mask generator, crop_n_layers): each big object again, zoomed to its box,
  // so SAM sees its pieces (a hat, a face, a collar); a piece is kept inside its object.
  let cropParts = 0;
  if (crops) {
    const children = [];
    for (const [oi, o] of objs.entries()) {
      if (o.area < 0.05) continue;
      let x0 = w, y0 = h, x1 = 0, y1 = 0; for (let p = 0; p < n; p++) if (o.mask[p]) { const x = p % w, y = (p - x) / w; if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
      const pad = Math.round(0.06 * Math.max(x1 - x0, y1 - y0)); x0 = Math.max(0, x0 - pad); y0 = Math.max(0, y0 - pad); x1 = Math.min(w - 1, x1 + pad); y1 = Math.min(h - 1, y1 + pad);
      const cw = x1 - x0 + 1, ch = y1 - y0 + 1, crgba = new Uint8Array(cw * ch * 4);
      for (let y = 0; y < ch; y++) crgba.set(rgba.subarray(((y0 + y) * w + x0) * 4, ((y0 + y) * w + x1 + 1) * 4), y * cw * 4);
      const cimg = { w: cw, h: ch, rgba: crgba, k: 1 };
      const cp = await samProposals(cimg, { grid: 16, minIou: 0.75, minStability: 0.8 });
      if (process.env.SAM_DEBUG) console.error("crop", cw, ch, "masks", cp.masks.length);
      const total = o.mask.reduce((s2, v) => s2 + v, 0);
      for (const m of cp.masks) {
        const full = new Uint8Array(n); let a = 0, inside = 0;
        for (let y = 0; y < ch; y++) for (let x = 0; x < cw; x++) if (m.mask[y * cw + x]) { const p = (y0 + y) * w + x0 + x; a++; if (o.mask[p]) { inside++; full[p] = 1; } }
        if (process.env.SAM_DEBUG) console.error("crop mask", a, (inside / Math.max(1, a)).toFixed(2), (inside / total).toFixed(2), m.iou.toFixed(2));
        if (!a || inside / a < 0.85 || inside > 0.75 * total || inside < 0.01 * total || inside / n < minVisible) continue;
        children.push({ mask: full, iou: m.iou, point: [m.point[0] + x0, m.point[1] + y0], parent: oi, part: true, area: inside / n });
      }
    }
    // Children of one object: the larger under the smaller (a face on a head), duplicates dropped.
    children.sort((a, b) => b.area - a.area);
    const kept = [];
    for (const c of children) {
      let dup = false;
      for (const k of kept) { if (k.parent !== c.parent) continue; let inter = 0; for (let p = 0; p < n; p++) inter += c.mask[p] & k.mask[p]; if (inter / (c.area * n + k.area * n - inter) > 0.7) { dup = true; break; } }
      if (!dup) kept.push(c);
    }
    objs = [...objs, ...kept]; cropParts = kept.length;
  }
  // Part pass on the big objects: their parts become layers above them, cut out of them.
  let partCount = 0;
  if (parts) {
    const extra = [];
    for (const [oi, o] of objs.entries()) {
      if (o.area < 0.04 || o.part) continue;
      for (const p of await partsOf(o, S, w, h)) { extra.push({ ...p, parent: oi, area: p.mask.reduce((s, v) => s + v, 0) / n, part: true }); partCount++; }
    }
    for (const p of extra) { const par = objs[p.parent]; par.mask = par.mask.map((v, i) => (v && !p.mask[i] ? 1 : 0)); }
    objs = [...objs, ...extra];
  }
  // SAM 2.1 redraws every proposal it can (its 1024² masks follow the picture's edges far better).
  lap('filter+parts');
  let redrawn = 0;
  if (S2) for (const o of objs) {
    const r = await redraw(S2, o.mask, w, h);
    if (r) { o.mask = o.parent != null && objs[o.parent] ? r.mask.map((v, i) => (v && (objs[o.parent].mask[i] || o.mask[i]) ? 1 : 0)) : r.mask; o.iou = Math.max(o.iou ?? 0, r.iou); redrawn++; }
  }
  // A part's pixels belong to the part, not to its parent.
  for (const o of objs) if (o.part && o.parent != null && objs[o.parent]) { const par = objs[o.parent]; par.mask = par.mask.map((v, i) => (v && !o.mask[i] ? 1 : 0)); }
  // Redrawn masks keep to the picture's opaque pixels too.
  for (const o of objs) for (let p = 0; p < n; p++) if (!opaque[p]) o.mask[p] = 0;
  for (const o of objs) if (!o.part) o.mask = dropIslands(o.mask, w, h, 0.05);
  lap('redraw');
  const owner = new Int32Array(n).fill(-1);
  objs.forEach((m, i) => { for (let p = 0; p < n; p++) if (m.mask[p]) owner[p] = i; });
  // The background's own pixels: owned by nothing and 2 px clear of every object (no edge fringes).
  const nearObj = new Uint8Array(n);
  for (let p = 0; p < n; p++) if (owner[p] >= 0) { const x = p % w, y = (p - x) / w; for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) { const xx = x + dx, yy = y + dy; if (xx >= 0 && yy >= 0 && xx < w && yy < h) nearObj[yy * w + xx] = 1; } }
  const all = [{ background: true, mask: opaque, visibleOf: (p) => owner[p] < 0 && !nearObj[p] }, ...objs.map((m, i) => ({ ...m, index: i, visibleOf: (p) => owner[p] === i }))];
  const layers = [];
  for (const L of all) {
    let vis = 0, tot = 0, x0 = w, y0 = h, x1 = -1, y1 = -1, cr = 0, cg = 0, cb = 0; const ds = [];
    const known = new Float32Array(n), rgb = new Float32Array(n * 3);
    for (let p = 0; p < n; p++) {
      if (!L.mask[p]) continue;
      tot++;
      const x = p % w, y = (p - x) / w; if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
      if (!L.visibleOf(p)) continue;
      vis++; rgb[p * 3] = rgba[p * 4]; rgb[p * 3 + 1] = rgba[p * 4 + 1]; rgb[p * 3 + 2] = rgba[p * 4 + 2];
      cr += rgba[p * 4]; cg += rgba[p * 4 + 1]; cb += rgba[p * 4 + 2];
      if (depth && p % 3 === 0) ds.push(depth[p]);
    }
    if (!L.background && vis / n < minVisible * 0.5) continue;
    // Known pixels for the fill: visible ones close to the layer's median colour (edge fringes are not the layer's colour).
    { const vs = []; for (let p = 0; p < n; p++) if (L.mask[p] && L.visibleOf(p)) vs.push(p);
      const med = [0, 1, 2].map((c) => { const a = vs.map((p) => rgba[p * 4 + c]).sort((x, y) => x - y); return a[a.length >> 1] ?? 0; });
      const tol = L.background ? 90 : 40;
      for (const p of vs) if (Math.abs(rgba[p * 4] - med[0]) + Math.abs(rgba[p * 4 + 1] - med[1]) + Math.abs(rgba[p * 4 + 2] - med[2]) < tol) known[p] = 1; }
    const filled = pushPull(rgb, known, w, h);
    const out = new Uint8Array(n * 4);
    for (let p = 0; p < n; p++) if (L.mask[p]) { out[p * 4] = filled[p * 3]; out[p * 4 + 1] = filled[p * 3 + 1]; out[p * 4 + 2] = filled[p * 3 + 2]; out[p * 4 + 3] = 255; }
    ds.sort((a, b) => a - b);
    layers.push({ background: !!L.background, part: !!L.part, parentIndex: L.part ? L.parent : undefined, index: L.index, rgba: out,
      bbox: { x: x0 / img.k, y: y0 / img.k, width: (x1 - x0 + 1) / img.k, height: (y1 - y0 + 1) / img.k }, visible: vis / Math.max(1, tot), area: tot / n,
      colour: vis ? '#' + [cr, cg, cb].map((v) => Math.round(v / vis).toString(16).padStart(2, '0')).join('').toUpperCase() : null, depth: ds.length ? ds[ds.length >> 1] : null, iou: L.iou, point: L.point && L.point.map((v) => v / img.k) });
  }
  // Stack: with depth, far → near (a part never below its parent); without, background, larger → smaller, parts last.
  if (depth) layers.sort((a, b) => (a.background ? -1 : b.background ? 1 : a.depth - b.depth));
  // Containment beats depth: a piece lies above the shape that holds it (a face on a head), whatever the depth says.
  const held = (a, b) => { if (b.background || a === b) return false; let i = 0, c = 0; for (let p = 0; p < n; p += 2) if (a.rgba[p * 4 + 3]) { c++; if (b.rgba[p * 4 + 3]) i++; } return c > 0 && i / c >= 0.85 && b.area > a.area; };
  for (let pass = 0; pass < layers.length; pass++) {
    let moved = false;
    for (let i = 0; i < layers.length && !moved; i++) for (let j = i + 1; j < layers.length; j++) if (held(layers[i], layers[j])) { const [a] = layers.splice(i, 1); layers.splice(j, 0, a); moved = true; break; }
    if (!moved) break;
  }
  // Photographic layers (a lot of colour variation inside) are traced with more detail.
  let photoLike = false;
  const vis2 = new Int32Array(n).fill(-1); layers.forEach((l, i) => { for (let p = 0; p < n; p++) if (l.rgba[p * 4 + 3]) vis2[p] = i; });
  for (const l of layers) {
    // Texture: how much each pixel differs from its neighbours (photos have grain and fine detail; flat art has none).
    let tex = 0, c = 0;
    const L = (p) => rgba[p * 4] * 0.3 + rgba[p * 4 + 1] * 0.59 + rgba[p * 4 + 2] * 0.11;
    for (let p = w + 1; p < n - w - 1; p += 2) { if (!l.rgba[p * 4 + 3]) continue; const x = p % w; if (x === 0 || x === w - 1) continue; const o = vis2[p]; if (o !== vis2[p - 1] || o !== vis2[p + 1] || o !== vis2[p - w] || o !== vis2[p + w] || o !== layers.indexOf(l)) continue; /* interior only: edges are not texture */ tex += Math.abs(4 * L(p) - L(p - 1) - L(p + 1) - L(p - w) - L(p + w)) / 4; c++; }
    l.texture = c ? tex / c : 0;
    l.photo = c > 50 && l.texture > 6;
  }
  // The picture as a whole: the area-weighted median interior texture. A photo is photographic everywhere
  // (smooth fur, blurred backgrounds included); flat art only where a layer is strongly textured.
  { const ws = layers.filter((l) => !l.details && l.texture != null).map((l) => [l.texture, l.area]).sort((a, b) => a[0] - b[0]);
    const tot = ws.reduce((t, [, a]) => t + a, 0); let acc = 0, med = 0; for (const [t, a] of ws) { acc += a; if (acc >= tot / 2) { med = t; break; } }
    photoLike = med >= 2; for (const l of layers) if (photoLike && !l.details) l.photo = true; }
  // Line art and details: what the stacked layers do not explain (outlines, eyes, text, stars) — the pixels
  // where the rebuilt picture differs clearly from the original — become one layer on top.
  if (details) {
    const comp = new Uint8Array(n * 3);
    for (const l of layers) for (let p = 0; p < n; p++) if (l.rgba[p * 4 + 3]) { comp[p * 3] = l.rgba[p * 4]; comp[p * 3 + 1] = l.rgba[p * 4 + 1]; comp[p * 3 + 2] = l.rgba[p * 4 + 2]; }
    const det = new Uint8Array(n * 4); let cnt = 0;
    for (let p = 0; p < n; p++) {
      if (!opaque[p]) continue;
      const d = Math.abs(comp[p * 3] - rgba[p * 4]) + Math.abs(comp[p * 3 + 1] - rgba[p * 4 + 1]) + Math.abs(comp[p * 3 + 2] - rgba[p * 4 + 2]);
      if (d > 150) { det[p * 4] = rgba[p * 4]; det[p * 4 + 1] = rgba[p * 4 + 1]; det[p * 4 + 2] = rgba[p * 4 + 2]; det[p * 4 + 3] = 255; cnt++; }
    }
    // Solid pieces SAM did not hand out (a collar, a badge): compact, one colour, big enough — their own layers.
    {
      const lab = new Int32Array(n).fill(-1);
      for (let s0 = 0; s0 < n; s0++) {
        if (!det[s0 * 4 + 3] || lab[s0] >= 0) continue;
        const idx = [s0]; lab[s0] = 1;
        for (let k = 0; k < idx.length; k++) { const p = idx[k], x = p % w; for (const q of [p - 1, p + 1, p - w, p + w]) { if (q < 0 || q >= n || lab[q] >= 0 || !det[q * 4 + 3] || (q === p - 1 && x === 0) || (q === p + 1 && x === w - 1)) continue; lab[q] = 1; idx.push(q); } }
        if (idx.length < 0.003 * n) continue;
        const inside = new Set(idx); let per = 0; for (const p of idx) { const x = p % w; for (const q of [p - 1, p + 1, p - w, p + w]) if (q < 0 || q >= n || (q === p - 1 && x === 0) || (q === p + 1 && x === w - 1) || !inside.has(q)) { per++; break; } }
        let m0 = [0, 0, 0], v0 = 0; for (const p of idx) for (let c = 0; c < 3; c++) m0[c] += rgba[p * 4 + c]; m0 = m0.map((v) => v / idx.length);
        for (const p of idx) v0 += Math.abs(rgba[p * 4] - m0[0]) + Math.abs(rgba[p * 4 + 1] - m0[1]) + Math.abs(rgba[p * 4 + 2] - m0[2]); v0 /= idx.length;
        if (idx.length / per < 2.5 || v0 > 60) continue; // line art (thin) or textured: stays a detail
        const piece = new Uint8Array(n * 4); let x0 = w, y0 = h, x1 = -1, y1 = -1;
        for (const p of idx) { for (let c = 0; c < 4; c++) piece[p * 4 + c] = det[p * 4 + c]; det[p * 4 + 3] = 0; cnt--; const x = p % w, y = (p - x) / w; if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
        layers.push({ background: false, promoted: true, rgba: piece, bbox: { x: x0 / img.k, y: y0 / img.k, width: (x1 - x0 + 1) / img.k, height: (y1 - y0 + 1) / img.k }, visible: 1, area: idx.length / n,
          colour: '#' + m0.map((v) => Math.round(v).toString(16).padStart(2, '0')).join('').toUpperCase(), depth: depth ? (() => { const d = idx.filter((_, k) => k % 3 === 0).map((p) => depth[p]).sort((a, b) => a - b); return d[d.length >> 1]; })() : null });
      }
    }
    if (cnt > 0.0005 * n && fold) {
      // Folded: each detail pixel (an outline, an eye, a highlight) joins the layer it sits on, so it moves with it.
      const top = new Int32Array(n).fill(-1); layers.forEach((l, i) => { for (let p = 0; p < n; p++) if (l.rgba[p * 4 + 3]) top[p] = i; });
      for (let p = 0; p < n; p++) if (det[p * 4 + 3] && top[p] >= 0) { const L = layers[top[p]]; L.rgba[p * 4] = det[p * 4]; L.rgba[p * 4 + 1] = det[p * 4 + 1]; L.rgba[p * 4 + 2] = det[p * 4 + 2]; L.hasDetail = true; }
    } else if (cnt > 0.0005 * n) {
      let x0 = w, y0 = h, x1 = -1, y1 = -1, cr = 0, cg = 0, cb = 0;
      for (let p = 0; p < n; p++) if (det[p * 4 + 3]) { const x = p % w, y = (p - x) / w; if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; cr += det[p * 4]; cg += det[p * 4 + 1]; cb += det[p * 4 + 2]; }
      layers.push({ background: false, details: true, rgba: det, bbox: { x: x0 / img.k, y: y0 / img.k, width: (x1 - x0 + 1) / img.k, height: (y1 - y0 + 1) / img.k }, visible: 1, area: cnt / n,
        colour: '#' + [cr, cg, cb].map((v) => Math.round(v / cnt).toString(16).padStart(2, '0')).join('').toUpperCase(), depth: null });
    }
  }
  layers.forEach((l, z) => { l.z = z; });
  // Structure: each layer's holder (the smallest layer below it that contains it) and its pivot — where it
  // touches its holder (a hat on a head, an arm on a body), or its own centre when it lies wholly inside.
  // Who shows at each pixel (the stack's top layer there).
  // In a transparent picture the leftover opaque layer is the subject's base (Tux's body), not a backdrop: it can hold parts.
  const transparentPic = opaqueCount < 0.98 * n;
  for (const l of layers) if (l.background && transparentPic) l.base = true;
  const visOwner = new Int32Array(n).fill(-1);
  layers.forEach((l, i) => { if (l.details) return; for (let p = 0; p < n; p++) if (l.rgba[p * 4 + 3]) visOwner[p] = i; });
  for (const [i, l] of layers.entries()) {
    if (l.background || l.details) continue;
    let best = null, bestArea = Infinity;
    for (let j = 0; j < i; j++) { const H = layers[j]; if (H.details || H.area <= l.area) continue; if (held(l, H) || H.background) { const a = H.background ? 2 : H.area; if (a < bestArea) { bestArea = a; best = H; } } }
    l.holder = best && (!best.background || best.base) ? best : null;
    if (!l.holder) {
      // Attached, not contained (an arm beside a body): the larger layer it shares the most border with.
      const counts = new Map(); let edge = 0;
      for (let p = 0; p < n; p++) {
        if (visOwner[p] !== i) continue;
        const x = p % w; let isEdge = false;
        for (const q of [p - 1, p + 1, p - w, p + w]) { if (q < 0 || q >= n || (q === p - 1 && x === 0) || (q === p + 1 && x === w - 1)) continue; const o = visOwner[q]; if (o !== i) { isEdge = true; if (o >= 0 && (!layers[o].background || layers[o].base) && !layers[o].details && layers[o].area > l.area) counts.set(o, (counts.get(o) ?? 0) + 1); } }
        if (isEdge) edge++;
      }
      const top = [...counts].sort((a, b) => b[1] - a[1])[0];
      if (top && top[1] >= 0.08 * edge) { l.holder = layers[top[0]]; l.attached = true; }
    }
    // contact: the layer's pixels with a pixel of the holder (not of the layer) within 2 px
    let cx = 0, cy = 0, c = 0, mx = 0, my = 0, m = 0;
    for (let p = 0; p < n; p++) {
      if (!l.rgba[p * 4 + 3]) continue;
      const x = p % w, y = (p - x) / w; mx += x; my += y; m++;
      if (!l.holder) continue;
      let touch = false;
      for (let dy = -2; dy <= 2 && !touch; dy++) for (let dx = -2; dx <= 2; dx++) { const xx = x + dx, yy = y + dy; if (xx < 0 || yy < 0 || xx >= w || yy >= h) continue; const q = yy * w + xx; if (!l.rgba[q * 4 + 3] && l.holder.rgba[q * 4 + 3]) { touch = true; break; } }
      if (touch) { cx += x; cy += y; c++; }
    }
    const inside = !l.holder || c < 0.02 * m;
    l.pivot = inside ? [(mx / m + 0.5) / img.k, (my / m + 0.5) / img.k] : [(cx / c + 0.5) / img.k, (cy / c + 0.5) / img.k];
    l.pivotKind = !l.holder ? 'centre' : l.attached && !inside ? 'joint (where it attaches)' : inside ? 'centre (inside its holder)' : 'joint (where it touches its holder)';
  }
  lap('assemble');
  return { img, layers, photoLike, depthUsed: !!depth, sam: { timings: tm, skipped: sam.skipped, model: S2 ? 'SlimSAM-77 proposals, SAM 2.1 tiny masks' : S.model, redrawn, clicks: sam.clicks, objects: sam.masks.length, cropParts, parts: partCount, encoderMs: S.encMs } };
}
