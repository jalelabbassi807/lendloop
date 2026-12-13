#!/usr/bin/env node
/**
 * premation-templates — an MCP server for building After Effects-style templates
 * in Premation by CALLING FUNCTIONS with parameters (coordinates, shapes, colours,
 * timing), never by writing code.
 *
 *   Claude Code ──stdio/MCP──▶ this server ──stdio/MCP──▶ bridge/mcp/index.js ──pipe──▶ Premation
 *
 * Every layer is addressed by the `id` you give it (it becomes the layer's name),
 * so calls stay readable and survive restarts. Templates are compositions inside a
 * "pack" project; their editable fields are Premation's Essential Graphics fields.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { Server } from '@modelcontextprotocol/sdk/server/index.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { CallToolRequestSchema, ListToolsRequestSchema } from '@modelcontextprotocol/sdk/types.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const REPO = path.resolve(here, '..', '..');
const OUT_DIR = process.env.PREMATION_TEMPLATE_OUT
  || (process.platform === 'win32' ? 'E:\\AI\\template-pack' : path.join(os.homedir(), 'template-pack'));

// ── connection to Premation's own MCP bridge ─────────────────────────────────
let premation;
async function pm() {
  if (premation) return premation;
  const c = new Client({ name: 'premation-templates', version: '1.0.0' });
  await c.connect(new StdioClientTransport({ command: process.execPath, args: [path.join(REPO, 'bridge', 'mcp', 'index.js')], stderr: 'ignore' }));
  premation = c;
  return c;
}
async function raw(name, args = {}) {
  const r = await (await pm()).callTool({ name, arguments: args }, undefined, { timeout: 600000 });
  return r;
}
const textOf = (r) => (r.content ?? []).filter((x) => x.type === 'text').map((x) => x.text).join('\n');
async function call(name, args = {}) {
  const r = await raw(name, args);
  const text = textOf(r);
  if (r.isError) throw new Error(`${name}: ${text}`);
  return text;
}
/** First balanced {...} or [...] block of a tool's text answer. */
function json(s) {
  const o = s.indexOf('{'), a = s.indexOf('[');
  const start = a >= 0 && (o < 0 || a < o) ? a : o;
  let depth = 0, inStr = false;
  for (let i = start; i >= 0 && i < s.length; i++) {
    const ch = s[i];
    if (inStr) { if (ch === '\\') i++; else if (ch === '"') inStr = false; continue; }
    if (ch === '"') inStr = true;
    else if (ch === '{' || ch === '[') depth++;
    else if ((ch === '}' || ch === ']') && --depth === 0) return JSON.parse(s.slice(start, i + 1));
  }
  throw new Error('No JSON in answer: ' + s.slice(0, 200));
}
/** list_projects answers with a bare array. */
const projectsOf = (v) => (Array.isArray(v) ? v : v.projects ?? []);

// ── scene helpers ────────────────────────────────────────────────────────────
async function layers() {
  return json(await call('describe_scene', { limit: 200 })).layers ?? [];
}
async function layer(id) {
  const l = (await layers()).find((x) => x.name === id);
  if (!l) throw new Error(`No layer "${id}" in this template. Layer ids: ${(await layers()).map((x) => x.name).join(', ') || '(none)'}`);
  return l;
}
async function comps() {
  return json(await call('list_compositions'));
}
async function activeComp() {
  const c = await comps();
  return c.compositions.find((x) => x.id === c.active);
}
async function setTiming(nodeId, start, end) {
  if (start === undefined && end === undefined) return;
  const comp = await activeComp();
  await call('set_layer_timing', { items: [{ nodeId, inSec: start ?? 0, outSec: end ?? comp.durationSeconds }] });
}
const pick = (o, keys) => Object.fromEntries(keys.filter((k) => o[k] !== undefined).map((k) => [k, o[k]]));

