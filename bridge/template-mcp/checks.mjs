// Checks every template can pass BEFORE a full render. Two kinds:
// - plan checks, read from the template's recipe (its recorded tpl_* calls) with real font metrics: text inside the
//   platform's safe zone, text not too small, texts not on top of each other, no transition / camera move twice in a
//   row, sound present, empty media slots, ad timing (hook early, a call to action before the end);
// - a motion check on small frames Premation renders (server.mjs feeds them in): no stretch may stand still.
// Pure functions; bridge/tests/template-mcp/checks.test.mjs.
import { capBox, fitSize } from './fonts.mjs';
import { resolveType, FAMILIES } from './director.mjs';

/** Safe zones as fractions of the frame that must stay free of text: where each platform draws its own interface. */
export const SAFE = {
  generic: { top: 0.05, bottom: 0.05, left: 0.05, right: 0.05 },
  youtube: { top: 0.05, bottom: 0.07, left: 0.05, right: 0.05 },
  reels: { top: 0.14, bottom: 0.35, left: 0.06, right: 0.06 },   // Meta's 9:16 guidance (third-party consistent)
  tiktok: { top: 0.125, bottom: 0.344, left: 0.111, right: 0.111 }, // the conservative set; sources disagree
  shorts: { top: 0.15, bottom: 0.3, left: 0.06, right: 0.12 },
};

const overlap = (a, b) => Math.max(0, Math.min(a.x1, b.x1) - Math.max(a.x0, b.x0)) * Math.max(0, Math.min(a.y1, b.y1) - Math.max(a.y0, b.y0));

/** The text layers a recipe draws, with the box their capitals will occupy and the time they are on screen. */
export function textBoxes(recipe) {
  const T = recipe.template.duration, calls = recipe.calls, out = new Map();
  // texts that ride a group or a camera null are positioned by it: their own x / y say nothing about the screen
  const grouped = new Set(calls.filter((c) => c.tool === 'tpl_group').flatMap((c) => c.args.children ?? []));
  let type = null; // the template's type style (tpl_type_style): the face of any text whose call names no font
  for (const c of calls) {
    const a = c.args ?? {};
    if (c.tool === 'tpl_type_style' && a.display && a.text) { type = a; continue; }
    const ty = c.tool === 'tpl_text' && !a.font ? resolveType(type, a.size ?? 72, a.weight ?? 800) : null;
    if (c.tool === 'tpl_text' && a.id && a.text != null && a.x != null && a.y != null) out.set(a.id, { id: a.id, text: String(a.text), x: a.x, y: a.y, size: a.size ?? 72, font: a.font ?? ty?.font ?? 'Inter', weight: ty?.weight ?? a.weight ?? 800, tracking: a.tracking ?? ty?.tracking ?? 0, align: a.align ?? 'center', start: a.start ?? 0, end: a.end ?? T, grouped: grouped.has(a.id) });
    else if (c.tool === 'tpl_fit_text' && out.has(a.id) && a.maxWidth) { const t = out.get(a.id); try { t.size = Math.max(a.minSize ?? 8, Math.min(t.size, fitSize(t.text, { font: t.font, weight: t.weight, tracking: t.tracking, maxWidth: a.maxWidth, maxSize: t.size }))); } catch { /* unknown font: keep the size */ } }
    else if (c.tool === 'tpl_set' && out.has(a.id)) { const t = out.get(a.id); for (const k of ['x', 'y', 'size', 'text', 'font', 'weight', 'tracking', 'start', 'end']) if (a[k] !== undefined) t[k] = a[k]; }
    else if (c.tool === 'tpl_delete') for (const id of a.ids ?? []) out.delete(id);
    else if (c.tool === 'tpl_keys' && out.has(a.id) && (a.prop === 'x' || a.prop === 'y') && a.keys?.length) out.get(a.id)[a.prop + 'Keys'] = a.keys;
  }
  // a keyed text is checked where it SETTLES: its position at the middle of its time on screen (a masked rise starts
  // hidden below its edge; that start is not where it is read)
  const at = (keys, t) => { const k = [...keys].sort((p, q) => p.t - q.t); if (t <= k[0].t) return k[0].value; for (let i = 1; i < k.length; i++) if (t <= k[i].t) { const f = (t - k[i - 1].t) / Math.max(1e-6, k[i].t - k[i - 1].t); return k[i - 1].value + (k[i].value - k[i - 1].value) * f; } return k[k.length - 1].value; };
  for (const t of out.values()) { const mid = (t.start + Math.min(t.end, T)) / 2; if (t.xKeys) t.x = at(t.xKeys, mid); if (t.yKeys) t.y = at(t.yKeys, mid); }
  return [...out.values()].map((t) => { let box = null; try { box = capBox(t.text, t.x, t.y, { font: t.font, weight: t.weight, size: t.size, tracking: t.tracking, align: t.align }); } catch { /* font not shipped */ } return { ...t, box }; });
}

