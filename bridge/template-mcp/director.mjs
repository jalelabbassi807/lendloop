// The director: what every kit asks before it lays anything out. It turns the music analysis (Premation's
// analyse_audio) and the picture analysis (the layer reader + a palette) into decisions — where sections start, where
// cuts fall, which transition / camera move / sound each cut gets, which colours and grade — so a kit is a set of
// rules, not one fixed timeline. Pure functions, deterministic per content (seeded), unit-testable.
//
// Vocabulary names match the template server's tools: transitions = tpl_transition styles (+ 'cut', 'flash'),
// camera moves = framings on a camera null (+ tpl_cam hits), sounds = tpl_sfx built-ins.

/** A small seeded RNG (mulberry32), seeded from any string: the same picture + music always gets the same edit. */
export function rng(seedText = '') {
  let h = 1779033703 ^ seedText.length;
  for (let i = 0; i < seedText.length; i++) { h = Math.imul(h ^ seedText.charCodeAt(i), 3432918353); h = (h << 13) | (h >>> 19); }
  let a = h >>> 0;
  const next = () => { a |= 0; a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  return { next, pick: (arr) => arr[Math.floor(next() * arr.length)], weighted: (pairs) => { const tot = pairs.reduce((s, [, w]) => s + w, 0); let r = next() * tot; for (const [v, w] of pairs) { r -= w; if (r <= 0) return v; } return pairs[pairs.length - 1][0]; } };
}

const clamp = (x, a, b) => Math.max(a, Math.min(b, x)), r3 = (x) => +(+x).toFixed(3);

// ── music ────────────────────────────────────────────────────────────────────────────────────────────────────────

/**
 * The music on the template's clock. `a` = analyse_audio's answer on the SOURCE clock (bpm, tempoConfidence, beats,
 * onsets, and when available energy [dBFS per 0.5 s], downbeats, phrases, drop, loudest30). Picks the in-point
 * (musicIn) so the piece sits on the track's strongest stretch with its drop, if any, about 55–65 % in — never on a
 * quiet intro. Missing fields are derived (downbeats from onset strength, energy from onset density).
 */
export function musicPlan(a, T, { musicIn } = {}) {
  const beats = a?.beats ?? [], onsets = a?.onsets ?? [], ok = (a?.tempoConfidence ?? 0) >= 0.25 && beats.length > 8;
  const beat = ok ? (beats[beats.length - 1] - beats[0]) / (beats.length - 1) : 0.5;
  const dur = a?.durationSec ?? (beats.length ? beats[beats.length - 1] + beat : T);
  // energy per 0.5 s on the source clock: the analysis' own, else onset density (onsets per window, scaled)
  let energy = a?.energy;
  if (!energy?.length) { energy = []; for (let t = 0; t < dur; t += 0.5) energy.push(onsets.filter((o) => o >= t - 1 && o < t + 1).length); }
  const eMin = Math.min(...energy), eMax = Math.max(...energy), eN = (v) => (eMax > eMin ? (v - eMin) / (eMax - eMin) : 0.5);
  const eAt = (t) => eN(energy[clamp(Math.floor(t / 0.5), 0, energy.length - 1)] ?? eMin);
  // downbeats: the analysis' own, else the phase of 4 whose beats carry the most onsets nearby
  let downbeats = a?.downbeats;
  if (!downbeats?.length && ok) {
    let best = 0, bestScore = -1;
    for (let ph = 0; ph < 4; ph++) { let s = 0; for (let i = ph; i < beats.length; i += 4) s += onsets.filter((o) => Math.abs(o - beats[i]) < 0.07).length + eAt(beats[i]); if (s > bestScore) { bestScore = s; best = ph; } }
    downbeats = beats.filter((_, i) => i % 4 === best);
  }
  downbeats ??= [];
  // the drop: the analysis' own, else the biggest rise of 4 s mean energy
  let drop = a?.drop ?? null;
  if (drop == null && energy.length > 16) { let bi = -1, bd = 0; for (let i = 8; i < energy.length - 8; i++) { const before = energy.slice(i - 8, i).reduce((s, v) => s + v, 0) / 8, after = energy.slice(i, i + 8).reduce((s, v) => s + v, 0) / 8; if (after - before > bd) { bd = after - before; bi = i; } } if (bi >= 0 && bd > (eMax - eMin) * 0.25) drop = bi * 0.5; }
  // the in-point: the T-long window with the most energy, the drop placed ~60 % in when there is one, on a downbeat
  let inSec = musicIn;
  if (inSec == null) {
    const starts = (downbeats.length ? downbeats : beats.length ? beats : [0]).filter((s) => s + T <= dur + 0.01);
    let best = { s: 0, score: -Infinity };
    for (const s of starts.length ? starts : [0]) {
      let m = 0, n = 0; for (let t = s; t < s + T; t += 0.5) { m += eAt(t); n++; }
      const early = eAt(s + 0.5) + eAt(s + 2); // the first seconds must already carry sound
      const dropBonus = drop != null && drop > s + T * 0.4 && drop < s + T * 0.75 ? 0.6 : 0;
      const score = m / Math.max(1, n) + 0.25 * early + dropBonus;
      if (score > best.score) best = { s, score };
    }
    inSec = best.s;
  }
  const on = (t) => r3(t - inSec), inT = (t) => t >= -1e-3 && t <= T + 1e-3;
  return {
    ok, bpm: a?.bpm ?? 60 / beat, beat, musicIn: r3(inSec), T,
    beats: beats.map(on).filter(inT), downbeats: downbeats.map(on).filter(inT), onsets: onsets.map(on).filter(inT),
    phrases: (a?.phrases ?? []).map(on).filter(inT), drop: drop != null && inT(on(drop)) ? on(drop) : null,
    energyAt: (t) => eAt(t + inSec),
  };
}

/** Snap a time to the nearest grid point (downbeats first, then beats), within `tol` seconds. */
export function snapTo(plan, t, { grid = 'downbeat', tol = Infinity } = {}) {
  const g = grid === 'downbeat' && plan.downbeats.length ? plan.downbeats : plan.beats;
  if (!g.length) return r3(t);
  const s = g.reduce((p, q) => (Math.abs(q - t) < Math.abs(p - t) ? q : p));
  return Math.abs(s - t) <= tol ? r3(s) : r3(t);
}

/**
 * Sections from relative weights, their edges on downbeats (phrases preferred), and the drop — when the music has one
 * — moved onto the start of the section flagged `onDrop`. sections: [{ id, w, onDrop? }]. Returns [{ id, t0, t1 }].
 */
export function sections(plan, specs, T = plan.T) {
  const tot = specs.reduce((s, x) => s + x.w, 0);
  let acc = 0;
  const edges = [0, ...specs.slice(0, -1).map((x) => { acc += x.w; return (acc / tot) * T; }), T];
  const k = specs.findIndex((x) => x.onDrop);
  if (k > 0 && plan.drop != null && plan.drop > T * 0.25 && plan.drop < T * 0.85) edges[k] = plan.drop;
  for (let i = 1; i < edges.length - 1; i++) {
    if (i === k && plan.drop != null) continue;
    const near = plan.phrases.find((p) => Math.abs(p - edges[i]) < plan.beat * 3);
    edges[i] = near ?? snapTo(plan, edges[i]);
  }
  for (let i = 1; i < edges.length; i++) edges[i] = Math.max(edges[i], edges[i - 1] + plan.beat * 2); // never empty
  edges[edges.length - 1] = T;
  return specs.map((x, i) => ({ id: x.id, t0: r3(edges[i]), t1: r3(edges[i + 1]) }));
}

/** Cut times in [t0, t1): calm music → long shots (2 bars), busy → 1 bar, hot → 2 beats; on beats; at most `max` shots. */
export function cutGrid(plan, t0, t1, { max = 12, min = 1 } = {}) {
  const cuts = [t0];
  for (let t = t0; ;) {
    const e = plan.energyAt(t), beatsPer = e > 0.7 ? 2 : e > 0.4 ? 4 : 8;
    const nt = snapTo(plan, t + beatsPer * plan.beat, { grid: 'beat' });
    if (nt >= t1 - plan.beat * 1.5 || cuts.length >= max) break;
    cuts.push(nt); t = nt;
  }
  while (cuts.length < min) cuts.push(r3(t0 + ((t1 - t0) * cuts.length) / min));
  return cuts;
}

// ── transitions and sound ────────────────────────────────────────────────────────────────────────────────────────

const TRANS = {
  calm: ['blur', 'light_leak', 'liquid', 'cut', 'burn'],
  phrase: ['zoom_blur', 'spin', 'circle', 'bars', 'split', 'camera_roll', 'slide', 'cut'],
  hit: ['cut', 'flash', 'shake_zoom', 'pixelate', 'slide'],
  drop: ['flash', 'glitch', 'mad_zoom', 'shake_zoom'],
};
// the sound each transition carries (built-ins of tpl_sfx), and whether it gets one at all
const TRANS_SFX = { zoom_blur: 'sfx-whoosh', spin: 'sfx-whoosh-h', circle: 'sfx-swipe', bars: 'sfx-swipe', split: 'sfx-swipe', camera_roll: 'sfx-whoosh-h', slide: 'sfx-swipe',
  blur: null, light_leak: null, liquid: 'sfx-reverse', burn: 'sfx-reverse', cut: null, flash: 'sfx-impact', shake_zoom: 'sfx-thud', pixelate: 'sfx-glass', glitch: 'sfx-glass', mad_zoom: 'sfx-boom' };

/**
 * A transition for each cut, by the music at the cut (energy, downbeat, phrase, drop) — never one of the last three
 * used, with its sound and a level relative to the music there (quiet music → quiet effects).
 */
export function transitions(plan, cuts, R, { avoid = [] } = {}) {
  const hist = [...avoid], out = [];
  for (const t of cuts) {
    const e = plan.energyAt(t), isDrop = plan.drop != null && Math.abs(t - plan.drop) < plan.beat * 0.6;
    const isPhrase = plan.phrases.some((p) => Math.abs(p - t) < plan.beat * 0.6) || plan.downbeats.some((d, i) => i % 4 === 0 && Math.abs(d - t) < plan.beat * 0.4);
    const cls = isDrop ? 'drop' : e < 0.35 ? 'calm' : isPhrase ? 'phrase' : 'hit';
    const pool = TRANS[cls].filter((x) => !hist.slice(-3).includes(x) || x === 'cut' && hist[hist.length - 1] !== 'cut');
    const style = R.pick(pool.length ? pool : TRANS[cls]);
    hist.push(style);
    const sfx = TRANS_SFX[style];
    out.push({ t: r3(t), style, cls, energy: r3(e), sfx, level: r3(clamp(-24 + e * 14, -24, -8)), duration: r3(cls === 'calm' ? clamp(plan.beat * 1.5, 0.5, 1.2) : cls === 'drop' ? 0.3 : clamp(plan.beat * 0.6, 0.18, 0.4)) });
  }
  return out;
}

// ── camera ───────────────────────────────────────────────────────────────────────────────────────────────────────

/**
 * A camera move for a shot, by what is in it and the music: 'track' along a wide subject, 'tilt' up a tall one,
 * 'push' into detail, 'pull' to reveal, 'drift' diagonal when calm, 'orbit' (a turning push) when hot — never the same
 * as the last two; easing follows the energy. box: the shot's subject box (any units); returns { move, dir, ease, amp }.
 */
export function cameraMove(plan, t, box, R, history = []) {
  const e = plan.energyAt(t), aspect = box ? box.width / Math.max(1, box.height) : 1;
  const pairs = [['push', 3], ['pull', 2], ['drift', e < 0.4 ? 3 : 1], ['track', aspect > 1.3 ? 4 : 1], ['tilt', aspect < 0.75 ? 4 : 1], ['orbit', e > 0.6 ? 3 : 0.5]]
    .filter(([m]) => !history.slice(-2).includes(m));
  const move = R.weighted(pairs);
  const dir = R.next() < 0.5 ? -1 : 1;
  return { move, dir, ease: e > 0.65 ? 'easeOut' : e < 0.3 ? 'linear' : 'easeInOut', amp: r3(0.8 + e * 0.6) };
}

/**
 * Start / end framings (cx, cy, z in picture pixels / zoom) for a move on a subject box, checked against the clamp:
 * when the picture edge eats the move (a subject on the border), it becomes a push or pull, which cannot clamp away.
 * frame(cx, cy, z) → { x, y, z } (the null's keys). minPx: the least on-screen travel a shot must have.
 */
export function framings(mv, s, z, frame, { Dw, minPx = 40 } = {}) {
  const d = (0.07 * Dw * mv.amp) / z;
  const pair = {
    push: [[s.cx, s.cy, z * 0.9], [s.cx, s.cy, z * 1.06]],
    pull: [[s.cx, s.cy, z * 1.08], [s.cx, s.cy, z * 0.92]],
    track: [[s.cx - d * mv.dir, s.cy, z], [s.cx + d * mv.dir, s.cy, z]],
    tilt: [[s.cx, s.cy + d * 0.8 * mv.dir, z], [s.cx, s.cy - d * 0.8 * mv.dir, z]],
    drift: [[s.cx + d * 0.6 * mv.dir, s.cy - d * 0.35, z * 0.97], [s.cx - d * 0.6 * mv.dir, s.cy + d * 0.35, z * 1.03]],
    orbit: [[s.cx - d * 0.5 * mv.dir, s.cy, z * 0.92], [s.cx + d * 0.5 * mv.dir, s.cy, z * 1.1]],
  }[mv.move];
  let f0 = frame(...pair[0]), f1 = frame(...pair[1]);
  const travel = (p, q) => Math.hypot(p.x - q.x, p.y - q.y) + Math.abs(p.z - q.z) * 900;
  if (travel(f0, f1) < minPx) { f0 = frame(s.cx, s.cy, z * 0.9); f1 = frame(s.cx, s.cy, z * 1.08); mv = { ...mv, move: 'push', fixed: true }; }
  return { f0, f1, mv, travel: r3(travel(f0, f1)) };
}

/** tpl_cam hits on top of the framing: punch on strong downbeats, handheld through hot stretches, a whip at phrase cuts. */
export function cameraHits(plan, t0, t1, R) {
  const out = [];
  for (const d of plan.downbeats.filter((x) => x > t0 + 0.2 && x < t1 - 0.4)) {
    const e = plan.energyAt(d);
    if (e > 0.75 && R.next() < 0.5) out.push({ move: R.pick(['punch_zoom', 'bounce_zoom']), at: d, duration: Math.min(plan.beat * 2, t1 - d), intensity: r3(0.35 + e * 0.3) });
  }
  const hot = plan.energyAt((t0 + t1) / 2);
  if (hot > 0.6) out.push({ move: 'handheld', at: t0, duration: r3(t1 - t0), intensity: r3(0.2 + hot * 0.35) });
  else if (hot < 0.3) out.push({ move: 'float', at: t0, duration: r3(t1 - t0), intensity: 0.5 });
  return out;
}

// ── colour ───────────────────────────────────────────────────────────────────────────────────────────────────────

const lum = ([r, g, b]) => { const f = (c) => { c /= 255; return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; }; return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b); };
export const contrast = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };
const hex = ([r, g, b]) => '#' + [r, g, b].map((v) => Math.round(clamp(v, 0, 255)).toString(16).padStart(2, '0')).join('');
const sat = ([r, g, b]) => { const mx = Math.max(r, g, b), mn = Math.min(r, g, b); return mx ? (mx - mn) / mx : 0; };
export const rgbOf = (h) => { const n = parseInt(h.replace('#', '').slice(0, 6), 16); return [n >> 16, (n >> 8) & 255, n & 255]; };