// ── built-in icons (100×100, recoloured by `color`) ──────────────────────────
const ICONS = {
  bell: '<path d="M50 8c-15 0-26 12-26 28v18l-9 13v5h70v-5l-9-13V36C76 20 65 8 50 8z"/><circle cx="50" cy="83" r="9"/>',
  play: '<path d="M30 18v64l54-32z"/>',
  star: '<path d="M50 6l13 28 30 4-22 21 6 30-27-15-27 15 6-30L7 38l30-4z"/>',
  check: '<path d="M14 52l12-12 16 16 34-36 12 12-46 48z"/>',
  heart: '<path d="M50 88S10 62 10 36c0-14 10-24 22-24 8 0 14 5 18 11 4-6 10-11 18-11 12 0 22 10 22 24 0 26-40 52-40 52z"/>',
  arrow: '<path d="M10 42h52V22l30 28-30 28V58H10z"/>',
  like: '<path d="M8 44h16v46H8zM30 90h44c6 0 10-4 11-9l7-28c1-6-3-11-9-11H62l3-18c1-8-4-14-11-14L34 40v50z"/>',
  trophy: '<path d="M28 10h44v10h18v10c0 14-10 24-22 26-4 8-10 12-14 13v13h14v8H32v-8h14V69c-4-1-10-5-14-13C20 54 10 44 10 30V20h18zm-10 18v2c0 8 5 14 11 16-1-5-1-11-1-18zm64 0h-10c0 7 0 13-1 18 6-2 11-8 11-16z"/>',
  controller: '<path d="M26 30h48c12 0 20 10 22 24l2 14c1 10-9 16-16 9l-10-11H28L18 77c-7 7-17 1-16-9l2-14c2-14 10-24 22-24zm2 12v8h-8v6h8v8h6v-8h8v-6h-8v-8zm40 4a4 4 0 100 8 4 4 0 000-8zm-8 8a4 4 0 100 8 4 4 0 000-8z"/>',
  subscribe: '<rect x="4" y="20" width="92" height="60" rx="16"/><path d="M40 36v28l24-14z" fill="#FFFFFF"/>',
};

// ── animation presets ────────────────────────────────────────────────────────
const OVERSHOOT = [0.34, 1.56, 0.64, 1];
function keysFor(preset, l, a) {
  const t = a.at ?? 0, d = a.duration ?? 0.5, e = a.easing;
  const dist = a.distance ?? 200;
  const dir = a.direction ?? 'left';
  const dx = { left: -dist, right: dist, up: 0, down: 0 }[dir] ?? 0;
  const dy = { up: -dist, down: dist, left: 0, right: 0 }[dir] ?? 0;
  const op = l.opacity ?? 100;
  const K = (prop, pts) => pts.map(([tt, v, ease, bez]) => ({ nodeId: l.id, prop, t: Math.max(0, tt), value: v, ...(bez ? { easing: 'bezier', bezier: bez } : { easing: ease ?? 'easeInOut' }) }));
  switch (preset) {
    case 'fade_in': return K('opacity', [[t, 0, e ?? 'easeOut'], [t + d, op]]);
    case 'fade_out': return K('opacity', [[t, op, e ?? 'easeIn'], [t + d, 0]]);
    case 'slide_in': return [
      ...(dx ? K('x', [[t, l.x + dx, e ?? 'easeOut'], [t + d, l.x]]) : []),
      ...(dy ? K('y', [[t, l.y + dy, e ?? 'easeOut'], [t + d, l.y]]) : []),
      ...K('opacity', [[t, 0, 'easeOut'], [t + Math.min(d, 0.25), op]])];
    case 'slide_out': return [
      ...(dx ? K('x', [[t, l.x, e ?? 'easeIn'], [t + d, l.x + dx]]) : []),
      ...(dy ? K('y', [[t, l.y, e ?? 'easeIn'], [t + d, l.y + dy]]) : []),
      ...K('opacity', [[t + d - Math.min(d, 0.25), op, 'easeIn'], [t + d, 0]])];
    case 'pop_in': return [...K('scale', [[t, 0, null, OVERSHOOT], [t + d, 1]]), ...K('opacity', [[t, 0, 'easeOut'], [t + Math.min(d, 0.15), op]])];
    case 'pop_out': return [...K('scale', [[t, 1, 'easeIn'], [t + d, 0]]), ...K('opacity', [[t + d * 0.6, op, 'easeIn'], [t + d, 0]])];
    case 'zoom_in': return [...K('scale', [[t, a.from ?? 1.4, e ?? 'easeOut'], [t + d, 1]]), ...K('opacity', [[t, 0, 'easeOut'], [t + Math.min(d, 0.15), op]])];
    case 'grow_x': return K('scaleX', [[t, 0, null, e ? undefined : OVERSHOOT], [t + d, 1]]).map((k) => (e ? { ...k, easing: e } : k));
    case 'grow_y': return K('scaleY', [[t, 0, null, e ? undefined : OVERSHOOT], [t + d, 1]]).map((k) => (e ? { ...k, easing: e } : k));
    case 'shrink_x': return K('scaleX', [[t, 1, e ?? 'easeIn'], [t + d, 0]]);
    case 'shrink_y': return K('scaleY', [[t, 1, e ?? 'easeIn'], [t + d, 0]]);
    case 'pulse': return K('scale', [[t, 1, 'easeOut'], [t + d / 2, a.amount ?? 1.12, 'easeIn'], [t + d, 1]]);
    case 'bounce': { const h = a.distance ?? 40; return K('y', [[t, l.y, 'easeOut'], [t + d * 0.35, l.y - h, 'easeIn'], [t + d * 0.7, l.y, 'easeOut'], [t + d * 0.85, l.y - h * 0.3, 'easeIn'], [t + d, l.y]]); }
    case 'shake': { const s = a.distance ?? 18; const n = 6; return K('x', Array.from({ length: n + 1 }, (_, i) => [t + (d * i) / n, i === n ? l.x : l.x + (i % 2 ? -s : s) * (1 - i / n), 'easeInOut'])); }
    case 'wiggle_rotate': { const s = a.amount ?? 15; const n = 6; return K('rotation', Array.from({ length: n + 1 }, (_, i) => [t + (d * i) / n, i === n ? 0 : (i % 2 ? -s : s) * (1 - i / n), 'easeInOut'])); }
    case 'spin': return K('rotation', [[t, 0, e ?? 'easeInOut'], [t + d, a.amount ?? 360]]);
    default: throw new Error(`Unknown preset "${preset}".`);
  }
}

