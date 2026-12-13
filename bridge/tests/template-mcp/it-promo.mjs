// Generates the 30 s IT promo as one tpl_* script, every scene and cut snapped to the music's beat grid
// (from Premation's analyse_audio via tpl_music). Usage: node it-promo.mjs <beats.json> <out.json>
import fs from 'node:fs';

const [, , beatsFile, outFile] = process.argv;
const M = JSON.parse(fs.readFileSync(beatsFile, 'utf8')); // { music, inSec, beats: [template seconds] }
const W = 1920, H = 1080, T = 30, DIR = 'E:\\AI\\template-pack\\tests\\it\\';
const BG = '#05070D', CY = '#22E1FF', VI = '#7C5CFF', WH = '#EAF2FF', MUTED = '#9FB3D1';
const beats = M.beats.filter((t) => t >= 0 && t <= T);
const beat = beats.length > 2 ? (beats[beats.length - 1] - beats[0]) / (beats.length - 1) : 0.5;
const snap = (t) => (beats.length ? beats.reduce((p, q) => (Math.abs(q - t) < Math.abs(p - t) ? q : p)) : t);
const r3 = (x) => +x.toFixed(3);
const calls = [], add = (tool, args) => calls.push({ tool, args });
const sfx = (name, at, level = -6) => add('tpl_sfx', { media: `fx-${name}.mp3`, at: r3(Math.max(0, at)), level });
const clip = (name) => `it-${name}.mp4`;

// scene boundaries (seconds), each on a beat
const s1 = snap(2), s2 = snap(4), s3 = snap(10), s4 = snap(16), s5 = snap(20), s6 = snap(23), s7 = snap(26);

add('tpl_open_pack', { name: 'IT Promo' });
add('tpl_delete_template', { name: 'IT Promo', missingOk: true });
add('tpl_new', { name: 'IT Promo', width: W, height: H, duration: T, fps: 60, background: BG });
add('tpl_background', { id: 'BG', colors: ['#0B1426', '#03050A'], kind: 'radial', centerX: 50, centerY: 50, radius: 90 });
add('tpl_music', { id: 'Music', media: M.music, at: 0, in: M.inSec, duration: T, level: -2, fadeIn: 0.2, fadeOut: 1.6 });

// ── 1 BOOT: a terminal command types itself out, the cursor blinks, the machine powers up ──────────────
const cmd = '> deploy --everywhere', cx0 = W / 2 - cmd.length * 84 * 0.3, cy0 = 570;
add('tpl_text', { id: 'Prompt', text: cmd, x: cx0, y: cy0, size: 84, font: 'Fira Code', weight: 500, color: CY, align: 'left', start: 0, end: s1 });
add('tpl_animate', { id: 'Prompt', preset: 'typewriter', at: 0.15, duration: Math.min(1.2, s1 - 0.5) });
add('tpl_shape', { id: 'Cursor', shape: 'rect', x: cx0 + cmd.length * 84 * 0.6 + 26, y: cy0 - 30, width: 36, height: 74, fill: CY, start: 0.15 + Math.min(1.2, s1 - 0.5), end: s1 });
add('tpl_keys', { id: 'Cursor', prop: 'opacity', keys: [0, 1, 2, 3, 4].map((k) => ({ t: r3(0.15 + Math.min(1.2, s1 - 0.5) + k * 0.12), value: k % 2 ? 0 : 100, easing: 'hold' })) });
sfx('power-up', 0, -4);
for (let k = 0; k < 7; k++) sfx('click', 0.2 + k * 0.15, -12);
sfx('loading', s1 - 0.55, -8);

// ── 2 SYSTEM ONLINE: glitch in, a HUD spins up ───────────────────────────────────────────────────────────
add('tpl_hud', { id: 'Hud', x: W / 2, y: H / 2, size: 560, color: CY, label: 'SYSTEM ONLINE', at: s1 });
for (const p of ['ring', 'inner', 'ticks', 'cross h', 'cross v', 'label', 'leader']) add('tpl_set', { id: `Hud ${p}`, start: s1, end: s2 });
add('tpl_text', { id: 'Boot', text: 'INITIALISING CORE', x: W / 2, y: H / 2 + 360, size: 34, font: 'Fira Code', weight: 500, color: MUTED, tracking: 8, start: s1, end: s2 });
add('tpl_text_fx', { id: 'Boot', effect: 'scramble', at: s1 + 0.1, duration: 0.8 });
sfx('glitch', s1 - 0.08, -5); sfx('bleep', s1 + 0.1); sfx('bleep-ok', s2 - 0.5);