/**
 * The picture's colours (sharp + k-means on a 64 px thumbnail): palette by share, accent = the most saturated colour
 * clearly apart from the mean, dark / light extremes, and stats that choose the grade (temperature, key, saturation,
 * contrast).
 */
export async function paletteOf(file, k = 6) {
  const sharp = (await import('sharp')).default;
  const { data, info } = await sharp(file, { limitInputPixels: false }).resize(64, 64, { fit: 'inside' }).removeAlpha().raw().toBuffer({ resolveWithObject: true });
  const px = []; for (let i = 0; i < data.length; i += info.channels) px.push([data[i], data[i + 1], data[i + 2]]);
  let cs = Array.from({ length: k }, (_, i) => px[Math.floor(((i + 0.5) / k) * px.length)].slice());
  let lab = new Array(px.length).fill(0);
  for (let it = 0; it < 12; it++) {
    lab = px.map((p) => { let b = 0, bd = Infinity; cs.forEach((c, j) => { const d = (p[0] - c[0]) ** 2 + (p[1] - c[1]) ** 2 + (p[2] - c[2]) ** 2; if (d < bd) { bd = d; b = j; } }); return b; });
    cs = cs.map((c, j) => { const m = px.filter((_, i) => lab[i] === j); return m.length ? [0, 1, 2].map((ch) => m.reduce((s, p) => s + p[ch], 0) / m.length) : c; });
  }
  const share = cs.map((_, j) => lab.filter((x) => x === j).length / px.length);
  const pal = cs.map((c, j) => ({ rgb: c, hex: hex(c), share: share[j], sat: sat(c), lum: lum(c) })).filter((c) => c.share > 0.01).sort((p, q) => q.share - p.share);
  const mean = [0, 1, 2].map((ch) => px.reduce((s, p) => s + p[ch], 0) / px.length);
  const far = (c) => Math.hypot(c.rgb[0] - mean[0], c.rgb[1] - mean[1], c.rgb[2] - mean[2]);
  const accentC = [...pal].sort((p, q) => q.sat * (far(q) > 60 ? 1.6 : 1) - p.sat * (far(p) > 60 ? 1.6 : 1))[0];
  // a usable accent on screen: saturated and not too dark (lifted toward its own hue when needed)
  let acc = accentC.rgb.slice(); const L = lum(acc); if (L < 0.25) acc = acc.map((v) => v + (255 - v) * 0.45);
  const lums = px.map(lum), meanLum = lums.reduce((s, v) => s + v, 0) / lums.length;
  const sd = Math.sqrt(lums.reduce((s, v) => s + (v - meanLum) ** 2, 0) / lums.length);
  return {
    palette: pal.map((c) => c.hex), accent: hex(acc), dark: hex([...pal].sort((p, q) => p.lum - q.lum)[0].rgb.map((v) => v * 0.35)),
    light: hex([...pal].sort((p, q) => q.lum - p.lum)[0].rgb.map((v) => v + (255 - v) * 0.7)),
    warmth: r3((mean[0] - mean[2]) / 255), key: r3(meanLum), saturation: r3(px.reduce((s, p) => s + sat(p), 0) / px.length), contrast: r3(sd),
  };
}