// ── tool definitions ─────────────────────────────────────────────────────────
const NUM = { type: 'number' };
const STR = { type: 'string' };
const COLOR = { type: 'string', description: 'Hex colour, e.g. #FFCF2E.' };
const TIMING = {
  start: { type: 'number', description: 'Seconds the layer appears (default: template start).' },
  end: { type: 'number', description: 'Seconds the layer disappears (default: template end).' },
};
const ID = { type: 'string', description: 'Your name for this layer, unique in the template. Every later call uses it.' };
const tools = [
  { name: 'tpl_open_pack', description: 'Open a template pack (a Premation project holding several templates) by name, creating it when it does not exist. Call this first.',
    inputSchema: { type: 'object', required: ['name'], properties: { name: STR } } },
  { name: 'tpl_new', description: 'Start a new template (a composition) in the open pack and make it active. Sizes in px, duration in seconds.',
    inputSchema: { type: 'object', required: ['name', 'duration'], properties: { name: STR, duration: NUM, width: { type: 'integer', default: 1920 }, height: { type: 'integer', default: 1080 }, fps: { type: 'number', default: 60 }, background: { ...COLOR, description: 'Preview background colour (exports with alpha ignore it).' } } } },
  { name: 'tpl_select', description: 'Make an existing template in the pack the active one, by name.',
    inputSchema: { type: 'object', required: ['name'], properties: { name: STR } } },
  { name: 'tpl_delete_template', description: 'Delete a template from the open pack, by name (to rebuild it from scratch).',
    inputSchema: { type: 'object', required: ['name'], properties: { name: STR, missingOk: { type: 'boolean', description: 'Do not fail when there is no such template.' } } } },
  { name: 'tpl_list', description: 'List the templates in the open pack (name, size, duration, layers) and the layers of the active one.',
    inputSchema: { type: 'object', properties: {} } },
  { name: 'tpl_background', description: 'Full-frame background at the bottom of the active template: a solid colour (1 colour) or a gradient (2–4 colours).',
    inputSchema: { type: 'object', required: ['id', 'colors'], properties: { id: ID, colors: { type: 'array', minItems: 1, maxItems: 4, items: COLOR }, kind: { type: 'string', enum: ['linear', 'radial'], default: 'linear' }, angle: { type: 'number', description: 'Linear: degrees, 90 = top to bottom.' }, centerX: NUM, centerY: NUM, radius: NUM } } },
  { name: 'tpl_shape', description: 'Add a shape. x/y are the shape CENTRE in px from the top-left of the frame.',
    inputSchema: { type: 'object', required: ['id', 'shape', 'x', 'y', 'width', 'height'], properties: {
      id: ID, shape: { type: 'string', enum: ['rect', 'ellipse', 'line', 'star', 'polygon'] }, x: NUM, y: NUM, width: NUM, height: NUM,
      fill: { ...COLOR, description: 'Hex fill, or "none" for an outline.' }, stroke: COLOR, strokeWidth: NUM, cornerRadius: NUM, rotation: { type: 'number', description: 'Degrees.' },
      opacity: { type: 'number', minimum: 0, maximum: 100 }, points: { type: 'integer', description: 'star / polygon corners.' },
      blendMode: { type: 'string', enum: ['normal', 'add', 'multiply', 'screen', 'overlay'] }, ...TIMING } } },
  { name: 'tpl_text', description: 'Add text. align "left": x is the LEFT edge; "center": x is the centre; "right": x is the right edge. y is the text centre line.',
    inputSchema: { type: 'object', required: ['id', 'text', 'x', 'y'], properties: {
      id: ID, text: STR, x: NUM, y: NUM, font: { type: 'string', default: 'Inter' }, size: { type: 'number', default: 72 }, weight: { type: 'number', default: 800 },
      color: COLOR, align: { type: 'string', enum: ['left', 'center', 'right'], default: 'center' }, tracking: { type: 'number', description: 'Letter spacing in px.' },
      stroke: COLOR, strokeWidth: NUM, rotation: NUM, opacity: { type: 'number', minimum: 0, maximum: 100 }, shadow: { type: 'boolean', description: 'Soft drop shadow.' }, ...TIMING } } },
  { name: 'tpl_icon', description: `Add a built-in icon: ${Object.keys(ICONS).join(', ')}. x/y centre, size in px.`,
    inputSchema: { type: 'object', required: ['id', 'icon', 'x', 'y'], properties: { id: ID, icon: { type: 'string', enum: Object.keys(ICONS) }, x: NUM, y: NUM, size: { type: 'number', default: 100 }, color: COLOR, ...TIMING } } },
  { name: 'tpl_set', description: 'Change a layer: position, size, colours, text, font, rotation, opacity, timing.',
    inputSchema: { type: 'object', required: ['id'], properties: {
      id: ID, x: NUM, y: NUM, width: NUM, height: NUM, fill: COLOR, color: { ...COLOR, description: 'Text colour (same as fill).' }, stroke: COLOR, strokeWidth: NUM, cornerRadius: NUM,
      rotation: NUM, opacity: NUM, text: STR, font: STR, size: NUM, weight: NUM, tracking: NUM, blendMode: STR, ...TIMING } } },
  { name: 'tpl_delete', description: 'Delete layers by id.',
    inputSchema: { type: 'object', required: ['ids'], properties: { ids: { type: 'array', items: STR } } } },
  { name: 'tpl_effect', description: 'Add an effect to a layer (glow, drop-shadow, gaussian-blur, vignette, light-sweep, …) with its params.',
    inputSchema: { type: 'object', required: ['id', 'type'], properties: { id: ID, type: STR, params: { type: 'object' } } } },
  { name: 'tpl_animate', description:
      'Animate a layer with a preset at a time. Presets: fade_in, fade_out, slide_in, slide_out (direction left|right|up|down = where it comes from / goes to, distance px), ' +
      'pop_in, pop_out, zoom_in (from scale), grow_x, grow_y, shrink_x, shrink_y, pulse (amount scale), bounce (distance), shake (distance), wiggle_rotate (amount °), spin (amount °), ' +
      'letters_in (text: letters rise in one by one), typewriter (text: letters appear one by one). Animations start from the layer\'s current position/size.',
    inputSchema: { type: 'object', required: ['id', 'preset', 'at'], properties: {
      id: ID, preset: { type: 'string', enum: ['fade_in', 'fade_out', 'slide_in', 'slide_out', 'pop_in', 'pop_out', 'zoom_in', 'grow_x', 'grow_y', 'shrink_x', 'shrink_y', 'pulse', 'bounce', 'shake', 'wiggle_rotate', 'spin', 'letters_in', 'typewriter'] },
      at: { type: 'number', description: 'Start time, seconds.' }, duration: { type: 'number', default: 0.5 },
      direction: { type: 'string', enum: ['left', 'right', 'up', 'down'] }, distance: NUM, amount: NUM, from: NUM,
      easing: { type: 'string', enum: ['linear', 'easeIn', 'easeOut', 'easeInOut'] } } } },
  { name: 'tpl_keys', description: 'Set keyframes on one property of a layer: x, y, scale, scaleX, scaleY, rotation, opacity.',
    inputSchema: { type: 'object', required: ['id', 'prop', 'keys'], properties: { id: ID, prop: STR, keys: { type: 'array', items: { type: 'object', required: ['t', 'value'], properties: { t: NUM, value: NUM, easing: { type: 'string', enum: ['linear', 'easeIn', 'easeOut', 'easeInOut', 'hold', 'overshoot'] } } } } } } },
  { name: 'tpl_expose', description:
      'Make part of a layer editable by whoever uses the template (Essential Graphics): kind text (the words), color (fill, or stroke with prop "stroke"), font, toggle (show/hide), ' +
      'scale (a size slider). Several layers can share one control with alsoIds.',
    inputSchema: { type: 'object', required: ['id', 'label', 'kind'], properties: {
      id: ID, label: STR, kind: { type: 'string', enum: ['text', 'color', 'font', 'toggle', 'scale'] }, prop: { type: 'string', enum: ['fill', 'stroke'], default: 'fill' },
      group: { type: 'string', description: 'Panel section, e.g. Text, Colours.' }, field: { type: 'string', description: 'Field id (default: the layer id + kind).' },
      alsoIds: { type: 'array', items: STR, description: 'More layers that take the same value.' } } } },
  { name: 'tpl_unexpose', description: 'Remove editable fields from the active template, by field id.',
    inputSchema: { type: 'object', required: ['fields'], properties: { fields: { type: 'array', items: STR } } } },
  { name: 'tpl_preview', description: 'Render one frame of the active template at a time and return the image.',
    inputSchema: { type: 'object', properties: { at: { type: 'number', default: 0 }, size: { type: 'integer', default: 960 } } } },
  { name: 'tpl_filmstrip', description: 'Render evenly spaced frames of the active template as one contact sheet, to judge the motion.',
    inputSchema: { type: 'object', properties: { cells: { type: 'integer', default: 8 } } } },
  { name: 'tpl_save', description: 'Save the pack.', inputSchema: { type: 'object', properties: {} } },
  { name: 'tpl_export', description: `Render the active template to a file in ${OUT_DIR}: mov (ProRes 4444 with transparency, for editors), mp4, or png (one frame at \`at\`).`,
    inputSchema: { type: 'object', properties: { format: { type: 'string', enum: ['mov', 'mp4', 'png'], default: 'mov' }, at: NUM, fileName: STR } } },
];

