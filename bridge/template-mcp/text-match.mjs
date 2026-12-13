// What a piece of text in a picture looks like, so it can be set again as real, editable type:
//   • ink vs background inside the OCR box: Otsu threshold on luminance (the smaller class is the ink)
//   • angle: the OCR box's top edge
//   • curve: a parabola fitted (least squares) to the ink's centre line across the box; a bow deeper than
//     12 % of the line height is an arc (radius from the sagitta)
//   • font: the text rendered (resvg) in each family Premation ships, at the box's size, compared with the ink
//     (intersection over union); the best one wins — the same files the template will draw with
//   • colours: median ink and median background
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { Resvg } = require('@resvg/resvg-js');

export function fontFaces(fontsDir) {
  const m = JSON.parse(fs.readFileSync(path.join(fontsDir, 'fonts.json'), 'utf8'));
  // Latin design families (the per-script Noto fallbacks are not candidates for matching).
  return m.faces.filter((f) => !/Arabic|Devanagari|Hebrew|JP|KR|SC|TC|Thai|Fira Code/.test(f.family)).map((f) => ({ ...f, path: path.join(fontsDir, f.file) }));
}

/** Ink mask (w×h, 1 = ink) of a box of the picture, sampled along the text's angle (deskewed). */
function inkMask(img, box, angle, W, H, nChars = 0) {
  const { w, h, rgba } = img, k = img.k;
  const cx = (box.x + box.width / 2) * k, cy = (box.y + box.height / 2) * k, ca = Math.cos(angle), sa = Math.sin(angle);
  const lum = new Float32Array(W * H), col = new Float32Array(W * H * 3);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const u = ((x + 0.5) / W - 0.5) * box.width * k, v = ((y + 0.5) / H - 0.5) * box.height * k;
    const sx = Math.round(cx + u * ca - v * sa), sy = Math.round(cy + u * sa + v * ca);
    const i = (Math.min(h - 1, Math.max(0, sy)) * w + Math.min(w - 1, Math.max(0, sx))) * 4;
    lum[y * W + x] = 0.299 * rgba[i] + 0.587 * rgba[i + 1] + 0.114 * rgba[i + 2];
    col[(y * W + x) * 3] = rgba[i]; col[(y * W + x) * 3 + 1] = rgba[i + 1]; col[(y * W + x) * 3 + 2] = rgba[i + 2];
  }
  // Otsu on whichever opponent channel separates the box best (lightness, red–green, blue–yellow):
  // orange letters on a blue sky split on red–green, dark type on paper on lightness.
  const N = lum.length, chans = [lum, new Float32Array(N), new Float32Array(N)];
  for (let i = 0; i < N; i++) { const r0 = col[i * 3], g0 = col[i * 3 + 1], b0 = col[i * 3 + 2]; chans[1][i] = 128 + (r0 - g0) / 2; chans[2][i] = 128 + ((r0 + g0) / 2 - b0) / 2; }
  const cands = [];
  for (const ch of chans) {
    const hist = new Array(256).fill(0); let mean = 0; for (const v of ch) { hist[Math.max(0, Math.min(255, Math.round(v)))]++; mean += v; } mean /= N;
    let varT = 0; for (const v of ch) varT += (v - mean) ** 2; varT /= N;
    let sum = 0; for (let i = 0; i < 256; i++) sum += i * hist[i];
    let sB = 0, wB = 0, best = 0, thr = 128;
    for (let t = 0; t < 256; t++) { wB += hist[t]; if (!wB) continue; const wF = N - wB; if (!wF) break; sB += t * hist[t]; const mB = sB / wB, mF = (sum - sB) / wF, v = (wB / N) * (wF / N) * (mB - mF) ** 2; if (v > best) { best = v; thr = t; } }
    const score = varT > 1 ? best / varT : 0; // share of the variance the split explains
    for (const low of [true, false]) { const m = new Uint8Array(N); let c = 0; for (let i = 0; i < N; i++) { m[i] = (ch[i] <= thr) === low ? 1 : 0; c += m[i]; } if (c > 0.03 * N && c < 0.7 * N) cands.push({ m, score }); }
  }
  // Text is one blob per letter, all about the same height: the candidate that looks most like that is the ink.
  const blobs = (m) => { const lab = new Int32Array(N).fill(-1), hs = []; for (let s0 = 0; s0 < N; s0++) { if (!m[s0] || lab[s0] >= 0) continue; const st = [s0]; lab[s0] = 1; let y0 = H, y1 = 0, a = 0; while (st.length) { const p = st.pop(), x = p % W, y = (p - x) / W; a++; if (y < y0) y0 = y; if (y > y1) y1 = y; for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) { const xx = x + dx, yy = y + dy; if (xx < 0 || yy < 0 || xx >= W || yy >= H) continue; const q = yy * W + xx; if (m[q] && lab[q] < 0) { lab[q] = 1; st.push(q); } } } if (a >= 0.002 * N) hs.push(y1 - y0 + 1); } return hs; };
  let pick = null;
  for (const c of cands) {
    const hs = blobs(c.m), n = hs.length; if (!n) continue;
    const mean = hs.reduce((a, b) => a + b, 0) / n, cv = Math.sqrt(hs.reduce((a, b) => a + (b - mean) ** 2, 0) / n) / mean;
    const want = nChars || n, fit = -Math.abs(n - want) / want - 0.6 * cv + 0.3 * c.score;
    if (!pick || fit > pick.fit) pick = { ...c, fit };
  }
  const mask = pick ? pick.m : new Uint8Array(N);
  const med = (sel) => [0, 1, 2].map((c) => { const a = []; for (let i = 0; i < N; i++) if (sel(i)) a.push(col[i * 3 + c]); a.sort((p, q) => p - q); return a[a.length >> 1] ?? 0; });
  return { mask, ink: med((i) => mask[i]), paper: med((i) => !mask[i]) };
}

