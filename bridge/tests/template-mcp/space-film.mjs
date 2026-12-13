// "BEYOND" — a 36 s space film: eight scenes, each with several assets at once (footage + cut-out photos + type + HUD),
// joined by eight different transitions, cut to the music's phrases with its drop on the climax.
// Revised through the taste skills (.claude/skills): ten sound hits instead of 21, no braam, pushes under 15 %,
// every hold long enough to read, the music ducked 6 dB under the hits.
// node bridge/tests/template-mcp/space-film.mjs <out.json>
import fs from 'node:fs';
import { measure, yForCapCentre } from '../../template-mcp/fonts.mjs';

const out = process.argv[2];
const W = 1920, H = 1080, T = 36, SP = 'E:\\AI\\template-pack\\tests\\space\\';
const MUSIC_IN = 112.171, DROP = 25.33;          // "Vastness": phrases at 9.09 / 18.18 / 24.23 / 33.3 s of the film, the drop at 25.3 s
const P = [0, 2.27, 6.82, 9.09, 13.64, 18.18, 24.23, 29.5, T]; // scene starts (on bars / phrases)
const INK = '#06070A', PAPER = '#EEF1F6', ACC = '#FF6A2B', MUTE = '#8A93A3';
const DISPLAY = 'Space Grotesk', MONO = 'JetBrains Mono', X0 = 140;
const calls = [], add = (tool, args) => calls.push({ tool, args });
const K = (id, prop, keys) => add('tpl_keys', { id, prop, keys });
const r3 = (x) => +(+x).toFixed(3);
const sfx = (sound, at, level = -12) => add('tpl_sfx', { sound, at: r3(Math.max(0, at)), level });
const fx = (file, at, level = -12) => add('tpl_sfx', { media: file, at: r3(Math.max(0, at)), level });

add('tpl_open_pack', { name: 'Space' });
add('tpl_delete_template', { name: 'Beyond', missingOk: true });
add('tpl_new', { name: 'Beyond', width: W, height: H, duration: T, fps: 30, background: INK });
add('tpl_background', { id: 'Ground', colors: [INK] });

// ── helpers ──────────────────────────────────────────────────────────────────────────────────────────────────────
const footage = (id, clip, inPt, t0, t1, { from = 1.02, to = 1.12, panX = 0, opacity } = {}) => {
  add('tpl_media_slot', { id, x: W / 2, y: H / 2, width: W, height: H, fit: 'cover', media: clip, in: inPt, start: r3(t0), end: r3(t1) });
  add('tpl_ken_burns', { id, from, to, panX, at: r3(t0), duration: r3(t1 - t0) });
  if (opacity !== undefined) add('tpl_set', { id, opacity });
};
const line = (id, text, x, yb, size, color, tIn, tOut, { align = 'left', weight = 700 } = {}) => {
  const tracking = -Math.round(size * 0.02), m = measure(text, { font: DISPLAY, weight, size, tracking, align }), cap = m.capHeight;
  const x0 = align === 'left' ? x : x - m.width / 2;
  add('tpl_text', { id, text, x, y: yb + cap * 1.25, size, font: DISPLAY, weight, color, tracking, align, start: r3(tIn), end: r3(tOut + 0.5) });
  add('tpl_clip', { id, x: x0 + m.width / 2, y: yb - cap / 2 + size * 0.06, width: m.width + size * 0.3, height: cap + size * 0.36, start: r3(tIn), end: r3(tOut + 0.5) });
  // the rise settles in 0.7 s, or sooner when the line leaves early (its hold key never passes its exit key)
  K(id, 'y', [{ t: r3(tIn), value: yb + cap * 1.25, easing: 'expoOut' }, { t: r3(Math.min(tIn + 0.7, tOut - 0.05)), value: yb, easing: 'linear' }, { t: r3(tOut), value: yb, easing: 'expoIn' }, { t: r3(tOut + 0.45), value: yb - cap * 1.3 }]);
};
const label = (id, text, x, y, t0, t1, { align = 'left', color = MUTE } = {}) => {
  add('tpl_text', { id, text, x, y, size: 24, font: MONO, weight: 500, color, tracking: 3, align, start: r3(t0), end: r3(t1) });
  add('tpl_text_fx', { id, effect: 'scramble', at: r3(t0), duration: 0.5 });
};
// a cut-out from a NASA photo (the layer reader's parts), its parts grouped, sized by its own box and centred on (cx, cy)
const cutout = (id, photo, parts, box, pic, cx, cy, h, t0, t1) => {
  const s = h / box.h, names = Object.fromEntries(parts.map((p, i) => [p, `${id} ${i + 1}`]));
  add('tpl_import_layers', { file: SP + photo, only: parts, rename: names, width: r3(pic.w * s), x: r3(cx - (box.x + box.w / 2 - pic.w / 2) * s), y: r3(cy - (box.y + box.h / 2 - pic.h / 2) * s), start: r3(t0), end: r3(t1) });
  add('tpl_group', { id, children: Object.values(names), x: cx, y: cy });
  return id;
};
// thin HUD corner brackets around the frame, drawn on
const hud = (id, t0, t1) => {
  const m = 64, L = 48, d = `M${m} ${m + L} V${m} H${m + L} M${W - m - L} ${m} H${W - m} V${m + L} M${W - m} ${H - m - L} V${H - m} H${W - m - L} M${m + L} ${H - m} H${m} V${H - m - L}`;
  add('tpl_path', { id, paths: [{ d, fill: 'none', stroke: PAPER, strokeWidth: 2, cap: 'square', opacity: 0.7 }], box: [0, 0, W, H], x: 0, y: 0, scale: 1, start: r3(t0), end: r3(t1) });
  add('tpl_animate', { id, preset: 'settle_in', from: 1.04, curve: 'expo', at: r3(t0), duration: 0.6 });
};

