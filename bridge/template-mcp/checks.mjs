// Checks every template can pass BEFORE a full render. Two kinds:
// - plan checks, read from the template's recipe (its recorded tpl_* calls) with real font metrics: text inside the
//   platform's safe zone, text not too small, texts not on top of each other, no transition / camera move twice in a
//   row, sound present, empty media slots, ad timing (hook early, a call to action before the end);
// - a motion check on small frames Premation renders (server.mjs feeds them in): no stretch may stand still.
// Pure functions; bridge/tests/template-mcp/checks.test.mjs.
import { capBox, fitSize } from './fonts.mjs';
import { resolveType } from './director.mjs';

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
