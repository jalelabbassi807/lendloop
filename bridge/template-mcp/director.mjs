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

/** Transition families: members are tpl_transition styles; a film uses few families, many members. */
export const FAMILIES = {
  whip: ['whip_left', 'whip_right', 'whip_up', 'whip_down'],
  zoom: ['zoom_in', 'zoom_out'],
  spin: ['spin_cw', 'spin_ccw'],
  light: ['light_leak', 'blur', 'burn'],
  shape: ['circle', 'bars', 'split', 'slide'],
  digital: ['glitch', 'pixelate'],
  impact: ['flash', 'shake_zoom'],
  liquid: ['liquid', 'blur'],
};
// several sounds per family (built-ins of tpl_sfx); null = a silent transition is right for it
const FAMILY_SFX = {
  whip: ['sfx-whip', 'sfx-swipe', 'sfx-whoosh', 'sfx-whoosh-air'], zoom: ['sfx-whoosh-h', 'sfx-whoosh-up', 'sfx-whoosh-low', 'sfx-reverse'], spin: ['sfx-whoosh-down', 'sfx-whoosh-h', 'sfx-whoosh-air'],
  light: [null, 'sfx-shimmer', 'sfx-reverse'], shape: ['sfx-swipe', 'sfx-pop', 'sfx-shutter', 'sfx-click'], digital: ['sfx-glitch', 'sfx-data', 'sfx-glass', 'sfx-bleep'],
  impact: ['sfx-impact', 'sfx-impact-hard', 'sfx-impact-soft', 'sfx-thud', 'sfx-boom', 'sfx-braam'], liquid: ['sfx-reverse', 'sfx-downlifter', null], cut: [null],
};
/** A riser fitted to the time available before a hit: short (0.8 s), standard (1.6 s) or long (3.2 s). */
export const riserFor = (seconds) => (seconds >= 3.4 ? { sound: 'sfx-riser-long', length: 3.2 } : seconds >= 1.8 ? { sound: 'sfx-riser', length: 1.6 } : { sound: 'sfx-riser-short', length: 0.8 });
const familyOf = (style) => Object.keys(FAMILIES).find((f) => FAMILIES[f].includes(style)) ?? 'cut';

/**
 * A film's transition signature: ONE primary family, ONE accent family, and plain cuts — chosen from the music's
 * overall energy and the seeded generator, so a film is coherent and two films differ. { primary, accent, calm }.
 */
export function signature(plan, R, { avoid = [] } = {}) {
  let e = 0, n = 0; for (let t = 0; t < plan.T; t += 1) { e += plan.energyAt(t); n++; }
  const mean = e / Math.max(1, n), hot = mean > 0.5;
  const pick = (pool) => R.pick(pool.filter((f) => !avoid.includes(f)).length ? pool.filter((f) => !avoid.includes(f)) : pool);
  const primary = pick(hot ? ['whip', 'zoom', 'spin', 'digital'] : ['zoom', 'shape', 'light', 'whip']);
  const accent = pick((hot ? ['impact', 'digital', 'shape', 'spin'] : ['liquid', 'light', 'impact', 'shape']).filter((f) => f !== primary));
  return { primary, accent, calm: primary === 'light' ? 'liquid' : 'light', hot };
}

/**
 * A transition for each cut from the film's signature: the primary family on phrase starts and strong beats, the
 * accent on the drop and now and then, the calm family where the music is quiet, plain cuts in between (about half
 * primary, a fifth accent, the rest cuts). Members alternate, so no style comes twice in a row; `dirs` (one per cut:
 * 'left' | 'right' | 'up' | 'down' | undefined — the outgoing camera move) steers whips. Each carries a sound from its
 * family's pool (never one of the last two) at a level relative to the music there.
 */