// ── 1 · countdown (0 → 2.27): stars, a counter from 10, a low hum ─────────────────────────────────────────────────────
footage('Stars', 'sp-stars.mp4', 2, P[0], P[1] + 0.3, { from: 1.18, to: 1.06 });
add('tpl_counter', { id: 'Count', from: 10, to: 0, x: W / 2, y: yForCapCentre(540, { font: MONO, weight: 500, size: 150 }), at: 0.1, duration: 2.05, ease: 'linear', size: 150, font: MONO, weight: 500, color: PAPER, commas: false, start: 0, end: P[1] });
label('Count label', 'T-MINUS', W / 2, 400, 0.15, P[1], { align: 'center', color: ACC });
fx('fx-hum.mp3', 0, -14);
for (let i = 0; i < 6; i++) sfx('sfx-tick', 0.1 + i * 0.21, -20); // one texture under the counter, then a second of silence before ignition

// ── 2 · liftoff (2.27 → 6.82): launch footage, HUD frame, altitude counter, two lines of type ─────────────────────────
add('tpl_flash', { id: 'Ignition', at: P[1], duration: 0.3, color: '#FFFFFF', peak: 70 });
sfx('sfx-impact-hard', P[1], -8); sfx('sfx-boom', P[1] + 0.05, -14);
footage('Liftoff', 'sp-liftoff.mp4', 11.5, P[1], P[2] + 0.3, { from: 1.0, to: 1.12 });
add('tpl_cam', { id: 'Rumble', move: 'handheld', at: P[1], duration: r3(P[2] - P[1]), intensity: 0.7 });
hud('Frame', P[1] + 0.2, P[2]);
label('Stage', 'STAGE 01 — LIFTOFF', X0, 140, P[1] + 0.4, P[2]);
add('tpl_counter', { id: 'Altitude', from: 0, to: 48, x: W - X0 - 120, y: 930, at: P[1] + 0.5, duration: 3.6, size: 96, font: DISPLAY, weight: 700, color: PAPER, commas: false, start: P[1] + 0.4, end: P[2] });
label('Altitude label', 'ALTITUDE / KM', W - X0, 990, P[1] + 0.6, P[2], { align: 'right', color: ACC });
// a soft dark scrim under the type: the flame is bright
add('tpl_shape', { id: 'Scrim', shape: 'ellipse', x: 520, y: 920, width: 1500, height: 620, fill: '#000000', opacity: 70, start: r3(P[1] + 0.3), end: r3(P[2]) });
add('tpl_effect', { id: 'Scrim', type: 'gaussian-blur', params: { blurriness: 120 } });
add('tpl_animate', { id: 'Scrim', preset: 'fade_in', at: r3(P[1] + 0.3), duration: 0.5 });
line('Leave 1', 'Leave', X0, 820, 150, PAPER, P[1] + 0.5, P[2] - 0.6);
line('Leave 2', 'the ground.', X0, 960, 150, PAPER, P[1] + 0.75, P[2] - 0.5);

// ── 3 · orbit (6.82 → 9.09): a zoom through the cut; night Earth below, the ISS drifting across in front ──────────────
add('tpl_transition', { id: 'Into orbit', style: 'zoom_in', at: P[2] - 0.35, duration: 0.7 });
fx('fx-zoom-move.mp3', P[2] - 0.4, -10);
footage('Earth night', 'sp-earth-satellite.mp4', 3, P[2], P[3] + 0.9, { from: 1.05, to: 1.12 });
cutout('ISS', 'ph-iss.png', ['Vehicle', 'Near plane'], { x: 143, y: 117, w: 3034, h: 1870 }, { w: 3319, h: 2117 }, W / 2, 470, 560, P[2], P[3] + 0.9);
K('ISS', 'x', [{ t: P[2], value: W / 2 - 240, easing: 'linear' }, { t: P[3] + 0.9, value: W / 2 + 160 }]);
K('ISS', 'rotation', [{ t: P[2], value: -4, easing: 'linear' }, { t: P[3] + 0.9, value: 2 }]);
label('Orbit label', '02 — LOW ORBIT, 408 KM', X0, 1000, P[2] + 0.4, P[3] + 0.6);

