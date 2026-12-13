// A modern (2026) brand film from tpl_* calls: type-led, near-black + one acid accent, expo motion, masked reveals,
// card-to-fullscreen and block-wipe transitions, a designed sound layer, all on the music's beat grid.
// node bridge/tests/template-mcp/modern-brand.mjs <out.json>   (then: mcp-call --server templates script <out.json>)
import fs from 'node:fs';
import path from 'node:path';
import { musicPlan } from '../../template-mcp/director.mjs';
import { measure, yForCapCentre } from '../../template-mcp/fonts.mjs';

const out = process.argv[2];
const CACHE = 'E:\\AI\\template-pack\\cache\\music-music-techno-fest.mp3-133.8.json';
const W = 1920, H = 1080, T = 24;
const plan = musicPlan(JSON.parse(fs.readFileSync(CACHE, 'utf8')), T);
const b = (n) => { const g = plan.beats; return +(g[Math.min(g.length - 1, Math.max(0, Math.round(n)))] + (n - Math.round(n)) * plan.beat).toFixed(3); };
const INK = '#0B0B0C', PAPER = '#F2F0EB', ACID = '#D4FF3A', MUTE = '#8A8A85', LINE = '#1E1E21';
const DISPLAY = 'Space Grotesk', MONO = 'JetBrains Mono', X0 = 140;
const calls = [], add = (tool, args) => calls.push({ tool, args });
const K = (id, prop, keys) => add('tpl_keys', { id, prop, keys });
const sfx = (sound, at, level = -12) => add('tpl_sfx', { sound, at: +Math.max(0, at).toFixed(3), level });

add('tpl_open_pack', { name: 'IT Promo' });
add('tpl_delete_template', { name: 'Modern Brand', missingOk: true });
add('tpl_new', { name: 'Modern Brand', width: W, height: H, duration: T, fps: 30, background: INK });
add('tpl_background', { id: 'Ground', colors: [INK, '#121214'], angle: 90 });

// a line of display type that rises into view from behind its own baseline edge, and leaves upward the same way
const line = (id, text, x, yb, size, color, tIn, tOut, { align = 'left', weight = 700, tracking = -Math.round(size * 0.02) } = {}) => {
  const m = measure(text, { font: DISPLAY, weight, size, tracking, align }), cap = m.capHeight;
  const x0 = align === 'left' ? x : x - m.width / 2;
  add('tpl_text', { id, text, x, y: yb + cap * 1.25, size, font: DISPLAY, weight, color, tracking, align, start: tIn, end: tOut + 0.6 });
  add('tpl_clip', { id, x: x0 + m.width / 2, y: yb - cap / 2 + size * 0.06, width: m.width + size * 0.3, height: cap + size * 0.36, start: tIn, end: tOut + 0.6 });
  K(id, 'y', [{ t: tIn, value: yb + cap * 1.25, easing: 'expoOut' }, { t: +(tIn + 0.7).toFixed(3), value: yb, easing: 'linear' }, { t: tOut, value: yb, easing: 'expoIn' }, { t: +(tOut + 0.45).toFixed(3), value: yb - cap * 1.3 }]);
};
const label = (id, text, x, y, t0, t1, align = 'left') => {
  add('tpl_text', { id, text, x, y, size: 26, font: MONO, weight: 500, color: MUTE, tracking: 3, align, start: t0, end: t1 });
  add('tpl_text_fx', { id, effect: 'scramble', at: t0, duration: 0.5 });
};

// ── 1 · open (0 → b4): a hairline draws across, the studio's name types in ───────────────────────────────────────────
for (const [i, x] of [480, 960, 1440].entries()) { add('tpl_shape', { id: `Grid ${i + 1}`, shape: 'rect', x, y: H / 2, width: 1, height: H, fill: LINE, start: 0, end: b(12) }); add('tpl_animate', { id: `Grid ${i + 1}`, preset: 'grow_y', at: 0.1 + i * 0.08, duration: 0.9 }); }
add('tpl_line', { id: 'Hairline', x1: X0, y1: H / 2, x2: W - X0, y2: H / 2, color: ACID, width: 3, drawAt: 0.15, drawDuration: +(b(3) - 0.15).toFixed(3), start: 0, end: b(4) });
label('Studio', 'NORTHWIND / 2026', X0, 150, 0.3, b(12));
label('Index', 'BRAND FILM — 01', W - X0, 150, 0.45, b(12), 'right');
sfx('sfx-shimmer', 0.1, -16); sfx('sfx-data', 0.35, -20);