/** The ink's centre line as a parabola across the box: sagitta in px (positive = bowed up, like a banner). */
function fitCurve(mask, W, H) {
  const xs = [], ys = [];
  for (let x = 0; x < W; x++) { let s = 0, c = 0; for (let y = 0; y < H; y++) if (mask[y * W + x]) { s += y; c++; } if (c >= 2) { xs.push(x / W - 0.5); ys.push(s / c / H); } }
  if (xs.length < W * 0.3) return { sag: 0 };
  // least squares y = a x² + b x + c
  let S = [0, 0, 0, 0, 0], T = [0, 0, 0];
  for (let i = 0; i < xs.length; i++) { const x = xs[i], y = ys[i]; S[0]++; S[1] += x; S[2] += x * x; S[3] += x ** 3; S[4] += x ** 4; T[0] += y; T[1] += x * y; T[2] += x * x * y; }
  const M = [[S[4], S[3], S[2]], [S[3], S[2], S[1]], [S[2], S[1], S[0]]], R = [T[2], T[1], T[0]];
  const det = (m) => m[0][0] * (m[1][1] * m[2][2] - m[1][2] * m[2][1]) - m[0][1] * (m[1][0] * m[2][2] - m[1][2] * m[2][0]) + m[0][2] * (m[1][0] * m[2][1] - m[1][1] * m[2][0]);
  const D = det(M); if (Math.abs(D) < 1e-12) return { sag: 0 };
  const a = det([[R[0], M[0][1], M[0][2]], [R[1], M[1][1], M[1][2]], [R[2], M[2][1], M[2][2]]]) / D;
  const b2 = det([[M[0][0], R[0], M[0][2]], [M[1][0], R[1], M[1][2]], [M[2][0], R[2], M[2][2]]]) / D, c2 = det([[M[0][0], M[0][1], R[0]], [M[1][0], M[1][1], R[1]], [M[2][0], M[2][1], R[2]]]) / D;
  return { sag: a * 0.25 * H, a, b: b2, c: c2 }; // sag: y at the ends minus y at the middle (px), positive = an arch
}

const esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;');
/** Render `text` in a face filling W×H (straight), as a mask. */
function renderMask(text, face, W, H) {
  const probe = new Resvg(`<svg xmlns="http://www.w3.org/2000/svg" width="4000" height="400"><text x="10" y="300" font-family="${face.family}" font-weight="${face.weight}" font-size="200">${esc(text)}</text></svg>`, { font: { fontFiles: [face.path], loadSystemFonts: false, defaultFontFamily: face.family } });
  const b = probe.getBBox(); if (!b || !b.width) return null;
  const sx = W / b.width, sy = H / b.height;
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}"><rect width="${W}" height="${H}" fill="#fff"/><g transform="translate(${-b.x * sx},${-b.y * sy}) scale(${sx},${sy})"><text x="10" y="300" font-family="${face.family}" font-weight="${face.weight}" font-size="200">${esc(text)}</text></g></svg>`;
  const px = new Resvg(svg, { font: { fontFiles: [face.path], loadSystemFonts: false, defaultFontFamily: face.family } }).render().pixels;
  const m = new Uint8Array(W * H); for (let i = 0; i < W * H; i++) m[i] = px[i * 4] < 128 ? 1 : 0;
  return { mask: m, aspect: b.width / b.height };
}

/** Everything needed to set one OCR'd text again. `img` = decoded picture (decodeRgba). */
export function matchText(img, t, faces) {
  const q = t.quad, angle = q ? Math.atan2(q[3] - q[1], q[2] - q[0]) : 0;
  const W = 240, H = Math.max(16, Math.round((240 * t.bbox.height) / Math.max(1, t.bbox.width)));
  const box = q ? { x: (q[0] + q[2] + q[4] + q[6]) / 4 - Math.hypot(q[2] - q[0], q[3] - q[1]) / 2, y: (q[1] + q[3] + q[5] + q[7]) / 4 - Math.hypot(q[6] - q[0], q[7] - q[1]) / 2, width: Math.hypot(q[2] - q[0], q[3] - q[1]), height: Math.hypot(q[6] - q[0], q[7] - q[1]) } : t.bbox;
  const Hh = Math.max(16, Math.round((W * box.height) / Math.max(1, box.width)));
  const { mask, ink, paper } = inkMask(img, box, angle, W, Hh, t.text.replace(/\s/g, '').length);
  const fit = fitCurve(mask, W, Hh), sag = fit.sag * (box.height / Hh);
  const curved = Math.abs(sag) > 0.25 * box.height;
  // Font: only meaningful on straight text (a curved line does not match a straight rendering).
  let font = null;
  // Curved: straighten the ink along its fitted centre line first.
  let fmask = mask;
  if (curved && fit.a != null) {
    fmask = new Uint8Array(W * Hh);
    for (let x = 0; x < W; x++) { const u = x / W - 0.5, off = Math.round((fit.a * u * u + fit.b * u + fit.c - fit.c) * Hh); for (let y = 0; y < Hh; y++) { const sy = y + off; if (sy >= 0 && sy < Hh) fmask[y * W + x] = mask[sy * W + x]; } }
  }
  {
    const scores = [];
    // The ink's own tight box (2–98 % of its pixels) and natural width / height.
    const xs = [], ys = []; for (let p = 0; p < W * Hh; p++) if (fmask[p]) { xs.push(p % W); ys.push(Math.floor(p / W)); }
    xs.sort((a, b) => a - b); ys.sort((a, b) => a - b);
    const q2 = (a, f) => a[Math.floor((a.length - 1) * f)] ?? 0, ix0 = q2(xs, 0.02), ix1 = q2(xs, 0.98), iy0 = q2(ys, 0.02), iy1 = q2(ys, 0.98);
    const inkAspect = ((ix1 - ix0 + 1) / (iy1 - iy0 + 1)) * ((box.width / W) / (box.height / Hh));
    const CW = 200, CH = Math.max(12, Math.round(CW / Math.max(0.5, inkAspect))), crop = new Uint8Array(CW * CH);
    for (let y = 0; y < CH; y++) for (let x = 0; x < CW; x++) crop[y * CW + x] = fmask[Math.round(iy0 + ((y + 0.5) / CH) * (iy1 - iy0)) * W + Math.round(ix0 + ((x + 0.5) / CW) * (ix1 - ix0))];
    const dil = (m) => { const o = new Uint8Array(m.length); for (let y = 0; y < CH; y++) for (let x = 0; x < CW; x++) if (m[y * CW + x]) for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) { const xx = x + dx, yy = y + dy; if (xx >= 0 && yy >= 0 && xx < CW && yy < CH) o[yy * CW + xx] = 1; } return o; };
    const cropD = dil(crop);
    for (const f of faces) {
      const r = renderMask(t.text, f, CW, CH); if (!r) continue;
      const rD = dil(r.mask);
      // overlap that tolerates 1 px, both ways (a symmetric chamfer-style match)
      let a1 = 0, n1 = 0, a2 = 0, n2 = 0; for (let p = 0; p < CW * CH; p++) { if (crop[p]) { n1++; if (rD[p]) a1++; } if (r.mask[p]) { n2++; if (cropD[p]) a2++; } }
      const overlap = n1 && n2 ? (a1 / n1 + a2 / n2) / 2 : 0;
      const aspectFit = Math.exp(-3 * Math.abs(Math.log(inkAspect / r.aspect)));
      scores.push({ family: f.family, weight: f.weight, style: f.style, iou: overlap * aspectFit, overlap, aspect: Math.round(r.aspect * 100) / 100 });
    }
    scores.inkAspect = inkAspect;
    const best = [...scores].sort((a, b) => b.iou - a.iou)[0];
    if (best) {
      const face = faces.find((f) => f.family === best.family && f.weight === best.weight);
      const probe = new Resvg(`<svg xmlns="http://www.w3.org/2000/svg" width="4000" height="400"><text x="10" y="300" font-family="${face.family}" font-weight="${face.weight}" font-size="200">${esc(t.text)}</text></svg>`, { font: { fontFiles: [face.path], loadSystemFonts: false, defaultFontFamily: face.family } }).getBBox();
      const inkH = (iy1 - iy0 + 1) * (box.height / Hh), inkW = (ix1 - ix0 + 1) * (box.width / W) * (curved ? 1 + (8 / 3) * (sag / box.width) ** 2 : 1);
      best.size = Math.round((inkH / (probe.height / 200)) * 10) / 10;
      const natW = probe.width * (best.size / 200), gaps = Math.max(1, t.text.length - 1);
      best.tracking = Math.round(((inkW - natW) / gaps / best.size) * 1000);
      best.inkWidth = Math.round(inkW);
    }
    scores.sort((a, b) => b.iou - a.iou);
    font = scores[0] ?? null;
    if (font) font.runnersUp = scores.slice(1, 3).map((s) => `${s.family} ${s.weight} (${s.iou.toFixed(2)})`);
  }
  const hex = (c) => '#' + c.map((v) => Math.round(v).toString(16).padStart(2, '0')).join('').toUpperCase();
  const radius = curved ? ((box.width / 2) ** 2 + sag ** 2) / (2 * Math.abs(sag)) : null;
  return { angle: Math.round((angle * 180) / Math.PI * 10) / 10, box, ink: hex(ink), paper: hex(paper), curve: curved ? { sagitta: Math.round(sag), radius: Math.round(radius), bowed: sag > 0 ? 'arch' : 'smile' } : null, font };
}