/** The grade a picture needs (measured, not a default): already-warm pictures are not warmed again, flat ones get punch. */
export function gradeFor(p, { kind = 'photo' } = {}) {
  if (kind === 'painting') return { look: 'dreamy', amount: 8 };
  if (p.contrast < 0.13) return { look: 'punchy', amount: 30 };
  if (p.warmth > 0.18) return { look: 'punchy', amount: r3(clamp(18 - p.saturation * 20, 6, 18)) };
  if (p.warmth < -0.05 || p.key < 0.18) return { look: 'teal_orange', amount: 22 };
  if (p.saturation < 0.2) return { look: 'warm', amount: 20 };
  return { look: 'cool', amount: 12 };
}

/**
 * Text colour over a region of the picture (sharp sample of the box): white or the palette's dark, whichever passes
 * WCAG 4.5:1 better; `scrim` when neither does (the kit then lays a soft dark shape behind the text).
 */
export async function textOn(file, box, pal) {
  const sharp = (await import('sharp')).default;
  const m = await sharp(file, { limitInputPixels: false }).metadata();
  const left = clamp(Math.round(box.x), 0, m.width - 2), top = clamp(Math.round(box.y), 0, m.height - 2);
  const crop = await sharp(file, { limitInputPixels: false }).extract({ left, top, width: clamp(Math.round(box.width), 2, m.width - left), height: clamp(Math.round(box.height), 2, m.height - top) }).toBuffer();
  const st = await sharp(crop).removeAlpha().stats();
  const bg = st.channels.slice(0, 3).map((c) => c.mean), worst = st.channels.slice(0, 3).map((c) => clamp(c.mean + c.stdev, 0, 255));
  const white = [255, 255, 255], dark = rgbOf(pal?.dark ?? '#111111');
  const cw = Math.min(contrast(white, bg), contrast(white, worst)), cd = contrast(dark, bg);
  const color = cw >= cd ? '#FFFFFF' : pal?.dark ?? '#111111';
  return { color, ratio: r3(Math.max(cw, cd)), scrim: Math.max(cw, cd) < 4.5 };
}

// ── checks before any render ─────────────────────────────────────────────────────────────────────────────────────

/**
 * The plan checked before a frame is rendered: every shot moves (travel ≥ floor), no transition / camera move twice
 * in a row, text inside title-safe. Returns a list of problems (empty = ship it).
 */
export function checkPlan({ shots = [], trans = [], texts = [], W, H, floorPx = 40 }) {
  const bad = [];
  shots.forEach((s, i) => { if (s.travel < floorPx) bad.push(`shot ${i + 1} barely moves (${s.travel}px)`); if (i && s.move === shots[i - 1].move && !s.fixed) bad.push(`shot ${i + 1} repeats the move ${s.move}`); });
  trans.forEach((t, i) => { if (i && t.style !== 'cut' && t.style === trans[i - 1].style) bad.push(`transition ${i + 1} repeats ${t.style}`); });
  for (const t of texts) if (t.x - t.w / 2 < W * 0.05 || t.x + t.w / 2 > W * 0.95 || t.y - t.h / 2 < H * 0.05 || t.y + t.h / 2 > H * 0.95) bad.push(`text "${t.id}" leaves title-safe`);
  return bad;
}