// ── 4 · EVA (9.09 → 13.64): revealed through a circle from the station; the Milky Way, Earth in a card, the astronaut ──
footage('Milky way', 'sp-milkyway.mp4', 1, P[3], P[4] + 0.3, { from: 1.1, to: 1.0 });
add('tpl_matte_reveal', { id: 'Milky way', shape: 'circle', x: W / 2 + 60, y: 470, at: P[3], duration: 0.9, start: P[3], end: r3(P[4] + 0.3) });
fx('fx-swell.mp3', P[3] - 0.8, -14);
add('tpl_shape', { id: 'Dim', shape: 'rect', x: W / 2, y: H / 2, width: W, height: H, fill: INK, opacity: 35, start: r3(P[3]), end: r3(P[4] + 0.3) });
add('tpl_pip', { id: 'Earth card', media: 'sp-earth-spin.mp4', in: 2, x: 1330, y: 540, width: 640, height: 640, radius: 36, float: false, enter: 'none', start: r3(P[3] + 0.5), end: r3(P[4] + 0.3) });
add('tpl_animate', { id: 'Earth card rig', preset: 'settle_in', from: 1.1, curve: 'expo', at: r3(P[3] + 0.5), duration: 0.9 });
K('Earth card rig', 'y', [{ t: P[3] + 0.5, value: 560, easing: 'linear' }, { t: P[4] + 0.3, value: 520 }]);
cutout('Astronaut', 'ph-astronaut.png', ['Person'], { x: 930, y: 375, w: 1380, h: 1392 }, { w: 3072, h: 3072 }, 1240, 600, 600, P[3] + 0.9, P[4] + 0.3);
K('Astronaut', 'y', [{ t: P[3] + 0.9, value: 760, easing: 'expoOut' }, { t: P[3] + 2.0, value: 600, easing: 'linear' }, { t: P[4] + 0.3, value: 570 }]);
K('Astronaut', 'rotation', [{ t: P[3] + 0.9, value: -12, easing: 'expoOut' }, { t: P[3] + 2.0, value: -3, easing: 'linear' }, { t: P[4] + 0.3, value: 4 }]);
add('tpl_animate', { id: 'Astronaut', preset: 'fade_in', at: r3(P[3] + 0.9), duration: 0.4 });
line('Never 1', 'We were never', X0, 470, 96, PAPER, P[3] + 1.1, P[4] - 0.55);
line('Never 2', 'meant to stay.', X0, 590, 96, ACC, P[3] + 1.35, P[4] - 0.45);
label('EVA label', '03 — UNTETHERED, 1984', X0, 700, P[3] + 1.8, P[4] - 0.3);

// ── 5 · deep field (13.64 → 18.18): a whip up into a grid of four; the black hole is pulled to the whole frame ────────
add('tpl_transition', { id: 'Whip up', style: 'whip_up', at: P[4] - 0.3, duration: 0.6 });
sfx('sfx-whip', P[4] - 0.14, -9);
add('tpl_collage', { id: 'Field', media: ['sp-nebula.mp4', 'sp-planet-surface.mp4', 'sp-nebula-travel.mp4', 'sp-blackhole.mp4'], ins: [2, 3, 2, 1], columns: 2, x: W / 2, y: H / 2, width: W * 0.86, height: H * 0.78, gap: 16, radius: 18, at: P[4] + 0.05, step: 0.22, promote: { index: 3, at: 16.6, duration: 0.95 }, start: r3(P[4]), end: r3(P[5] + 0.1) });
label('Field label', '04 — DEEP FIELD', X0, 1000, P[4] + 0.8, 16.5);
fx('fx-sweep-cine.mp3', 16.55, -11);

