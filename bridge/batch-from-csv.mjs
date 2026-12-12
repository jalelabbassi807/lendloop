#!/usr/bin/env node
/**
 * T5: one title-card project per CSV row, built through the MCP bridge.
 *   node bridge/batch-from-csv.mjs bridge/tests/products.csv
 * CSV columns: product[,color]. Each row → project "<product>" saved as
 * "<product>.motion", plus a check frame in bridge/out/t5/.
 */
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const [csvPath] = process.argv.slice(2);
const [header, ...rows] = fs.readFileSync(csvPath, 'utf8').trim().split(/\r?\n/);
const cols = header.split(',').map((c) => c.trim());
const records = rows.map((r) => Object.fromEntries(r.split(',').map((v, i) => [cols[i], v.trim()])));

const steps = [];
for (const rec of records) {
  const name = rec.product;
  steps.push(
    { tool: 'save_project', args: {} },
    { tool: 'create_project', args: { name, width: 1920, height: 1080, fps: 30, durationSeconds: 5, background: rec.color || '#FF6A00' } },
    { tool: 'begin_edit', args: { label: `Title card: ${name}` } },
    { tool: 'create_layer', args: { id: 'title', kind: 'text', name: `Title ${name}`, text: name, fill: '#FFFFFF', x: 960, y: 540 } },
    { tool: 'update_layer', args: { nodeId: 'title', fontSize: 160, fontWeight: 800, tracking: -20 } },
    { tool: 'set_keyframes', args: { keyframes: [
      { nodeId: 'title', prop: 'opacity', t: 0, value: 0, easing: 'easeOut' },
      { nodeId: 'title', prop: 'opacity', t: 1.5, value: 100 },
    ] } },
    { tool: 'end_edit', args: { commit: true } },
    { tool: 'save_project', args: {} },
    { tool: 'get_app_state', args: {} },
    { tool: 'render_frame', args: { time: 2.5, maxSize: 640 } },
  );
}
const scriptFile = path.join(here, 'out', 't5-steps.json');
fs.mkdirSync(path.dirname(scriptFile), { recursive: true });
fs.writeFileSync(scriptFile, JSON.stringify(steps, null, 1));
execFileSync(process.execPath, [path.join(here, 'mcp-call.mjs'), 'script', scriptFile, '--save-images', path.join(here, 'out', 't5')], { stdio: 'inherit' });