// ── handlers ─────────────────────────────────────────────────────────────────
const H = {};
const ok = (text) => ({ content: [{ type: 'text', text }] });

H.tpl_open_pack = async ({ name }) => {
  const state = json(await call('get_app_state'));
  if (state.project?.name === name) return ok(`Pack "${name}" is already open.`);
  const list = json(await call('list_projects'));
  const found = projectsOf(list).find((p) => p.name === name);
  if (state.project) await call('save_project').catch(() => {});
  if (found) { await call('open_project', { id: found.id }); return ok(`Opened pack "${name}".`); }
  await call('create_project', { name, width: 1920, height: 1080, fps: 60, durationSeconds: 5 });
  return ok(`Created pack "${name}". Add a template with tpl_new.`);
};

H.tpl_new = async ({ name, duration, width = 1920, height = 1080, fps = 60, background = '#14213D' }) => {
  const before = await comps();
  if (before.compositions.some((c) => c.name === name)) throw new Error(`A template named "${name}" already exists. Use tpl_select.`);
  await call('create_composition', { name, width, height, fps, durationSeconds: duration, background });
  // The empty starter composition a new pack comes with is not a template: drop it.
  const state = json(await call('get_app_state'));
  const starter = before.compositions.find((c) => c.name === state.project?.name && c.layers === 0);
  if (starter) await call('delete_composition', { compIds: [starter.id] }).catch(() => {});
  return ok(`Template "${name}" (${width}×${height}, ${fps} fps, ${duration}s) is active.`);
};