// ── 6 · Saturn (18.18 → 24.23): the black hole behind, Saturn in front, the distance counting ─────────────────────────
footage('Black hole', 'sp-blackhole.mp4', r3(1 + (P[5] - P[4])), P[5], P[6] + 0.4, { from: 1.0, to: 1.1, panX: -60 });
cutout('Saturn', 'ph-saturn.png', ['Ball', 'Dark grey object (centre)', 'Line art and details'], { x: 292, y: 300, w: 3247, h: 1290 }, { w: 3840, h: 1859 }, 640, 760, 330, P[5] + 0.3, P[6] + 0.4);
K('Saturn', 'x', [{ t: P[5] + 0.3, value: 360, easing: 'expoOut' }, { t: P[5] + 1.6, value: 600, easing: 'linear' }, { t: P[6] + 0.4, value: 700 }]);
K('Saturn', 'rotation', [{ t: P[5] + 0.3, value: -10, easing: 'linear' }, { t: P[6] + 0.4, value: -4 }]);
add('tpl_animate', { id: 'Saturn', preset: 'fade_in', at: r3(P[5] + 0.3), duration: 0.5 });
add('tpl_counter', { id: 'Distance', from: 0, to: 1400000000, x: 1400, y: yForCapCentre(250, { font: DISPLAY, weight: 700, size: 84 }), at: P[5] + 0.7, duration: 2.4, size: 84, font: DISPLAY, weight: 700, color: PAPER, start: r3(P[5] + 0.6), end: r3(P[6]) });
label('Distance label', 'KILOMETRES TO SATURN', 1400, 330, P[5] + 1.0, P[6], { align: 'center', color: ACC });
label('Saturn label', '05 — SATURN, CASSINI 2008', X0, 1000, P[5] + 1.3, P[6] - 0.2);
sfx('sfx-whoosh-low', P[5] + 0.2, -13);

// ── 7 · the drop (24.23 → 29.5): a spin into the wormhole; three words, the middle one on the drop ────────────────────
add('tpl_transition', { id: 'Spin in', style: 'spin_cw', at: P[6] - 0.35, duration: 0.7 });
fx('fx-alert-trans.mp3', P[6] - 0.5, -14);
footage('Wormhole', 'sp-wormhole.mp4', 2, P[6], P[7] + 0.3, { from: 1.0, to: 1.15 }); // the drop's punch zoom adds the rest
sfx('sfx-riser-short', DROP - 0.8, -12);
line('Word A', 'Faster.', W / 2, 610, 230, PAPER, P[6] + 0.1, DROP - 0.35, { align: 'center' });
line('Word B', 'Further.', W / 2, 610, 230, ACC, DROP, 27.6, { align: 'center' });
line('Word C', 'Beyond.', W / 2, 610, 230, PAPER, 27.95, P[7] - 0.45, { align: 'center' });
add('tpl_flash', { id: 'Drop flash', at: DROP, duration: 0.25, color: ACC, peak: 45 });
add('tpl_cam', { id: 'Drop punch', move: 'punch_zoom', at: DROP, duration: 1.2, intensity: 0.5 });
sfx('sfx-impact-hard', DROP, -7);

// ── 8 · title (29.5 → 36): an accent block wipes; the title is a window onto the nebula, over the stars ───────────────
add('tpl_shape', { id: 'Block', shape: 'rect', x: -W / 2, y: H / 2, width: W, height: H, fill: ACC, start: r3(P[7] - 0.7), end: r3(P[7] + 0.75) });
K('Block', 'x', [{ t: P[7] - 0.7, value: -W / 2, easing: 'expoInOut' }, { t: P[7], value: W / 2, easing: 'expoInOut' }, { t: P[7] + 0.7, value: W * 1.5 }]);
sfx('sfx-whoosh-low', P[7] - 0.6, -10);
footage('Far stars', 'sp-star-travel.mp4', 3, P[7], T, { from: 1.0, to: 1.08, opacity: 35 });
add('tpl_text_media', { id: 'Title', text: 'BEYOND', size: 400, font: DISPLAY, weight: 700, placeholder: ACC, media: 'sp-nebula-travel.mp4', in: 4, start: r3(P[7]), end: T });
for (const m of ['Title matte 1', 'Title matte 2']) K(m, 'scale', [{ t: P[7], value: 0.92, easing: 'expoOut' }, { t: P[7] + 1.0, value: 1, easing: 'linear' }, { t: T, value: 1.06 }]);
label('Tag', 'A SHORT FILM ABOUT LEAVING — 2026', W / 2, 820, P[7] + 1.2, T, { align: 'center' });
sfx('sfx-impact-soft', P[7], -10); // the wipe lands on the title (a braam is a trailer sound)
add('tpl_shape', { id: 'Out', shape: 'rect', x: W / 2, y: H / 2, width: W, height: H, fill: '#000000', start: T - 0.9, end: T });
add('tpl_animate', { id: 'Out', preset: 'fade_in', at: T - 0.9, duration: 0.9 });

// ── finish ───────────────────────────────────────────────────────────────────────────────────────────────────────────
add('tpl_overlay', { id: 'Grain', kind: 'grain', amount: 5 });
add('tpl_music', { id: 'Music', media: 'music-vastness.mp3', at: 0, in: MUSIC_IN, duration: T, level: -3, fadeIn: 1.2, fadeOut: 2.2, analyse: false, duck: [P[1], P[4], DROP, P[7]], duckDb: -6 });
fs.writeFileSync(out, JSON.stringify(calls, null, 1));
console.log(`${calls.length} steps, ${T}s, scenes at ${P.join(' ')}`);
