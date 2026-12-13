// node --test bridge/tests/template-mcp/taste.test.mjs — the taste gates the motion-design skills lean on
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { checkTaste, styleFingerprint, sameY, readTime, mixReport } from '../../template-mcp/checks.mjs';

const have = fs.existsSync('E:/AI/premation-dl/app/resources/fonts/fonts.json') || !!process.env.PREMATION_APP_DIR || fs.existsSync('E:/AI/lendloop/resources/fonts/fonts.json');
const tpl = (calls, o = {}) => ({ template: { name: 't', width: 1920, height: 1080, fps: 30, duration: 30, ...o }, calls });
const sfx = (at, sound = 'sfx-whoosh') => ({ tool: 'tpl_sfx', args: { at, sound } });
const tr = (at, style, duration = 0.6) => ({ tool: 'tpl_transition', args: { id: `T${at}`, at, style, duration } });
const has = (r, re) => r.taste.some((n) => re.test(n));

test('reading time: the longest of 0.83 s, 15 characters a second, 0.5 s + 0.3 s a word', () => {
  assert.equal(readTime('Go'), 0.83);
  assert.equal(readTime('one two three four five six seven eight'), 0.5 + 0.3 * 8);
  assert.ok(Math.abs(readTime('a'.repeat(60)) - 4) < 1e-9);
});

test('too many transitions and too many families are flagged; a two-family signature is not', () => {
  const many = checkTaste(tpl([tr(3, 'whip_left'), tr(7, 'zoom_in'), tr(11, 'spin_cw'), tr(15, 'glitch'), tr(19, 'circle'), tr(23, 'flash')]));
  assert.ok(has(many, /6 designed transitions/)); assert.ok(has(many, /transition families/));
  const sig = checkTaste(tpl([tr(8, 'whip_left'), tr(16, 'zoom_in'), tr(24, 'whip_right')]));
  assert.ok(!has(sig, /transition/));
});

test('a whip is 8–12 frames each side of its cut', () => {
  assert.ok(has(checkTaste(tpl([tr(5, 'whip_up', 0.3)])), /whip at 5s runs 5 frames/));
  assert.ok(!has(checkTaste(tpl([tr(5, 'whip_up', 0.6)])), /whip/));
});

test('sound: the budget, spacing and repeats; stacked sounds and a counter\'s ticks are one hit', () => {
  const busy = checkTaste(tpl(Array.from({ length: 14 }, (_, i) => sfx(i * 2 + 0.5, i % 2 ? 'sfx-whoosh' : 'sfx-impact'))));
  assert.ok(has(busy, /14 sound hits in 30s/));
  const calm = checkTaste(tpl([sfx(2), sfx(2.05, 'sfx-impact'), ...[0, 0.2, 0.4, 0.6].map((d) => sfx(8 + d, 'sfx-tick')), sfx(14, 'sfx-riser'), sfx(20, 'sfx-impact'), sfx(26, 'sfx-shimmer')]));
  assert.deepEqual(calm.taste, []); assert.equal(calm.stats.sfxHits, 5);
  // a whoosh or a riser into an impact is one gesture
  const gesture = checkTaste(tpl([sfx(4.4, 'sfx-whoosh'), sfx(5, 'sfx-impact'), sfx(8.4, 'sfx-riser-short'), sfx(9.2, 'sfx-impact-hard')]));
  assert.equal(gesture.stats.sfxHits, 2); assert.deepEqual(gesture.taste, []);
  const rep = checkTaste(tpl([sfx(2), sfx(5), sfx(9, 'sfx-impact')]));
  assert.ok(has(rep, /"sfx-whoosh" twice in a row/));
  assert.ok(has(checkTaste(tpl([sfx(3, 'sfx-braam')]), { ad: true }), /braam/));
});

test('cuts land on the beat within a frame', () => {
  const beats = Array.from({ length: 60 }, (_, i) => +(i * 0.5).toFixed(3));
  const on = checkTaste(tpl([tr(7.7, 'whip_left')]), { beats }); // peak 8.0
  assert.equal(on.stats.onBeat, 1); assert.ok(!has(on, /off the beat/));
  const off = checkTaste(tpl([tr(7.8, 'whip_left')]), { beats, cuts: [12.25] });
  assert.ok(has(off, /2\/2 cut\(s\) off the beat/));
});