// ── 3 MONTAGE: footage cut every 2 beats, a word punches in on alternate cuts ─────────────────────────────
const shots = ['circuit', 'matrix', 'datacenter', 'code', 'cubetunnel', 'sphere'];
// the scene's beats shared out so the cuts speed up: longer shots first, one-beat shots at the end, on real beats
const sceneBeats = beats.filter((t) => t >= s2 - 1e-3 && t < s3 - 1e-3), nb0 = sceneBeats.length, per = shots.map(() => Math.floor(nb0 / shots.length));
for (let k = 0; k < nb0 - per.reduce((p, q) => p + q, 0); k++) per[k]++;
const cuts = []; { let k = 0; for (const p of per) { cuts.push(sceneBeats[k] ?? s2); k += p; } }
cuts.push(s3);
const words = { 0: 'BUILD.', 2: 'SHIP.', 4: 'SCALE.' };
shots.forEach((n, i) => {
  const t0 = cuts[i], t1 = i === shots.length - 1 ? s3 : cuts[i + 1], id = `Shot ${i + 1}`;
  add('tpl_media_slot', { id, x: W / 2, y: H / 2, width: W, height: H, fit: 'cover', media: clip(n), in: 1.5, start: r3(t0), end: r3(t1), label: `Clip · ${n}` });
  add('tpl_ken_burns', { id, from: i % 2 ? 1.14 : 1.02, to: i % 2 ? 1.02 : 1.14, at: r3(t0), duration: r3(t1 - t0) });
});
add('tpl_grade', { id: 'Tone', look: 'cool', amount: 35 });
shots.forEach((n, i) => {
  const t0 = cuts[i];
  if (i) {
    if (i % 3 === 1) add('tpl_transition', { id: `Cut ${i}`, style: 'zoom_blur', at: r3(t0 - 0.15), duration: 0.3 });
    else if (i % 3 === 2) add('tpl_flash', { id: `Cut ${i}`, at: r3(t0), duration: 0.14, color: CY, peak: 45 });
    else add('tpl_glitch', { id: `Cut ${i}`, at: r3(t0 - 0.05), duration: 0.18, amount: 55 });
    sfx(i % 2 ? 'slide' : 'sweep', t0 - 0.1, -7);
  }
  if (words[i]) {
    const id = `Word ${i + 1}`;
    add('tpl_text', { id, text: words[i], x: W / 2, y: H / 2 + 70, size: 230, font: 'Space Grotesk', weight: 700, color: WH, tracking: -2, start: r3(t0), end: r3(cuts[i + 1]) });
    add('tpl_style', { id, style: 'shadow', color: '#000000', opacity: 0.55, distance: 0, size: 40 });
    add('tpl_animate', { id, preset: 'zoom_in', at: r3(t0), duration: 0.22, from: 1.35 });
  }
});