H.tpl_select = async ({ name }) => {
  const c = (await comps()).compositions.find((x) => x.name === name);
  if (!c) throw new Error(`No template "${name}". Templates: ${(await comps()).compositions.map((x) => x.name).join(', ')}`);
  await call('set_active_composition', { compId: c.id });
  return ok(`Template "${name}" is active.`);
};

H.tpl_delete_template = async ({ name, missingOk }) => {
  const c = (await comps()).compositions.find((x) => x.name === name);
  if (!c) { if (missingOk) return ok(`No template "${name}"; nothing to delete.`); throw new Error(`No template "${name}".`); }
  await call('delete_composition', { compIds: [c.id] });
  return ok(`Deleted template "${name}".`);
};

H.tpl_list = async () => {
  const c = await comps();
  const ls = await layers();
  const lines = c.compositions.map((x) => `${x.id === c.active ? '▶' : ' '} ${x.name} — ${x.width}×${x.height}, ${x.durationSeconds}s, ${x.layers} layers`);
  const active = ls.filter((l) => l.parent == null || !ls.some((p) => p.id === l.parent && p.kind === 'null'))
    .map((l) => `  ${l.name} (${l.kind}) at ${Math.round(l.x)},${Math.round(l.y)}${l.width ? ` ${Math.round(l.width)}×${Math.round(l.height ?? 0)}` : ''}${l.text ? ` "${l.text}"` : ''}`);
  return ok(`${lines.join('\n')}\n\nLayers of the active template:\n${active.join('\n') || '  (none)'}`);
};