/** Plan checks on a recipe. platform: a SAFE key. ad: also check hook and call-to-action timing. Returns { problems, notes }. */
export function checkRecipe(recipe, { platform = 'generic', ad = false, minTextFrac = 0.018 } = {}) {
  const { width: W, height: H, duration: T } = recipe.template, calls = recipe.calls, safe = SAFE[platform] ?? SAFE.generic, problems = [], notes = [];
  const zone = { x0: W * safe.left, x1: W * (1 - safe.right), y0: H * safe.top, y1: H * (1 - safe.bottom) };
  const texts = textBoxes(recipe), free = texts.filter((t) => !t.grouped && t.box);
  for (const t of free) {
    const b = t.box, out = [];
    if (b.x0 < zone.x0 - 1) out.push(`${Math.round(zone.x0 - b.x0)}px past the left`); if (b.x1 > zone.x1 + 1) out.push(`${Math.round(b.x1 - zone.x1)}px past the right`);
    if (b.y0 < zone.y0 - 1) out.push(`${Math.round(zone.y0 - b.y0)}px above the top`); if (b.y1 > zone.y1 + 1) out.push(`${Math.round(b.y1 - zone.y1)}px below the bottom`);
    if (out.length) problems.push(`text "${t.id}" ("${t.text.slice(0, 24)}") leaves the ${platform} safe zone: ${out.join(', ')}`);
    if (t.size < Math.min(W, H) * minTextFrac) problems.push(`text "${t.id}" is ${Math.round(t.size)}px — under ${Math.round(Math.min(W, H) * minTextFrac)}px it will not read on a phone`);
  }
  // two texts on screen together must not sit on each other (more than a fifth of the smaller box)
  for (let i = 0; i < free.length; i++) for (let j = i + 1; j < free.length; j++) {
    const p = free[i], q = free[j]; if (Math.min(p.end, q.end) - Math.max(p.start, q.start) < 0.3) continue;
    const o = overlap(p.box, q.box), sm = Math.min(p.box.width * p.box.height, q.box.width * q.box.height);
    if (sm > 0 && o / sm > 0.2) problems.push(`texts "${p.id}" and "${q.id}" overlap (${Math.round((o / sm) * 100)} % of the smaller one)`);
  }
  // no transition style, and no camera move, twice in a row
  const tr = calls.filter((c) => c.tool === 'tpl_transition').sort((p, q) => (p.args.at ?? 0) - (q.args.at ?? 0));
  tr.forEach((c, i) => { if (i && c.args.style === tr[i - 1].args.style) problems.push(`transition "${c.args.style}" twice in a row (${tr[i - 1].args.at}s, ${c.args.at}s)`); });
  const cam = calls.filter((c) => c.tool === 'tpl_cam' && !['float', 'handheld'].includes(c.args.move)).sort((p, q) => (p.args.at ?? 0) - (q.args.at ?? 0));
  let run = 1; cam.forEach((c, i) => { run = i && c.args.move === cam[i - 1].args.move ? run + 1 : 1; if (run === 3) problems.push(`camera move "${c.args.move}" three times in a row (by ${c.args.at}s)`); });
  // sound
  const music = calls.some((c) => c.tool === 'tpl_music'), sfx = calls.filter((c) => c.tool === 'tpl_sfx').length;
  if (!music && !sfx) problems.push('silent: no music and no sound effects');
  else notes.push(`${music ? 'music' : 'no music'}, ${sfx} sound effect(s)`);
  // placeholders
  const slots = calls.filter((c) => c.tool === 'tpl_media_slot' || c.tool === 'tpl_text_media'), empty = slots.filter((c) => !c.args.media);
  if (slots.length) notes.push(`${slots.length - empty.length}/${slots.length} media slots filled`);
  // ad timing: something to read by 1.5 s, a call to action on screen for the last second
  if (ad) {
    const first = Math.min(...free.map((t) => t.start), Infinity);
    if (!(first <= 1.5)) problems.push(`no text before ${Number.isFinite(first) ? first.toFixed(1) : '—'}s: an ad needs its hook in the first 1.5 s`);
    const cta = calls.find((c) => /cta|call.?to.?action|button/i.test(c.args?.id ?? '') && (c.tool === 'tpl_badge' || c.tool === 'tpl_text'));
    if (!cta) problems.push('no call to action (a badge or text named CTA)'); else if ((cta.args.end ?? T) < T - 0.5) problems.push('the call to action leaves before the end');
  }
  notes.push(`${free.length} text(s) checked against the ${platform} safe zone${texts.length - free.length ? `, ${texts.length - free.length} riding a camera / group skipped` : ''}`);
  return { problems, notes };
}