// ── 2 · the statement (b4 → b12): three words rise on three beats, the last in the accent; they leave together ───────
line('Word 1', 'Design', X0, 380, 240, PAPER, b(4), b(11));
line('Word 2', 'that', X0, 640, 240, PAPER, b(5), b(11) + 0.05);
line('Word 3', 'moves.', X0, 900, 240, ACID, b(6), b(11) + 0.1);
add('tpl_shape', { id: 'Dot', shape: 'ellipse', x: W - X0 - 30, y: 900 - 40, width: 26, height: 26, fill: ACID, start: b(6.5), end: b(11.6) });
add('tpl_animate', { id: 'Dot', preset: 'fade_in', at: b(6.5), duration: 0.2 });
label('Caption', '01 — STUDIO FOR MOTION SYSTEMS', X0, 1010, b(7), b(11.5));
// the camera never rests: a slow push through the statement, another under the mark
add('tpl_cam', { id: 'Push 1', move: 'push_in', at: b(4), duration: +(b(11) - b(4)).toFixed(3), intensity: 0.45 });
sfx('sfx-whip', b(4) - 0.06, -10); sfx('sfx-swipe', b(5) - 0.06, -11); sfx('sfx-impact-soft', b(6), -8); sfx('sfx-bleep', b(6.5), -18); sfx('sfx-whoosh-air', b(11) - 0.1, -12);

// ── 3 · the card (b12 → b19): footage in a small rounded card that opens to the whole frame ──────────────────────────
const cw = 560, ch = 315;
add('tpl_pip', { id: 'Card', media: 'it-datacenter.mp4', in: 2, x: W / 2, y: H / 2, width: cw, height: ch, radius: 22, float: false, enter: 'none', start: b(12), end: b(19.4) });
K('Card rig', 'scale', [{ t: b(12), value: 0.82, easing: 'expoOut' }, { t: b(12) + 0.6, value: 1, easing: 'linear' }, { t: b(14), value: 1.04, easing: 'expoInOut' }, { t: b(15.2), value: +((W / cw) * 1.03).toFixed(3), easing: 'linear' }, { t: b(19.4), value: +((W / cw) * 1.1).toFixed(3) }]);
add('tpl_animate', { id: 'Card rig', preset: 'fade_in', at: b(12), duration: 0.35 });
label('Card label', '02 — INFRASTRUCTURE', X0, 1010, b(15.6), b(19));
sfx('sfx-pop', b(12), -18); sfx('sfx-riser-short', b(14) - 0.75, -15); sfx('sfx-whoosh-up', b(14.2), -10);

// ── 4 · the columns (b19 → b25): a whip, then three columns of footage rising at their own pace ────────────────────
add('tpl_transition', { id: 'Whip', style: 'whip_left', at: b(19) - 0.3, duration: 0.6 });
sfx('sfx-whip', b(19) - 0.14, -9);
const colW = Math.round((W - 2 * 10) / 3);
[['it-circuit.mp4', 'COMPUTE'], ['it-code.mp4', 'SOFTWARE'], ['it-worldmap.mp4', 'NETWORK']].forEach(([clip, name], i) => {
  const id = `Column ${i + 1}`, x = colW / 2 + i * (colW + 10), t0 = b(19) + i * 0.08;
  add('tpl_media_slot', { id, x, y: H / 2, width: colW, height: H, fit: 'cover', media: clip, in: 1.5 + i, start: b(19), end: b(25.3) });
  K(id, 'y', [{ t: t0, value: H / 2 + H, easing: 'expoOut' }, { t: t0 + 0.75, value: H / 2 + 40 * (i - 1), easing: 'linear' }, { t: b(25.3), value: H / 2 - 40 * (i - 1) }]);
  add('tpl_text', { id: `${id} label`, text: `0${i + 3} — ${name}`, x: Math.max(x - colW / 2 + 40, W * 0.05 + 6), y: 1010, size: 26, font: MONO, weight: 500, color: PAPER, tracking: 3, align: 'left', start: t0 + 0.5, end: b(25.2) });
  add('tpl_animate', { id: `${id} label`, preset: 'fade_in', at: t0 + 0.5, duration: 0.3 });
  sfx('sfx-shutter', t0 + 0.05, -16 - i);
});