async function ensureUnique(id) {
  if ((await layers()).some((l) => l.name === id)) throw new Error(`A layer "${id}" already exists in this template. Use tpl_set to change it, or pick another id.`);
}

H.tpl_background = async (a) => {
  await ensureUnique(a.id);
  const comp = await activeComp();
  if (a.colors.length === 1) {
    await call('create_layer', { kind: 'solid', name: a.id, x: comp.width / 2, y: comp.height / 2, width: comp.width, height: comp.height, fill: a.colors[0] });
    await call('reorder_layer', { nodeIds: [(await layer(a.id)).id], position: 'bottom' });
  } else {
    await call('create_gradient', { name: a.id, stops: a.colors, kind: a.kind ?? 'linear', ...pick(a, ['angle', 'centerX', 'centerY', 'radius']), placement: 'bottom' });
  }
  return ok(`Background "${a.id}" added.`);
};

H.tpl_shape = async (a) => {
  await ensureUnique(a.id);
  const base = { kind: 'shape', name: a.id, shape: a.shape, x: a.x, y: a.y, fill: a.fill ?? '#FFFFFF', ...pick(a, ['stroke', 'strokeWidth']) };
  if (a.shape === 'star' || a.shape === 'polygon') Object.assign(base, { outerRadius: Math.max(a.width, a.height) / 2, ...(a.points ? { points: a.points } : {}) });
  else Object.assign(base, { width: a.width, height: a.height });
  await call('create_layer', base);
  const l = await layer(a.id);
  const extra = pick(a, ['cornerRadius', 'rotation', 'opacity', 'blendMode']);
  if (Object.keys(extra).length) await call('update_layer', { nodeId: l.id, ...extra });
  await setTiming(l.id, a.start, a.end);
  return ok(`Shape "${a.id}" (${a.shape}) at ${a.x},${a.y}, ${a.width}×${a.height}.`);
};

H.tpl_text = async (a) => {
  await ensureUnique(a.id);
  await call('create_layer', { kind: 'text', name: a.id, text: a.text, x: a.x, y: a.y, fill: a.color ?? '#FFFFFF', ...pick(a, ['stroke', 'strokeWidth']) });
  const l = await layer(a.id);
  const align = a.align ?? 'center';
  await call('update_layer', {
    nodeId: l.id, fontFamily: a.font ?? 'Inter', fontSize: a.size ?? 72, fontWeight: a.weight ?? 800, x: a.x, y: a.y,
    align, textAnchor: align === 'center' ? 'center' : 'alignment',
    ...(a.tracking !== undefined ? { letterSpacing: a.tracking } : {}), ...pick(a, ['rotation', 'opacity']),
  });
  if (a.shadow) await call('add_effect', { nodeId: l.id, type: 'drop-shadow', params: { color: '#050A18', opacity: 70, distance: 8, softness: 16 } });
  await setTiming(l.id, a.start, a.end);
  return ok(`Text "${a.id}": "${a.text}" at ${a.x},${a.y} (${align}).`);
};

H.tpl_icon = async (a) => {
  await ensureUnique(a.id);
  const size = a.size ?? 100;
  const markup = `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 100 100"><g fill="${a.color ?? '#FFFFFF'}">${ICONS[a.icon]}</g></svg>`;
  await call('import_svg', { name: a.id, markup, x: a.x, y: a.y });
  const l = await layer(a.id);
  await setTiming(l.id, a.start, a.end);
  return ok(`Icon "${a.id}" (${a.icon}) at ${a.x},${a.y}, ${size}px.`);
};

