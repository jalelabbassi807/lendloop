// node --test bridge/tests/template-mcp/checks.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { checkRecipe, motionCheck, textBoxes, SAFE } from '../../template-mcp/checks.mjs';

const have = fs.existsSync('E:/AI/premation-dl/app/resources/fonts/fonts.json') || !!process.env.PREMATION_APP_DIR;
const tpl = (calls, o = {}) => ({ template: { name: 't', width: 1080, height: 1920, fps: 30, duration: 10, ...o }, calls });
const text = (id, x, y, more = {}) => ({ tool: 'tpl_text', args: { id, text: 'HELLO WORLD', x, y, size: 80, font: 'Anton', ...more } });
const sound = { tool: 'tpl_sfx', args: { sound: 'sfx-whoosh', at: 1 } };

test('a centred title passes generic and fails the reels bottom zone when placed low', { skip: !have }, () => {
  assert.deepEqual(checkRecipe(tpl([text('Title', 540, 900), sound])).problems, []);
  const low = checkRecipe(tpl([text('Title', 540, 1500), sound]), { platform: 'reels' }).problems;
  assert.equal(low.length, 1); assert.match(low[0], /below the bottom/);
  assert.ok(SAFE.reels.bottom > SAFE.generic.bottom);
});

test('text running off the side is caught with real widths, and tpl_fit_text is applied', { skip: !have }, () => {
  const wide = [text('Big', 540, 900, { size: 300 }), sound];
  assert.match(checkRecipe(tpl(wide)).problems.join('|'), /past the (left|right)/);
  assert.deepEqual(checkRecipe(tpl([...wide.slice(0, 1), { tool: 'tpl_fit_text', args: { id: 'Big', maxWidth: 900, minSize: 40 } }, sound])).problems, []);
});

test('tiny text, overlapping texts, silence, repeated transitions and camera moves', { skip: !have }, () => {
  const p = checkRecipe(tpl([text('A', 540, 900), text('B', 540, 905), text('Small', 540, 1200, { size: 12 }),
    { tool: 'tpl_transition', args: { id: 't1', style: 'zoom_blur', at: 2 } }, { tool: 'tpl_transition', args: { id: 't2', style: 'zoom_blur', at: 4 } },
    ...[1, 2, 3].map((i) => ({ tool: 'tpl_cam', args: { id: `c${i}`, move: 'punch_zoom', at: i } }))])).problems.join('|');
  for (const re of [/overlap/, /will not read/, /silent/, /"zoom_blur" twice/, /"punch_zoom" three times/]) assert.match(p, re);
});

test('texts on screen at different times may share a place; grouped texts are skipped', { skip: !have }, () => {
  const p = checkRecipe(tpl([text('A', 540, 900, { start: 0, end: 3 }), text('B', 540, 900, { start: 3, end: 6 }), text('Tag', -500, -500), { tool: 'tpl_group', args: { id: 'Cam', children: ['Tag'] } }, sound]));
  assert.deepEqual(p.problems, []);
  assert.equal(textBoxes(tpl([text('Tag', 0, 0), { tool: 'tpl_group', args: { id: 'Cam', children: ['Tag'] } }]))[0].grouped, true);
});

test('ad timing: a late hook and a missing call to action', { skip: !have }, () => {
  const p = checkRecipe(tpl([text('Hook', 540, 700, { start: 3 }), sound]), { ad: true }).problems.join('|');
  assert.match(p, /hook in the first/); assert.match(p, /no call to action/);
  const ok = checkRecipe(tpl([text('Hook', 540, 700, { start: 0.4 }), { tool: 'tpl_badge', args: { id: 'CTA', kind: 'pill', x: 540, y: 1100, width: 300, height: 80, text: 'Shop' } }, sound]), { ad: true }).problems;
  assert.deepEqual(ok, []);
});

test('motion: a still stretch is found, a moving one is not', () => {
  const frame = (v) => new Uint8Array(100).fill(v), times = Array.from({ length: 11 }, (_, i) => i * 0.5);
  const frames = [0, 10, 20, 30, 30, 30, 30, 30, 40, 50, 60].map(frame);
  const r = motionCheck(frames, times.slice(1));
  assert.deepEqual(r.still, [[2, 4]]);
  assert.deepEqual(motionCheck([0, 10, 20, 30].map(frame), [0.5, 1, 1.5]).still, []);
});