// ── 5 · the number (b25 → b28): an accent block wipes the frame; behind it, one big figure counts up ─────────────────
add('tpl_shape', { id: 'Block', shape: 'rect', x: -W / 2, y: H / 2, width: W, height: H, fill: ACID, start: b(24.2), end: b(25.8) });
K('Block', 'x', [{ t: b(24.3), value: -W / 2, easing: 'expoInOut' }, { t: b(25), value: W / 2, easing: 'expoInOut' }, { t: b(25.7), value: W * 1.5 }]);
add('tpl_shape', { id: 'Number ground', shape: 'rect', x: W / 2, y: H / 2, width: W, height: H, fill: INK, start: b(25), end: b(28.2) });
add('tpl_counter', { id: 'Figure', from: 0, to: 2400000, x: W / 2, y: yForCapCentre(500, { font: DISPLAY, weight: 700, size: 230 }), at: b(25.2), duration: 1.6, size: 230, font: DISPLAY, weight: 700, color: PAPER, start: b(25), end: b(28.2) });
add('tpl_text', { id: 'Figure label', text: 'REQUESTS A SECOND, WORLDWIDE', x: W / 2, y: 700, size: 28, font: MONO, weight: 500, color: ACID, tracking: 4, start: b(25.6), end: b(28.2) });
add('tpl_text_fx', { id: 'Figure label', effect: 'scramble', at: b(25.6), duration: 0.6 });
sfx('sfx-whoosh-low', b(24.4), -10); sfx('sfx-data', b(25.3), -14); sfx('sfx-impact-hard', b(26.9), -12);

// ── 6 · the mark (b28 → end): the wordmark rises, a dot lands, the line under it types ───────────────────────────────
line('Mark', 'northwind', W / 2, 590, 210, PAPER, b(28), T + 1, { align: 'center', tracking: -6 });
const mw = measure('northwind', { font: DISPLAY, weight: 700, size: 210, tracking: -6 }).width;
add('tpl_shape', { id: 'Mark dot', shape: 'ellipse', x: W / 2 + mw / 2 + 30, y: 590 - 14, width: 28, height: 28, fill: ACID, start: b(29), end: T });
add('tpl_animate', { id: 'Mark dot', preset: 'zoom_in', at: b(29), duration: 0.35, from: 0 });
label('Tagline', 'INFRASTRUCTURE THAT MOVES', W / 2, 700, b(29.5), T, 'center');
add('tpl_cam', { id: 'Push 2', move: 'push_in', at: b(28), duration: +(T - b(28)).toFixed(3), intensity: 0.4 });
sfx('sfx-braam', b(28) - 0.05, -9); sfx('sfx-bleep-ok', b(29), -16);
add('tpl_shape', { id: 'Out', shape: 'rect', x: W / 2, y: H / 2, width: W, height: H, fill: '#000000', start: T - 0.7, end: T });
add('tpl_animate', { id: 'Out', preset: 'fade_in', at: T - 0.7, duration: 0.7 });

// ── finish ───────────────────────────────────────────────────────────────────────────────────────────────────────────
add('tpl_overlay', { id: 'Grain', kind: 'grain', amount: 6 });
add('tpl_music', { id: 'Music', media: 'music-techno-fest.mp3', at: 0, in: plan.musicIn, duration: T, level: -4, fadeIn: 0.2, fadeOut: 1.4, analyse: false, duck: [b(4), b(6), b(14.2), b(19), b(25), b(28)], duckDb: -4 });
fs.writeFileSync(out, JSON.stringify(calls, null, 1));
console.log(`${calls.length} steps; beat ${plan.beat.toFixed(3)}s; music in ${plan.musicIn}s; scenes at`, [4, 12, 19, 25, 28].map(b).join(' '));