/**
 * Motion per sample from small grey frames (Uint8Array each, same size). Motion is the SHARE of pixels that change
 * by more than `delta` (12: film grain alone stays under it) between consecutive frames — anything that moves, however small, changes the pixels along its
 * edges, while a mean over the whole frame would drown a moving lower third in a still background. A stretch counts
 * as still when under `floor` (a share, 0–1) for `minStill` seconds or more. Returns { motion, still, mean }.
 */
export function motionCheck(frames, times, { floor = 0.0008, minStill = 1.0, delta = 12 } = {}) {
  const motion = [];
  for (let i = 1; i < frames.length; i++) { const a = frames[i - 1], b = frames[i]; let n = 0; for (let k = 0; k < a.length; k++) if (Math.abs(a[k] - b[k]) > delta) n++; motion.push(+(n / a.length).toFixed(4)); }
  const still = []; let s = null;
  for (let i = 0; i < motion.length; i++) {
    if (motion[i] < floor) { if (s === null) s = i; } else if (s !== null) { if (times[i] - times[s] >= minStill) still.push([+times[s].toFixed(2), +times[i].toFixed(2)]); s = null; }
  }
  if (s !== null && times[times.length - 1] - times[s] >= minStill) still.push([+times[s].toFixed(2), +times[times.length - 1].toFixed(2)]);
  return { motion, still, mean: +(motion.reduce((p, q) => p + q, 0) / Math.max(1, motion.length)).toFixed(4) };
}

// ── taste gates (the motion-design skills in .claude/skills lean on these) ─────────────────────────────────────────
// Numbers from the research report "Motion design taste as skills" (template-pack/reports). They are TASTE: notes the
// director must answer, not faults that stop a render — tpl_check lists them apart, and `strict` turns them into problems.

/** Display faces every stock template uses: they read as a default, not a choice. */
export const DISPLAY_BLOCKLIST = ['Montserrat', 'Poppins', 'Open Sans', 'Lato', 'Roboto', 'Arial', 'Helvetica', 'Impact', 'Comic Sans MS', 'Bebas Neue'];
/** Effects that date a frame to the 2000s (bevels, chrome, lens flares, heavy drop shadows, rainbow glows). */
export const EFFECT_BLOCKLIST = ['drop-shadow', 'bevel', 'bevel-alpha', 'emboss', 'lens-flare', 'chrome', 'outer-glow', 'radial-shadow', 'cc-light-rays', 'rainbow'];
const ENTRANCES = ['rise_in', 'settle_in', 'fade_in', 'slide_in', 'pop_in', 'zoom_in', 'grow_x', 'grow_y', 'letters_in', 'typewriter'];
const EXITS = ['fade_out', 'slide_out', 'pop_out', 'shrink_x', 'shrink_y'];
const DATED_PRESETS = ['pop_in', 'pop_out', 'bounce', 'wiggle_rotate', 'spin', 'pulse', 'shake'];
const TRANSFORM = ['x', 'y', 'scale', 'scaleX', 'scaleY', 'rotation'];
const familyOfStyle = (s) => Object.keys(FAMILIES).find((f) => FAMILIES[f].includes(s)) ?? s;
/** Reading time a line needs on screen, seconds: the longest of 0.83 s, 15 characters a second and 0.5 s + 0.3 s a word. */
export const readTime = (text) => { const s = String(text).trim(), w = s.split(/\s+/).filter(Boolean).length; return Math.max(0.83, s.length / 15, 0.5 + 0.3 * w); };
const budget = (perThirty, T) => Math.max(1, Math.round((perThirty * T) / 30));