H.tpl_set = async (a) => {
  const l = await layer(a.id);
  const patch = {
    ...pick(a, ['x', 'y', 'width', 'height', 'stroke', 'strokeWidth', 'cornerRadius', 'rotation', 'opacity', 'text', 'blendMode']),
    ...(a.fill || a.color ? { fill: a.fill ?? a.color } : {}),
    ...(a.font ? { fontFamily: a.font } : {}), ...(a.size ? { fontSize: a.size } : {}), ...(a.weight ? { fontWeight: a.weight } : {}),
    ...(a.tracking !== undefined ? { letterSpacing: a.tracking } : {}),
  };
  if (Object.keys(patch).length) await call('update_layer', { nodeId: l.id, ...patch });
  await setTiming(l.id, a.start, a.end);
  return ok(`Updated "${a.id}".`);
};

H.tpl_delete = async ({ ids }) => {
  const ls = await layers();
  const nodeIds = ids.map((id) => { const l = ls.find((x) => x.name === id); if (!l) throw new Error(`No layer "${id}".`); return l.id; });
  await call('delete_layer', { nodeIds });
  return ok(`Deleted ${ids.join(', ')}.`);
};

H.tpl_effect = async ({ id, type, params }) => {
  const l = await layer(id);
  return ok(await call('add_effect', { nodeId: l.id, type, ...(params ? { params } : {}) }));
};

H.tpl_animate = async (a) => {
  const l = await layer(a.id);
  if (a.preset === 'letters_in' || a.preset === 'typewriter') {
    if (l.kind !== 'text') throw new Error(`${a.preset} needs a text layer; "${a.id}" is ${l.kind}.`);
    const t = a.at ?? 0, d = a.duration ?? 0.6;
    await call('text_animator', { nodeId: l.id, basedOn: 'characters', shape: 'square', opacity: 0, ...(a.preset === 'letters_in' ? { y: a.distance ?? 60 } : {}),
      sweep: { fromSec: t, toSec: t + d, fromOffset: 0, toOffset: 100, easing: a.easing ?? (a.preset === 'typewriter' ? 'linear' : 'easeOut') } });
    // Hidden until the reveal starts (the animator alone leaves it visible before `at`).
    if (t > 0) {
      await call('set_keyframes', { keyframes: [
        { nodeId: l.id, prop: 'opacity', t: 0, value: 0, easing: 'hold' },
        { nodeId: l.id, prop: 'opacity', t, value: l.opacity ?? 100, easing: 'hold' }] });
    }
    return ok(`"${a.id}": ${a.preset} from ${t}s over ${d}s.`);
  }
  const keyframes = keysFor(a.preset, l, a);
  await call('set_keyframes', { keyframes });
  return ok(`"${a.id}": ${a.preset} at ${a.at}s over ${a.duration ?? 0.5}s (${keyframes.length} keys).`);
};

H.tpl_keys = async ({ id, prop, keys }) => {
  const l = await layer(id);
  await call('set_keyframes', { keyframes: keys.map((k) => ({ nodeId: l.id, prop, t: k.t, value: k.value, ...(k.easing === 'overshoot' ? { easing: 'bezier', bezier: OVERSHOOT } : { easing: k.easing ?? 'easeInOut' }) })) });
  return ok(`"${id}": ${keys.length} keys on ${prop}.`);
};

H.tpl_expose = async (a) => {
  const ls = await layers();
  const find = (id) => { const l = ls.find((x) => x.name === id); if (!l) throw new Error(`No layer "${id}".`); return l; };
  const l = find(a.id);
  const prop = a.prop ?? 'fill';
  const targetOf = (node) => ({
    text: { nodeId: node.id, componentType: 'Text', prop: 'content' },
    color: { nodeId: node.id, componentType: 'Style', prop },
    font: { nodeId: node.id, componentType: 'Text', prop: 'fontFamily' },
    toggle: { nodeId: node.id, componentType: 'Layer', prop: 'visible' },
    scale: { nodeId: node.id, componentType: 'Transform', prop: 'scale' },
  })[a.kind];
  if (a.kind === 'text' && l.kind !== 'text') throw new Error(`"${a.id}" is not a text layer.`);
  const def = { text: l.text ?? '', color: (prop === 'stroke' ? l.stroke : l.fill) ?? '#FFFFFF', font: l.fontFamily ?? 'Inter', toggle: 1, scale: 1 }[a.kind];
  const field = {
    id: a.field ?? `${a.id}_${a.kind}`, label: a.label, kind: a.kind === 'scale' ? 'number' : a.kind, group: a.group ?? (a.kind === 'color' ? 'Colours' : 'Text'),
    default: typeof def === 'string' && def.startsWith('rgba') ? '#FFFFFF' : def, target: targetOf(l),
    ...(a.kind === 'scale' ? { min: 0.25, max: 3, step: 0.01, displayScale: 100, unit: '%' } : {}),
    ...(a.alsoIds?.length ? { alsoTargets: a.alsoIds.map((id) => targetOf(find(id))) } : {}),
  };
  return ok(await call('set_template_fields', { mode: 'merge', fields: [field] }));
};