export function transitions(plan, cuts, R, { sig = signature(plan, R), dirs = [] } = {}) {
  const out = [], sounds = [];
  let last = null, sinceCut = 2;
  cuts.forEach((t, i) => {
    const e = plan.energyAt(t), isDrop = plan.drop != null && Math.abs(t - plan.drop) < plan.beat * 0.6;
    const isPhrase = plan.phrases.some((p) => Math.abs(p - t) < plan.beat * 0.6) || plan.downbeats.some((d, k) => k % 4 === 0 && Math.abs(d - t) < plan.beat * 0.4);
    const roll = R.next();
    let fam = isDrop ? sig.accent : e < 0.28 ? sig.calm : isPhrase ? sig.primary : roll < 0.45 ? sig.primary : roll < 0.62 ? sig.accent : 'cut';
    if (fam === 'cut' && sinceCut < 1) fam = sig.primary; // never two plain cuts in a row: the film would go flat
    let style = 'cut';
    if (fam !== 'cut') {
      const want = fam === 'whip' && dirs[i] ? `whip_${dirs[i]}` : null, pool = FAMILIES[fam].filter((s) => s !== last);
      style = want && want !== last ? want : R.pick(pool.length ? pool : FAMILIES[fam]);
    }
    sinceCut = style === 'cut' ? 0 : sinceCut + 1; if (style !== 'cut') last = style;
    const sp = (FAMILY_SFX[familyOf(style)] ?? [null]).filter((s) => s === null || !sounds.slice(-2).includes(s)), sfx = R.pick(sp.length ? sp : [null]);
    if (sfx) sounds.push(sfx);
    const calm = fam === sig.calm || familyOf(style) === 'light' || familyOf(style) === 'liquid';
    out.push({ t: r3(t), style, family: familyOf(style), cls: isDrop ? 'drop' : calm ? 'calm' : isPhrase ? 'phrase' : 'hit', energy: r3(e), sfx, level: r3(clamp(-24 + e * 14, -24, -8)),
      duration: r3(calm ? clamp(plan.beat * 1.5, 0.5, 1.2) : familyOf(style) === 'impact' ? 0.3 : clamp(plan.beat * 0.9, 0.36, 0.7)) });
  });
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

// ── type and palette by style ────────────────────────────────────────────────────────────────────────────────────

/**
 * Style packs: display faces (headlines), text faces (labels, body) and palettes per style. Every family ships with
 * Premation (resources/fonts, SIL OFL). [font, weight, tracking px per 100 px of size].
 */
export const STYLES = {
  // 2026: near-black or off-white grounds, ONE vivid accent, grotesk display type, monospace labels
  modern: { display: [['Space Grotesk', 700, -2], ['Unbounded', 600, -2], ['Syne', 700, -1], ['Bricolage Grotesque', 700, -2], ['Archivo', 800, -2]], text: [['Inter', 500], ['JetBrains Mono', 500], ['DM Sans', 500]], upper: false,
    palettes: [{ primary: '#D4FF3A', secondary: '#F2F0EB', dark: '#0B0B0C', light: '#F2F0EB' }, { primary: '#FF5A1F', secondary: '#F4F1EA', dark: '#0E0D0C', light: '#F4F1EA' }, { primary: '#3D5AFE', secondary: '#EDEFF5', dark: '#0A0B10', light: '#EDEFF5' },
      { primary: '#8B5CF6', secondary: '#F1EEF8', dark: '#0C0A12', light: '#F1EEF8' }, { primary: '#3DFFB0', secondary: '#EEF5F1', dark: '#08100D', light: '#EEF5F1' }, { primary: '#0B0B0C', secondary: '#FF5A1F', dark: '#F2F0EB', light: '#0B0B0C' }] },
  sport: { display: [['Archivo', 900, -2], ['Barlow Condensed', 800, 0], ['Big Shoulders Display', 900, 0], ['Anton', 400, 0]], text: [['Barlow Condensed', 600], ['Inter', 600]], upper: true,
    palettes: [{ primary: '#FF4D1F', secondary: '#F4F1EA', dark: '#0C0C0C', light: '#FFFFFF' }, { primary: '#C6FF3D', secondary: '#F2F5EE', dark: '#0B1210', light: '#F4FFE0' }, { primary: '#00C2FF', secondary: '#EEF6FA', dark: '#0A0F1C', light: '#FFFFFF' }] },
  tech: { display: [['Space Grotesk', 700, -2], ['Unbounded', 600, -2], ['Rajdhani', 700, 0]], text: [['Inter', 500], ['JetBrains Mono', 500]], upper: false,
    palettes: [{ primary: '#22E1FF', secondary: '#EAF2FF', dark: '#05070D', light: '#EAF2FF' }, { primary: '#5EF38C', secondary: '#E9FFF1', dark: '#06110B', light: '#E9FFF1' }, { primary: '#FF6B35', secondary: '#F3F4F6', dark: '#0B0D12', light: '#F3F4F6' }] },
  luxury: { display: [['Instrument Serif', 400, -1], ['Bodoni Moda', 500, 0], ['Cormorant', 500, 0]], text: [['Inter', 400], ['DM Sans', 400]], upper: false,
    palettes: [{ primary: '#C9A96E', secondary: '#E8E2D6', dark: '#0B0B0A', light: '#F5F1EA' }, { primary: '#E8D5B7', secondary: '#EDE6DA', dark: '#10140F', light: '#FBF8F2' }, { primary: '#1B1B1B', secondary: '#7A6A55', dark: '#F3EFE7', light: '#1B1B1B' }] },
  editorial: { display: [['Instrument Serif', 400, -1], ['Fraunces', 600, -1], ['Bricolage Grotesque', 700, -2]], text: [['Inter', 500], ['DM Sans', 500]], upper: false,
    palettes: [{ primary: '#E4572E', secondary: '#2B2B2B', dark: '#F7F3EA', light: '#111111' }, { primary: '#2D5BFF', secondary: '#1A1A1A', dark: '#F4F1EC', light: '#0E0E12' }, { primary: '#E4572E', secondary: '#F7F3EA', dark: '#111111', light: '#F7F3EA' }] },
  playful: { display: [['Bricolage Grotesque', 800, -2], ['Syne', 800, -1], ['Unbounded', 700, -2]], text: [['DM Sans', 500], ['Inter', 500]], upper: false,
    palettes: [{ primary: '#FF5D8F', secondary: '#FFF8F0', dark: '#1B1A2E', light: '#FFF8F0' }, { primary: '#7B61FF', secondary: '#FFFDF7', dark: '#141320', light: '#FFFDF7' }, { primary: '#FFB800', secondary: '#141414', dark: '#FFF6E0', light: '#141414' }] },
  cinematic: { display: [['Instrument Serif', 400, 0], ['Space Grotesk', 500, 6], ['Cormorant', 500, 4]], text: [['Inter', 400], ['JetBrains Mono', 400]], upper: true,
    palettes: [{ primary: '#E0A458', secondary: '#D9D4CB', dark: '#050505', light: '#EDE6DA' }, { primary: '#9FB8C8', secondary: '#D8DEE3', dark: '#070A0D', light: '#E9EEF2' }, { primary: '#E26D5C', secondary: '#E6DED3', dark: '#0A0808', light: '#F4EDE4' }] },
  minimal: { display: [['Inter', 700, -3], ['DM Sans', 700, -2], ['Space Grotesk', 600, -2]], text: [['Inter', 400], ['DM Sans', 400]], upper: false,
    palettes: [{ primary: '#3D5AFE', secondary: '#111111', dark: '#F5F5F4', light: '#111111' }, { primary: '#111111', secondary: '#6B7280', dark: '#FAFAFA', light: '#111111' }, { primary: '#10B981', secondary: '#E5E7EB', dark: '#0B0F14', light: '#F8FAFC' }] },
  retro: { display: [['Syne', 800, -1], ['Unbounded', 800, -2], ['Fraunces', 900, -1]], text: [['Space Grotesk', 500], ['DM Sans', 500]], upper: false,
    palettes: [{ primary: '#F2542D', secondary: '#F5DFBB', dark: '#0E3B43', light: '#FFF6E5' }, { primary: '#FFB703', secondary: '#FFF8E7', dark: '#023047', light: '#FFF8E7' }] },
};

/**
 * The type and palette for a style, picked by the seeded generator: { style, display: { font, weight, tracking },
 * text: { font, weight, bold }, upper, palette }. Two templates in the same style get different faces; one template
 * always gets the same.
 */
export function typeFor(style, R) {
  const name = STYLES[style] ? style : 'modern', s = STYLES[name]; // no style named: the current, modern one
  const [df, dw, dt] = R.pick(s.display), textPool = s.text.filter(([f]) => f !== df), [tf, tw] = R.pick(textPool.length ? textPool : s.text);
  return { style: name, display: { font: df, weight: dw, tracking: dt }, text: { font: tf, weight: tw, bold: Math.min(900, tw + 200) }, upper: s.upper, palette: R.pick(s.palettes) };
}

/**
 * Every type a style can give (each display face × each palette, the text face seeded per display face), in an order
 * seeded by R: the first is a fine pick alone; the rest let a caller skip what a pack already uses (tpl_kit).
 */
export function typeCandidates(style, R) {
  const name = STYLES[style] ? style : 'modern', s = STYLES[name], out = [];
  for (const [df, dw, dt] of s.display) {
    const pool = s.text.filter(([f]) => f !== df), [tf, tw] = R.pick(pool.length ? pool : s.text);
    for (const palette of s.palettes) out.push({ style: name, display: { font: df, weight: dw, tracking: dt }, text: { font: tf, weight: tw, bold: Math.min(900, tw + 200) }, upper: s.upper, palette, _k: R.next() });
  }
  return out.sort((p, q) => p._k - q._k).map(({ _k, ...t }) => t);
}

/** The style a kit kind takes when none is named: its genre's voice, so a pack of kits is not one look 54 times. */
export const KIND_STYLE = {
  lower_third: 'modern', subscribe: 'playful', title_card: 'editorial', chapter: 'editorial', end_screen: 'modern', stinger: 'sport',
  social_handle: 'playful', countdown: 'tech', facecam_frame: 'tech', kill_feed: 'sport', victory: 'sport', starting_soon: 'retro',
  brb: 'playful', follower_alert: 'playful', quote: 'luxury', notification: 'minimal', poll: 'minimal', score_bug: 'sport',
  timeline: 'editorial', comparison: 'minimal', testimonial: 'editorial', product_promo: 'modern', event: 'retro', sale: 'retro',
  logo_intro: 'cinematic', credits: 'cinematic', checklist: 'minimal', agenda: 'modern', cinematic_opener: 'cinematic',
  glitch_opener: 'tech', neon_sign: 'retro', typographic_promo: 'modern', instagram_story: 'playful', youtube_intro: 'sport',
  photo_slideshow: 'editorial', text_reveal_opener: 'modern', minimal_titles: 'minimal', transition_pack: 'modern',
  gold_title: 'luxury', chrome_title: 'tech', logo_spin_3d: 'modern', shapes_3d_opener: 'playful', product_turntable: 'minimal',
  parallax_photo: 'cinematic', news_flash: 'editorial', documentary_opener: 'cinematic', podcast_intro: 'retro', ai_chat: 'tech',
  hud_title: 'tech', carousel_gallery: 'modern', map_intro: 'editorial', name_card: 'luxury', mad_zoom_opener: 'sport',
};

/**
 * The face a text gets under a type style when its call names no font: headline-sized text (≥ type.big px) or heavy
 * text takes the display face at its own weight, the rest the text face (regular, or bold for a weight ≥ 600).
 */
export function resolveType(type, size, weight) {
  if (!type) return null;
  if (size >= (type.big ?? 60)) return { font: type.display.font, weight: type.display.weight, tracking: Math.round(((type.display.tracking ?? 0) * size) / 100) || undefined };
  return { font: type.text.font, weight: (weight ?? 400) >= 600 ? type.text.bold : type.text.weight };
}

// ── sound for a built template ───────────────────────────────────────────────────────────────────────────────────
const MOMENT_SFX = {
  title: ['sfx-whoosh-air', 'sfx-shimmer', 'sfx-whoosh-up', 'sfx-swipe'],
  pop: ['sfx-pop', 'sfx-bleep', 'sfx-click', 'sfx-toggle'],
  slide: ['sfx-swipe', 'sfx-whip', 'sfx-whoosh'],
  impact: ['sfx-impact', 'sfx-impact-hard', 'sfx-thud', 'sfx-impact-soft'],
  data: ['sfx-data', 'sfx-tick', 'sfx-bleep'],
  reveal: ['sfx-shimmer', 'sfx-reverse', 'sfx-whoosh-up'],
  end: ['sfx-braam', 'sfx-boom', 'sfx-subdrop', 'sfx-chime'],
};
const TRANSITION_FAMILY = (style) => Object.keys(FAMILIES).find((f) => FAMILIES[f].includes(style)) ?? (style === 'zoom_blur' || style === 'mad_zoom' ? 'zoom' : style === 'spin' || style === 'camera_roll' ? 'spin' : 'shape');
const PRIORITY = { impact: 5, transition: 5, title: 4, end: 4, reveal: 3, data: 2, slide: 2, pop: 1 };

/**
 * Sounds for a template from its own recipe: the moments where something arrives (titles, transitions, hits, pops,
 * counters), at least 0.35 s apart, the strongest kept (at most `max`), each from its kind's pool — never the same
 * sound twice running — at a level by kind. A template that already places sound is left alone. Returns tpl_sfx args.
 */
export function soundsForRecipe(calls, T, R, { max = 7 } = {}) {
  if (calls.some((c) => c.tool === 'tpl_sfx' || c.tool === 'tpl_music')) return [];
  const m = [];
  for (const c of calls) {
    const a = c.args ?? {}, at = a.at ?? a.drawAt;
    if (c.tool === 'tpl_transition' && a.at != null) m.push({ t: a.at + (a.duration ?? 0.8) / 2 - 0.12, kind: 'transition', family: TRANSITION_FAMILY(a.style) });
    else if (c.tool === 'tpl_title' && a.at != null) m.push({ t: a.at, kind: 'title' });
    else if ((c.tool === 'tpl_screen_shake' || c.tool === 'tpl_flash') && a.at != null) m.push({ t: a.at, kind: 'impact' });
    else if ((c.tool === 'tpl_counter' || c.tool === 'tpl_stat') && at != null) m.push({ t: at, kind: 'data' });
    else if (c.tool === 'tpl_text_fx' && at != null) m.push({ t: at, kind: ['scramble', 'typewriter'].includes(a.effect) ? 'data' : 'title' });
    else if (c.tool === 'tpl_reveal' && at != null) m.push({ t: at, kind: 'reveal' });
    else if (c.tool === 'tpl_animate' && at != null && /_in$|^zoom_in$/.test(a.preset ?? '')) m.push({ t: at, kind: /pop|zoom/.test(a.preset) ? 'pop' : 'slide' });
    else if (c.tool === 'tpl_chat') (a.messages ?? []).forEach((_, i) => m.push({ t: (a.at ?? 0) + i * (a.step ?? 0.8) + (a.typing === false ? 0 : 0.35), kind: 'pop' }));
    else if (c.tool === 'tpl_glass_card' || c.tool === 'tpl_hud' || c.tool === 'tpl_callout' || c.tool === 'tpl_map_pin') m.push({ t: a.at ?? 0, kind: 'reveal' });
    else if (c.tool === 'tpl_scribble' || c.tool === 'tpl_marker' || c.tool === 'tpl_highlight') m.push({ t: a.at ?? 0, kind: 'slide' });
    else if (c.tool === 'tpl_slideshow') for (let k = 1; k < (a.count ?? 2); k++) m.push({ t: k * (a.each ?? 2.5) - 0.12, kind: 'transition', family: TRANSITION_FAMILY(a.transition ?? 'zoom_blur') });
    else if (c.tool === 'tpl_kinetic') (a.lines ?? []).forEach((_, i) => m.push({ t: (a.at ?? 0) + i * (a.each ?? 0.9), kind: i === 0 ? 'title' : 'slide' }));
    else if (c.tool === 'tpl_cam' && /mad_zoom|punch_zoom|bounce_zoom|whip|earthquake/.test(a.move ?? '')) m.push({ t: (a.at ?? 0) + (/mad|whip/.test(a.move) ? (a.duration ?? 1) / 2 - 0.12 : 0), kind: /earthquake|punch|bounce/.test(a.move) ? 'impact' : 'transition', family: /whip/.test(a.move) ? 'whip' : 'zoom' });
  }
  // nothing arrives on its own (a credit roll, a plain card): one soft open on the first text
  if (!m.length) { const first = calls.find((c) => c.tool === 'tpl_text' || c.tool === 'tpl_title'); m.push({ t: Math.max(0.1, (first?.args.start ?? first?.args.at ?? 0) + 0.1), kind: 'reveal' }); }
  // the last arrival late in the piece is its resolve
  const late = m.filter((x) => x.t > T * 0.6 && x.kind !== 'transition').sort((p, q) => q.t - p.t)[0];
  if (late && (late.kind === 'title' || late.kind === 'pop')) late.kind = 'end';
  // the taste budget (scoring-motion-sound): about 8 hits per 30 s, never under 3, at least 1 s between hits
  const budget = Math.min(max, Math.max(3, Math.round((8 * T) / 30))), keep = [];
  for (const x of [...m].sort((p, q) => (PRIORITY[q.kind] ?? 0) - (PRIORITY[p.kind] ?? 0) || p.t - q.t)) {
    if (x.t < 0 || x.t > T - 0.2) continue;
    if (keep.some((k) => Math.abs(k.t - x.t) < 1)) continue;
    keep.push(x); if (keep.length >= budget) break;
  }
  keep.sort((p, q) => p.t - q.t);
  const used = [], out = [];
  for (const x of keep) {
    const pool = x.kind === 'transition' ? (FAMILY_SFX[x.family] ?? MOMENT_SFX.slide).filter(Boolean) : MOMENT_SFX[x.kind];
    const fresh = pool.filter((s) => s !== used[used.length - 1]), sound = R.pick(fresh.length ? fresh : pool);
    used.push(sound);
    out.push({ sound, at: r3(Math.max(0, x.t)), level: { impact: -9, end: -10, transition: -12, title: -12, reveal: -13, slide: -15, data: -15, pop: -14 }[x.kind] ?? -14 });
  }
  return out;
}