test('timing: dated presets, slow or linear entrances, exits slower than entrances, near-miss stagger, one tempo, linear keys, big pushes', () => {
  const a = (id, preset, at, more = {}) => ({ tool: 'tpl_animate', args: { id, preset, at, duration: 0.5, ...more } });
  const r = checkTaste(tpl([a('A', 'pop_in', 1), a('B', 'slide_in', 2, { duration: 1.6 }), a('C', 'fade_in', 3, { easing: 'linear' }), a('C', 'fade_out', 6, { duration: 0.9 }),
    a('D', 'rise_in', 4), a('E', 'rise_in', 4.02), { tool: 'tpl_keys', args: { id: 'F', prop: 'x', keys: [{ t: 1, value: 0, easing: 'linear' }, { t: 1.5, value: 200 }] } },
    { tool: 'tpl_ken_burns', args: { id: 'G', from: 1, to: 1.3 } }]));
  for (const re of [/dated preset/, /"B" enters in 1.6s/, /without an ease-out \(C\)/, /"C" leaves slower/, /frame\(s\) apart/, /keyed linear/, /moves 30 %/]) assert.ok(has(r, re), re.source);
  const same = checkTaste(tpl(['A', 'B', 'C', 'D', 'E', 'F'].map((id, i) => a(id, 'rise_in', i))));
  assert.ok(has(same, /100 % of moves last 0.5s/));
});

test('dated effects are flagged', () => {
  assert.ok(has(checkTaste(tpl([{ tool: 'tpl_effect', args: { id: 'T', type: 'drop-shadow' } }])), /drop-shadow/));
  assert.ok(!has(checkTaste(tpl([{ tool: 'tpl_effect', args: { id: 'T', type: 'gaussian-blur' } }])), /effect/));
});

test('type: stock display faces, too many families, flat hierarchy, short holds', { skip: !have }, () => {
  const t = (id, text, size, font, more = {}) => ({ tool: 'tpl_text', args: { id, text, x: 960, y: 300 + size, size, font, start: 0, end: 4, ...more } });
  const r = checkTaste(tpl([t('H', 'BIG IDEA', 160, 'Montserrat'), t('S', 'small', 90, 'Inter'), t('M', 'mono', 90, 'JetBrains Mono'), t('Q', 'eight words that will not fit in time', 60, 'Inter', { end: 1 })]));
  for (const re of [/"Montserrat" as a display face/, /3 families/, /hold: "Q"/]) assert.ok(has(r, re), re.source);
  const flat = checkTaste(tpl([t('H', 'TITLE', 120, 'Space Grotesk'), t('S', 'sub', 80, 'Space Grotesk')]));
  assert.ok(has(flat, /scale contrast/));
});

test('style fingerprints: two near-identical templates are same-y, a different one is not', { skip: !have }, () => {
  const base = (font, colour, style, x) => tpl([{ tool: 'tpl_background', args: { colors: ['#0B0B0C'] } },
    { tool: 'tpl_text', args: { id: 'H', text: 'HELLO', x, y: 540, size: 200, font, color: colour } }, tr(10, style),
    { tool: 'tpl_animate', args: { id: 'H', preset: 'rise_in', at: 0, curve: 'expo' } }]);
  const p = { a: styleFingerprint(base('Space Grotesk', '#D4FF3A', 'whip_left', 960)), b: styleFingerprint(base('Space Grotesk', '#D4FF3A', 'whip_right', 300)), c: styleFingerprint(base('Fraunces', '#FF5A1F', 'zoom_in', 300)) };
  assert.equal(p.a.palette, '#D4FF3A/#0B0B0C'); assert.equal(p.a.transitions, 'whip'); assert.equal(p.a.layout, 'centre-middle-big');
  const pairs = sameY(p);
  assert.equal(pairs.length, 1); assert.deepEqual([pairs[0].a, pairs[0].b], ['a', 'b']);
  // templates with no text or transitions are not compared: unknown axes never match
  const bare = styleFingerprint(tpl([]));
  assert.deepEqual(sameY({ x: bare, y: bare }), []);
});

test('the mix: level against the target, accents over the bed, holes of silence', () => {
  const ok = mixReport([...Array(40)].map((_, i) => (i % 10 === 5 ? -6 : -15)), 0.5);
  assert.deepEqual(ok.problems, []); assert.ok(Math.abs(ok.level + 13.5) < 1.5);
  assert.match(mixReport(Array(20).fill(-8)).problems[0], /over the -14 dB target/);
  assert.match(mixReport(Array(20).fill(-24)).problems[0], /under the -14 dB target/);
  const hole = mixReport([...Array(10).fill(-15), -70, -70, -70, ...Array(10).fill(-15), -70, -70, -70], 0.5);
  assert.equal(hole.problems.length, 1); assert.match(hole.problems[0], /silent from 5.0s to 6.5s/); assert.ok(hole.notes.some((n) => /last 1.5s/.test(n)));
  assert.match(mixReport([...Array(20).fill(-20), -2]).problems.join(), /over the bed/);
});
