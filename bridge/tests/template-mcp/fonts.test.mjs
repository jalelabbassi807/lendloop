// node --test bridge/tests/template-mcp/fonts.test.mjs
// The expected numbers are pixels measured on Premation's own renders (2026-12-13 probes, 2000 px wide frames).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { measure, capBox, fitSize, yForCapCentre, families } from '../../template-mcp/fonts.mjs';

const have = fs.existsSync('E:/AI/premation-dl/app/resources/fonts/fonts.json') || !!process.env.PREMATION_APP_DIR;
const near = (a, b, tol, msg) => assert.ok(Math.abs(a - b) <= tol, `${msg}: ${a} vs ${b} (±${tol})`);

test('advance widths match the renderer (ink + side bearings)', { skip: !have }, () => {
  // rendered ink: Anton HEH@200 = 265, Playfair 700 = 433, Space Grotesk 700 = 345, DM Sans 700 = 355 (ink is a few px inside the advance)
  for (const [font, weight, ink] of [['Anton', 400, 265], ['Playfair Display', 700, 433], ['Space Grotesk', 700, 345], ['DM Sans', 700, 355]]) {
    const w = measure('HEH', { font, weight, size: 200 }).width;
    assert.ok(w >= ink && w <= ink + 60, `${font}: advance ${w} vs ink ${ink}`);
  }
});

test('tracking is px per letter', { skip: !have }, () => {
  const a = measure('HEH', { font: 'Anton', size: 200 }).width, b = measure('HEH', { font: 'Anton', size: 200, tracking: 20 }).width;
  near(b - a, 60, 0.01, 'three letters × 20 px');
});

test('centred text: the baseline sits where Premation draws it', { skip: !have }, () => {
  // measured (baseline − y) / size: Anton 0.275, Playfair 0.305, Space Grotesk 0.265, DM Sans 0.255
  for (const [font, weight, obs] of [['Anton', 400, 0.275], ['Playfair Display', 700, 0.305], ['Space Grotesk', 700, 0.265], ['DM Sans', 700, 0.255]])
    near(measure('HEH', { font, weight, size: 200 }).baseline / 200, obs, 0.012, font);
});

test('cap box: Anton caps at y=300 size 200 render 184…355 centred, 128…300 left', { skip: !have }, () => {
  const c = capBox('HEH', 250, 300, { font: 'Anton', size: 200 });
  near(c.y0, 184, 4, 'centred cap top'); near(c.y1, 355, 4, 'centred baseline');
  const l = capBox('HEH', 1100, 300, { font: 'Anton', size: 200, align: 'left' });
  near(l.y0, 128, 3, 'left cap top'); near(l.y1, 300, 0.01, 'left baseline'); near(l.x0, 1100, 0.01, 'left x');
});

test('fitSize fills the width and never exceeds it', { skip: !have }, () => {
  const s = fitSize('NIGHT OF CLASSICAL DANCE', { font: 'Anton', maxWidth: 900, maxSize: 400 });
  const w = measure('NIGHT OF CLASSICAL DANCE', { font: 'Anton', size: s }).width;
  assert.ok(w <= 900 && w > 880, `width ${w} at size ${s}`);
  assert.equal(fitSize('A', { font: 'Anton', maxWidth: 5000, maxSize: 120 }), 120);
});

test('caps centred on a line', { skip: !have }, () => {
  const y = yForCapCentre(540, { font: 'Anton', size: 200 }), c = capBox('H', 0, y, { font: 'Anton', size: 200 });
  near((c.y0 + c.y1) / 2, 540, 0.6, 'cap centre');
});

test('the shipped families are listed, unknown ones fail clearly', { skip: !have }, () => {
  assert.ok(families().includes('Anton') && families().includes('Space Grotesk'));
  assert.throws(() => measure('x', { font: 'No Such Font' }), /No font/);
});