H.tpl_unexpose = async ({ fields }) => ok(await call('set_template_fields', { mode: 'remove', removeIds: fields }));

H.tpl_preview = async ({ at = 0, size = 960 }) => {
  const r = await raw('render_frame', { time: at, maxSize: size });
  return { content: r.content, isError: r.isError };
};

H.tpl_filmstrip = async ({ cells = 8 }) => {
  const comp = await activeComp();
  const r = await raw('render_filmstrip', { startSec: 0, endSec: Math.max(0, comp.durationSeconds - 1 / comp.fps), cells });
  return { content: r.content, isError: r.isError };
};

H.tpl_save = async () => ok(await call('save_project'));

/** Where the open pack is saved (the local edition's project id is its path). */
async function packPath() {
  await call('save_project');
  const state = json(await call('get_app_state'));
  const list = json(await call('list_projects'));
  const p = projectsOf(list).find((x) => x.name === state.project?.name);
  if (!p) throw new Error('Could not find the saved pack on disk.');
  return p.id;
}

H.tpl_export = async ({ format = 'mov', at, fileName }) => {
  const comp = await activeComp();
  const file = path.join(OUT_DIR, `${fileName ?? comp.name.replace(/[^\w-]+/g, '-')}.${format}`);
  fs.mkdirSync(OUT_DIR, { recursive: true });
  const project = await packPath();
  const appDir = process.env.PREMATION_APP_DIR || (process.platform === 'win32' ? 'E:\\AI\\premation-dl\\app' : '/home/user/premation-dl/squashfs-root');
  const engine = path.join(appDir, 'resources', 'engine', process.platform === 'win32' ? 'premation-engine.exe' : 'premation-engine');
  const ffmpeg = path.join(appDir, 'resources', 'ffmpeg', process.platform === 'win32' ? 'ffmpeg.exe' : 'ffmpeg');
  const electron = (await import('electron')).default;
  const args = [path.join(REPO, 'dist-electron', 'main.js'), `--user-data-dir=${path.join(os.tmpdir(), 'premation-template-export')}`,
    'render', project, '--comp', comp.id, '--out', file,
    ...(format === 'mov' ? ['--format', 'mov', '--prores', '4444', '--transparent'] : []),
    ...(format === 'png' ? ['--format', 'png', '--range', `${Math.round((at ?? 0) * comp.fps)}-${Math.round((at ?? 0) * comp.fps)}`] : [])];
  const env = { ...process.env, MOTION_EDITION: 'local', PREMATION_AI_PROVIDERS: 'off', PREMATION_ENGINE_PATH: process.env.PREMATION_ENGINE_PATH || engine, FFMPEG_PATH: process.env.FFMPEG_PATH || ffmpeg };
  if (process.platform !== 'win32') args.splice(1, 0, '--no-sandbox');
  const log = await new Promise((resolve, reject) => {
    const p = spawn(electron, args, { env, cwd: REPO });
    let out = '';
    p.stdout.on('data', (d) => { out += d; }); p.stderr.on('data', (d) => { out += d; });
    p.on('error', reject);
    p.on('close', (code) => (code === 0 ? resolve(out) : reject(new Error(`render exited ${code}: ${out.slice(-600)}`))));
  });
  const line = String(log).split(/\r|\n/).reverse().find((x) => x.startsWith('Wrote')) ?? `Wrote ${file}`;
  return ok(line);
};

// ── server ───────────────────────────────────────────────────────────────────
const server = new Server({ name: 'premation-templates', version: '1.0.0' }, { capabilities: { tools: {} } });
server.setRequestHandler(ListToolsRequestSchema, async () => ({ tools }));
server.setRequestHandler(CallToolRequestSchema, async (req) => {
  const fn = H[req.params.name];
  if (!fn) return { content: [{ type: 'text', text: `Unknown tool ${req.params.name}` }], isError: true };
  try {
    return await fn(req.params.arguments ?? {});
  } catch (err) {
    return { content: [{ type: 'text', text: String(err?.message ?? err) }], isError: true };
  }
});
await server.connect(new StdioServerTransport());