/**
 * Taste checks on a recipe. Returns { taste: [notes], stats }. fps: the template's frame rate (frames for stagger and whips).
 * ad: a promo (no braams). beats: the music's beat times on the template clock, to check cuts land on them.
 */
export function checkTaste(recipe, { fps = recipe.template.fps ?? 30, ad = false, beats = null, cuts = [] } = {}) {
  const { width: W, height: H, duration: T } = recipe.template, calls = recipe.calls, taste = [], frame = 1 / fps;
  const by = (tool) => calls.filter((c) => c.tool === tool);
  // ART DIRECTION — type: two families at most, three weights at most, no default display faces
  const texts = textBoxes(recipe), display = texts.filter((t) => t.size >= Math.min(W, H) * 0.06);
  const fams = [...new Set(texts.map((t) => t.font))], weights = [...new Set(texts.map((t) => t.weight))];
  if (fams.length > 2) taste.push(`type: ${fams.length} families (${fams.join(', ')}) — two at most: one display face, one text face`);
  if (weights.length > 3) taste.push(`type: ${weights.length} weights (${weights.sort().join(', ')}) — three at most`);
  for (const f of [...new Set(display.map((t) => t.font))].filter((f) => DISPLAY_BLOCKLIST.includes(f))) taste.push(`type: "${f}" as a display face reads as a stock default — pick a face with character (style "modern" faces)`);
  // the hero should be at least 2.5× the smallest text on screen with it (scale contrast)
  if (display.length && texts.length > 1) { const big = Math.max(...texts.map((t) => t.size)), small = Math.min(...texts.map((t) => t.size)); if (big / small < 2.5) taste.push(`type: biggest ${Math.round(big)}px vs smallest ${Math.round(small)}px — under 2.5× scale contrast the hierarchy is flat`); }
  // effects that date the frame
  for (const c of by('tpl_effect')) if (EFFECT_BLOCKLIST.includes(c.args.type)) taste.push(`effect "${c.args.type}" on "${c.args.id}" dates the frame — use light, grade, blur or depth instead`);
  // TIMING — presets, durations, stagger, linear moves, holds
  const anim = by('tpl_animate'), dated = anim.filter((c) => DATED_PRESETS.includes(c.args.preset));
  if (dated.length) taste.push(`motion: ${dated.length} dated preset(s) (${[...new Set(dated.map((c) => c.args.preset))].join(', ')}) — use rise_in / settle_in with curve expo`);
  const ins = anim.filter((c) => ENTRANCES.includes(c.args.preset) && !['letters_in', 'typewriter'].includes(c.args.preset));
  for (const c of ins) { const d = c.args.duration ?? 0.5; if (d < (c.args.preset === 'fade_in' ? 0.15 : 0.25) || d > 1.0) taste.push(`motion: "${c.args.id}" enters in ${d}s — entrances take 0.25–0.6 s (a hero up to 1.0 s)`); }
  // presets ease out by default (rise_in / settle_in always on expo): only an entrance keyed linear or ease-in is wrong
  const easeless = ins.filter((c) => c.args.curve !== 'expo' && !['rise_in', 'settle_in'].includes(c.args.preset) && ['linear', 'easeIn'].includes(c.args.easing));
  if (easeless.length) taste.push(`motion: ${easeless.length} entrance(s) without an ease-out (${easeless.slice(0, 4).map((c) => c.args.id).join(', ')}) — entrances decelerate: curve "expo"`);
  for (const c of anim.filter((x) => EXITS.includes(x.args.preset))) {
    const e = ins.find((x) => x.args.id === c.args.id); if (e && (c.args.duration ?? 0.5) > (e.args.duration ?? 0.5) * 1.05) taste.push(`motion: "${c.args.id}" leaves slower (${c.args.duration ?? 0.5}s) than it came in (${e.args.duration ?? 0.5}s) — exits take about 0.7× the entrance`);
  }
  // stagger: entrances a hair apart (under 2 frames) read as a mistake; a cascade past 0.8 s drags
  const starts = [...new Set(ins.map((c) => +(+c.args.at).toFixed(3)))].sort((p, q) => p - q);
  for (let i = 1; i < starts.length; i++) { const g = starts[i] - starts[i - 1]; if (g > 1e-3 && g < 2 * frame - 1e-6) { taste.push(`motion: entrances ${Math.round(g / frame * 10) / 10} frame(s) apart at ${starts[i - 1]}s — stagger by 2 frames or more, or start them together`); break; } }
  // keyframed moves: a linear move on a transform over a short span looks mechanical
  let linear = 0, durs = [];
  for (const c of by('tpl_keys')) { const k = [...(c.args.keys ?? [])].sort((p, q) => p.t - q.t);
    for (let i = 1; i < k.length; i++) { const d = k[i].t - k[i - 1].t; if (k[i].value === k[i - 1].value) continue; durs.push(+d.toFixed(2));
      if (TRANSFORM.includes(c.args.prop) && d < 1.5 && k[i - 1].easing === 'linear') linear++; } } // tpl_keys eases in-out by default: only an explicit linear counts
  for (const c of anim) durs.push(+(c.args.duration ?? 0.5).toFixed(2));
  if (linear) taste.push(`motion: ${linear} short transform move(s) keyed linear — give each an ease (expoOut in, expoIn out, expoInOut across)`);
  if (durs.length >= 6) { const n = new Map(); for (const d of durs) n.set(d, (n.get(d) ?? 0) + 1); const [d, c] = [...n].sort((p, q) => q[1] - p[1])[0]; if (c / durs.length > 0.6) taste.push(`motion: ${Math.round(c / durs.length * 100)} % of moves last ${d}s — vary the durations (one tempo everywhere reads as a template)`); }
  // holds: every line on screen long enough to read
  for (const t of texts) { const on = Math.min(t.end, T) - t.start, need = readTime(t.text); if (on < need - 0.05 && t.text.trim().length > 2) taste.push(`hold: "${t.id}" is on ${on.toFixed(2)}s, its ${t.text.trim().split(/\s+/).length} word(s) need ${need.toFixed(2)}s`); }
  // camera: pushes stay under 15 %
  for (const c of by('tpl_ken_burns')) { const f = c.args.from ?? 1, to = c.args.to ?? 1.15; if (Math.abs(to / f - 1) > 0.15 + 1e-6) taste.push(`camera: Ken Burns on "${c.args.id}" moves ${Math.round(Math.abs(to / f - 1) * 100)} % — a push stays under 15 %`); }
  // TRANSITIONS — budget, signature, whip length
  const tr = by('tpl_transition').sort((p, q) => (p.args.at ?? 0) - (q.args.at ?? 0)), trMax = Math.max(2, budget(4, T));
  if (tr.length > trMax) taste.push(`transitions: ${tr.length} designed transitions in ${T}s — about ${budget(2, T)}–${trMax} (2–4 per 30 s); hard cuts carry the rest`);
  const fam = [...new Set(tr.map((c) => familyOfStyle(c.args.style)))];
  if (fam.length > 3) taste.push(`transitions: ${fam.length} transition families (${fam.join(', ')}) — keep a signature of one or two families`);
  // a seamless whip spans both sides of its cut: 8–12 frames each side
  for (const c of tr.filter((x) => /^whip_/.test(x.args.style))) { const f = Math.round(((c.args.duration ?? 0.8) * fps) / 2); if (f < 7 || f > 13) taste.push(`transitions: whip at ${c.args.at}s runs ${f} frames each side of the cut — 8–12`); }
  // cuts on the beat (±1 frame): transition peaks plus any cut times given
  const cutTimes = [...tr.map((c) => (c.args.at ?? 0) + (c.args.duration ?? 0.8) / 2), ...cuts].sort((p, q) => p - q);
  let onBeat = null;
  if (beats?.length && cutTimes.length) {
    const miss = cutTimes.filter((t) => Math.min(...beats.map((b) => Math.abs(b - t))) > frame * 1.5);
    onBeat = cutTimes.length - miss.length;
    if (miss.length) taste.push(`edit: ${miss.length}/${cutTimes.length} cut(s) off the beat (${miss.slice(0, 5).map((t) => t.toFixed(2) + 's').join(', ')}) — land each within a frame of a beat`);
  }
  // SOUND — count, spacing, repeats, braams
  const sfx = by('tpl_sfx').map((c) => ({ at: c.args.at ?? 0, id: c.args.sound ?? c.args.media ?? '?' })).sort((p, q) => p.at - q.at);
  // one HIT: sounds stacked on one moment (within 0.15 s), or a run of one UI sound (a counter's ticks, under 0.4 s apart) — a texture
  // a LEAD-IN (whoosh, whip, riser, swell…) into a hit is one gesture with it: it counts at the hit it leads into
  const LEAD = /whoosh|whip|swipe|riser|swell|sweep|reverse|zoom-move|power-up/i, RISER = { 'sfx-riser-short': 0.8, 'sfx-riser': 1.6, 'sfx-riser-long': 3.2 };
  const lands = sfx.filter((s, i) => !(LEAD.test(s.id) && sfx.slice(i + 1).some((n) => !LEAD.test(n.id) && n.at > s.at && n.at - s.at <= (RISER[s.id] ?? 0.7) + 0.1)));
  const hits = []; for (const s of lands) { const h = hits[hits.length - 1]; if (h && (s.at - h.at < 0.15 || (h.ids.at(-1) === s.id && s.at - h.last < 0.4))) { h.ids.push(s.id); h.last = s.at; } else hits.push({ at: s.at, last: s.at, ids: [s.id] }); }
  const sfxMax = Math.max(3, budget(8, T)); // a sting under 10 s still gets its whoosh, hit and tail
  if (hits.length > sfxMax) taste.push(`sound: ${hits.length} sound hits in ${T}s — about ${budget(5, T)}–${sfxMax} (5–8 per 30 s); let the music carry the rest`);
  const close = hits.filter((h, i) => i && h.at - hits[i - 1].last < 1.0);
  if (close.length) taste.push(`sound: ${close.length} hit(s) under 1 s after the one before (${close.slice(0, 4).map((h) => h.at + 's').join(', ')}) — space hits 2–4 s apart`);
  for (let i = 1; i < sfx.length; i++) if (sfx[i].id === sfx[i - 1].id && sfx[i].at - sfx[i - 1].at >= 0.4) { taste.push(`sound: "${sfx[i].id}" twice in a row (${sfx[i - 1].at}s, ${sfx[i].at}s) — vary the file`); break; }
  if (ad && sfx.some((s) => /braam/.test(s.id))) taste.push('sound: a braam in a promo — it reads as a film trailer; use an impact');
  const music = by('tpl_music');
  if (music.length && tr.length && !music.some((m) => m.args.duck?.length)) taste.push('sound: the music is not ducked under the big hits (tpl_music duck, 6–10 dB)');
  for (const m of music) if (m.args.duck?.length && m.args.duckDb !== undefined && (m.args.duckDb > -4 || m.args.duckDb < -12)) taste.push(`sound: duck of ${m.args.duckDb} dB — 6–10 dB under a hit`);
  return { taste, stats: { transitions: tr.length, families: fam, sfxHits: hits.length, cuts: cutTimes.length, onBeat, fonts: fams, weights: weights.length } };
}

