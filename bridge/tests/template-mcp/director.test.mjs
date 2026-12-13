// node --test bridge/tests/template-mcp/director.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { rng, musicPlan, sections, cutGrid, transitions, cameraMove, framings, paletteOf, gradeFor, textOn, checkPlan, contrast } from '../../template-mcp/director.mjs';

// a 120 bpm track: quiet 16 s intro (few onsets), then busy; beats every 0.5 s
const beats = Array.from({ length: 240 }, (_, i) => +(i * 0.5).toFixed(3));
const onsets = beats.filter((t) => t >= 16 || Math.round(t * 2) % 8 === 0).flatMap((t) => (t >= 16 ? [t, t + 0.25] : [t]));
const track = { bpm: 120, tempoConfidence: 0.8, beats, onsets, durationSec: 120 };

test('the in-point skips a quiet intro', () => {
  const p = musicPlan(track, 30);
  assert.ok(p.musicIn >= 14, `musicIn ${p.musicIn}`);
  assert.ok(p.beats.length > 50 && p.downbeats.length > 10);
});

test('sections land on the grid, never empty, drop on the flagged section', () => {
  const p = { ...musicPlan(track, 30), drop: 12 };
  const s = sections(p, [{ id: 'a', w: 1 }, { id: 'b', w: 3 }, { id: 'c', w: 2, onDrop: true }, { id: 'd', w: 1 }]);
  assert.equal(s[0].t0, 0); assert.equal(s[s.length - 1].t1, 30);
  assert.equal(s[2].t0, 12);
  for (const x of s) assert.ok(x.t1 - x.t0 >= p.beat * 2);
});

test('transitions vary: no style twice in a row, and none of the last three again (cuts excepted)', () => {
  const p = musicPlan(track, 30), R = rng('picture-a|music-b');
  const t = transitions(p, cutGrid(p, 0, 30, { max: 20 }), R);
  assert.ok(t.length >= 8);
  for (let i = 1; i < t.length; i++) if (t[i].style !== 'cut') assert.ok(!t.slice(Math.max(0, i - 3), i).some((x) => x.style === t[i].style), `${i}: ${t.map((x) => x.style)}`);
  assert.ok(new Set(t.map((x) => x.style)).size >= 4, t.map((x) => x.style).join(' '));
});

test('different content → a different edit (seeded per content)', () => {
  const p = musicPlan(track, 30), cuts = cutGrid(p, 0, 30, { max: 20 });
  const a = transitions(p, cuts, rng('market')).map((x) => x.style).join(), b = transitions(p, cuts, rng('sail')).map((x) => x.style).join();
  assert.notEqual(a, b);
});

test('a move the picture edge would eat becomes a push (the shot still moves)', () => {
  const frame = (cx, cy, z) => ({ x: Math.min(500, Math.max(400, -cx)), y: 0, z }); // clamps almost everything
  const r = framings({ move: 'track', dir: 1, amp: 1 }, { cx: 10, cy: 10 }, 1.5, frame, { Dw: 2000, minPx: 40 });
  assert.equal(r.mv.move, 'push'); assert.ok(r.travel >= 40);
});

test('camera moves never repeat the last two', () => {
  const p = musicPlan(track, 30), R = rng('x'), hist = [];
  for (let i = 0; i < 12; i++) { const m = cameraMove(p, i * 2, { width: 300, height: 100 }, R, hist); assert.ok(!hist.slice(-2).includes(m.move)); hist.push(m.move); }
});

const pics = ['fp-sail-zanzibar.png', 'fp-market-saopaulo.png', 'art-vangogh-yellow-house.png'].map((f) => `E:/AI/template-pack/tests/web/${f}`).filter((f) => fs.existsSync(f));
test('palette + grade per picture: the orange sunset is not warmed again', { skip: !pics.length }, async () => {
  for (const f of pics) {
    const p = await paletteOf(f), g = gradeFor(p, { kind: /art-/.test(f) ? 'painting' : 'photo' });
    assert.ok(/^#[0-9a-f]{6}$/i.test(p.accent) && p.palette.length >= 3);
    if (/sail/.test(f)) assert.notEqual(g.look, 'warm');
    console.log(f.split('/').pop(), p.accent, p.dark, p.light, `warmth ${p.warmth} key ${p.key} sat ${p.saturation} contrast ${p.contrast}`, '→', g.look, g.amount);
  }
});

test('text colour keeps 4.5:1 or asks for a scrim', { skip: !pics.length }, async () => {
  const p = await paletteOf(pics[0]), t = await textOn(pics[0], { x: 0, y: 0, width: 800, height: 300 }, p);
  assert.ok(t.ratio >= 4.5 || t.scrim);
  assert.ok(contrast([255, 255, 255], [0, 0, 0]) > 20);
});

test('checkPlan flags still shots and repeats', () => {
  const bad = checkPlan({ shots: [{ travel: 5, move: 'push' }, { travel: 90, move: 'push' }], trans: [{ style: 'zoom_blur' }, { style: 'zoom_blur' }], W: 1920, H: 1080 });
  assert.equal(bad.length, 3);
});