// ── 4 NETWORK: nodes pop on the beat, links draw themselves, data packets run the links ───────────────────
add('tpl_media_slot', { id: 'Net bg', x: W / 2, y: H / 2, width: W, height: H, fit: 'cover', media: clip('lines'), in: 2, start: s3, end: s4, label: 'Clip · lines' });
add('tpl_set', { id: 'Net bg', opacity: 28 });
add('tpl_transition', { id: 'To net', style: 'glitch', at: r3(s3 - 0.15), duration: 0.3 }); sfx('glitch', s3 - 0.1, -6);
const ICON = {
  server: ['M18 14 H82 V36 H18 Z', 'M18 40 H82 V62 H18 Z', 'M18 66 H82 V88 H18 Z', 'M30 25 h1 M30 51 h1 M30 77 h1'],
  database: ['M18 24 C18 10 82 10 82 24 C82 38 18 38 18 24 Z', 'M18 24 V76 C18 90 82 90 82 76 V24', 'M18 50 C18 64 82 64 82 50'],
  cloud: ['M28 74 H74 C90 74 94 52 78 46 C78 28 56 22 48 36 C40 24 20 30 26 48 C10 50 12 74 28 74 Z'],
  shield: ['M50 10 L84 22 V48 C84 70 68 84 50 92 C32 84 16 70 16 48 V22 Z', 'M34 50 L46 62 L68 38'],
  chip: ['M28 28 H72 V72 H28 Z', 'M38 28 V14 M50 28 V14 M62 28 V14 M38 72 V86 M50 72 V86 M62 72 V86 M28 38 H14 M28 50 H14 M28 62 H14 M72 38 H86 M72 50 H86 M72 62 H86'],
};
const core = { x: W / 2, y: H / 2 - 30 };
const nodes = [
  { id: 'Servers', icon: 'server', x: 470, y: 300 }, { id: 'Cloud', icon: 'cloud', x: 1450, y: 300 },
  { id: 'Database', icon: 'database', x: 470, y: 760 }, { id: 'Security', icon: 'shield', x: 1450, y: 760 },
];
const nb = (k) => r3(s3 + beat * (1 + k)); // node k pops on beat k+1 of the scene
// links first (under the nodes), drawn from the core outwards once both ends are up
nodes.forEach((n, k) => {
  const dx = n.x - core.x, dy = n.y - core.y, L = Math.hypot(dx, dy), ux = dx / L, uy = dy / L;
  add('tpl_line', { id: `Link ${n.id}`, x1: r3(core.x + ux * 130), y1: r3(core.y + uy * 130), x2: r3(n.x - ux * 95), y2: r3(n.y - uy * 95), color: CY, width: 3, drawAt: r3(nb(k) + 0.1), drawDuration: 0.45, start: s3, end: s4 });
});
// the core
add('tpl_shape', { id: 'Core ring', shape: 'ellipse', x: core.x, y: core.y, width: 250, height: 250, fill: '#0B1426', stroke: VI, strokeWidth: 5, start: s3, end: s4 });
add('tpl_effect', { id: 'Core ring', type: 'glow', params: { radius: 30, intensity: 60, color: VI } });
add('tpl_path', { id: 'Core icon', paths: ICON.chip.map((d, i) => ({ d, fill: i ? 'none' : '#0B1426', stroke: WH, strokeWidth: 5, cap: 'round' })), box: [0, 0, 100, 100], x: core.x - 60, y: core.y - 60, scale: 1.2, start: s3, end: s4 });
add('tpl_animate', { id: 'Core ring', preset: 'pop_in', at: s3, duration: 0.35 });
add('tpl_animate', { id: 'Core icon', preset: 'pop_in', at: r3(s3 + 0.05), duration: 0.35 });
sfx('bleep', s3, -6);
nodes.forEach((n, k) => {
  add('tpl_shape', { id: `${n.id} ring`, shape: 'ellipse', x: n.x, y: n.y, width: 180, height: 180, fill: '#0B1426', stroke: CY, strokeWidth: 4, start: s3, end: s4 });
  add('tpl_path', { id: `${n.id} icon`, paths: ICON[n.icon].map((d) => ({ d, fill: 'none', stroke: CY, strokeWidth: 6, cap: 'round' })), box: [0, 0, 100, 100], x: n.x - 45, y: n.y - 45, scale: 0.9, start: s3, end: s4 });
  add('tpl_text', { id: `${n.id} label`, text: n.id.toUpperCase(), x: n.x, y: n.y + 140, size: 30, font: 'Space Grotesk', weight: 600, color: WH, tracking: 6, start: s3, end: s4 });
  add('tpl_animate', { id: `${n.id} ring`, preset: 'pop_in', at: nb(k), duration: 0.35 });
  add('tpl_animate', { id: `${n.id} icon`, preset: 'pop_in', at: r3(nb(k) + 0.04), duration: 0.35 });
  add('tpl_animate', { id: `${n.id} label`, preset: 'fade_in', at: r3(nb(k) + 0.15), duration: 0.3 });
  sfx(k % 2 ? 'bleep-ok' : 'bleep', nb(k), -7);
  // a data packet runs the link, core → node, three times
  const pid = `Packet ${n.id}`, p0 = r3(nb(k) + 0.6), trip = beat;
  add('tpl_shape', { id: pid, shape: 'ellipse', x: core.x, y: core.y, width: 18, height: 18, fill: '#FFFFFF', start: p0, end: s4 });
  add('tpl_effect', { id: pid, type: 'glow', params: { radius: 16, intensity: 90, color: CY } });
  const kx = [], ky = [];
  for (let j = 0; j < 3; j++) { const a0 = r3(p0 + j * trip * 1.5); kx.push({ t: a0, value: core.x, easing: 'easeInOut' }, { t: r3(a0 + trip), value: n.x, easing: 'hold' }); ky.push({ t: a0, value: core.y, easing: 'easeInOut' }, { t: r3(a0 + trip), value: n.y, easing: 'hold' }); }
  add('tpl_keys', { id: pid, prop: 'x', keys: kx }); add('tpl_keys', { id: pid, prop: 'y', keys: ky });
});
for (let j = 0; j < 4; j++) add('tpl_animate', { id: 'Core ring', preset: 'pulse', at: r3(s3 + beat * (6 + 2 * j)), duration: 0.35, amount: 1.08 });
add('tpl_text', { id: 'Net line', text: 'Everything connected.', x: W / 2, y: H - 90, size: 54, font: 'Space Grotesk', weight: 600, color: WH, start: r3(s3 + beat * 5), end: s4 });
add('tpl_text_fx', { id: 'Net line', effect: 'words_in', at: r3(s3 + beat * 5), duration: 0.6 });
add('tpl_cam', { id: 'Net cam', move: 'push_in', at: s3, duration: r3(s4 - s3), intensity: 0.5 });
sfx('calc', s3 + beat * 6, -12);