/**
 * A template's style fingerprint on five axes: display face, palette (accent + ground), curve family, transition
 * signature, layout (where the hero text sits). Two templates in one pack must differ on 3 of the 5 (sameY).
 */
export function styleFingerprint(recipe) {
  const calls = recipe.calls, { width: W, height: H } = recipe.template, texts = textBoxes(recipe);
  const hero = [...texts].sort((p, q) => q.size - p.size)[0];
  const pal = calls.find((c) => c.tool === 'tpl_palette')?.args ?? {}, ground = calls.find((c) => c.tool === 'tpl_background')?.args?.colors?.[0];
  const inks = new Map(); for (const c of calls) { const v = c.args?.color ?? c.args?.fill; if (typeof v === 'string' && v.startsWith('#')) inks.set(v.toUpperCase(), (inks.get(v.toUpperCase()) ?? 0) + 1); }
  const accent = pal.primary ?? [...inks].sort((p, q) => q[1] - p[1]).map(([k]) => k).find((k) => { const v = k.length === 4 ? [1, 2, 3].map((i) => parseInt(k[i] + k[i], 16)) : [1, 3, 5].map((i) => parseInt(k.slice(i, i + 2), 16)); return Math.max(...v) - Math.min(...v) > 40; }); // the accent: the most used colour that is not a neutral
  const curves = calls.flatMap((c) => c.tool === 'tpl_keys' ? (c.args.keys ?? []).map((k) => k.easing ?? 'easeInOut') : c.tool === 'tpl_animate' ? [c.args.curve ?? c.args.easing ?? 'easeOut'] : []).filter((e) => e !== 'hold');
  const curve = curves.length ? [...curves.reduce((m, e) => m.set(e.replace(/In|Out|InOut/g, ''), (m.get(e.replace(/In|Out|InOut/g, '')) ?? 0) + 1), new Map())].sort((p, q) => q[1] - p[1])[0][0] : 'none';
  const tr = calls.filter((c) => c.tool === 'tpl_transition').map((c) => familyOfStyle(c.args.style));
  const trSig = tr.length ? [...new Set(tr)].sort().slice(0, 2).join('+') : 'cut';
  const cell = (v, n) => (v < n / 3 ? 0 : v < (2 * n) / 3 ? 1 : 2);
  const layout = hero ? `${['left', 'centre', 'right'][cell(hero.x, W)]}-${['top', 'middle', 'bottom'][cell(hero.y, H)]}${hero.size > Math.min(W, H) * 0.15 ? '-big' : ''}` : 'none';
  // the face: the template's display face (tpl_type_style) when it has one — its headline may be drawn by tpl_title /
  // tpl_text_media, which the text boxes do not see — else the biggest text's
  const display = calls.find((c) => c.tool === 'tpl_type_style')?.args?.display?.font;
  return { type: display ?? hero?.font ?? 'none', palette: `${(accent ?? '').toUpperCase()}/${(ground ?? pal.dark ?? pal.light ?? '').toUpperCase()}`, curve, transitions: trSig, layout };
}

