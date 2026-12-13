// node --test bridge/tests/template-mcp/director.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { rng, musicPlan, sections, cutGrid, transitions, signature, FAMILIES, typeFor, resolveType, STYLES, cameraMove, framings, paletteOf, gradeFor, textOn, checkPlan, contrast } from '../../template-mcp/director.mjs';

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

test('a film has a signature: mostly its primary family, an accent, plain cuts — and never the same style twice running', () => {
  const p = musicPlan(track, 30), R = rng('picture-a|music-b'), cuts = cutGrid(p, 0, 30, { max: 24 }), sig = signature(p, R);
  const t = transitions(p, cuts, R, { sig });
  assert.ok(t.length >= 8);
  const moves = t.filter((x) => x.style !== 'cut');
  for (let i = 1; i < moves.length; i++) assert.notEqual(moves[i].style, moves[i - 1].style, moves.map((x) => x.style).join(' '));
  for (let i = 1; i < t.length; i++) assert.ok(!(t[i].style === 'cut' && t[i - 1].style === 'cut'), 'two plain cuts in a row');
  const fams = new Set(moves.map((x) => x.family));
  assert.ok(fams.size <= 3, `a film uses few families: ${[...fams]}`);
  assert.ok(moves.filter((x) => x.family === sig.primary).length >= moves.length * 0.4, `primary ${sig.primary} leads: ${moves.map((x) => x.family)}`);
  for (const x of moves) assert.ok(FAMILIES[x.family].includes(x.style));
});

test('sounds come from a pool: never the same one three times running', () => {
  const p = musicPlan(track, 30), R = rng('sound'), t = transitions(p, cutGrid(p, 0, 30, { max: 24 }), R).filter((x) => x.sfx);
  for (let i = 2; i < t.length; i++) assert.ok(!(t[i].sfx === t[i - 1].sfx && t[i].sfx === t[i - 2].sfx), t.map((x) => x.sfx).join(' '));
  assert.ok(new Set(t.map((x) => x.sfx)).size >= 2);
});

test('different content → a different edit (seeded per content)', () => {
  const p = musicPlan(track, 30), cuts = cutGrid(p, 0, 30, { max: 20 });
  const sigs = ['market', 'sail', 'house', 'reel', 'promo', 'film'].map((n) => { const R = rng(n), sg = signature(p, R); return sg.primary + '/' + sg.accent + ':' + transitions(p, cuts, R, { sig: sg }).map((x) => x.style).join(); });
  assert.ok(new Set(sigs).size >= 5, 'six films, at least five different edits');
  assert.ok(new Set(sigs.map((x) => x.split(':')[0])).size >= 3, 'and at least three different signatures');
});

test('whips follow the camera when a direction is given', () => {
  const p = musicPlan(track, 30), R = rng('dir'), cuts = [4, 8, 12, 16];
  const t = transitions(p, cuts, R, { sig: { primary: 'whip', accent: 'impact', calm: 'light' }, dirs: ['left', 'up', 'left', 'right'] });
  for (const x of t.filter((y) => y.family === 'whip')) assert.match(x.style, /^whip_(left|right|up|down)$/);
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

test('style packs: every face ships, a style gives different faces to different templates, text takes the right face', async () => {
  const { families } = await import('../../template-mcp/fonts.mjs');
  let shipped; try { shipped = new Set(families()); } catch { return; }
  for (const [name, st] of Object.entries(STYLES)) for (const [f] of [...st.display, ...st.text]) assert.ok(shipped.has(f), `${name}: ${f} is not shipped`);
  const picks = new Set(['a', 'b', 'c', 'd', 'e', 'f'].map((n) => typeFor('sport', rng(n)).display.font));
  assert.ok(picks.size >= 3);
  const ty = { ...typeFor('tech', rng('x')), big: 60 };
  assert.equal(resolveType(ty, 120, 800).font, ty.display.font);
  assert.equal(resolveType(ty, 28, 400).font, ty.text.font);
  assert.equal(resolveType(ty, 28, 700).weight, ty.text.bold);
  assert.equal(resolveType(null, 28, 700), null);
});

test('kit looks: each kind has a style of its own, and a style offers every face × palette in a seeded order', async () => {
  const D = await import('../../template-mcp/director.mjs');
  const styles = new Set(Object.values(D.KIND_STYLE));
  assert.ok(styles.size >= 8, 'kinds spread over the styles');
  for (const s of styles) assert.ok(D.STYLES[s], s);
  const a = D.typeCandidates('sport', D.rng('x')), b = D.typeCandidates('sport', D.rng('x')), c = D.typeCandidates('sport', D.rng('y'));
  assert.equal(a.length, D.STYLES.sport.display.length * D.STYLES.sport.palettes.length);
  assert.deepEqual(a, b);
  assert.notDeepEqual(a.map((t) => t.display.font + t.palette.primary), c.map((t) => t.display.font + t.palette.primary));
  assert.ok(a.every((t) => t.text.font !== t.display.font));
});