// ── 5 METRICS: three counters tick up over a blurred data centre ──────────────────────────────────────────
add('tpl_media_slot', { id: 'Stats bg', x: W / 2, y: H / 2, width: W, height: H, fit: 'cover', media: clip('datacenter'), in: 6, start: s4, end: s5, label: 'Clip · datacenter (stats)' });
add('tpl_effect', { id: 'Stats bg', type: 'gaussian-blur', params: { blurriness: 24 } });
add('tpl_ken_burns', { id: 'Stats bg', from: 1.1, to: 1.2, at: s4, duration: r3(s5 - s4) });
add('tpl_shape', { id: 'Stats shade', shape: 'rect', x: W / 2, y: H / 2, width: W, height: H, fill: BG, opacity: 62, start: s4, end: s5 });
add('tpl_transition', { id: 'To stats', style: 'zoom_blur', at: r3(s4 - 0.15), duration: 0.3 }); sfx('sweep', s4 - 0.12, -6);
[{ v: 99.99, d: 2, l: '% UPTIME' }, { v: 12, d: 0, l: 'MS LATENCY' }, { v: 340, d: 0, l: 'DEPLOYS / DAY' }].forEach((m, i) => {
  const x = 380 + i * 580, at = r3(s4 + 0.25 + i * beat);
  add('tpl_shape', { id: `Rule ${i + 1}`, shape: 'rect', x, y: 400, width: 260, height: 5, fill: CY, start: s4, end: s5 });
  add('tpl_animate', { id: `Rule ${i + 1}`, preset: 'grow_x', at, duration: 0.35 });
  add('tpl_counter', { id: `Metric ${i + 1}`, from: 0, to: m.v, x, y: 540, at, duration: 1.3, size: 150, font: 'Space Grotesk', weight: 700, color: WH, decimals: m.d, commas: true, start: at, end: s5 });
  add('tpl_text', { id: `Metric ${i + 1} label`, text: m.l, x, y: 660, size: 32, font: 'Space Grotesk', weight: 600, color: CY, tracking: 6, start: at, end: s5 });
  add('tpl_animate', { id: `Metric ${i + 1} label`, preset: 'slide_in', direction: 'down', distance: 24, at: r3(at + 0.2), duration: 0.35 });
  sfx('calc', at, -11);
});

// ── 6 THE WORD AS A WINDOW: footage seen through "CLOUD", then the camera flies through the letters ─────
add('tpl_text_media', { id: 'Window', text: 'CLOUD', size: 520, font: 'Space Grotesk', weight: 700, placeholder: CY, label: 'Clip · worldmap', media: clip('worldmap'), in: 1, start: s5, end: s6 });
for (const m of ['Window matte 1', 'Window matte 2']) add('tpl_keys', { id: m, prop: 'scale', keys: [{ t: s5, value: 0.75, easing: 'overshoot' }, { t: r3(s5 + 0.4), value: 1, easing: 'linear' }, { t: r3(s6 - beat), value: 1.1, easing: 'easeIn' }, { t: s6, value: 24 }] });
add('tpl_flash', { id: 'Hit window', at: s5, duration: 0.18, color: CY, peak: 50 });
sfx('glitch', s5 - 0.06, -7); sfx('swell', s6 - 1.4, -6); sfx('zoom', s6 - 0.35, -4);