/** Pairs of templates in a pack that are "same-y": fewer than `minDiff` (3) of the five fingerprint axes differ. */
export function sameY(prints, { minDiff = 3 } = {}) {
  const names = Object.keys(prints), out = [];
  for (let i = 0; i < names.length; i++) for (let j = i + 1; j < names.length; j++) {
    // an axis a template does not show (no text, no transition…) is unknown: it never counts as a match, and a template
    // with fewer than 3 known axes is not compared at all (a test comp, a bare clip)
    const p = prints[names[i]], q = prints[names[j]], known = (v) => v && !['none', '/', 'cut'].includes(v);
    if ([p, q].some((x) => Object.values(x).filter(known).length < 3)) continue;
    const same = Object.keys(p).filter((k) => known(p[k]) && p[k] === q[k]);
    if (5 - same.length < minDiff) out.push({ a: names[i], b: names[j], same });
  }
  return out;
}

/**
 * The mix from an energy curve (dB per window, Premation's analyse_audio). The mean of the windows with sound is an
 * RMS proxy for integrated loudness (no K-weighting or gating: read it as ±2 dB of LUFS). Returns { problems, notes, level }.
 */
export function mixReport(energy, win = 0.5, { target = -14, silence = -50 } = {}) {
  const problems = [], notes = [], live = energy.filter((e) => e > silence), T = energy.length * win;
  if (!live.length) return { problems: ['no sound at all'], notes, level: null };
  const pow = live.reduce((p, e) => p + 10 ** (e / 10), 0) / live.length, level = +(10 * Math.log10(pow)).toFixed(1);
  const sorted = [...live].sort((p, q) => p - q), bed = sorted[Math.floor(sorted.length * 0.5)], peak = sorted[sorted.length - 1];
  notes.push(`level ${level} dB (RMS ≈ LUFS), bed ${bed.toFixed(1)} dB, loudest window ${peak.toFixed(1)} dB at ${(energy.indexOf(peak) * win).toFixed(1)}s`);
  if (level > target + 2) problems.push(`the mix is ${(level - target).toFixed(1)} dB over the ${target} dB target: platforms will turn it down and the hits lose their punch`);
  if (level < target - 4) problems.push(`the mix is ${(target - level).toFixed(1)} dB under the ${target} dB target: platforms do not turn quiet mixes up`);
  if (peak - bed > 14) problems.push(`the loudest moment is ${(peak - bed).toFixed(1)} dB over the bed — accents sit 6–12 dB over it`);
  else if (peak - bed < 3) notes.push('no accent rises over the bed (flat mix)');
  // silence: a hole of a second or more mid-piece, and the tail
  let run = 0; for (let i = 0; i < energy.length; i++) { if (energy[i] <= silence) run++; else { if (run * win >= 1 && i - run > 0) problems.push(`silent from ${((i - run) * win).toFixed(1)}s to ${(i * win).toFixed(1)}s`); run = 0; } }
  if (run * win >= 1) notes.push(`silent for the last ${(run * win).toFixed(1)}s`);
  notes.push(`${T.toFixed(1)}s analysed`);
  return { problems, notes, level };
}