// ── 7 DEPLOY ANYWHERE: the same footage, full frame, a light travels across ───────────────────────────────
add('tpl_media_slot', { id: 'Map', x: W / 2, y: H / 2, width: W, height: H, fit: 'cover', media: clip('worldmap'), in: r3(1 + (s6 - s5)), start: s6, end: s7, label: 'Clip · worldmap (full)' });
add('tpl_ken_burns', { id: 'Map', from: 1.15, to: 1.0, at: s6, duration: r3(s7 - s6) });
add('tpl_lens_flare', { id: 'Flare', x: 260, y: 220, toX: 1660, toY: 300, color: CY, brightness: 55, at: s6, duration: r3(s7 - s6) });
add('tpl_text', { id: 'Anywhere', text: 'Deploy anywhere.', x: W / 2, y: H / 2 + 30, size: 120, font: 'Space Grotesk', weight: 700, color: WH, start: r3(s6 + 0.2), end: s7 });
add('tpl_style', { id: 'Anywhere', style: 'shadow', color: '#000000', opacity: 0.5, distance: 0, size: 36 });
add('tpl_text_fx', { id: 'Anywhere', effect: 'words_in', at: r3(s6 + 0.2), duration: 0.6 });
add('tpl_text', { id: 'Regions', text: '40+ REGIONS · ZERO DOWNTIME', x: W / 2, y: H / 2 + 130, size: 34, font: 'Fira Code', weight: 500, color: CY, tracking: 6, start: r3(s6 + 0.6), end: s7 });
add('tpl_text_fx', { id: 'Regions', effect: 'scramble', at: r3(s6 + 0.6), duration: 0.9 });
add('tpl_screen_shake', { id: 'Land', at: s6, duration: 0.4, amount: 14 });
sfx('sweep', s7 - 0.12, -6);

// ── 8 LOGO RESOLVE ───────────────────────────────────────────────────────────────────────────────────────
add('tpl_flash', { id: 'Hit logo', at: s7, duration: 0.3, color: CY, peak: 55 });
add('tpl_sfx', { sound: 'sfx-boom', at: s7, level: -6 }); sfx('affirm', s7 + 0.15, -5);
const hex = 'M50 6 L88 28 V72 L50 94 L12 72 V28 Z';
add('tpl_path', { id: 'Mark', paths: [{ d: hex, fill: 'none', stroke: CY, strokeWidth: 7, cap: 'round' }, { d: 'M50 30 L70 42 V62 L50 74 L30 62 V42 Z', fill: VI }, { d: 'M50 52 L50 6 M50 52 L88 72 M50 52 L12 72', fill: 'none', stroke: CY, strokeWidth: 4, cap: 'round', opacity: 0.7 }], box: [0, 0, 100, 100], x: W / 2 - 140, y: 190, scale: 2.8, start: s7, end: T });
add('tpl_effect', { id: 'Mark', type: 'glow', params: { radius: 24, intensity: 55, color: CY } });
add('tpl_animate', { id: 'Mark', preset: 'zoom_in', at: s7, duration: 0.5, from: 0.3 });
add('tpl_keys', { id: 'Mark', prop: 'rotation', keys: [{ t: s7, value: -120, easing: 'easeOut' }, { t: r3(s7 + 0.7), value: 0 }] });
add('tpl_text', { id: 'Brand', text: 'LUMEN STACK', x: W / 2, y: 690, size: 150, font: 'Space Grotesk', weight: 700, color: WH, tracking: 10, start: r3(s7 + 0.35), end: T });
add('tpl_text_fx', { id: 'Brand', effect: 'tracking_in', at: r3(s7 + 0.35), duration: 0.8, amount: 120 });
add('tpl_animate', { id: 'Brand', preset: 'fade_in', at: r3(s7 + 0.35), duration: 0.4 });
add('tpl_shine', { id: 'Brand', at: r3(s7 + 1.3), duration: 0.8, color: '#FFFFFF', intensity: 70 });
add('tpl_text', { id: 'Tagline', text: 'Infrastructure that thinks.', x: W / 2, y: 790, size: 48, font: 'Space Grotesk', weight: 400, color: MUTED, start: r3(s7 + 0.9), end: T });
add('tpl_text_fx', { id: 'Tagline', effect: 'words_in', at: r3(s7 + 0.9), duration: 0.6 });
add('tpl_badge', { id: 'CTA', kind: 'pill', x: W / 2, y: 910, width: 360, height: 84, color: CY, text: 'START FREE', textColor: BG, size: 30, weight: 700, start: r3(s7 + 1.6), end: T });
add('tpl_animate', { id: 'CTA', preset: 'pop_in', at: r3(s7 + 1.6), duration: 0.35 });
add('tpl_sfx', { sound: 'sfx-pop', at: r3(s7 + 1.6), level: -8 });

// ── finish ───────────────────────────────────────────────────────────────────────────────────────────────
add('tpl_overlay', { id: 'Grain', kind: 'grain', amount: 8 });
add('tpl_overlay', { id: 'Vignette', kind: 'vignette', amount: 32 });
add('tpl_profile', {});
add('tpl_export', { format: 'mp4', fileName: 'IT Promo' });
add('tpl_profile', {});
fs.writeFileSync(outFile, JSON.stringify(calls, null, 1));
console.log(`${calls.length} steps; beat ${beat.toFixed(3)}s; scenes`, [s1, s2, s3, s4, s5, s6, s7].join(' '));
