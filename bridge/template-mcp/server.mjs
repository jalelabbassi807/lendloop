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
// Every round trip to Premation is timed (tpl_profile reads and resets it): speed is measured, not guessed.
const PROFILE = new Map();
async function raw(name, args = {}) {
  const t0 = performance.now();
  try { return await (await pm()).callTool({ name, arguments: args }, undefined, { timeout: 600000 }); }
  finally { const p = PROFILE.get(name) ?? { n: 0, ms: 0 }; p.n++; p.ms += performance.now() - t0; PROFILE.set(name, p); }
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
  // The answer may have prose before its JSON, and the prose may itself contain braces ("create_media { assetId }"):
  // try each opening bracket in turn until a balanced span parses.
  let lastErr = null;
  for (let start = s.search(/[{[]/); start >= 0; start = (() => { const r = s.slice(start + 1).search(/[{[]/); return r < 0 ? -1 : start + 1 + r; })()) {
    let depth = 0, inStr = false;
    for (let i = start; i < s.length; i++) {
      const ch = s[i];
      if (inStr) { if (ch === '\\') i++; else if (ch === '"') inStr = false; continue; }
      if (ch === '"') inStr = true;
      else if (ch === '{' || ch === '[') depth++;
      else if ((ch === '}' || ch === ']') && --depth === 0) { try { return JSON.parse(s.slice(start, i + 1)); } catch (e) { lastErr = e; } break; }
    }
  }
  throw new Error('No JSON in answer: ' + s.slice(0, 200) + (lastErr ? ` (${lastErr.message})` : ''));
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
async function setTiming(nodeId, start, end, srcIn) {
  if (start === undefined && end === undefined && srcIn === undefined) return;
  const comp = await activeComp();
  // srcIn: the clip's own time that plays at the bar's start (a trim); startSec = when the clip's frame 0 would play
  await call('set_layer_timing', { items: [{ nodeId, inSec: start ?? 0, outSec: end ?? comp.durationSeconds, ...(srcIn !== undefined ? { startSec: (start ?? 0) - srcIn } : {}) }] });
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
  pin: '<path fill-rule="evenodd" d="M50 6C31 6 16 21 16 40c0 24 34 54 34 54s34-30 34-54C84 21 69 6 50 6zm0 47a13 13 0 1 1 0-26 13 13 0 0 1 0 26z"/>',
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
  // curve 'expo': the named easings become expo curves (fast out, long settle), overshoots become a plain expo settle
  const ex = a.curve === 'expo' ? { easeOut: BEZ.expoOut, easeIn: BEZ.expoIn, easeInOut: BEZ.expoInOut } : null;
  const K = (prop, pts) => pts.map(([tt, v, ease, bez]) => { const b = ex ? (bez === OVERSHOOT ? BEZ.expoOut : bez ?? ex[ease ?? 'easeInOut']) : bez; return { nodeId: l.id, prop, t: Math.max(0, tt), value: v, ...(b ? { easing: 'bezier', bezier: b } : { easing: ease ?? 'easeInOut' }) }; });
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
    // modern entrances: a short rise or a settle from slightly large, on expo
    case 'rise_in': { const h = a.distance ?? Math.max(24, (l.height ?? 100) * 0.4); return [...K('y', [[t, l.y + h, null, BEZ.expoOut], [t + d, l.y]]), ...K('opacity', [[t, 0, 'easeOut'], [t + Math.min(d, 0.2), op]])]; }
    case 'settle_in': return [...K('scale', [[t, a.from ?? 1.06, null, BEZ.expoOut], [t + d, 1]]), ...K('opacity', [[t, 0, 'easeOut'], [t + Math.min(d, 0.25), op]])];
    case 'pop_in': return [...K('scale', [[t, 0, null, OVERSHOOT], [t + d, 1]]), ...K('opacity', [[t, 0, 'easeOut'], [t + Math.min(d, 0.15), op]])];
    case 'pop_out': return [...K('scale', [[t, 1, 'easeIn'], [t + d, 0]]), ...K('opacity', [[t + d * 0.6, op, 'easeIn'], [t + d, 0]])];
    case 'zoom_in': return [...K('scale', [[t, a.from ?? 1.4, e ?? 'easeOut'], [t + d, 1]]), ...K('opacity', [[t, 0, 'easeOut'], [t + Math.min(d, 0.15), op]])];
    case 'grow_x': return K('scaleX', [[t, 0, null, e ? undefined : OVERSHOOT], [t + d, 1]]).map((k) => (e ? { ...k, easing: e } : k));
    case 'grow_y': return K('scaleY', [[t, 0, null, e ? undefined : OVERSHOOT], [t + d, 1]]).map((k) => (e ? { ...k, easing: e } : k));
    case 'shrink_x': return K('scaleX', [[t, 1, e ?? 'easeIn'], [t + d, 0]]);
    case 'shrink_y': return K('scaleY', [[t, 1, e ?? 'easeIn'], [t + d, 0]]);
    case 'pulse': return K('scale', [[t, 1, 'easeOut'], [t + d / 2, a.amount ?? 1.12, 'easeIn'], [t + d, 1]]);
    case 'bounce': { const h = a.distance ?? 40; return K('y', [[t, l.y, 'easeOut'], [t + d * 0.35, l.y - h, 'easeIn'], [t + d * 0.7, l.y, 'easeOut'], [t + d * 0.85, l.y - h * 0.3, 'easeIn'], [t + d, l.y]]); }
    case 'shake': { const s = a.distance ?? 18; const n = 6; return K('x', Array.from({ length: n + 1 }, (_, i) => [t + (d * i) / n, i === 0 || i === n ? l.x : l.x + (i % 2 ? -s : s) * (1 - i / n), 'easeInOut'])); }
    case 'wiggle_rotate': { const s = a.amount ?? 15; const n = 6; const r0 = l.rotation ?? 0; return K('rotation', Array.from({ length: n + 1 }, (_, i) => [t + (d * i) / n, i === 0 || i === n ? r0 : r0 + (i % 2 ? -s : s) * (1 - i / n), 'easeInOut'])); }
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
      id: ID, text: STR, x: NUM, y: NUM, style: { type: 'string', description: 'A saved text style (tpl_text_style); explicit params override it.' }, font: { type: 'string', default: 'Inter' }, size: { type: 'number', default: 72 }, weight: { type: 'number', default: 800 },
      color: COLOR, align: { type: 'string', enum: ['left', 'center', 'right'], default: 'center' }, tracking: { type: 'number', description: 'Letter spacing in px.' },
      stroke: COLOR, strokeWidth: NUM, rotation: NUM, opacity: { type: 'number', minimum: 0, maximum: 100 }, shadow: { type: 'boolean', description: 'Soft drop shadow.' }, ...TIMING } } },
  { name: 'tpl_icon', description: `Add an icon: any of the 2,000+ Lucide line icons (find names with tpl_icons; ISC licence) — drawn as strokes, and with drawAt they DRAW THEMSELVES ON, path by path — or a filled built-in: ${Object.keys(ICONS).join(', ')}. x/y centre, size in px.`,
    inputSchema: { type: 'object', required: ['id', 'icon', 'x', 'y'], properties: { id: ID, icon: STR, x: NUM, y: NUM, size: { type: 'number', default: 100 }, color: COLOR,
      strokeWidth: { type: 'number', default: 2, description: 'Line icons: stroke width in the 24-unit icon grid.' }, fill: { ...COLOR, description: 'Line icons: fill the closed shapes too.' },
      drawAt: { type: 'number', description: 'Line icons: when they start drawing themselves on.' }, drawDuration: { type: 'number', default: 0.8 }, ...TIMING } } },
  { name: 'tpl_icons', description: 'Search the bundled icons (Lucide line icons + the filled built-ins) by name or tag: returns names for tpl_icon.',
    inputSchema: { type: 'object', required: ['search'], properties: { search: STR, limit: { type: 'number', default: 30 } } } },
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
      id: ID, preset: { type: 'string', enum: ['rise_in', 'settle_in', 'fade_in', 'fade_out', 'slide_in', 'slide_out', 'pop_in', 'pop_out', 'zoom_in', 'grow_x', 'grow_y', 'shrink_x', 'shrink_y', 'pulse', 'bounce', 'shake', 'wiggle_rotate', 'spin', 'letters_in', 'typewriter'] },
      at: { type: 'number', description: 'Start time, seconds.' }, duration: { type: 'number', default: 0.5 },
      direction: { type: 'string', enum: ['left', 'right', 'up', 'down'] }, distance: NUM, amount: NUM, from: NUM,
      easing: { type: 'string', enum: ['linear', 'easeIn', 'easeOut', 'easeInOut'] }, curve: { type: 'string', enum: ['expo'], description: 'expo: fast out, long settle (current motion design); overshoots become a plain settle.' } } } },
  { name: 'tpl_keys', description: 'Set keyframes on one property of a layer: x, y, scale, scaleX, scaleY, rotation, opacity.',
    inputSchema: { type: 'object', required: ['id', 'prop', 'keys'], properties: { id: ID, prop: STR, keys: { type: 'array', items: { type: 'object', required: ['t', 'value'], properties: { t: NUM, value: NUM, easing: { type: 'string', enum: ['linear', 'easeIn', 'easeOut', 'easeInOut', 'hold', 'overshoot', 'expoOut', 'expoIn', 'expoInOut', 'quartOut', 'quartInOut', 'smooth'] } } } } } } },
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
  { name: 'tpl_export', description: `Render the active template to a file in ${OUT_DIR}: mov (ProRes 4444 with transparency, for editors), mp4, webm, gif, or png (one frame at \`at\`).`,
    inputSchema: { type: 'object', properties: { format: { type: 'string', enum: ['mov', 'mp4', 'webm', 'gif', 'png'], default: 'mov' }, at: NUM, fileName: STR } } },
];

const ANCHORS = ['top_left', 'top', 'top_right', 'left', 'center', 'right', 'bottom_left', 'bottom', 'bottom_right'];
tools.push(
  { name: 'tpl_palette', description: 'Save named brand colours. Afterwards ANY colour parameter accepts "$name" (e.g. "$yellow"). Kept across sessions.',
    inputSchema: { type: 'object', required: ['colors'], properties: { colors: { type: 'object', description: 'name → hex, e.g. {"yellow":"#FFCF2E","navy":"#14213D"}', additionalProperties: COLOR } } } },
  { name: 'tpl_text_style', description: 'Save a named text style (font, size, weight, tracking, colour) for tpl_text\'s `style`. Kept across sessions.',
    inputSchema: { type: 'object', required: ['name'], properties: { name: STR, font: STR, size: NUM, weight: NUM, tracking: NUM, color: COLOR, stroke: COLOR, strokeWidth: NUM, shadow: { type: 'boolean' } } } },
  { name: 'tpl_library', description: 'Show the saved palette colours and text styles.', inputSchema: { type: 'object', properties: {} } },
  { name: 'tpl_place', description: 'Move a layer so its visible box sits at a frame position (top_left … bottom_right, center), `margin` px from the edges. Keyframed motion moves with it.',
    inputSchema: { type: 'object', required: ['id', 'anchor'], properties: { id: ID, anchor: { type: 'string', enum: ANCHORS }, margin: { type: 'number', default: 80 }, marginX: NUM, marginY: NUM } } },
  { name: 'tpl_align', description: 'Align layers\' visible boxes: edge left|center|right (horizontal) or top|middle|bottom (vertical), to the frame or to another layer (`to`).',
    inputSchema: { type: 'object', required: ['ids', 'edge'], properties: { ids: { type: 'array', items: STR }, edge: { type: 'string', enum: ['left', 'center', 'right', 'top', 'middle', 'bottom', 'below', 'above', 'left_of', 'right_of'], description: 'below / above / left_of / right_of: sit next to `to` (centred on it), `gap` px away.' }, to: { type: 'string', description: '"frame" (default) or a layer id.' }, gap: { type: 'number', default: 0 } } } },
  { name: 'tpl_distribute', description: 'Space layers evenly along x or y, in the order given: with `gap` px between boxes, or spread between the first and last.',
    inputSchema: { type: 'object', required: ['ids', 'axis'], properties: { ids: { type: 'array', minItems: 2, items: STR }, axis: { type: 'string', enum: ['x', 'y'] }, gap: NUM } } },
  { name: 'tpl_order', description: 'Change stacking: front, back, or above / below another layer.',
    inputSchema: { type: 'object', required: ['id', 'position'], properties: { id: ID, position: { type: 'string', enum: ['front', 'back', 'above', 'below'] }, relativeTo: STR } } },
  { name: 'tpl_group', description: 'Group layers under a new invisible parent, so animating the group moves/scales/rotates them together.',
    inputSchema: { type: 'object', required: ['id', 'children'], properties: { id: ID, children: { type: 'array', items: STR }, x: NUM, y: NUM } } },
  { name: 'tpl_stagger', description: 'Run one animation preset on several layers, each starting `step` seconds after the previous.',
    inputSchema: { type: 'object', required: ['ids', 'preset', 'at'], properties: { ids: { type: 'array', items: STR }, preset: STR, at: NUM, step: { type: 'number', default: 0.08 }, duration: NUM, direction: { type: 'string', enum: ['left', 'right', 'up', 'down'] }, distance: NUM, amount: NUM, easing: STR } } },
  { name: 'tpl_loop', description: 'Continuous motion for the whole template: float (up/down), sway (rock), spin, pulse (breathe), wiggle (jitter), blink. speed = cycles per second, amount = px / degrees / scale fraction.',
    inputSchema: { type: 'object', required: ['id', 'motion'], properties: { id: ID, motion: { type: 'string', enum: ['float', 'sway', 'spin', 'spin_y', 'spin_x', 'turntable', 'pulse', 'wiggle', 'blink', 'none'] }, speed: { type: 'number', default: 0.5 }, amount: NUM } } },
  { name: 'tpl_reveal', description: 'Reveal a layer with an animated mask: wipe_right (left→right), wipe_left, wipe_down, wipe_up, iris (circle opening), or the reverse to hide (hide:true).',
    inputSchema: { type: 'object', required: ['id', 'style', 'at'], properties: { id: ID, style: { type: 'string', enum: ['wipe_right', 'wipe_left', 'wipe_down', 'wipe_up', 'iris'] }, at: NUM, duration: { type: 'number', default: 0.5 }, feather: { type: 'number', default: 0 }, hide: { type: 'boolean' } } } },
  { name: 'tpl_line', description: 'A straight line from (x1,y1) to (x2,y2) that can draw itself on (draw: at / duration).',
    inputSchema: { type: 'object', required: ['id', 'x1', 'y1', 'x2', 'y2'], properties: { id: ID, x1: NUM, y1: NUM, x2: NUM, y2: NUM, color: COLOR, width: { type: 'number', default: 6 }, cap: { type: 'string', enum: ['butt', 'round', 'square'], default: 'round' }, drawAt: NUM, drawDuration: { type: 'number', default: 0.5 }, ...TIMING } } },
  { name: 'tpl_style', description: 'Layer style: shadow, inner_shadow, glow, inner_glow, outline (stroke around text/shapes), bevel, color_overlay, gradient_overlay, satin, glass.',
    inputSchema: { type: 'object', required: ['id', 'style'], properties: { id: ID, style: { type: 'string', enum: ['shadow', 'inner_shadow', 'glow', 'inner_glow', 'outline', 'bevel', 'color_overlay', 'gradient_overlay', 'satin', 'glass'] }, color: COLOR, size: NUM, opacity: { type: 'number', minimum: 0, maximum: 1 }, distance: NUM, angle: NUM, spread: NUM } } },
  { name: 'tpl_repeat', description: 'Repeat a SHAPE: copies, each offset by offsetX/offsetY px, rotation °, scale; opacity fading from startOpacity to endOpacity %. A ring: rotation = 360/copies with anchorX set.',
    inputSchema: { type: 'object', required: ['id', 'copies'], properties: { id: ID, copies: NUM, offsetX: NUM, offsetY: NUM, rotation: NUM, scale: NUM, anchorX: NUM, anchorY: NUM, startOpacity: NUM, endOpacity: NUM } } },
  { name: 'tpl_camera', description: 'A 3D camera move over the template: push_in, pull_out, drift_parallax, whip_pan, handheld_float, orbit_reveal, crash_zoom, crane_down, shake, dolly_zoom, tilt_reveal, arc_around. Backgrounds stay flat behind the scene; keep2d lists other layers to keep flat (overlay text, UI).',
    inputSchema: { type: 'object', required: ['move'], properties: { keep2d: { type: 'array', items: STR }, move: { type: 'string', enum: ['push_in', 'pull_out', 'push_in_slow', 'crash_zoom', 'drift_parallax', 'whip_pan', 'handheld_float', 'orbit_reveal', 'pull_back_reveal', 'crane_down', 'dolly_zoom', 'tilt_reveal', 'arc_around', 'shake'] }, at: NUM, duration: NUM, style: { type: 'string', enum: ['premium', 'minimal', 'bold', 'playful', 'cyberpunk'] } } } },
  { name: 'tpl_motion_blur', description: 'Motion blur on (or off) for the template; optional layers to opt in.',
    inputSchema: { type: 'object', required: ['on'], properties: { on: { type: 'boolean' }, ids: { type: 'array', items: STR }, shutterAngle: { type: 'number', default: 180 } } } },
  { name: 'tpl_fields', description: 'List the active template\'s editable fields (id, label, kind, default).', inputSchema: { type: 'object', properties: {} } },
  { name: 'tpl_fill', description: 'Fill the template\'s editable fields with values (by field id or label), as a user of the template would.',
    inputSchema: { type: 'object', required: ['values'], properties: { values: { type: 'object', description: 'field id or label → value (text, hex colour, font name, 1/0 for toggles, scale multiplier).' } } } },
  { name: 'tpl_reset', description: 'Put every editable field back to its default value.', inputSchema: { type: 'object', properties: {} } },
  { name: 'tpl_batch', description: 'Render one file per row of values (like After Effects data-driven templates): each row fills the fields, exports, then the template is reset.',
    inputSchema: { type: 'object', required: ['rows'], properties: { rows: { type: 'array', maxItems: 100, items: { type: 'object', required: ['values'], properties: { values: { type: 'object' }, fileName: STR } } }, format: { type: 'string', enum: ['mov', 'mp4', 'webm', 'gif', 'png'], default: 'mp4' }, at: NUM } } },
);

tools.push(
  { name: 'tpl_media_slot', description:
      'A MEDIA SLOT: a box (x/y centre, width × height) where whoever uses the template drops their own video or picture. ' +
      'fit: cover fills the box and crops (default), contain shows the whole clip, native keeps its pixel size. ' +
      '`label` also makes it an editable field. `placeholder` draws a frame behind it, so the empty slot shows in previews.',
    inputSchema: { type: 'object', required: ['id', 'x', 'y', 'width', 'height'], properties: {
      id: ID, x: NUM, y: NUM, width: NUM, height: NUM, fit: { type: 'string', enum: ['cover', 'contain', 'native'], default: 'cover' },
      label: { type: 'string', description: 'Field label, e.g. "Gameplay clip".' }, shape: { type: 'string', enum: ['rect', 'circle'], default: 'rect', description: 'circle: an ellipse mask (an avatar).' },
      placeholder: { ...COLOR, description: 'Colour of a frame drawn behind the slot (omit for none).' },
      media: { type: 'string', description: 'Fill it now with an imported clip / picture (name, path or asset id).' }, in: { type: 'number', description: 'Video: the clip time (s) that plays when the slot starts — a trim.' }, ...TIMING } } },
  { name: 'tpl_import', description: 'Bring video / image / audio files into the pack by full path, so slots can use them. Premation asks the user to Allow once per call: import everything you need in ONE call.',
    inputSchema: { type: 'object', required: ['paths'], properties: { paths: { type: 'array', minItems: 1, maxItems: 20, items: STR } } } },
  { name: 'tpl_media', description: 'Put an imported clip or picture into a media slot. `media` = the file name (as imported), its path, or its asset id.',
    inputSchema: { type: 'object', required: ['id', 'media'], properties: { id: ID, media: STR } } },
);

const POINTS = ['center', 'left', 'right', 'top', 'bottom', 'top_left', 'top_right', 'bottom_left', 'bottom_right'];
tools.push(
  { name: 'tpl_fit_text', description: 'Shrink a text layer\'s font so it fits maxWidth (and maxHeight) px. keep:true (default) re-applies it every time the template is filled, so long names never overflow.',
    inputSchema: { type: 'object', required: ['id', 'maxWidth'], properties: { id: ID, maxWidth: NUM, maxHeight: NUM, minSize: { type: 'number', default: 12 }, maxSize: { type: 'number', description: 'Grow back up to this size when the text gets shorter (default: the current size).' }, keep: { type: 'boolean', default: true } } } },
  { name: 'tpl_fit_box', description: 'Resize a shape around a text layer: the text\'s width/height plus padding, centred on the text (a pill that grows with its label). keep:true re-applies it on every fill.',
    inputSchema: { type: 'object', required: ['box', 'text'], properties: { box: { type: 'string', description: 'The shape layer id.' }, text: { type: 'string', description: 'The text layer id.' }, padX: { type: 'number', default: 40 }, padY: { type: 'number', default: 20 }, minWidth: NUM, axis: { type: 'string', enum: ['both', 'x', 'y'], default: 'x' }, keep: { type: 'boolean', default: true } } } },
  { name: 'tpl_anchor', description: 'Move a layer\'s anchor (the point it scales / rotates around) without moving it: center, left, right, top, bottom, top_left … So grow_x from the left edge, or spin around a corner.',
    inputSchema: { type: 'object', required: ['id', 'point'], properties: { id: ID, point: { type: 'string', enum: POINTS } } } },
  { name: 'tpl_progress_bar', description: 'A progress bar: a track and a fill that grows from the left edge, from `from`% to `to`% between at and at+duration.',
    inputSchema: { type: 'object', required: ['id', 'x', 'y', 'width', 'height'], properties: { id: ID, x: NUM, y: NUM, width: NUM, height: NUM, track: COLOR, fill: COLOR, cornerRadius: NUM, from: { type: 'number', default: 0 }, to: { type: 'number', default: 100 }, at: { type: 'number', default: 0 }, duration: { type: 'number', default: 1 }, easing: STR, ...TIMING } } },
  { name: 'tpl_particles', description: 'Full-frame particles over everything below: snow, rain, bubbles, sparkles (glints on bright areas), stars, confetti (a burst from x/y).',
    inputSchema: { type: 'object', required: ['id', 'kind'], properties: { id: ID, kind: { type: 'string', enum: ['snow', 'rain', 'bubbles', 'sparkles', 'stars', 'confetti'] }, color: COLOR, amount: { type: 'number', description: '0–100.' }, size: NUM, x: NUM, y: NUM, ...TIMING } } },
  { name: 'tpl_burst', description: 'A radial burst accent (a ring of rays / a particle fan) at x/y.',
    inputSchema: { type: 'object', required: ['id', 'x', 'y'], properties: { id: ID, x: NUM, y: NUM, count: { type: 'integer', minimum: 4, maximum: 16, default: 10 }, style: { type: 'string', enum: ['premium', 'minimal', 'bold', 'playful', 'cyberpunk'] } } } },
  { name: 'tpl_wipe', description: 'A full-frame transition built from shapes, covering the frame at at+duration/2: bars (diagonal stripes), slide (one panel), circle (grows from the centre). Colours in order.',
    inputSchema: { type: 'object', required: ['id', 'style', 'at'], properties: { id: ID, style: { type: 'string', enum: ['bars', 'slide', 'circle'] }, at: NUM, duration: { type: 'number', default: 1 }, colors: { type: 'array', items: COLOR }, direction: { type: 'string', enum: ['left', 'right', 'up', 'down'], default: 'right' } } } },
  { name: 'tpl_sounds', description: 'List the built-in sound effects (whooshes, clicks, impacts, risers…).', inputSchema: { type: 'object', properties: {} } },
  { name: 'tpl_sfx', description: 'Add a built-in sound effect at a time (id from tpl_sounds, e.g. sfx-whoosh).',
    inputSchema: { type: 'object', required: ['at'], properties: { sound: STR, media: { type: 'string', description: 'Or an imported sound file (name / path / asset id) instead of a built-in id.' }, at: NUM, level: { type: 'number', description: 'dB, 0 = as is.' } } } },
  { name: 'tpl_music', description: 'Put an imported music track under the template (trim with in, fades, level) and get its beat grid from Premation\'s own beat tracker: bpm, confidence, beat and onset times in template seconds — cut on them.',
    inputSchema: { type: 'object', required: ['media'], properties: { id: ID, media: STR, at: { type: 'number', default: 0 }, in: { type: 'number', default: 0 }, duration: NUM, level: NUM, fadeIn: NUM, fadeOut: NUM, analyse: { type: 'boolean', default: true, description: 'false: place only (the analysis is cached per track anyway).' }, duck: { type: 'array', items: NUM, description: 'Times (s) of big hits: the music dips under each.' }, duckDb: { type: 'number', default: -5 } } } },
  { name: 'tpl_info', description: 'Everything about one layer: kind, position, size, colours, text, and its keyframes.',
    inputSchema: { type: 'object', required: ['id'], properties: { id: ID } } },
  { name: 'tpl_shift_time', description: 'Move all of a layer\'s keyframes earlier or later by `by` seconds (retime without rebuilding).',
    inputSchema: { type: 'object', required: ['ids', 'by'], properties: { ids: { type: 'array', items: STR }, by: NUM } } },
  { name: 'tpl_clear', description: 'Remove a layer\'s keyframes (all, or only `props`) and its loops.',
    inputSchema: { type: 'object', required: ['id'], properties: { id: ID, props: { type: 'array', items: STR } } } },
  { name: 'tpl_copy_style', description: 'Copy fill, stroke, corner radius and font settings from one layer to others.',
    inputSchema: { type: 'object', required: ['from', 'to'], properties: { from: STR, to: { type: 'array', items: STR } } } },
  { name: 'tpl_duration', description: 'Change the active template\'s length in seconds.',
    inputSchema: { type: 'object', required: ['seconds'], properties: { seconds: NUM } } },
);

const TEXT_FX = ['words_in', 'lines_in', 'blur_in', 'scale_letters', 'rotate_letters', 'skew_in', 'tracking_in', 'scramble', 'wave', 'color_sweep', 'outline_fill'];
const BADGES = ['ribbon', 'speech_bubble', 'starburst', 'tag', 'arrow', 'hexagon', 'chevron', 'shield', 'circle', 'pill'];
const CURVES = ['linear', 'easeIn', 'easeOut', 'easeInOut', 'hold', 'overshoot', 'snappy', 'smooth', 'anticipate'];
tools.push(
  { name: 'tpl_text_fx', description:
      'Animate the letters / words / lines of a text layer: words_in, lines_in, blur_in, scale_letters, rotate_letters, skew_in, tracking_in (letters close up), ' +
      'scramble (decode effect), wave (a ripple through the text), color_sweep (a colour passes through), outline_fill (outline first, fill after).',
    inputSchema: { type: 'object', required: ['id', 'effect', 'at'], properties: { id: ID, effect: { type: 'string', enum: TEXT_FX }, at: NUM, duration: { type: 'number', default: 0.6 }, color: COLOR, amount: { type: 'number', description: 'Strength: px for wave / tracking, degrees for rotate, blur px…' } } } },
  { name: 'tpl_badge', description: `A ready-made badge shape: ${BADGES.join(', ')}. Optional text on it (its layer is "<id> text").`,
    inputSchema: { type: 'object', required: ['id', 'kind', 'x', 'y', 'width', 'height'], properties: { id: ID, kind: { type: 'string', enum: BADGES }, x: NUM, y: NUM, width: NUM, height: NUM, color: COLOR, stroke: COLOR, strokeWidth: NUM, text: STR, textColor: COLOR, size: NUM, weight: NUM, rotation: NUM, ...TIMING } } },
  { name: 'tpl_grid', description: 'Arrange layers in a grid: `columns` per row, starting at the top-left x/y, gapX/gapY px between cells (cells are as big as the biggest layer).',
    inputSchema: { type: 'object', required: ['ids', 'columns', 'x', 'y'], properties: { ids: { type: 'array', items: STR }, columns: { type: 'integer', minimum: 1 }, x: NUM, y: NUM, gapX: { type: 'number', default: 40 }, gapY: { type: 'number', default: 40 } } } },
  { name: 'tpl_recolor', description: 'Swap a colour everywhere in the active template (fills and strokes): re-theme a template in one call.',
    inputSchema: { type: 'object', required: ['from', 'to'], properties: { from: COLOR, to: COLOR } } },
  { name: 'tpl_bulk_set', description: 'Apply the same changes (like tpl_set) to many layers at once.',
    inputSchema: { type: 'object', required: ['ids', 'props'], properties: { ids: { type: 'array', items: STR }, props: { type: 'object', description: 'Any tpl_set parameters: x, y, fill, color, opacity, size, font, start, end…' } } } },
  { name: 'tpl_visibility', description: 'Show or hide layers.',
    inputSchema: { type: 'object', required: ['ids', 'visible'], properties: { ids: { type: 'array', items: STR }, visible: { type: 'boolean' } } } },
  { name: 'tpl_timeline', description: 'Timing overview of the active template: each layer and when its animation starts and ends.', inputSchema: { type: 'object', properties: {} } },
  { name: 'tpl_easing', description: `Change the easing of a layer\'s existing keyframes (all props, or \`prop\`): ${CURVES.join(', ')}.`,
    inputSchema: { type: 'object', required: ['id', 'easing'], properties: { id: ID, easing: { type: 'string', enum: CURVES }, prop: STR } } },
  { name: 'tpl_duplicate', description: 'Copy a shape or text layer (with its keyframes) as newId, offset by dx/dy px and shifted by dt seconds.',
    inputSchema: { type: 'object', required: ['id', 'newId'], properties: { id: ID, newId: STR, dx: { type: 'number', default: 0 }, dy: { type: 'number', default: 0 }, dt: { type: 'number', default: 0 } } } },
  { name: 'tpl_counter', description: 'A number that counts from `from` to `to` (score, views, subscribers) at x/y.',
    inputSchema: { type: 'object', required: ['id', 'from', 'to', 'x', 'y'], properties: { id: ID, from: NUM, to: NUM, x: NUM, y: NUM, at: { type: 'number', default: 0 }, duration: { type: 'number', default: 1.5 }, size: { type: 'number', default: 120 }, color: COLOR, decimals: { type: 'integer', default: 0 }, commas: { type: 'boolean', default: true }, font: { type: 'string', description: 'A font family: the counter is then real text in that font (one text layer driven by an expression).' }, ease: { type: 'string', enum: ['out', 'linear'], description: 'Font counters: out (fast then settling, default) or linear (a countdown).' }, weight: NUM, ...TIMING } } },
);

// ── saved library: palette colours and text styles ──────────────────────────
const LIB_FILE = path.join(OUT_DIR, 'template-library.json');
function lib() {
  try { return { palette: {}, styles: {}, align: {}, fits: {}, ...JSON.parse(fs.readFileSync(LIB_FILE, 'utf8')) }; } catch { return { palette: {}, styles: {}, align: {}, fits: {} }; }
}
function saveLib(l) { fs.mkdirSync(OUT_DIR, { recursive: true }); fs.writeFileSync(LIB_FILE, JSON.stringify(l, null, 2)); }
/** Colour parameters ("$name" there means a palette colour); text such as "$49" is left alone. */
const COLOR_KEYS = new Set(['fill', 'stroke', 'color', 'textColor', 'bar', 'track', 'divider', 'placeholder', 'bulletColor', 'labelColor',
  'shadows', 'highlights', 'background', 'primary', 'secondary', 'dark', 'light', 'axis', 'from', 'to', 'colors']);
function resolveColors(v, palette, key, inColors) {
  if (typeof v === 'string' && v.startsWith('$') && (inColors || COLOR_KEYS.has(key))) {
    const c = palette[v.slice(1)];
    if (!c) throw new Error(`No palette colour "${v}". Saved: ${Object.keys(palette).map((k) => '$' + k).join(', ') || '(none — use tpl_palette)'}`);
    return c;
  }
  if (Array.isArray(v)) return v.map((x) => resolveColors(x, palette, key, inColors || key === 'colors'));
  if (v && typeof v === 'object') return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, resolveColors(x, palette, k, key === 'colors')]));
  return v;
}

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
  TYPE = null; // a new template starts without a type style
  const before = await comps();
  if (before.compositions.some((c) => c.name === name)) throw new Error(`A template named "${name}" already exists. Use tpl_select.`);
  await call('create_composition', { name, width, height, fps, durationSeconds: duration, background });
  // The empty starter composition a new pack comes with is not a template: drop it.
  const state = json(await call('get_app_state'));
  const starter = before.compositions.find((c) => c.name === state.project?.name && c.layers === 0);
  if (starter) await call('delete_composition', { compIds: [starter.id] }).catch(() => {});
  // A template rebuilt under an old name starts without the old one's kept-flat and kept-depth lists.
  { const L = lib(), k = `${state.project?.name}/${name}`; let changed = false;
    for (const m of ['flat', 'depth']) if (L[m]?.[k]) { delete L[m][k]; changed = true; }
    if (changed) saveLib(L); }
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
  // Forget what the library kept for it (fit rules, alignment, flat layers, picture imports): a new template of the same name starts clean.
  const state = json(await call('get_app_state')), key = `${state.project?.name}/${name}`, L = lib();
  for (const k of ['fits', 'flat', 'imports']) if (L[k]?.[key]) delete L[k][key];
  for (const k of Object.keys(L.align ?? {})) if (k.startsWith(key + '/')) delete L.align[k];
  saveLib(L);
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
  await markFlat(a.id);
  return ok(`Background "${a.id}" added.`);
};

H.tpl_shape = async (a) => {
  await ensureUnique(a.id);
  const base = { kind: 'shape', name: a.id, shape: a.shape, x: a.x, y: a.y, fill: a.fill ?? '#FFFFFF', ...pick(a, ['stroke', 'strokeWidth']) };
  if (a.shape === 'star' || a.shape === 'polygon') Object.assign(base, { outerRadius: Math.max(a.width, a.height) / 2, ...(a.points ? { points: a.points } : {}) });
  else Object.assign(base, { width: a.width, height: a.height });
  await call('create_layer', base);
  const l = await layer(a.id);
  const L = lib(); L.shapes = L.shapes ?? {}; L.shapes[await layerKey(a.id)] = { shape: a.shape, cornerRadius: a.cornerRadius, points: a.points, stroke: a.stroke, strokeWidth: a.strokeWidth }; saveLib(L);
  const extra = pick(a, ['cornerRadius', 'rotation', 'opacity', 'blendMode']);
  if (Object.keys(extra).length) await call('update_layer', { nodeId: l.id, ...extra });
  await setTiming(l.id, a.start, a.end);
  return ok(`Shape "${a.id}" (${a.shape}) at ${a.x},${a.y}, ${a.width}×${a.height}.`);
};

// The type style of the template being built (tpl_type_style): the faces a text gets when its call names no font —
// so every tool that draws text (badges, bullets, charts, titles) follows the template's style, not Inter.
let TYPE = null;
let resolveTypeFn = null;
H.tpl_type_style = async (a) => {
  const D = await import('./director.mjs'); resolveTypeFn = D.resolveType;
  const comp = await activeComp();
  const t = a.display && a.text ? { style: a.style, display: a.display, text: a.text, upper: a.upper } : D.typeFor(a.style, D.rng(a.seed ?? comp.name));
  TYPE = { ...t, big: a.big ?? Math.round(Math.min(comp.width, comp.height) * 0.055) };
  return ok(`Type style ${TYPE.style ?? 'custom'}: headlines in ${TYPE.display.font} ${TYPE.display.weight}, text in ${TYPE.text.font} ${TYPE.text.weight} (headline = ${TYPE.big}px and up).`);
};
H.tpl_text = async (args) => {
  const st = args.style ? lib().styles[args.style] : undefined;
  if (args.style && !st) throw new Error(`No text style "${args.style}". Saved: ${Object.keys(lib().styles).join(', ') || '(none — use tpl_text_style)'}`);
  const a = { ...(st ?? {}), ...args };
  if (!a.font && TYPE && resolveTypeFn) { const ty = resolveTypeFn(TYPE, a.size ?? 72, a.weight ?? 800); a.font = ty.font; a.weight = ty.weight; if (a.tracking === undefined && ty.tracking) a.tracking = ty.tracking; }
  await ensureUnique(a.id);
  const L = lib(), lk = await layerKey(a.id); L.align[lk] = a.align ?? 'center';
  // valign 'caps': y is where the CAPITALS are centred (text in a bar, a badge, a button) — placed with the real font metrics, kept after any re-fit
  if (a.valign === 'caps') { (L.capCentre ??= {})[lk] = a.y; try { a.y = (await fontMetrics()).yForCapCentre(a.y, { font: a.font ?? 'Inter', weight: a.weight ?? 800, size: a.size ?? 72, align: a.align ?? 'center' }); } catch { /* unknown font: as given */ } }
  saveLib(L);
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

// The Lucide line icons (bridge/template-mcp/icons/lucide.json, ISC: LUCIDE-LICENSE.txt), loaded on first use.
let LUCIDE = null;
const lucide = () => (LUCIDE ??= JSON.parse(fs.readFileSync(path.join(here, 'icons', 'lucide.json'), 'utf8')).icons);
const iconSearch = (q, limit = 30) => { const w = String(q).toLowerCase().split(/[\s,]+/).filter(Boolean), L = lucide();
  const score = (name, tags) => w.reduce((s, t) => s + (name === t ? 6 : name.startsWith(t) ? 4 : name.includes(t) ? 3 : tags.some((g) => g === t) ? 2 : tags.some((g) => g.includes(t)) ? 1 : 0), 0);
  return [...Object.keys(ICONS).map((n) => [n, score(n, [])]), ...Object.entries(L).map(([n, v]) => [n, score(n, v.tags)])].filter(([, s]) => s > 0).sort((p, q) => q[1] - p[1] || p[0].length - q[0].length).slice(0, limit).map(([n]) => n); };
H.tpl_icons = async ({ search, limit = 30 }) => { const r = iconSearch(search, limit); return ok(r.length ? `${r.length} icon(s) for "${search}": ${r.join(', ')}` : `No icon for "${search}".`); };
H.tpl_icon = async (a) => {
  if (!ICONS[a.icon] && lucide()[a.icon]) {
    // a Lucide line icon: strokes in the 24-unit grid, scaled to size; with drawAt, every path draws itself on (trim paths)
    await ensureUnique(a.id);
    const size = a.size ?? 100, col = a.color ?? '#FFFFFF', sw = a.strokeWidth ?? 2;
    const markup = `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 24 24"><g fill="${a.fill ?? 'none'}" stroke="${col}" stroke-width="${sw}" stroke-linecap="round" stroke-linejoin="round">${lucide()[a.icon].svg}</g></svg>`;
    await call('import_svg', { name: a.id, markup, x: a.x, y: a.y });
    let l = await layer(a.id);
    if (a.drawAt !== undefined) {
      const r = await raw('set_trim_path', { nodeId: l.id, start: 0, end: 0, convertSvg: true }), text = textOf(r);
      if (!r.isError) {
        const d = json(text), t0 = a.drawAt, dd = a.drawDuration ?? 0.8, n = d.trims.length, step = n > 1 ? (dd * 0.45) / (n - 1) : 0, each = dd - step * (n - 1);
        await call('update_layer', { nodeId: d.groupId, name: a.id }).catch(() => {});
        // the conversion does not keep the SVG's display size: scale the group so its ink matches what the icon draws at `size` (measured with resvg)
        try { const { Resvg } = await import('@resvg/resvg-js'), img = new Resvg(markup).render(), px = img.pixels, w = img.width, h = img.height; let x0 = w, x1 = -1, y0 = h, y1 = -1;
          for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (px[(y * w + x) * 4 + 3] > 8) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
          const g = (await layers()).find((x) => x.name === a.id), want = Math.max(x1 - x0 + 1, y1 - y0 + 1), got = Math.max(g?.width ?? 0, g?.height ?? 0);
          if (want > 0 && got > 0 && Math.abs(want / got - 1) > 0.02) await call('update_layer', { nodeId: d.groupId, scaleX: +(want / got).toFixed(4), scaleY: +(want / got).toFixed(4) }); } catch { /* keep the converted size */ }
        await call('set_keyframes', { keyframes: d.trims.flatMap((tr, i) => [{ nodeId: tr.nodeId, prop: `pathop.${tr.opId}.end`, t: +(t0 + i * step).toFixed(3), value: 0, easing: 'easeInOut' }, { nodeId: tr.nodeId, prop: `pathop.${tr.opId}.end`, t: +(t0 + i * step + each).toFixed(3), value: 100 }]) });
        l = await layer(a.id);
      }
    }
    await setTiming(l.id, a.start, a.end);
    return ok(`Icon "${a.id}" (${a.icon}, line) at ${a.x},${a.y}, ${size}px${a.drawAt !== undefined ? `, draws on at ${a.drawAt}s` : ''}.`);
  }
  if (!ICONS[a.icon]) throw new Error(`No icon "${a.icon}". Closest: ${iconSearch(a.icon, 8).join(', ') || '(none)'} — tpl_icons searches all of them.`);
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
  let keyframes = keysFor(a.preset, l, a);
  if (l.kind === 'null') {
    // A group's parent cannot fade: its opacity keys go to every child instead.
    const kids = (await layers()).filter((c) => c.parent === l.id);
    const fade = keyframes.filter((k) => k.prop === 'opacity');
    keyframes = [...keyframes.filter((k) => k.prop !== 'opacity'),
      ...kids.flatMap((c) => fade.map((k) => ({ ...k, nodeId: c.id, value: k.value === 0 ? 0 : (c.opacity ?? 100) })))];
  }
  await call('set_keyframes', { keyframes });
  return ok(`"${a.id}": ${a.preset} at ${a.at}s over ${a.duration ?? 0.5}s (${keyframes.length} keys).`);
};

// Contemporary motion curves (cubic-bezier): fast out, long settle — the look of current motion design.
const BEZ = { expoOut: [0.16, 1, 0.3, 1], expoIn: [0.7, 0, 0.84, 0], expoInOut: [0.87, 0, 0.13, 1], quartOut: [0.25, 1, 0.5, 1], quartInOut: [0.76, 0, 0.24, 1], smooth: [0.4, 0, 0.2, 1] };
H.tpl_keys = async ({ id, prop, keys }) => {
  const l = await layer(id);
  await call('set_keyframes', { keyframes: keys.map((k) => ({ nodeId: l.id, prop, t: k.t, value: k.value, ...(k.easing === 'overshoot' ? { easing: 'bezier', bezier: OVERSHOOT } : BEZ[k.easing] ? { easing: 'bezier', bezier: BEZ[k.easing] } : { easing: k.easing ?? 'easeInOut' }) })) });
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
  await settled(p.id);
  return p.id;
}
/** Wait until a saved project (a file or a .motion folder) has stopped changing: the app finishes writing after
 *  save_project answers, and a render that reads a half-written pack fails. */
async function settled(p, quietMs = 700, maxMs = 15000) {
  const stamp = () => {
    try {
      const st = fs.statSync(p);
      if (!st.isDirectory()) return `${st.size}:${st.mtimeMs}`;
      return fs.readdirSync(p).map((f) => { try { const x = fs.statSync(path.join(p, f)); return `${f}:${x.size}:${x.mtimeMs}`; } catch { return f; } }).join('|');
    } catch { return ''; }
  };
  const t0 = Date.now(); let last = stamp(), since = Date.now();
  while (Date.now() - t0 < maxMs) {
    await new Promise((r) => setTimeout(r, 150));
    const now = stamp();
    if (now !== last) { last = now; since = Date.now(); } else if (Date.now() - since >= quietMs) return;
  }
}

H.tpl_export = async ({ format = 'mov', at, fileName }) => {
  const comp = await activeComp();
  const file = path.join(OUT_DIR, `${fileName ?? comp.name.replace(/[^\w-]+/g, '-')}.${format}`);
  fs.mkdirSync(OUT_DIR, { recursive: true });
  // Safe-area guides never render: hidden for the export, shown again after.
  const guides = (await layers()).filter((l) => l.name.startsWith('Guide ') && l.visible !== false);
  for (const g of guides) await call('update_layer', { nodeId: g.id, visible: false });
  try {
  const project = await packPath();
  const appDir = process.env.PREMATION_APP_DIR || (process.platform === 'win32' ? 'E:\\AI\\premation-dl\\app' : '/home/user/premation-dl/squashfs-root');
  const engine = path.join(appDir, 'resources', 'engine', process.platform === 'win32' ? 'premation-engine.exe' : 'premation-engine');
  const ffmpeg = path.join(appDir, 'resources', 'ffmpeg', process.platform === 'win32' ? 'ffmpeg.exe' : 'ffmpeg');
  const electron = (await import('electron')).default;
  const args = [path.join(REPO, 'dist-electron', 'main.js'), `--user-data-dir=${path.join(os.tmpdir(), 'premation-template-export')}`,
    'render', project, '--comp', comp.id, '--out', file,
    ...(format === 'mov' ? ['--format', 'mov', '--prores', '4444', '--transparent'] : []),
    ...(format === 'png' ? ['--format', 'png', '--range', `${Math.round((at ?? 0) * comp.fps)}-${Math.round((at ?? 0) * comp.fps)}`] : [])];
  const env = { ...process.env, MOTION_EDITION: 'local', PREMATION_AI_PROVIDERS: 'off', PREMATION_ENGINE_PATH: process.env.PREMATION_ENGINE_PATH || engine, FFMPEG_PATH: process.env.FFMPEG_PATH || ffmpeg,
    // The release's bundled fonts (Inter, …): a repo build has none, so exports would fall back to a system font.
    // the same font folder the app and the metrics use (FONTS_DIR), so an export never falls back to a system font
    PREMATION_FONTS_MANIFEST: path.join(FONTS_DIR(), 'fonts.json') };
  if (process.platform !== 'win32') args.splice(1, 0, '--no-sandbox');
  const render = () => new Promise((resolve, reject) => {
    const p = spawn(electron, args, { env, cwd: REPO });
    let out = '';
    p.stdout.on('data', (d) => { out += d; }); p.stderr.on('data', (d) => { out += d; });
    p.on('error', reject);
    p.on('close', (code) => (code === 0 ? resolve(out) : reject(new Error(`render exited ${code}: ${out.slice(-600)}`))));
  });
  // A render that dies once (seen on long footage edits) is tried again once before it counts as a failure.
  // One retry, and only for a failure that is about the pack being mid-write (a read race); a real render error surfaces.
  const transient = /ENOENT|EBUSY|EPERM|Unexpected end of JSON|could not (open|read) (the )?project|SyntaxError: .*JSON/i;
  const log = await render().catch(async (e) => { if (!transient.test(String(e?.message ?? e))) throw e; await new Promise((r) => setTimeout(r, 2000)); await settled(project); return render(); });
  const line = String(log).split(/\r|\n/).reverse().find((x) => x.startsWith('Wrote')) ?? `Wrote ${file}`;
  return ok(line);
  } finally {
    for (const g of guides) await call('update_layer', { nodeId: g.id, visible: true });
    if (guides.length) await call('save_project').catch(() => {});
  }
};

// ── library ──────────────────────────────────────────────────────────────────
H.tpl_palette = async ({ colors }) => {
  const L = lib(); Object.assign(L.palette, colors); saveLib(L);
  return ok(`Palette: ${Object.entries(L.palette).map(([k, v]) => `$${k} ${v}`).join(', ')}`);
};
H.tpl_text_style = async ({ name, ...style }) => {
  const L = lib(); L.styles[name] = style; saveLib(L);
  return ok(`Text style "${name}" saved: ${JSON.stringify(style)}`);
};
H.tpl_library = async () => {
  const L = lib();
  return ok(`Palette: ${Object.entries(L.palette).map(([k, v]) => `$${k} ${v}`).join(', ') || '(none)'}\nText styles:\n${Object.entries(L.styles).map(([k, v]) => `  ${k}: ${JSON.stringify(v)}`).join('\n') || '  (none)'}`);
};

// ── layout ───────────────────────────────────────────────────────────────────
async function layerKey(id) {
  const state = json(await call('get_app_state'));
  const comp = await activeComp();
  return `${state.project?.name}/${comp.name}/${id}`;
}
/** Visible boxes {x0,y0,w,h} by layer id. Corrects left/right-aligned text, which
 *  inspect_layers reports as if it were centred on its x. */
async function boxes(ids, t) {
  const comp = await activeComp();
  // The answer is a text summary (which may hold '[..]' dash arrays) then the JSON block.
  const txt = await call('inspect_layers', { t: t ?? Math.min(comp.durationSeconds / 2, 2) });
  const r = json(txt.slice(Math.max(0, txt.indexOf('\n{'))));
  const L = lib(), out = {};
  const state = json(await call('get_app_state'));
  const scene = await layers();
  const boxOf = (l) => {
    if (l.kind === 'null') {
      // A group: the union of everything under it.
      const kids = scene.filter((c) => c.parent === l.id).map((c) => r.layers.find((x) => x.id === c.id)).filter(Boolean);
      if (!kids.length) return { x0: l.bounds.x, y0: l.bounds.y, w: l.bounds.width, h: l.bounds.height };
      const bs = kids.map(boxOf);
      const x0 = Math.min(...bs.map((b) => b.x0)), y0 = Math.min(...bs.map((b) => b.y0));
      return { x0, y0, w: Math.max(...bs.map((b) => b.x0 + b.w)) - x0, h: Math.max(...bs.map((b) => b.y0 + b.h)) - y0 };
    }
    const b = l.bounds;
    let x0 = b.x;
    if (l.kind === 'text') {
      const align = L.align[`${state.project?.name}/${comp.name}/${l.name}`] ?? 'center';
      const cx = b.x + b.width / 2;
      x0 = align === 'left' ? cx : align === 'right' ? cx - b.width : b.x;
    }
    return { x0, y0: b.y, w: b.width, h: b.height };
  };
  for (const id of ids) {
    const l = r.layers.find((x) => x.name === id);
    if (!l) throw new Error(`No layer "${id}".`);
    out[id] = { id: l.id, ...boxOf(l) };
  }
  return out;
}
/** Move a layer by dx/dy: its base position and every x / y keyframe. */
async function shift(id, dx, dy) {
  if (!dx && !dy) return;
  const l = await layer(id);
  await call('update_layer', { nodeId: l.id, x: l.x + dx, y: l.y + dy });
  const animated = l.animated ?? [];
  const tracks = animated.some((p) => p === 'x' || p === 'y') ? json((await call('read_tracks', { nodeId: l.id })).split('\n').slice(1).join('\n')) : [];
  const keyframes = [];
  for (const tr of Array.isArray(tracks) ? tracks : []) {
    const d = tr.prop === 'x' ? dx : tr.prop === 'y' ? dy : 0;
    if (!d) continue;
    for (const [t, v, easing] of tr.keys) keyframes.push({ nodeId: l.id, prop: tr.prop, t, value: v + d, easing: ['linear', 'step', 'ease', 'easeIn', 'easeOut', 'easeInOut', 'bezier', 'hold'].includes(easing) && easing !== 'bezier' ? easing : 'easeInOut' });
  }
  if (keyframes.length) await call('set_keyframes', { keyframes });
}

H.tpl_place = async ({ id, anchor, margin = 80, marginX, marginY }) => {
  const comp = await activeComp();
  const b = (await boxes([id]))[id];
  const mx = marginX ?? margin, my = marginY ?? margin;
  const col = anchor.endsWith('left') || anchor === 'left' ? 'l' : anchor.endsWith('right') || anchor === 'right' ? 'r' : 'c';
  const row = anchor.startsWith('top') ? 't' : anchor.startsWith('bottom') ? 'b' : 'm';
  const tx = col === 'l' ? mx : col === 'r' ? comp.width - mx - b.w : (comp.width - b.w) / 2;
  const ty = row === 't' ? my : row === 'b' ? comp.height - my - b.h : (comp.height - b.h) / 2;
  await shift(id, Math.round(tx - b.x0), Math.round(ty - b.y0));
  return ok(`"${id}" placed ${anchor} (box ${Math.round(tx)},${Math.round(ty)} ${Math.round(b.w)}×${Math.round(b.h)}).`);
};

H.tpl_align = async ({ ids, edge, to = 'frame', gap = 0 }) => {
  const comp = await activeComp();
  const relative = ['below', 'above', 'left_of', 'right_of'].includes(edge);
  if (relative && to === 'frame') throw new Error(`"${edge}" needs \`to\`: the layer to sit ${edge.replace('_', ' ')}.`);
  const bx = await boxes(to === 'frame' ? ids : [...ids, to]);
  const ref = to === 'frame' ? { x0: 0, y0: 0, w: comp.width, h: comp.height } : bx[to];
  for (const id of ids) {
    if (id === to) continue;
    const b = bx[id];
    const cx = ref.x0 + ref.w / 2 - (b.x0 + b.w / 2), cy = ref.y0 + ref.h / 2 - (b.y0 + b.h / 2);
    let dx = 0, dy = 0;
    if (edge === 'left') dx = ref.x0 - b.x0;
    else if (edge === 'right') dx = ref.x0 + ref.w - (b.x0 + b.w);
    else if (edge === 'center') dx = cx;
    else if (edge === 'top') dy = ref.y0 - b.y0;
    else if (edge === 'bottom') dy = ref.y0 + ref.h - (b.y0 + b.h);
    else if (edge === 'middle') dy = cy;
    // Relative placement: next to the reference, centred on it across the other axis.
    else if (edge === 'below') { dy = ref.y0 + ref.h + gap - b.y0; dx = cx; }
    else if (edge === 'above') { dy = ref.y0 - gap - (b.y0 + b.h); dx = cx; }
    else if (edge === 'right_of') { dx = ref.x0 + ref.w + gap - b.x0; dy = cy; }
    else if (edge === 'left_of') { dx = ref.x0 - gap - (b.x0 + b.w); dy = cy; }
    await shift(id, Math.round(dx), Math.round(dy));
  }
  return ok(`Aligned ${ids.join(', ')} — ${edge} ${to}${relative ? `, ${gap} px gap` : ''}.`);
};

H.tpl_distribute = async ({ ids, axis, gap }) => {
  const bx = await boxes(ids);
  const list = ids.map((id) => bx[id]);
  const pos = (b) => (axis === 'x' ? b.x0 : b.y0), size = (b) => (axis === 'x' ? b.w : b.h);
  let step = gap;
  if (step === undefined) {
    const span = pos(list.at(-1)) + size(list.at(-1)) - pos(list[0]);
    step = (span - list.reduce((s, b) => s + size(b), 0)) / (list.length - 1);
  }
  let cursor = pos(list[0]);
  for (const [i, id] of ids.entries()) {
    const b = list[i];
    const d = Math.round(cursor - pos(b));
    await shift(id, axis === 'x' ? d : 0, axis === 'y' ? d : 0);
    cursor += size(b) + step;
  }
  return ok(`Distributed ${ids.length} layers along ${axis}, ${Math.round(step)} px apart.`);
};

H.tpl_order = async ({ id, position, relativeTo }) => {
  const l = await layer(id);
  const pos = { front: 'top', back: 'bottom', above: 'above', below: 'below' }[position];
  await call('reorder_layer', { nodeIds: [l.id], position: pos, ...(relativeTo ? { relativeTo: (await layer(relativeTo)).id } : {}) });
  return ok(`"${id}" moved ${position}${relativeTo ? ` ${relativeTo}` : ''}.`);
};

H.tpl_group = async ({ id, children, x, y }) => {
  await ensureUnique(id);
  const ls = await layers();
  // Children that do not exist (a recipe from another read of the picture) are skipped, not fatal.
  const missing = children.filter((c) => !ls.some((v) => v.name === c));
  const kids = children.map((c) => ls.find((v) => v.name === c)).filter(Boolean);
  if (!kids.length) throw new Error(`None of ${children.join(', ')} exist.`);
  const cx = x ?? kids.reduce((s, l) => s + l.x, 0) / kids.length;
  const cy = y ?? kids.reduce((s, l) => s + l.y, 0) / kids.length;
  await call('create_layer', { kind: 'null', name: id, x: cx, y: cy });
  const g = await layer(id);
  for (const k of kids) await call('reparent_layer', { nodeId: k.id, parentId: g.id });
  return ok(`Group "${id}" at ${Math.round(cx)},${Math.round(cy)} holds ${kids.map((k) => k.name).join(', ')}.${missing.length ? ` (skipped, not found: ${missing.join(', ')})` : ''} Animate "${id}" to move them together.`);
};

// ── motion ───────────────────────────────────────────────────────────────────
H.tpl_stagger = async ({ ids, step = 0.08, at, ...rest }) => {
  for (const [i, id] of ids.entries()) await H.tpl_animate({ ...rest, id, at: at + i * step });
  return ok(`${rest.preset} on ${ids.length} layers from ${at}s, ${step}s apart.`);
};

H.tpl_loop = async ({ id, motion, speed = 0.5, amount }) => {
  const l = await layer(id);
  const w = `(time * ${speed} * 2 * Math.PI)`;
  const set = (prop, expression) => call('set_expression', { nodeId: l.id, prop, expression });
  if (motion === 'none') {
    for (const p of ['y', 'rotation', 'scaleX', 'scaleY', 'x', 'opacity', 'rotationX', 'rotationY']) await set(p, '').catch(() => {});
    return ok(`"${id}": loops removed.`);
  }
  if (motion === 'float') await set('y', `value + Math.sin(${w}) * ${amount ?? 12}`);
  if (motion === 'sway') await set('rotation', `value + Math.sin(${w}) * ${amount ?? 6}`);
  if (motion === 'spin') await set('rotation', `value + time * ${speed} * 360`);
  // 3D: spin_y / spin_x turn the layer in depth; turntable rocks it left-right (layers must be 3D).
  if (motion === 'spin_y' || motion === 'spin_x' || motion === 'turntable') await call('update_layer', { nodeId: l.id, threeD: true });
  if (motion === 'spin_y') await set('rotationY', `value + time * ${speed} * 360`);
  if (motion === 'spin_x') await set('rotationX', `value + time * ${speed} * 360`);
  if (motion === 'turntable') await set('rotationY', `value + Math.sin(${w}) * ${amount ?? 25}`);
  // Expressions address scaleX / scaleY (not the uniform scale track).
  if (motion === 'pulse') for (const p of ['scaleX', 'scaleY']) await set(p, `value * (1 + Math.sin(${w}) * ${amount ?? 0.05})`);
  if (motion === 'wiggle') { await set('x', `wiggle(${speed * 4}, ${amount ?? 6})`); await set('y', `wiggle(${speed * 4}, ${amount ?? 6})`); }
  if (motion === 'blink') await set('opacity', `Math.sin(${w}) > 0 ? value : 0`);
  return ok(`"${id}": ${motion} loop (${speed}/s${amount !== undefined ? `, ${amount}` : ''}).`);
};

H.tpl_reveal = async ({ id, style, at, duration = 0.5, feather = 0, hide }) => {
  const l = await layer(id);
  const b = (await boxes([id], at + duration))[id];
  const pad = 6 + feather;
  const W = b.w + pad * 2, Hh = b.h + pad * 2;
  const cx = b.x0 + b.w / 2 - l.x, cy = b.y0 + b.h / 2 - l.y; // box centre, layer px from the layer's position
  let from, to;
  if (style === 'iris') {
    const D = Math.hypot(W, Hh);
    from = { shape: 'ellipse', width: 1, height: 1, x: cx, y: cy };
    to = { shape: 'ellipse', width: D, height: D, x: cx, y: cy };
  } else {
    const horiz = style === 'wipe_right' || style === 'wipe_left';
    const sign = style === 'wipe_right' || style === 'wipe_down' ? -1 : 1;
    from = horiz ? { shape: 'rectangle', width: 1, height: Hh, x: cx + sign * W / 2, y: cy } : { shape: 'rectangle', width: W, height: 1, x: cx, y: cy + sign * Hh / 2 };
    to = { shape: 'rectangle', width: W, height: Hh, x: cx, y: cy };
  }
  if (hide) [from, to] = [to, from];
  const created = await call('create_mask', { nodeId: l.id, shape: from.shape, width: from.width, height: from.height, x: from.x, y: from.y, feather });
  const maskId = (created.match(/mask[_\w-]*\d[\w-]*/i) ?? created.match(/"maskId"\s*:\s*"([^"]+)"/))?.[0]?.replace(/^"maskId"\s*:\s*"|"$/g, '');
  if (!maskId) throw new Error(`Could not read the mask id from: ${created.slice(0, 200)}`);
  await call('update_mask', { nodeId: l.id, maskId, keys: [{ t: at, ...from }, { t: at + duration, ...to }] });
  return ok(`"${id}": ${hide ? 'hide' : 'reveal'} ${style} from ${at}s over ${duration}s.`);
};

H.tpl_line = async (a) => {
  await ensureUnique(a.id);
  const len = Math.hypot(a.x2 - a.x1, a.y2 - a.y1);
  const angle = (Math.atan2(a.y2 - a.y1, a.x2 - a.x1) * 180) / Math.PI;
  await call('create_layer', { kind: 'shape', shape: 'line', name: a.id, x: (a.x1 + a.x2) / 2, y: (a.y1 + a.y2) / 2, width: len, height: 1, fill: 'none', stroke: a.color ?? '#FFFFFF', strokeWidth: a.width ?? 6, strokeCap: a.cap ?? 'round' });
  const l = await layer(a.id);
  if (Math.abs(angle) > 0.01) await call('update_layer', { nodeId: l.id, rotation: angle });
  if (a.drawAt !== undefined) {
    const r = await call('set_trim_path', { nodeId: l.id, start: 0, end: 0 });
    const opId = r.match(/opId[":\s]+([\w-]+)/)?.[1] ?? r.match(/\b(op_[\w-]+|pathop_[\w-]+|[\w]+_\d+)\b/)?.[1];
    if (!opId) throw new Error(`Could not read the trim id from: ${r.slice(0, 200)}`);
    await call('set_keyframes', { keyframes: [
      { nodeId: l.id, prop: `pathop.${opId}.end`, t: a.drawAt, value: 0, easing: 'easeInOut' },
      { nodeId: l.id, prop: `pathop.${opId}.end`, t: a.drawAt + (a.drawDuration ?? 0.5), value: 100, easing: 'easeInOut' }] });
  }
  await setTiming(l.id, a.start, a.end);
  return ok(`Line "${a.id}" (${Math.round(len)} px at ${Math.round(angle)}°)${a.drawAt !== undefined ? `, draws on at ${a.drawAt}s` : ''}.`);
};

H.tpl_style = async ({ id, style, ...p }) => {
  const l = await layer(id);
  const styleType = { shadow: 'drop_shadow', glow: 'outer_glow', outline: 'stroke' }[style] ?? style;
  return ok(await call('apply_layer_style', { nodeId: l.id, styleType, ...pick(p, ['color', 'size', 'opacity', 'distance', 'angle', 'spread']) }));
};

H.tpl_repeat = async ({ id, copies, offsetX, offsetY, ...p }) => {
  const l = await layer(id);
  return ok(await call('add_repeater', { nodeId: l.id, copies, ...(offsetX !== undefined ? { positionX: offsetX } : {}), ...(offsetY !== undefined ? { positionY: offsetY } : {}), ...pick(p, ['rotation', 'scale', 'anchorX', 'anchorY', 'startOpacity', 'endOpacity']) }));
};

/** Layers that must stay flat (2D) under a camera: backgrounds, and whatever keep2d names. */
async function markFlat(id) { const L = lib(); L.flat = L.flat ?? {}; const k = await compKey(); L.flat[k] = [...new Set([...(L.flat[k] ?? []), id])]; saveLib(L); }
H.tpl_camera = async ({ move, at, duration, style, keep2d = [] }) => {
  const before = new Set((await layers()).filter((l) => l.kind === 'camera').map((l) => l.id));
  const r = await call('add_camera_move', { kind: move, ...(at !== undefined ? { startSec: at } : {}), ...(duration !== undefined ? { durationSec: duration } : {}), ...(style ? { style } : {}) });
  const comp = await activeComp();
  const cams = (await layers()).filter((l) => l.kind === 'camera');
  // A move that made its own camera leaves the rig's still "Camera" competing with it: drop the still one.
  if (cams.some((c) => !before.has(c.id))) {
    const still = cams.filter((c) => before.has(c.id) && c.name === 'Camera' && !(c.animated ?? []).length);
    if (still.length) await call('delete_layer', { nodeIds: still.map((c) => c.id) });
  }
  // Upstream bug (technique-library): some moves (drift_parallax, orbit_reveal, …) key the camera's x / y
  // as offsets around 0, but camera positions are absolute — the camera jumps to the frame's corner.
  // Rebase such keys onto the camera's own position.
  for (const c of (await layers()).filter((l) => l.kind === 'camera')) {
    for (const tr of await tracksOf(c)) {
      if (tr.prop !== 'x' && tr.prop !== 'y') continue;
      const base = tr.prop === 'x' ? comp.width / 2 : comp.height / 2;
      if (!tr.keys.every(([, v]) => Math.abs(v) < base * 0.4)) continue;
      await call('set_keyframes', { keyframes: tr.keys.map(([t, v]) => ({ nodeId: c.id, prop: tr.prop, t, value: base + v, easing: 'easeInOut' })) });
    }
  }
  // The camera move turns every shape / text layer 3D; a full-frame background at z 0 would then slice
  // through the 3D scene. Backgrounds (and keep2d) go back to 2D, so they stay behind everything.
  const flat = [...(lib().flat?.[await compKey()] ?? []), ...keep2d];
  const ls = await layers();
  for (const id of flat) { const l = ls.find((x) => x.name === id); if (l) await call('update_layer', { nodeId: l.id, threeD: false }); }
  // Depths placed with tpl_depth stay where they were put: the move's own z holds would otherwise
  // re-stack them (a far plate pulled in front of the title).
  const kept = Object.entries(lib().depth?.[await compKey()] ?? {}).filter(([id]) => ls.some((x) => x.name === id) && !flat.includes(id));
  for (const [id, z] of kept) await setDepth(id, z);
  return ok(r + (flat.length ? ` Kept flat: ${flat.join(', ')}.` : '') + (kept.length ? ` Kept depth: ${kept.map(([id, z]) => `${id} z ${z}`).join(', ')}.` : ''));
};

H.tpl_motion_blur = async ({ on, ids = [], shutterAngle = 180 }) => {
  await call('set_motion_blur', { enabled: on, shutterAngle, samples: 16 });
  for (const id of ids) await call('set_motion_blur', { nodeId: (await layer(id)).id, enabled: on });
  return ok(`Motion blur ${on ? 'on' : 'off'}${ids.length ? ` (${ids.join(', ')})` : ''}.`);
};

// ── fitting text and boxes ───────────────────────────────────────────────────
async function compKey() {
  const state = json(await call('get_app_state'));
  return `${state.project?.name}/${(await activeComp()).name}`;
}
async function fitText(rule) {
  const l = await layer(rule.id);
  if (l.kind !== 'text') throw new Error(`"${rule.id}" is not a text layer.`);
  const maxSize = rule.maxSize ?? l.fontSize;
  let size = maxSize;
  await call('update_layer', { nodeId: l.id, fontSize: size });
  // Text width scales ~linearly with font size: two passes settle it.
  for (let i = 0; i < 2; i++) {
    const b = (await boxes([rule.id]))[rule.id];
    const k = Math.min(1, rule.maxWidth / b.w, rule.maxHeight ? rule.maxHeight / b.h : 1);
    if (k >= 0.999) break;
    size = Math.max(rule.minSize ?? 12, Math.floor(size * k));
    await call('update_layer', { nodeId: l.id, fontSize: size });
  }
  const cc = lib().capCentre?.[await layerKey(rule.id)];
  if (cc !== undefined) { try { const al = lib().align?.[await layerKey(rule.id)] ?? 'center'; await call('update_layer', { nodeId: l.id, y: (await fontMetrics()).yForCapCentre(cc, { font: l.fontFamily ?? 'Inter', weight: l.fontWeight ?? 800, size, align: al }) }); } catch { /* keep */ } }
  return size;
}
async function fitBox(rule) {
  const bx = await boxes([rule.text]);
  const t = bx[rule.text];
  const box = await layer(rule.box);
  const axis = rule.axis ?? 'x';
  const patch = { x: Math.round(t.x0 + t.w / 2), ...(axis !== 'y' ? { width: Math.round(Math.max(rule.minWidth ?? 0, t.w + 2 * (rule.padX ?? 40))) } : {}) };
  if (axis !== 'x') Object.assign(patch, { y: Math.round(t.y0 + t.h / 2), height: Math.round(t.h + 2 * (rule.padY ?? 20)) });
  const dx = patch.x - box.x;
  delete patch.x;
  await call('update_layer', { nodeId: box.id, ...patch });
  await shift(rule.box, dx, 0);
  return patch;
}
/** Re-apply the active template's saved fit rules (after its fields change). */
async function applyFitRules() {
  const key = await compKey();
  const rules = lib().fits[key] ?? [];
  for (const r of rules.filter((x) => x.type === 'text')) await fitText(r).catch(() => {}); // a stale rule (the layer is no longer text) does not stop the fill
  for (const r of rules.filter((x) => x.type === 'box')) await fitBox(r).catch(() => {});
  return rules.length;
}
function saveRule(key, rule) {
  const L = lib();
  const list = (L.fits[key] ?? []).filter((r) => !(r.type === rule.type && (r.id ?? r.box) === (rule.id ?? rule.box)));
  L.fits[key] = [...list, rule];
  saveLib(L);
}
H.tpl_fit_text = async ({ keep = true, ...rule }) => {
  const l = await layer(rule.id);
  const r = { type: 'text', ...rule, maxSize: rule.maxSize ?? l.fontSize };
  const size = await fitText(r);
  if (keep) saveRule(await compKey(), r);
  return ok(`"${rule.id}" fits ${rule.maxWidth} px at ${size} px${keep ? ' (kept: re-fitted on every fill)' : ''}.`);
};
H.tpl_fit_box = async ({ keep = true, ...rule }) => {
  const r = { type: 'box', ...rule };
  const patch = await fitBox(r);
  if (keep) saveRule(await compKey(), r);
  return ok(`"${rule.box}" fitted around "${rule.text}" (${JSON.stringify(patch)})${keep ? ', kept' : ''}.`);
};

// ── anchors, parts, editing helpers ──────────────────────────────────────────
H.tpl_anchor = async ({ id, point }) => {
  const l = await layer(id);
  const w = l.width ?? 0, h = l.height ?? 0;
  const ax = point.includes('left') ? -w / 2 : point.includes('right') ? w / 2 : 0;
  const ay = point.includes('top') ? -h / 2 : point.includes('bottom') ? h / 2 : 0;
  const cur = await call('evaluate_at', { nodeId: l.id, time: 0 }).catch(() => '');
  const prevAx = Number((cur.match(/"anchorX"\s*:\s*(-?[\d.]+)/) ?? [])[1] ?? 0);
  const prevAy = Number((cur.match(/"anchorY"\s*:\s*(-?[\d.]+)/) ?? [])[1] ?? 0);
  await call('update_layer', { nodeId: l.id, anchorX: ax, anchorY: ay });
  await shift(id, Math.round(ax - prevAx), Math.round(ay - prevAy));
  return ok(`"${id}" anchor at its ${point} (${ax}, ${ay}); the layer stays where it was.`);
};

H.tpl_progress_bar = async (a) => {
  const r = a.cornerRadius ?? a.height / 2;
  await H.tpl_shape({ id: `${a.id} track`, shape: 'rect', x: a.x, y: a.y, width: a.width, height: a.height, cornerRadius: r, fill: a.track ?? '#FFFFFF33', start: a.start, end: a.end });
  await H.tpl_shape({ id: a.id, shape: 'rect', x: a.x, y: a.y, width: a.width, height: a.height, cornerRadius: r, fill: a.fill ?? '#FFCF2E', start: a.start, end: a.end });
  await H.tpl_anchor({ id: a.id, point: 'left' });
  const l = await layer(a.id);
  await call('set_keyframes', { keyframes: [
    { nodeId: l.id, prop: 'scaleX', t: a.at ?? 0, value: (a.from ?? 0) / 100, easing: a.easing ?? 'easeInOut' },
    { nodeId: l.id, prop: 'scaleX', t: (a.at ?? 0) + (a.duration ?? 1), value: (a.to ?? 100) / 100, easing: 'easeInOut' }] });
  return ok(`Progress bar "${a.id}" (track "${a.id} track"): ${a.from ?? 0}% → ${a.to ?? 100}% from ${a.at ?? 0}s over ${a.duration ?? 1}s.`);
};

H.tpl_particles = async (a) => {
  await ensureUnique(a.id);
  const comp = await activeComp();
  // Generated particles draw on a transparent layer of their own; only sparkles needs the picture below (an adjustment layer).
  if (a.kind === 'sparkles') await call('create_layer', { kind: 'adjustment', name: a.id, x: comp.width / 2, y: comp.height / 2, width: comp.width, height: comp.height });
  else await call('create_layer', { kind: 'shape', shape: 'rect', name: a.id, x: comp.width / 2, y: comp.height / 2, width: comp.width, height: comp.height, fill: 'none' });
  const l = await layer(a.id);
  const amt = a.amount ?? 50, c = a.color;
  const fx = {
    snow: ['snowfall', { amount: amt, ...(a.size ? { size: a.size } : {}), ...(c ? { flakeColor: c } : {}) }],
    rain: ['rainfall', { amount: amt, ...(c ? { rainColor: c } : {}) }],
    bubbles: ['cc-bubbles', { bubbleAmount: Math.round(amt * 3), ...(a.size ? { bubbleSize: a.size } : {}), ...(c ? { color: c } : {}) }],
    sparkles: ['sparkle', { density: amt, ...(a.size ? { size: a.size } : {}), ...(c ? { color: c } : {}) }],
    stars: ['star-burst', { amount: amt, ...(a.size ? { size: a.size } : {}), ...(c ? { starColor: c } : {}) }],
    confetti: ['particle-systems', { birthRate: Math.max(1, amt), animation: 'Explosive', producerX: (a.x ?? comp.width / 2) - comp.width / 2, producerY: (a.y ?? comp.height / 2) - comp.height / 2, velocity: 900, gravity: 600, birthSize: a.size ?? 14, longevity: 2.5 }],
  }[a.kind];
  await call('add_effect', { nodeId: l.id, type: fx[0], params: fx[1] });
  await setTiming(l.id, a.start, a.end);
  return ok(`Particles "${a.id}" (${a.kind}) over the layers below it.`);
};

H.tpl_burst = async ({ id, x, y, count = 10, style }) => {
  await ensureUnique(id);
  const before = new Set((await layers()).map((l) => l.id));
  await call('add_radial_burst', { x, y, count, ...(style ? { style } : {}) });
  const made = (await layers()).filter((l) => !before.has(l.id));
  const top = made.find((l) => !made.some((m) => m.id === l.parent)) ?? made[0];
  if (top) await call('update_layer', { nodeId: top.id, name: id });
  return ok(`Burst "${id}" at ${x},${y} (${count} rays).`);
};

H.tpl_wipe = async ({ id, style, at, duration = 1, colors = ['#FF7A1A', '#FFCF2E', '#FAFAF7'], direction = 'right' }) => {
  const comp = await activeComp();
  const W = comp.width, Hh = comp.height, mid = at + duration / 2;
  const sx = direction === 'left' ? 1 : -1, sy = direction === 'up' ? 1 : -1;
  const horiz = direction === 'left' || direction === 'right';
  const names = [];
  if (style === 'circle') {
    const D = Math.ceil(Math.hypot(W, Hh)) + 40;
    for (const [i, c] of colors.slice(0, 3).entries()) {
      const n = `${id} ${i + 1}`; names.push(n);
      await H.tpl_shape({ id: n, shape: 'ellipse', x: W / 2, y: Hh / 2, width: D, height: D, fill: c, start: at, end: at + duration });
      const t0 = at + i * 0.06;
      await H.tpl_keys({ id: n, prop: 'scale', keys: [{ t: t0, value: 0, easing: 'easeOut' }, { t: mid, value: 1, easing: 'hold' }, { t: mid + 0.05, value: 1, easing: 'easeIn' }, { t: at + duration - (2 - i) * 0.06, value: 0 }] });
    }
  } else {
    const n = style === 'slide' ? 1 : Math.min(3, colors.length);
    for (let i = 0; i < n; i++) {
      const name = `${id} ${i + 1}`; names.push(name);
      const span = style === 'slide' ? 1 : 1 / n;
      const w = horiz ? W * 2 : W * 1.2, h = horiz ? Hh * span * 1.6 + 120 : Hh * 1.6;
      const x0 = horiz ? W / 2 + sx * (W * 1.4) : (W * (i + 0.5)) / n, y0 = horiz ? Hh * span * (i + 0.5) : Hh / 2 + sy * (Hh * 1.4);
      const cx = horiz ? W / 2 : x0, cy = horiz ? y0 : Hh / 2;
      await H.tpl_shape({ id: name, shape: 'rect', x: cx, y: cy, width: horiz ? w : (style === 'slide' ? W * 1.2 : W / n + 40), height: h, fill: colors[i % colors.length], rotation: style === 'bars' ? (horiz ? -10 : 10) : 0, start: at, end: at + duration });
      const prop = horiz ? 'x' : 'y', from = horiz ? x0 : y0, to = horiz ? W / 2 - sx * (W * 1.4) : Hh / 2 - sy * (Hh * 1.4), c = horiz ? cx : cy;
      const t0 = at + i * 0.06;
      await H.tpl_keys({ id: name, prop, keys: [{ t: t0, value: from, easing: 'easeOut' }, { t: mid, value: c, easing: 'hold' }, { t: mid + 0.04, value: c, easing: 'easeIn' }, { t: at + duration - (n - 1 - i) * 0.06, value: to }] });
    }
  }
  return ok(`Wipe "${id}" (${style}, ${direction}): covers the frame at ${mid.toFixed(2)}s. Layers: ${names.join(', ')}.`);
};

H.tpl_sounds = async () => ok(await call('list_sfx'));
/** An imported audio file (asset name / path / id) as a layer on [at, at + length], trimmed from `in`, at a level. */
async function placeAudio({ media, at = 0, in: srcIn = 0, duration, level, fadeIn, fadeOut, name }) {
  const asset = await assetFor(media), comp = await activeComp();
  const r = await raw('create_media', { assetId: asset.id }); const text = textOf(r); if (r.isError) throw new Error(`create_media: ${text}`);
  const nodeId = text.match(/with id '([^']+)'/)?.[1]; if (!nodeId) throw new Error(`create_media gave no layer id: ${text.slice(0, 160)}`);
  // a hair under the file's own length: its reported duration is rounded, and a bar past the footage is refused
  const len = Math.min(duration ?? (asset.duration ?? comp.durationSeconds) - srcIn - 0.05, comp.durationSeconds - at);
  await call('set_layer_timing', { items: [{ nodeId, inSec: at, outSec: +(at + len).toFixed(3), startSec: +(at - srcIn).toFixed(3) }] });
  if (level !== undefined || fadeIn || fadeOut) await call('set_audio', { nodeId, ...(level !== undefined ? { levelDb: level } : {}), ...(fadeIn ? { fadeInSec: fadeIn } : {}), ...(fadeOut ? { fadeOutSec: fadeOut } : {}) });
  if (name) await call('update_layer', { nodeId, name });
  return { nodeId, asset, len };
}
H.tpl_sfx = async ({ sound, media, at, level }) => {
  // an imported sound file (not a built-in id): placed as its own audio layer
  if (media) { const p = await placeAudio({ media, at, level }); return ok(`Sound "${p.asset.name}" at ${at}s (${p.len.toFixed(2)}s).`); }
  return ok(await call('add_sfx', { id: sound, atSec: at, ...(level !== undefined ? { levelDb: level } : {}) }));
};
H.tpl_music = async (a) => {
  const p = await placeAudio({ ...a, name: a.id ?? 'Music' });
  // the mix: the music dips under each big hit (a few dB, back within a third of a second), so the hit reads without being louder
  if (a.duck?.length) {
    const base = a.level ?? 0, by = a.duckDb ?? -5, t0 = a.at ?? 0, t1 = t0 + p.len, keys = [];
    for (const t of [...new Set(a.duck.map((x) => +(+x).toFixed(2)))].sort((x, y) => x - y)) { if (t < t0 + (a.fadeIn ?? 0) + 0.1 || t > t1 - (a.fadeOut ?? 0) - 0.5) continue; if (keys.length && t - keys[keys.length - 1].t < 0.45) continue;
      keys.push({ nodeId: p.nodeId, prop: 'audioLevelDb', t: +(t - 0.06).toFixed(3), value: base, easing: 'easeOut' }, { nodeId: p.nodeId, prop: 'audioLevelDb', t: +(t + 0.02).toFixed(3), value: base + by, easing: 'easeInOut' }, { nodeId: p.nodeId, prop: 'audioLevelDb', t: +(t + 0.36).toFixed(3), value: base, easing: 'linear' }); }
    if (keys.length) await call('set_keyframes', { keyframes: keys }).catch(() => {});
  }
  if (a.analyse === false) return ok(`Music "${p.asset.name}" placed at ${a.at ?? 0}s from ${a.in ?? 0}s (${p.len.toFixed(1)}s).`);
  // Premation's own beat tracker (analyse_audio) on the source — analysed once per track and cached — moved onto the template's clock
  const cf = musicCacheFile(p.asset);
  let d;
  if (fs.existsSync(cf)) d = JSON.parse(fs.readFileSync(cf, 'utf8'));
  if (d && !d.energy?.length && !d.__noEnergy) d = null; // analysed by an older Premation: redo it
  if (!d) {
    const r = await raw('analyse_audio', { nodeId: p.nodeId, maxBeats: 512 }); const text = textOf(r);
    if (r.isError) return ok(`Music "${p.asset.name}" placed at ${a.at ?? 0}s; no beat analysis: ${text.slice(0, 200)}`);
    d = json(text); if (!d.energy?.length) d.__noEnergy = true; fs.mkdirSync(path.dirname(cf), { recursive: true }); fs.writeFileSync(cf, JSON.stringify(d));
  }
  const off = (a.at ?? 0) - (a.in ?? 0), inBar = (t) => t >= (a.at ?? 0) - 1e-3 && t <= (a.at ?? 0) + p.len + 1e-3;
  const beats = (d.beats ?? []).map((t) => +(t + off).toFixed(3)).filter(inBar), onsets = (d.onsets ?? []).map((t) => +(t + off).toFixed(3)).filter(inBar);
  return ok(JSON.stringify({ music: p.asset.name, bpm: d.bpm, tempoConfidence: d.tempoConfidence, beats, onsets }));
};

H.tpl_info = async ({ id }) => {
  const l = await layer(id);
  const tracks = (l.animated ?? []).length ? (await call('read_tracks', { nodeId: l.id })).split('\n').slice(1).join('\n') : '(no keyframes)';
  const { id: _engineId, parent, ...rest } = l;
  return ok(`${id}: ${JSON.stringify(rest)}\nKeyframes [t, value, easing]: ${tracks}`);
};

async function tracksOf(l) {
  if (!(l.animated ?? []).length) return [];
  const t = json((await call('read_tracks', { nodeId: l.id })).split('\n').slice(1).join('\n'));
  return Array.isArray(t) ? t : [];
}
const EASINGS = ['linear', 'step', 'ease', 'easeIn', 'easeOut', 'easeInOut', 'hold'];
H.tpl_shift_time = async ({ ids, by }) => {
  let n = 0;
  for (const id of ids) {
    const l = await layer(id);
    let tracks = (await tracksOf(l)).filter((tr) => /^(x|y|z|scale|scaleX|scaleY|rotation|opacity|rotationX|rotationY)$/.test(tr.prop));
    // A uniform scale reads back as identical scaleX + scaleY tracks: move it as one `scale` track.
    const sx = tracks.find((tr) => tr.prop === 'scaleX'), sy = tracks.find((tr) => tr.prop === 'scaleY');
    if (sx && sy && JSON.stringify(sx.keys) === JSON.stringify(sy.keys)) tracks = [...tracks.filter((tr) => tr !== sx && tr !== sy), { prop: 'scale', keys: sx.keys }];
    if (!tracks.length) continue;
    for (const tr of tracks) await raw('remove_keyframes', { targets: [{ nodeId: l.id, prop: tr.prop }] });
    const keyframes = tracks.flatMap((tr) => tr.keys.map(([t, v, e]) => ({ nodeId: l.id, prop: tr.prop, t: Math.max(0, t + by), value: v, easing: EASINGS.includes(e) ? e : 'easeInOut' })));
    await call('set_keyframes', { keyframes });
    n += keyframes.length;
  }
  return ok(`Shifted ${n} keyframes by ${by > 0 ? '+' : ''}${by}s on ${ids.join(', ')}. (Text reveals keep their time.)`);
};

H.tpl_clear = async ({ id, props }) => {
  const l = await layer(id);
  const which = props ?? (l.animated ?? []).filter((p) => !p.startsWith('ta.') && !p.startsWith('effect.') && !p.includes('/'));
  if (which.length) await call('remove_keyframes', { targets: which.map((prop) => ({ nodeId: l.id, prop })) });
  if (!props) await H.tpl_loop({ id, motion: 'none' });
  return ok(`Cleared ${which.join(', ') || 'nothing'} on "${id}".`);
};

H.tpl_copy_style = async ({ from, to }) => {
  const src = await layer(from);
  const patch = pick(src, ['fill', 'stroke', 'strokeWidth', 'cornerRadius', 'fontFamily', 'fontSize', 'fontWeight', 'letterSpacing']);
  if (typeof patch.fill === 'string' && patch.fill.startsWith('rgba') || patch.fill === 'gradient') delete patch.fill;
  for (const id of to) {
    const l = await layer(id);
    const p = l.kind === 'text' ? patch : pick(patch, ['fill', 'stroke', 'strokeWidth', 'cornerRadius']);
    if (Object.keys(p).length) await call('update_layer', { nodeId: l.id, ...p });
  }
  return ok(`Copied ${Object.keys(patch).join(', ')} from "${from}" to ${to.join(', ')}.`);
};

H.tpl_duration = async ({ seconds }) => ok(await call('update_composition', { durationSeconds: seconds }));

// ── text effects ─────────────────────────────────────────────────────────────
H.tpl_text_fx = async ({ id, effect, at, duration = 0.6, color, amount }) => {
  const l = await layer(id);
  if (l.kind !== 'text') throw new Error(`"${id}" is not a text layer.`);
  const reveal = { fromOffset: 0, toOffset: 100 }, pass = { fromOffset: -100, toOffset: 100 };
  const spec = {
    words_in: [{ basedOn: 'words', shape: 'square', opacity: 0, y: amount ?? 50 }, reveal, true],
    lines_in: [{ basedOn: 'lines', shape: 'square', opacity: 0, y: amount ?? 70 }, reveal, true],
    blur_in: [{ basedOn: 'characters', shape: 'rampUp', opacity: 0, blur: amount ?? 24 }, pass, true],
    scale_letters: [{ basedOn: 'characters', shape: 'square', opacity: 0, scale: 0 }, reveal, true],
    rotate_letters: [{ basedOn: 'characters', shape: 'square', opacity: 0, rotation: amount ?? 90 }, reveal, true],
    skew_in: [{ basedOn: 'characters', shape: 'square', opacity: 0, skew: amount ?? 35, x: -30 }, reveal, true],
    tracking_in: [{ basedOn: 'characters', shape: 'square', tracking: amount ?? 60, opacity: 0 }, reveal, true],
    scramble: [{ basedOn: 'characters', shape: 'square', characterOffset: amount ?? 18 }, reveal, false],
    wave: [{ basedOn: 'characters', shape: 'triangle', y: -(amount ?? 30) }, pass, false],
    color_sweep: [{ basedOn: 'characters', shape: 'triangle', color: color ?? '#FFCF2E' }, pass, false],
    outline_fill: [{ basedOn: 'characters', shape: 'square', fillOpacity: 0 }, reveal, false],
  }[effect];
  const [props, sweep, hideBefore] = spec;
  await call('text_animator', { nodeId: l.id, ...props, sweep: { fromSec: at, toSec: at + duration, ...sweep, easing: effect === 'scramble' ? 'linear' : 'easeOut' } });
  if (hideBefore && at > 0) {
    await call('set_keyframes', { keyframes: [
      { nodeId: l.id, prop: 'opacity', t: 0, value: 0, easing: 'hold' },
      { nodeId: l.id, prop: 'opacity', t: at, value: l.opacity ?? 100, easing: 'hold' }] });
  }
  return ok(`"${id}": ${effect} from ${at}s over ${duration}s.`);
};

// ── badges ───────────────────────────────────────────────────────────────────
function badgePath(kind, w, h) {
  const r = Math.min(w, h);
  switch (kind) {
    case 'ribbon': { const n = h * 0.3; return `M0 0H${w}L${w - n} ${h / 2}L${w} ${h}H0L${n} ${h / 2}Z`; }
    case 'speech_bubble': { const bh = h * 0.78, rr = Math.min(28, bh / 3); return `M${rr} 0H${w - rr}Q${w} 0 ${w} ${rr}V${bh - rr}Q${w} ${bh} ${w - rr} ${bh}H${w * 0.34}L${w * 0.18} ${h}L${w * 0.22} ${bh}H${rr}Q0 ${bh} 0 ${bh - rr}V${rr}Q0 0 ${rr} 0Z`; }
    case 'starburst': { const n = 16, cx = w / 2, cy = h / 2; let d = ''; for (let i = 0; i < n * 2; i++) { const a = (Math.PI * i) / n - Math.PI / 2, rx = i % 2 ? w * 0.38 : w / 2, ry = i % 2 ? h * 0.38 : h / 2; d += `${i ? 'L' : 'M'}${(cx + rx * Math.cos(a)).toFixed(1)} ${(cy + ry * Math.sin(a)).toFixed(1)}`; } return d + 'Z'; }
    case 'tag': { const n = h / 2; return `M0 ${n}L${n} 0H${w}V${h}H${n}Z`; }
    case 'arrow': { const hw = h * 0.3; return `M0 ${hw}H${w - h / 2}V0L${w} ${h / 2}L${w - h / 2} ${h}V${h - hw}H0Z`; }
    case 'hexagon': { const q = w * 0.25; return `M${q} 0H${w - q}L${w} ${h / 2}L${w - q} ${h}H${q}L0 ${h / 2}Z`; }
    case 'chevron': { const n = h / 2; return `M0 0H${w - n}L${w} ${n}L${w - n} ${h}H0L${n} ${n}Z`; }
    case 'shield': return `M${w / 2} 0L${w} ${h * 0.15}V${h * 0.5}Q${w} ${h * 0.85} ${w / 2} ${h}Q0 ${h * 0.85} 0 ${h * 0.5}V${h * 0.15}Z`;
    case 'circle': return `M${w / 2} 0A${w / 2} ${h / 2} 0 1 1 ${w / 2 - 0.01} 0Z`;
    case 'pill': return `M${h / 2} 0H${w - h / 2}A${h / 2} ${h / 2} 0 0 1 ${w - h / 2} ${h}H${h / 2}A${h / 2} ${h / 2} 0 0 1 ${h / 2} 0Z`;
    default: throw new Error(`Unknown badge "${kind}".`);
  }
  void r;
}
H.tpl_badge = async (a) => {
  await ensureUnique(a.id);
  const sw = a.stroke ? (a.strokeWidth ?? 6) : 0, w = Math.round(a.width), h = Math.round(a.height);
  const markup = `<svg xmlns="http://www.w3.org/2000/svg" width="${w + sw * 2}" height="${h + sw * 2}" viewBox="${-sw} ${-sw} ${w + sw * 2} ${h + sw * 2}"><path d="${badgePath(a.kind, w, h)}" fill="${a.color ?? '#FFCF2E'}"${a.stroke ? ` stroke="${a.stroke}" stroke-width="${sw}" stroke-linejoin="round"` : ''}/></svg>`;
  await call('import_svg', { name: a.id, markup, x: a.x, y: a.y });
  const l = await layer(a.id);
  if (a.rotation) await call('update_layer', { nodeId: l.id, rotation: a.rotation });
  await setTiming(l.id, a.start, a.end);
  if (a.text) {
    const ty = a.kind === 'speech_bubble' ? a.y - a.height * 0.11 : a.y;
    await H.tpl_text({ id: `${a.id} text`, text: a.text, x: a.x, y: ty, valign: 'caps', size: a.size ?? Math.round(a.height * 0.42), weight: a.weight ?? 900, color: a.textColor ?? '#14213D', rotation: a.rotation, start: a.start, end: a.end });
    await H.tpl_fit_text({ id: `${a.id} text`, maxWidth: a.width * (a.kind === 'circle' || a.kind === 'starburst' || a.kind === 'shield' ? 0.62 : 0.78), keep: true });
  }
  return ok(`Badge "${a.id}" (${a.kind}) ${w}×${h} at ${a.x},${a.y}${a.text ? ` with text "${a.text}"` : ''}.`);
};

// ── layout / bulk ────────────────────────────────────────────────────────────
H.tpl_grid = async ({ ids, columns, x, y, gapX = 40, gapY = 40 }) => {
  const bx = await boxes(ids);
  const cw = Math.max(...ids.map((i) => bx[i].w)), ch = Math.max(...ids.map((i) => bx[i].h));
  for (const [i, id] of ids.entries()) {
    const b = bx[id];
    const cx = x + (i % columns) * (cw + gapX) + cw / 2, cy = y + Math.floor(i / columns) * (ch + gapY) + ch / 2;
    await shift(id, Math.round(cx - (b.x0 + b.w / 2)), Math.round(cy - (b.y0 + b.h / 2)));
  }
  return ok(`Grid of ${ids.length}: ${columns} per row, cells ${Math.round(cw)}×${Math.round(ch)}.`);
};

H.tpl_recolor = async ({ from, to }) => {
  const f = from.toLowerCase();
  const changed = [];
  for (const l of await layers()) {
    const patch = {};
    if (typeof l.fill === 'string' && l.fill.toLowerCase() === f) patch.fill = to;
    if (typeof l.stroke === 'string' && l.stroke.toLowerCase() === f) patch.stroke = to;
    if (Object.keys(patch).length) { await call('update_layer', { nodeId: l.id, ...patch }); changed.push(l.name); }
  }
  return ok(changed.length ? `${from} → ${to} on ${changed.join(', ')}.` : `No layer uses ${from}. (Icons and badges keep their own colours: re-add them.)`);
};

H.tpl_bulk_set = async ({ ids, props }) => {
  for (const id of ids) await H.tpl_set({ ...props, id });
  return ok(`Updated ${ids.length} layers: ${Object.keys(props).join(', ')}.`);
};

H.tpl_visibility = async ({ ids, visible }) => {
  for (const id of ids) await call('update_layer', { nodeId: (await layer(id)).id, visible });
  return ok(`${visible ? 'Shown' : 'Hidden'}: ${ids.join(', ')}.`);
};

H.tpl_timeline = async () => {
  const comp = await activeComp();
  const rows = [];
  for (const l of await layers()) {
    if (l.kind === 'null' && l.name.startsWith('Beat')) continue;
    const tracks = await tracksOf(l);
    const ts = tracks.flatMap((t) => t.keys.map((k) => k[0]));
    rows.push(`${l.name.padEnd(22)} ${ts.length ? `${Math.min(...ts).toFixed(2)}s → ${Math.max(...ts).toFixed(2)}s  (${tracks.map((t) => t.prop).join(', ')})` : 'static'}`);
  }
  return ok(`"${comp.name}" — ${comp.durationSeconds}s\n${rows.join('\n')}`);
};

const NAMED = { overshoot: OVERSHOOT, snappy: [0.2, 0.9, 0.1, 1], smooth: [0.45, 0, 0.55, 1], anticipate: [0.36, -0.4, 0.6, 1] };
H.tpl_easing = async ({ id, easing, prop }) => {
  const l = await layer(id);
  const tracks = (await tracksOf(l)).filter((t) => !prop || t.prop === prop);
  const targets = tracks.flatMap((t) => t.keys.map((k) => ({ nodeId: l.id, prop: t.prop, t: k[0], ...(NAMED[easing] ? { easing: 'bezier', bezier: NAMED[easing] } : { easing }) })));
  if (!targets.length) return ok(`"${id}" has no keyframes${prop ? ` on ${prop}` : ''}.`);
  await call('set_easing', { targets });
  return ok(`"${id}": ${targets.length} keys now ${easing}.`);
};

H.tpl_duplicate = async ({ id, newId, dx = 0, dy = 0, dt = 0 }) => {
  const l = await layer(id);
  if (l.kind === 'text') {
    await H.tpl_text({ id: newId, text: l.text, x: l.x + dx, y: l.y + dy, font: l.fontFamily, size: l.fontSize, weight: l.fontWeight, color: l.fill, align: lib().align[await layerKey(id)] ?? 'center' });
  } else if (l.kind === 'shape') {
    const meta = (lib().shapes ?? {})[await layerKey(id)] ?? {};
    await H.tpl_shape({ id: newId, shape: meta.shape ?? 'rect', x: l.x + dx, y: l.y + dy, width: l.width, height: l.height, fill: l.fill, ...pick(meta, ['cornerRadius', 'points', 'stroke', 'strokeWidth']), ...pick(l, ['rotation', 'opacity']) });
  } else throw new Error(`tpl_duplicate copies shape and text layers; "${id}" is ${l.kind}.`);
  const copy = await layer(newId);
  const keyframes = (await tracksOf(l)).filter((t) => /^(x|y|scale|scaleX|scaleY|rotation|opacity)$/.test(t.prop))
    .flatMap((t) => t.keys.map(([tt, v, e]) => ({ nodeId: copy.id, prop: t.prop, t: Math.max(0, tt + dt), value: v + (t.prop === 'x' ? dx : t.prop === 'y' ? dy : 0), easing: EASINGS.includes(e) ? e : 'easeInOut' })));
  if (keyframes.length) await call('set_keyframes', { keyframes });
  return ok(`"${newId}" copies "${id}" (+${dx},${dy} px, +${dt}s, ${keyframes.length} keys).`);
};

H.tpl_counter = async (a) => {
  await ensureUnique(a.id);
  const comp = await activeComp();
  if (a.font) {
    // In a real font: ONE text layer whose Source Text is an expression (Premation evaluates it per frame) counting
    // from → to with an ease-out, thousands separated.
    const at = a.at ?? 0, d = Math.max(0.01, a.duration ?? 1.5), dec = a.decimals ?? 0;
    // created with its widest value (the larger end, formatted) so the text box fits every number the expression shows
    const widest = (() => { const v = Math.max(Math.abs(a.from), Math.abs(a.to)) * (Math.min(a.from, a.to) < 0 ? -1 : 1), [i, f] = Number(v).toFixed(dec).split('.'); return ((a.commas ?? true) ? i.replace(/\B(?=(\d{3})+(?!\d))/g, ',') : i) + (f ? '.' + f : ''); })();
    await H.tpl_text({ id: a.id, text: widest, x: a.x, y: a.y, size: a.size ?? 120, font: a.font, weight: a.weight ?? 400, color: a.color ?? '#FFFFFF', start: a.start, end: a.end });
    const commas = (a.commas ?? true) ? `var q = s.split('.'), n = q[0], o = ''; while (n.length > 3) { o = ',' + n.slice(n.length - 3) + o; n = n.slice(0, n.length - 3); } s = n + o + (q.length > 1 ? '.' + q[1] : '');` : '';
    const expr = `var p = Math.min(1, Math.max(0, (time - ${at}) / ${d})); var v = ${a.from} + (${a.to} - ${a.from}) * ${a.ease === 'linear' ? 'p' : '(1 - Math.pow(1 - p, 3))'}; var s = v.toFixed(${dec}); ${commas} s`;
    await call('set_expression', { nodeId: (await layer(a.id)).id, prop: 'sourceText', expression: expr });
    return ok(`Counter "${a.id}" in ${a.font}: ${a.from} → ${a.to} from ${at}s over ${d}s (one text layer, an expression).`);
  }
  // The Numbers effect draws on its layer's own canvas: a transparent full-frame shape (an adjustment layer shows nothing).
  await call('create_layer', { kind: 'shape', shape: 'rect', name: a.id, x: comp.width / 2, y: comp.height / 2, width: comp.width, height: comp.height, fill: 'none' });
  const l = await layer(a.id);
  const r = await call('add_effect', { nodeId: l.id, type: 'numbers', params: { value: a.from, decimals: a.decimals ?? 0, useCommas: a.commas ?? true, positionX: a.x - comp.width / 2, positionY: a.y - comp.height / 2, size: a.size ?? 120, ...(a.color ? { color: a.color } : {}) } });
  const fxId = r.match(/effectId[":\s]+([\w:-]+)/)?.[1] ?? r.match(/'([\w-]+)'/)?.[1];
  if (!fxId) throw new Error(`Could not read the effect id from: ${r.slice(0, 200)}`);
  await call('set_keyframes', { keyframes: [
    { nodeId: l.id, prop: `effect.${fxId}.value`, t: a.at ?? 0, value: a.from, easing: 'easeOut' },
    { nodeId: l.id, prop: `effect.${fxId}.value`, t: (a.at ?? 0) + (a.duration ?? 1.5), value: a.to, easing: 'linear' }] });
  await setTiming(l.id, a.start, a.end);
  return ok(`Counter "${a.id}": ${a.from} → ${a.to} from ${a.at ?? 0}s over ${a.duration ?? 1.5}s at ${a.x},${a.y}.`);
};

// ── media slots ──────────────────────────────────────────────────────────────
H.tpl_media_slot = async (a) => {
  await ensureUnique(a.id);
  if (a.placeholder) {
    await H.tpl_shape({ id: `${a.id} frame`, shape: 'rect', x: a.x, y: a.y, width: a.width, height: a.height, fill: a.placeholder, start: a.start, end: a.end });
  }
  await call('create_media_slot', { name: a.id, x: a.x, y: a.y, width: a.width, height: a.height, fit: a.fit ?? 'cover' });
  const l = await layer(a.id);
  // filled before its bar is set: a clip's own length bounds the bar it can have
  if (a.media) await call('fill_media_slot', { nodeId: l.id, assetId: (await assetFor(a.media)).id });
  await setTiming(l.id, a.start, a.end, a.media || a.in !== undefined ? (a.in ?? 0) : undefined);
  if (a.shape === 'circle') {
    for (const n of [a.id, ...(a.placeholder ? [`${a.id} frame`] : [])]) await call('create_mask', { nodeId: (await layer(n)).id, shape: 'ellipse', feather: 1 });
  }
  if (a.label) {
    await call('set_template_fields', { mode: 'merge', fields: [{ id: `${a.id}_media`, label: a.label, kind: 'media', group: 'Media', default: '', fit: a.fit ?? 'cover', target: { nodeId: l.id, componentType: 'Transform', prop: 'src' } }] });
  }
  return ok(`Media slot "${a.id}" ${a.width}×${a.height} at ${a.x},${a.y} (fit ${a.fit ?? 'cover'})${a.label ? `, field "${a.label}"` : ''}${a.placeholder ? `, frame "${a.id} frame"` : ''}.`);
};

H.tpl_import = async ({ paths }) => {
  const missing = paths.filter((p) => !fs.existsSync(p));
  if (missing.length) throw new Error(`Not found: ${missing.join(', ')}`);
  await call('import_media', { paths, placeOnTimeline: false });
  return ok(`Imported ${paths.length} file(s): ${paths.map((p) => path.basename(p)).join(', ')}. Use them with tpl_media.`);
};

async function assetFor(media) {
  const r = json(await call('list_assets'));
  const assets = r.assets ?? [];
  const base = path.basename(media);
  const a = assets.find((x) => x.id === media || x.name === media || x.name === base || x.name === base.replace(/\.[^.]+$/, ''));
  if (!a) throw new Error(`"${media}" is not imported yet. Imported: ${assets.map((x) => x.name).join(', ') || '(none)'} — use tpl_import first.`);
  return a;
}

H.tpl_media = async ({ id, media }) => {
  const l = await layer(id);
  const a = await assetFor(media);
  return ok(await call('fill_media_slot', { nodeId: l.id, assetId: a.id }));
};

// ── using a template ─────────────────────────────────────────────────────────
async function fieldList() {
  return json(await call('get_template_fields')).fields ?? [];
}
H.tpl_fields = async () => {
  const f = await fieldList();
  return ok(f.length ? f.map((x) => `${x.id} — "${x.label}" (${x.kind}) default ${JSON.stringify(x.default)}`).join('\n') : 'This template has no editable fields yet (tpl_expose).');
};
async function writeField(f, value) {
  if (f.kind === 'media' || f.kind === 'image') {
    // A media slot: the value is an imported file name / path / asset id.
    const asset = await assetFor(String(value));
    await call('fill_media_slot', { nodeId: f.target.nodeId, assetId: asset.id });
    return;
  }
  for (const t of [f.target, ...(f.alsoTargets ?? [])]) {
    const patch = f.kind === 'text' ? { text: String(value) }
      : f.kind === 'color' ? { [t.prop === 'stroke' ? 'stroke' : 'fill']: String(value) }
      : f.kind === 'font' ? { fontFamily: String(value) }
      : f.kind === 'toggle' ? { visible: Number(value) !== 0 }
      : f.kind === 'number' && t.prop === 'scale' ? { scaleX: Number(value), scaleY: Number(value) }
      : null;
    if (!patch) throw new Error(`Field "${f.label}" (${f.kind}) cannot be filled here.`);
    await call('update_layer', { nodeId: t.nodeId, ...patch });
  }
}
H.tpl_fill = async ({ values }) => {
  const fields = await fieldList();
  const done = [];
  for (const [key, value] of Object.entries(values)) {
    const f = fields.find((x) => x.id === key || x.label === key);
    if (!f) throw new Error(`No field "${key}". Fields: ${fields.map((x) => `${x.id} ("${x.label}")`).join(', ')}`);
    await writeField(f, value);
    done.push(`${f.label} = ${JSON.stringify(value)}`);
  }
  const fitted = await applyFitRules();
  return ok(`Filled: ${done.join(', ')}.${fitted ? ` Re-fitted ${fitted}.` : ''}`);
};
H.tpl_reset = async () => {
  const fields = await fieldList();
  // Media slots keep their last clip: an empty slot has no source to go back to.
  for (const f of fields) if (f.kind !== 'media' && f.kind !== 'image') await writeField(f, f.default);
  await applyFitRules();
  return ok(`Reset ${fields.length} field(s) to their defaults.`);
};
H.tpl_batch = async ({ rows, format = 'mp4', at }) => {
  const comp = await activeComp();
  const out = [];
  try {
    for (const [i, row] of rows.entries()) {
      await H.tpl_fill({ values: row.values });
      const r = await H.tpl_export({ format, at, fileName: row.fileName ?? `${comp.name.replace(/[^\w-]+/g, '-')}-${String(i + 1).padStart(2, '0')}` });
      out.push(textOf(r));
    }
  } finally {
    await H.tpl_reset();
    await call('save_project').catch(() => {});
  }
  return ok(out.join('\n'));
};

// ── server ───────────────────────────────────────────────────────────────────
const server = new Server({ name: 'premation-templates', version: '1.0.0' }, { capabilities: { tools: {} } });
server.setRequestHandler(ListToolsRequestSchema, async () => ({ tools }));
// ── recipes: every building call is recorded per template ────────────────────
// A recipe is the template as the list of function calls that built it, so a
// template can be copied, rebuilt at another size, or saved to a file and loaded
// in another pack — all without code.
const NOT_RECORDED = new Set(['tpl_open_pack', 'tpl_new', 'tpl_select', 'tpl_delete_template', 'tpl_list', 'tpl_preview', 'tpl_filmstrip',
  'tpl_save', 'tpl_export', 'tpl_batch', 'tpl_fill', 'tpl_reset', 'tpl_fields', 'tpl_info', 'tpl_timeline', 'tpl_library', 'tpl_sounds',
  'tpl_palette', 'tpl_text_style', 'tpl_import', 'tpl_read_layers', 'tpl_read_video', 'tpl_profile', 'tpl_check', 'tpl_pack_check', 'tpl_audio_qc', 'tpl_icons', 'tpl_split_layer', 'tpl_layer_info', 'tpl_photo_kit', 'tpl_techniques', 'tpl_recipe', 'tpl_copy_template', 'tpl_save_recipe', 'tpl_load_recipe']);
const RECIPE_DIR = path.join(OUT_DIR, 'recipes');
const recipeFile = (key) => path.join(RECIPE_DIR, 'packs', `${key.replace(/[\\/:*?"<>|]+/g, '_')}.json`);
function readRecipe(key) { try { return JSON.parse(fs.readFileSync(recipeFile(key), 'utf8')); } catch { return null; } }
function writeRecipe(key, r) { fs.mkdirSync(path.dirname(recipeFile(key)), { recursive: true }); fs.writeFileSync(recipeFile(key), JSON.stringify(r, null, 1)); }
async function keyOf(templateName) {
  const state = json(await call('get_app_state'));
  return `${state.project?.name}/${templateName ?? (await activeComp()).name}`;
}

const SX = ['x', 'x1', 'x2'], SY = ['y', 'y1', 'y2'];
const SS = ['width', 'height', 'size', 'strokeWidth', 'cornerRadius', 'distance', 'padX', 'padY', 'maxWidth', 'maxHeight', 'minWidth',
  'margin', 'marginX', 'marginY', 'gap', 'gapX', 'gapY', 'offsetX', 'offsetY', 'minSize', 'maxSize'];
/** Map one call's coordinates from a WxH frame onto another. Sizes scale uniformly by s.
 *  fit: the whole design scaled and centred (letterboxed).
 *  pin: each position keeps its distance to the nearest edge — left / centre / right third,
 *       top / middle / bottom third — so a lower third stays at the bottom of a vertical frame. */
function mapX(v, m) {
  if (m.mode === 'fit') return v * m.s + m.ox;
  return v < m.W / 3 ? v * m.s : v > (2 * m.W) / 3 ? m.W2 - (m.W - v) * m.s : m.W2 / 2 + (v - m.W / 2) * m.s;
}
function mapY(v, m) {
  if (m.mode === 'fit') return v * m.s + m.oy;
  return v < m.H / 3 ? v * m.s : v > (2 * m.H) / 3 ? m.H2 - (m.H - v) * m.s : m.H2 / 2 + (v - m.H / 2) * m.s;
}
function mapArgs(tool, args, m) {
  if (!m) return args;
  const out = { ...args };
  for (const k of SX) if (typeof out[k] === 'number') out[k] = Math.round(mapX(out[k], m));
  for (const k of SY) if (typeof out[k] === 'number') out[k] = Math.round(mapY(out[k], m));
  for (const k of SS) if (typeof out[k] === 'number') out[k] = Math.round(out[k] * m.s * 100) / 100;
  if (tool === 'tpl_keys' && Array.isArray(out.keys)) {
    const f = out.prop === 'x' ? (v) => mapX(v, m) : out.prop === 'y' ? (v) => mapY(v, m) : null;
    if (f) out.keys = out.keys.map((k) => ({ ...k, value: Math.round(f(k.value)) }));
  }
  return out;
}
async function replay(calls, m) {
  const failed = [];
  for (const c of calls) {
    try { await H[c.tool](resolveColors(mapArgs(c.tool, c.args, m), lib().palette)); } catch (err) { failed.push(`${c.tool}: ${String(err?.message ?? err).slice(0, 120)}`); }
  }
  return failed;
}
async function buildFromRecipe(recipe, { name, width, height, fps, duration, background, mode = 'pin' }) {
  const head = recipe.template;
  const W = width ?? head.width ?? 1920, Hh = height ?? head.height ?? 1080;
  await H.tpl_new({ name, duration: duration ?? head.duration, width: W, height: Hh, fps: fps ?? head.fps ?? 60, background: background ?? head.background });
  const s = Math.min(W / (head.width ?? 1920), Hh / (head.height ?? 1080));
  const W0 = head.width ?? 1920, H0 = head.height ?? 1080;
  const m = W === W0 && Hh === H0 ? null : { mode, s, W: W0, H: H0, W2: W, H2: Hh, ox: (W - W0 * s) / 2, oy: (Hh - H0 * s) / 2 };
  const failed = await replay(recipe.calls, m);
  return { W, Hh, failed };
}

tools.push(
  { name: 'tpl_recipe', description: 'Show the recorded recipe (the function calls that built it) of the active template, or of `name`.',
    inputSchema: { type: 'object', properties: { name: STR } } },
  { name: 'tpl_copy_template', description: 'Copy a template as newName by replaying its recipe — optionally at another size (e.g. 1080×1920 vertical: the design is scaled to fit and tpl_place layers re-anchor to the new frame), length or background.',
    inputSchema: { type: 'object', required: ['name', 'newName'], properties: { name: STR, newName: STR, width: { type: 'integer' }, height: { type: 'integer' }, mode: { type: 'string', enum: ['pin', 'fit'], default: 'pin', description: 'pin: keep each element near its edge (default); fit: scale the whole design to fit.' }, fps: NUM, duration: NUM, background: COLOR } } },
  { name: 'tpl_save_recipe', description: `Save a template's recipe to ${path.join(OUT_DIR, 'recipes')}\\<file>.json — a portable, code-free template definition.`,
    inputSchema: { type: 'object', required: ['file'], properties: { name: { type: 'string', description: 'Template (default: active).' }, file: STR } } },
  { name: 'tpl_load_recipe', description: 'Build a template in the open pack from a saved recipe file, optionally renamed / resized.',
    inputSchema: { type: 'object', required: ['file'], properties: { file: STR, name: STR, width: { type: 'integer' }, height: { type: 'integer' }, mode: { type: 'string', enum: ['pin', 'fit'], default: 'pin' }, duration: NUM, background: COLOR } } },
);

H.tpl_recipe = async ({ name }) => {
  const r = readRecipe(await keyOf(name));
  if (!r) return ok(`No recipe recorded for ${name ?? 'this template'} (only templates built through these functions have one).`);
  return ok(`${r.template.name}: ${r.calls.length} calls\n${r.calls.map((c, i) => `${String(i + 1).padStart(3)}. ${c.tool} ${JSON.stringify(c.args)}`).join('\n')}`);
};
H.tpl_copy_template = async ({ name, newName, ...size }) => {
  const r = readRecipe(await keyOf(name));
  if (!r) throw new Error(`No recipe for "${name}", so it cannot be copied (it was not built through these functions).`);
  const { W, Hh, failed } = await buildFromRecipe(r, { name: newName, ...size });
  return ok(`"${newName}" (${W}×${Hh}) rebuilt from ${r.calls.length} calls of "${name}".${failed.length ? `\nSkipped:\n${failed.join('\n')}` : ''}`);
};
H.tpl_save_recipe = async ({ name, file }) => {
  const r = readRecipe(await keyOf(name));
  if (!r) throw new Error(`No recipe for ${name ?? 'the active template'}.`);
  const out = path.join(RECIPE_DIR, `${file.replace(/\.json$/i, '')}.json`);
  fs.mkdirSync(RECIPE_DIR, { recursive: true });
  fs.writeFileSync(out, JSON.stringify(r, null, 1));
  return ok(`Saved ${r.calls.length} calls to ${out}.`);
};
H.tpl_load_recipe = async ({ file, name, ...size }) => {
  const f = fs.existsSync(file) ? file : path.join(RECIPE_DIR, `${file.replace(/\.json$/i, '')}.json`);
  if (!fs.existsSync(f)) throw new Error(`No recipe file ${f}.`);
  const r = JSON.parse(fs.readFileSync(f, 'utf8'));
  const { W, Hh, failed } = await buildFromRecipe(r, { name: name ?? r.template.name, ...size });
  return ok(`Built "${name ?? r.template.name}" (${W}×${Hh}) from ${r.calls.length} calls.${failed.length ? `\nSkipped:\n${failed.join('\n')}` : ''}`);
};

// ── editing through the recipe: rebuild the template from changed calls ──────
async function rebuildWith(change) {
  const key = await keyOf();
  const r = readRecipe(key);
  if (!r) throw new Error('This template has no recipe (it was not started with tpl_new), so it cannot be rebuilt.');
  const next = change(structuredClone(r));
  const comp = await activeComp();
  await H.tpl_delete_template({ name: comp.name });
  const { failed } = await buildFromRecipe(next, { name: comp.name, width: comp.width, height: comp.height, fps: comp.fps, duration: next.template.duration });
  writeRecipe(key, next);
  await call('save_project').catch(() => {});
  return { next, failed };
}
const skipped = (failed) => (failed.length ? `\nSkipped:\n${failed.join('\n')}` : '');
const TIME_KEYS = ['at', 'duration', 'start', 'end', 'step', 'drawAt', 'drawDuration'];
function retimeArgs(args, f) {
  const out = { ...args };
  for (const k of TIME_KEYS) if (typeof out[k] === 'number') out[k] = Math.round(out[k] * f * 1000) / 1000;
  if (Array.isArray(out.keys)) out.keys = out.keys.map((k) => ({ ...k, t: Math.round(k.t * f * 1000) / 1000 }));
  return out;
}
function swapColors(v, map) {
  if (typeof v === 'string') { const hit = Object.keys(map).find((k) => k.toLowerCase() === v.toLowerCase()); return hit ? map[hit] : v; }
  if (Array.isArray(v)) return v.map((x) => swapColors(x, map));
  if (v && typeof v === 'object') return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, swapColors(x, map)]));
  return v;
}

tools.push(
  { name: 'tpl_undo', description: 'Undo the last `steps` building calls of the active template (rebuilds it from its recipe without them).',
    inputSchema: { type: 'object', properties: { steps: { type: 'integer', minimum: 1, default: 1 } } } },
  { name: 'tpl_rebuild', description: 'Rebuild the active template cleanly from its recipe (drops any hand edits made outside these functions).', inputSchema: { type: 'object', properties: {} } },
  { name: 'tpl_edit_step', description: 'Change the parameters of one recorded step (numbers from tpl_recipe) and rebuild: e.g. {"step":12,"args":{"fill":"#FF7A1A"}}. args are merged into the step\'s own.',
    inputSchema: { type: 'object', required: ['step', 'args'], properties: { step: { type: 'integer', minimum: 1 }, args: { type: 'object' } } } },
  { name: 'tpl_remove_step', description: 'Remove recorded steps (numbers from tpl_recipe) and rebuild.',
    inputSchema: { type: 'object', required: ['steps'], properties: { steps: { type: 'array', items: { type: 'integer', minimum: 1 } } } } },
  { name: 'tpl_retheme', description: 'Swap colours everywhere in the active template — shapes, text, icons, badges, gradients — by rebuilding it: {"#FFCF2E":"#22D3EE", "$orange":"$red"}.',
    inputSchema: { type: 'object', required: ['colors'], properties: { colors: { type: 'object', additionalProperties: STR } } } },
  { name: 'tpl_retime', description: 'Make the whole active template faster or slower: factor 0.5 = twice as fast, 2 = half speed (all times and the length scale).',
    inputSchema: { type: 'object', required: ['factor'], properties: { factor: { type: 'number', exclusiveMinimum: 0 } } } },
);
for (const n of ['tpl_undo', 'tpl_rebuild', 'tpl_edit_step', 'tpl_remove_step', 'tpl_retheme', 'tpl_retime']) NOT_RECORDED.add(n);

H.tpl_undo = async ({ steps = 1 }) => {
  let dropped = [];
  const { next, failed } = await rebuildWith((r) => { dropped = r.calls.splice(Math.max(0, r.calls.length - steps)); return r; });
  return ok(`Undid ${dropped.map((c) => c.tool).join(', ') || 'nothing'}; ${next.calls.length} steps remain.${skipped(failed)}`);
};
H.tpl_rebuild = async () => {
  const { next, failed } = await rebuildWith((r) => r);
  return ok(`Rebuilt from ${next.calls.length} steps.${skipped(failed)}`);
};
H.tpl_edit_step = async ({ step, args }) => {
  let before;
  const { failed } = await rebuildWith((r) => {
    const c = r.calls[step - 1];
    if (!c) throw new Error(`No step ${step} (the recipe has ${r.calls.length}).`);
    before = c.tool;
    c.args = { ...c.args, ...args };
    return r;
  });
  return ok(`Step ${step} (${before}) now ${JSON.stringify(args)}; template rebuilt.${skipped(failed)}`);
};
/** Layer ids a call creates (so later calls that use them go with it). */
const CREATES = new Set(['tpl_background', 'tpl_shape', 'tpl_text', 'tpl_icon', 'tpl_media_slot', 'tpl_line', 'tpl_group', 'tpl_particles', 'tpl_burst', 'tpl_badge', 'tpl_counter', 'tpl_progress_bar', 'tpl_duplicate',
  'tpl_flash', 'tpl_glitch', 'tpl_screen_shake', 'tpl_grade', 'tpl_ticker', 'tpl_callout', 'tpl_highlight', 'tpl_spotlight', 'tpl_split_screen', 'tpl_cursor_click',
  'tpl_stat', 'tpl_arrow', 'tpl_paragraph', 'tpl_marker', 'tpl_title', 'tpl_transition', 'tpl_slideshow', 'tpl_text_media', 'tpl_kinetic', 'tpl_overlay', 'tpl_3d_text', 'tpl_3d_shape', 'tpl_lens_flare', 'tpl_technique',
  'tpl_cam', 'tpl_carousel', 'tpl_glass_card', 'tpl_scribble', 'tpl_hud', 'tpl_chat', 'tpl_map_pin', 'tpl_path', 'tpl_import_layers']);
function createdIds(c) {
  const id = c.tool === 'tpl_duplicate' ? c.args.newId : c.args.id;
  if (!id || !CREATES.has(c.tool)) return [];
  return { tpl_media_slot: [id, `${id} frame`], tpl_badge: [id, `${id} text`], tpl_progress_bar: [id, `${id} track`], tpl_ticker: [id, `${id} bar`],
    tpl_callout: [id, `${id} dot`, `${id} line`, `${id} pill`], tpl_cursor_click: [id, `${id} ripple`], tpl_stat: [id, `${id} label`], tpl_arrow: [id, `${id} head`],
    tpl_split_screen: [`${id} A`, `${id} B`, `${id} A frame`, `${id} B frame`, `${id} divider`],
    tpl_glass_card: [id, `${id} title`, `${id} subtitle`, `${id} group`], tpl_scribble: [id, `${id} 2`, `${id} head`],
    tpl_hud: ['ring', 'inner', 'ticks', 'cross h', 'cross v', 'label', 'leader'].map((p) => `${id} ${p}`), tpl_map_pin: [id, `${id} pulse 1`, `${id} pulse 2`, `${id} label`, `${id} label text`],
    tpl_carousel: Array.from({ length: c.args.count ?? 0 }, (_, i) => [`${id} ${i + 1}`, `${id} ${i + 1} frame`]).flat(),
    tpl_chat: (c.args.messages ?? []).flatMap((_, i) => [`${id} ${i + 1}`, `${id} ${i + 1} bubble`, ...[1, 2, 3].map((d) => `${id} ${i + 1} typing ${d}`)]) }[c.tool] ?? [id];
}
/** Remove a set of layer ids from later calls: drop calls about them, trim them out of lists. */
function withoutLayers(calls, gone) {
  const out = [];
  for (const c of calls) {
    const a = { ...c.args };
    if ([a.id, a.box, a.text && c.tool === 'tpl_fit_box' ? a.text : undefined, a.to, a.from && c.tool === 'tpl_copy_style' ? a.from : undefined, a.relativeTo].some((v) => typeof v === 'string' && gone.has(v)) && !CREATES.has(c.tool)) continue;
    for (const k of ['ids', 'alsoIds', 'children', 'to']) {
      if (Array.isArray(a[k])) { a[k] = a[k].filter((v) => !gone.has(v)); if (!a[k].length && k !== 'alsoIds') a.__empty = true; }
    }
    if (a.__empty) continue;
    out.push({ ...c, args: a });
  }
  return out;
}
H.tpl_remove_step = async ({ steps }) => {
  const drop = new Set(steps);
  let removedLayers = [];
  const { next, failed } = await rebuildWith((r) => {
    const gone = new Set(r.calls.filter((_, i) => drop.has(i + 1)).flatMap(createdIds));
    removedLayers = [...gone];
    r.calls = withoutLayers(r.calls.filter((_, i) => !drop.has(i + 1)), gone);
    return r;
  });
  return ok(`Removed step(s) ${steps.join(', ')}${removedLayers.length ? ` and everything using ${removedLayers.join(', ')}` : ''}; ${next.calls.length} steps remain.${skipped(failed)}`);
};
H.tpl_retheme = async ({ colors }) => {
  const { failed } = await rebuildWith((r) => { r.calls = r.calls.map((c) => ({ ...c, args: swapColors(c.args, colors) })); r.template.background = swapColors(r.template.background, colors); return r; });
  return ok(`Re-themed: ${Object.entries(colors).map(([a, b]) => `${a} → ${b}`).join(', ')}.${skipped(failed)}`);
};
H.tpl_retime = async ({ factor }) => {
  const { next, failed } = await rebuildWith((r) => { r.calls = r.calls.map((c) => ({ ...c, args: c.tool === 'tpl_loop' ? { ...c.args, speed: (c.args.speed ?? 0.5) / factor } : retimeArgs(c.args, factor) })); r.template.duration = Math.round(r.template.duration * factor * 1000) / 1000; return r; });
  return ok(`Retimed ×${factor}: now ${next.template.duration}s.${skipped(failed)}`);
};

// ── starter kits: a whole template in one call ───────────────────────────────
const KITS = ['lower_third', 'subscribe', 'title_card', 'chapter', 'end_screen', 'stinger', 'social_handle', 'countdown',
  'facecam_frame', 'kill_feed', 'victory', 'starting_soon', 'brb', 'follower_alert', 'quote', 'notification', 'poll', 'score_bug',
  'timeline', 'comparison', 'testimonial', 'product_promo', 'event', 'sale', 'logo_intro', 'credits', 'checklist', 'agenda',
  'cinematic_opener', 'glitch_opener', 'neon_sign', 'typographic_promo', 'instagram_story', 'youtube_intro', 'photo_slideshow', 'text_reveal_opener', 'minimal_titles', 'transition_pack',
  'gold_title', 'chrome_title', 'logo_spin_3d', 'shapes_3d_opener', 'product_turntable', 'parallax_photo',
  'news_flash', 'documentary_opener', 'podcast_intro', 'ai_chat', 'hud_title', 'carousel_gallery', 'map_intro', 'name_card', 'mad_zoom_opener'];
/** A kit's recipe for a W×H frame. Texts and colours come from the call; layout uses tpl_place so it fits any size. */
/**
 * The modern pass every kit goes through: the devices that date a template (starbursts, ribbons and shields, scrolling
 * tickers, rainbow / radial gradients, drop shadows, outline strokes on filled boxes, bouncy pops, pulses and wiggles,
 * scanlines, light leaks, confetti) become their current equivalents — flat accent blocks, monospace label rows,
 * tone-on-tone grounds, expo rises and settles, light grain. Ids stay the same, so every later step still applies.
 */
function modernise(calls, c, type, W, Hh) {
  const u = Math.min(W, Hh), out = [], text = type?.text?.font ?? 'Inter', mono = 'JetBrains Mono', drop = new Set(), badges = new Set(); let lightGround = false;
  const mix = (p, q, t) => { const rgb = (h) => { const v = parseInt(String(h).replace('#', '').slice(0, 6), 16); return [v >> 16, (v >> 8) & 255, v & 255]; }; const a = rgb(p), b = rgb(q); return '#' + a.map((v, k) => Math.round(v + (b[k] - v) * t).toString(16).padStart(2, '0')).join(''); };
  const lum = (h) => { const v = parseInt(String(h ?? '#000').replace('#', '').slice(0, 6), 16); return (0.299 * (v >> 16) + 0.587 * ((v >> 8) & 255) + 0.114 * (v & 255)) / 255; };
  // a kit designed on a light ground keeps a light ground (its text is dark): paper, not ink
  const groundFor = (orig) => (lum(orig?.[0]) > 0.5 ? [c.light && lum(c.light) > 0.5 ? c.light : '#F2F0EB', mix(lum(c.light) > 0.5 ? c.light : '#F2F0EB', '#000000', 0.04)] : [lum(c.dark) < 0.5 ? c.dark : '#0B0B0C', mix(lum(c.dark) < 0.5 ? c.dark : '#0B0B0C', '#FFFFFF', 0.05)]);
  for (const call of calls) {
    const a = { ...(call.args ?? {}) }, tool = call.tool;
    if (drop.has(a.id)) continue;
    if (tool === 'tpl_background') { const g = groundFor(a.colors); lightGround = lum(g[0]) > 0.5; out.push({ tool, args: { id: a.id, colors: g, kind: 'linear', angle: 90 } }); continue; }
    if (tool === 'tpl_animated_bg') { out.push({ tool, args: { ...a, colors: [c.dark, mix(c.dark, c.primary, 0.3), mix(c.dark, c.light, 0.1), mix(c.dark, c.primary, 0.18)], speed: Math.min(a.speed ?? 0.2, 0.35) } }); continue; }
    if (tool === 'tpl_pattern_bg') { out.push({ tool, args: { ...a, colors: [c.dark, mix(c.dark, c.light, 0.5)], opacity: Math.min(a.opacity ?? 20, 8) } }); continue; }
    if (tool === 'tpl_badge' && !['speech_bubble', 'arrow'].includes(a.kind)) {
      badges.add(a.id); badges.add(`${a.id} text`);
      // a flat accent block with its label centred on its caps
      const h = Math.round(Math.min(a.height, Math.max(u * 0.07, a.height * 0.42))), size = a.size ?? Math.round(h * 0.42);
      const w = Math.round(Math.max(a.kind === 'circle' || a.kind === 'starburst' ? a.width : 0, (String(a.text ?? '').length * size * 0.62) + h * 0.9, h * 2.2));
      out.push({ tool: 'tpl_shape', args: { id: a.id, shape: 'rect', x: a.x, y: a.y, width: w, height: h, cornerRadius: Math.round(h * 0.18), fill: a.color ?? c.primary, start: a.start, end: a.end } });
      if (a.text) out.push({ tool: 'tpl_text', args: { id: `${a.id} text`, text: String(a.text).toUpperCase(), x: a.x, y: a.y, valign: 'caps', size, font: text, weight: 700, color: a.textColor ?? c.dark, tracking: Math.round(size * 0.08), start: a.start, end: a.end } });
      continue;
    }
    if (tool === 'tpl_ticker') {
      // a quiet row of monospace labels over a hairline, not a scrolling news bar
      const y = Math.min(a.y ?? Hh - u * 0.06, Hh * 0.95 - u * 0.012); /* inside the bottom safe line */
      out.push({ tool: 'tpl_shape', args: { id: `${a.id} bar`, shape: 'rect', x: W / 2, y: y - u * 0.03, width: W * 0.9, height: 1, fill: mix(c.dark, c.light, 0.3) } });
      out.push({ tool: 'tpl_text', args: { id: a.id, text: (a.items ?? []).join('   /   ').toUpperCase(), x: W / 2, y, valign: 'caps', size: Math.round(u * 0.02), font: mono, weight: 500, color: mix(c.dark, c.light, 0.6), tracking: 3 } });
      out.push({ tool: 'tpl_text_fx', args: { id: a.id, effect: 'scramble', at: 0.6, duration: 0.8 } });
      continue;
    }
    if (tool === 'tpl_style' && a.style === 'shadow') continue;
    if (tool === 'tpl_shape' && a.fill && a.fill !== 'none' && a.strokeWidth) { delete a.stroke; delete a.strokeWidth; }
    if (tool === 'tpl_text' && a.strokeWidth) { delete a.stroke; delete a.strokeWidth; } // outlined type is a 2000s sticker look
    // white / paper type on a ground that went light becomes ink (only the plain light colours: accents on blocks stay)
    { const isLight = (v) => [String(c.light).toLowerCase(), '#ffffff', '#fafaf7'].includes(String(v).toLowerCase()), ink = lum(c.dark) < 0.5 ? c.dark : '#0B0B0C';
      if (tool === 'tpl_kinetic' && lightGround && a.colors) a.colors = a.colors.map((v) => (isLight(v) ? ink : v));
      if (tool === 'tpl_title' && lightGround && isLight(a.color)) a.color = ink; }
    if (tool === 'tpl_text' && lightGround && a.color && [String(c.light).toLowerCase(), '#ffffff', '#fafaf7'].includes(String(a.color).toLowerCase())) a.color = lum(c.dark) < 0.5 ? c.dark : '#0B0B0C';
    if (tool === 'tpl_overlay') { if (['scanlines', 'dust', 'light_leaks', 'halation', 'vhs', 'grunge', 'film_burn', 'chrome', 'dreamy'].includes(a.kind)) continue;
      if (a.kind === 'grain') a.amount = Math.min(a.amount ?? 10, 7); if (a.kind === 'vignette') a.amount = Math.min(a.amount ?? 30, 18); }
    if (tool === 'tpl_particles' && ['confetti', 'bubbles', 'sparkles', 'snow'].includes(a.kind)) continue;
    if (tool === 'tpl_loop' && (['pulse', 'wiggle', 'blink', 'sway'].includes(a.motion) || (a.motion === 'spin' && badges.has(a.id)))) continue;
    if (tool === 'tpl_animate') {
      if (['pulse', 'wiggle_rotate', 'shake', 'bounce'].includes(a.preset)) continue;
      if (a.preset === 'pop_in') { a.preset = 'settle_in'; a.from = 1.06; a.duration = Math.max(a.duration ?? 0.5, 0.55); }
      else if (a.preset === 'zoom_in') { a.from = Math.min(a.from ?? 1.4, 1.12); a.duration = Math.max(a.duration ?? 0.5, 0.6); }
      else if (a.preset === 'pop_out') a.preset = 'fade_out';
      else if (a.preset === 'slide_in') { a.distance = Math.min(a.distance ?? 200, u * 0.08); a.duration = Math.max(a.duration ?? 0.5, 0.6); }
      a.curve = 'expo';
    }
    if (tool === 'tpl_stagger') { if (['pulse', 'wiggle_rotate', 'shake', 'bounce'].includes(a.preset)) continue; if (a.preset === 'pop_in') a.preset = 'settle_in'; }
    if (tool === 'tpl_title' && !['rise', 'split_reveal', 'typewriter', 'cinematic'].includes(a.style)) a.style = ['slam', 'stomp', 'pop', 'flip'].includes(a.style) ? 'rise' : 'split_reveal';
    if (tool === 'tpl_text_fx' && ['wave', 'rotate_letters', 'scale_letters', 'color_sweep'].includes(a.effect)) a.effect = 'blur_in';
    if (tool === 'tpl_screen_shake') a.amount = Math.min(a.amount ?? 30, u * 0.008);
    if (tool === 'tpl_transition' && ['pixelate', 'glitch', 'burn', 'liquid', 'camera_roll'].includes(a.style)) a.style = { pixelate: 'zoom_in', glitch: 'whip_left', burn: 'blur', liquid: 'blur', camera_roll: 'spin_cw' }[a.style];
    out.push({ tool, args: a });
  }
  return out;
}

const STYLE_NAMES = ['modern', 'sport', 'tech', 'luxury', 'editorial', 'playful', 'cinematic', 'minimal', 'retro'];
function kitRecipe(kind, o) {
  const W = o.width, Hh = o.height, u = Math.min(W, Hh) / 1080;          // u: 1 at 1080p
  // colours: the style's palette (o.type, resolved by tpl_kit), overridden by any colour passed in
  const c = { ...(o.type?.palette ?? { primary: '#FFCF2E', secondary: '#FF7A1A', dark: '#14213D', light: '#FAFAF7' }), ...o.colors };
  // shades derived from the palette, so no kit carries a colour of its own that fights the style
  { const rgb = (h) => { const v = parseInt(String(h).replace('#', '').slice(0, 6), 16); return [v >> 16, (v >> 8) & 255, v & 255]; }, hex = (a) => '#' + a.map((v) => Math.round(Math.max(0, Math.min(255, v))).toString(16).padStart(2, '0')).join('');
    const mix = (p, q, t) => { const a = rgb(p), b = rgb(q); return hex(a.map((v, k) => v + (b[k] - v) * t)); };
    Object.assign(c, { deep: mix(c.dark, '#000000', 0.4), tint: mix(c.primary, c.dark, 0.35), soft: mix(c.primary, c.light, 0.45), deepAccent: mix(c.primary, c.dark, 0.4),
      g10: mix(c.light, c.dark, 0.1), g20: mix(c.light, c.dark, 0.2), g40: mix(c.light, c.dark, 0.4), g55: mix(c.light, c.dark, 0.55), g65: mix(c.light, c.dark, 0.65), g75: mix(c.light, c.dark, 0.75), g85: mix(c.light, c.dark, 0.85) }); }
  const t = o.texts ?? {};
  const R = (n) => Math.round(n * u);
  const D = o.duration;
  const calls = [];
  const add = (tool, args) => calls.push({ tool, args });
  const outAt = Math.max(0.6, D - 0.6);
  switch (kind) {
    case 'lower_third': {
      add('tpl_shape', { id: 'Bar', shape: 'rect', x: R(420), y: Hh - R(210), width: R(640), height: R(100), cornerRadius: R(10), fill: c.primary });
      add('tpl_shape', { id: 'Tick', shape: 'rect', x: R(92), y: Hh - R(210), width: R(18), height: R(100), fill: c.secondary });
      add('tpl_text', { id: 'Name', text: t.title ?? 'YOUR NAME', x: R(130), y: Hh - R(210), valign: 'caps', size: R(54), weight: 900, color: c.dark, align: 'left' });
      add('tpl_fit_text', { id: 'Name', maxWidth: R(560), minSize: R(24) });
      add('tpl_shape', { id: 'Sub bar', shape: 'rect', x: R(370), y: Hh - R(128), width: R(540), height: R(52), cornerRadius: R(8), fill: c.dark });
      add('tpl_text', { id: 'Subtitle', text: t.subtitle ?? 'WHAT YOU DO', x: R(130), y: Hh - R(128), valign: 'caps', size: R(30), weight: 700, color: c.light, align: 'left', tracking: 2 });
      add('tpl_fit_text', { id: 'Subtitle', maxWidth: R(480), minSize: R(16) });
      add('tpl_animate', { id: 'Tick', preset: 'grow_y', at: 0, duration: 0.35 });
      add('tpl_animate', { id: 'Bar', preset: 'slide_in', at: 0.1, duration: 0.5, direction: 'left', distance: R(120) });
      add('tpl_text_fx', { id: 'Name', effect: 'words_in', at: 0.3, duration: 0.4 });
      add('tpl_animate', { id: 'Sub bar', preset: 'slide_in', at: 0.35, duration: 0.45, direction: 'left', distance: R(120) });
      add('tpl_animate', { id: 'Subtitle', preset: 'fade_in', at: 0.55, duration: 0.3 });
      add('tpl_stagger', { ids: ['Subtitle', 'Name'], preset: 'fade_out', at: outAt - 0.15, step: 0.05, duration: 0.25 });
      add('tpl_stagger', { ids: ['Sub bar', 'Bar'], preset: 'slide_out', at: outAt - 0.1, step: 0.1, duration: 0.4, direction: 'left', distance: R(120) });
      add('tpl_animate', { id: 'Tick', preset: 'shrink_y', at: outAt + 0.3, duration: 0.25 });
      add('tpl_expose', { id: 'Name', label: 'Name', kind: 'text' });
      add('tpl_expose', { id: 'Subtitle', label: 'Subtitle', kind: 'text' });
      add('tpl_expose', { id: 'Bar', label: 'Main colour', kind: 'color' });
      add('tpl_expose', { id: 'Tick', label: 'Accent colour', kind: 'color' });
      break;
    }
    case 'subscribe': {
      add('tpl_shape', { id: 'Button', shape: 'rect', x: W / 2 - R(80), y: Hh - R(170), width: R(420), height: R(104), cornerRadius: R(52), fill: c.secondary });
      add('tpl_text', { id: 'Label', text: t.title ?? 'SUBSCRIBE', x: W / 2 - R(80), y: Hh - R(168), size: R(48), weight: 900, color: c.light });
      add('tpl_fit_box', { box: 'Button', text: 'Label', padX: R(56), minWidth: R(300) });
      add('tpl_shape', { id: 'Bell bg', shape: 'ellipse', x: W / 2 + R(220), y: Hh - R(170), width: R(104), height: R(104), fill: c.primary });
      add('tpl_icon', { id: 'Bell', icon: 'bell', x: W / 2 + R(220), y: Hh - R(170), size: R(60), color: c.dark });
      add('tpl_text', { id: 'Channel', text: t.subtitle ?? 'YOURCHANNEL', x: W / 2, y: Hh - R(275), size: R(34), weight: 800, color: c.light, tracking: 6, shadow: true });
      add('tpl_group', { id: 'Callout', children: ['Button', 'Label', 'Bell bg', 'Bell'] });
      add('tpl_animate', { id: 'Callout', preset: 'slide_in', at: 0, duration: 0.55, direction: 'down', distance: R(240) });
      add('tpl_reveal', { id: 'Channel', style: 'wipe_right', at: 0.3, duration: 0.4 });
      add('tpl_animate', { id: 'Button', preset: 'pulse', at: 1.4, duration: 0.3, amount: 0.92 });
      add('tpl_animate', { id: 'Bell', preset: 'wiggle_rotate', at: 1.8, duration: 0.7, amount: 18 });
      add('tpl_animate', { id: 'Channel', preset: 'fade_out', at: outAt - 0.1, duration: 0.3 });
      add('tpl_animate', { id: 'Callout', preset: 'slide_out', at: outAt, duration: 0.45, direction: 'down', distance: R(240) });
      add('tpl_expose', { id: 'Label', label: 'Button text', kind: 'text' });
      add('tpl_expose', { id: 'Channel', label: 'Channel name', kind: 'text' });
      add('tpl_expose', { id: 'Button', label: 'Button colour', kind: 'color' });
      break;
    }
    case 'title_card': {
      add('tpl_background', { id: 'Backdrop', colors: [c.dark, c.deep], kind: 'radial' });
      add('tpl_particles', { id: 'Sparkles', kind: 'stars', amount: 30, color: c.primary });
      add('tpl_text', { id: 'Kicker', text: t.subtitle ?? 'EPISODE 1', x: W / 2, y: Hh / 2 - R(130), size: R(40), weight: 800, color: c.secondary, tracking: 10 });
      add('tpl_text', { id: 'Title', text: t.title ?? 'YOUR TITLE', x: W / 2, y: Hh / 2, size: R(150), weight: 900, color: c.primary, stroke: c.dark, strokeWidth: R(10) });
      add('tpl_fit_text', { id: 'Title', maxWidth: W * 0.86, minSize: R(48) });
      add('tpl_line', { id: 'Rule', x1: W / 2 - R(260), y1: Hh / 2 + R(110), x2: W / 2 + R(260), y2: Hh / 2 + R(110), color: c.secondary, width: R(8), drawAt: 0.5, drawDuration: 0.5 });
      add('tpl_text_fx', { id: 'Kicker', effect: 'tracking_in', at: 0.1, duration: 0.5 });
      add('tpl_text_fx', { id: 'Title', effect: 'scale_letters', at: 0.25, duration: 0.6 });
      add('tpl_text_fx', { id: 'Title', effect: 'color_sweep', at: 1.3, duration: 0.8, color: c.light });
      add('tpl_animate', { id: 'Title', preset: 'zoom_in', at: 0.25, duration: D - 0.25, from: 0.96 });
      add('tpl_stagger', { ids: ['Rule', 'Kicker', 'Title'], preset: 'fade_out', at: outAt, step: 0.06, duration: 0.3 });
      add('tpl_expose', { id: 'Title', label: 'Title', kind: 'text' });
      add('tpl_expose', { id: 'Kicker', label: 'Kicker', kind: 'text' });
      add('tpl_expose', { id: 'Title', label: 'Title colour', kind: 'color' });
      break;
    }
    case 'chapter': {
      add('tpl_background', { id: 'Backdrop', colors: [c.dark] });
      add('tpl_shape', { id: 'Stripe', shape: 'rect', x: W / 2, y: Hh / 2, width: W * 1.5, height: R(360), fill: c.deep, rotation: -8 });
      add('tpl_text', { id: 'Number', text: t.number ?? '01', x: W / 2 - R(420), y: Hh / 2, size: R(300), weight: 900, color: c.primary });
      add('tpl_shape', { id: 'Rule', shape: 'rect', x: W / 2 - R(200), y: Hh / 2, width: R(10), height: R(240), fill: c.secondary });
      add('tpl_text', { id: 'Tag', text: t.subtitle ?? 'CHAPTER', x: W / 2 - R(150), y: Hh / 2 - R(80), size: R(38), weight: 800, color: c.primary, align: 'left', tracking: 10 });
      add('tpl_text', { id: 'Title', text: t.title ?? 'THE BEGINNING', x: W / 2 - R(150), y: Hh / 2 + R(30), size: R(110), weight: 900, color: c.light, align: 'left' });
      add('tpl_fit_text', { id: 'Title', maxWidth: W * 0.95 - (W / 2 - R(150)) - R(8), minSize: R(40) }); /* to the safe zone's right edge */
      add('tpl_animate', { id: 'Stripe', preset: 'slide_in', at: 0, duration: 0.55, direction: 'right', distance: W });
      add('tpl_animate', { id: 'Number', preset: 'zoom_in', at: 0.15, duration: 0.4, from: 1.5 });
      add('tpl_animate', { id: 'Rule', preset: 'grow_y', at: 0.3, duration: 0.4 });
      add('tpl_text_fx', { id: 'Tag', effect: 'tracking_in', at: 0.45, duration: 0.4 });
      add('tpl_text_fx', { id: 'Title', effect: 'words_in', at: 0.55, duration: 0.5 });
      add('tpl_stagger', { ids: ['Title', 'Tag', 'Rule', 'Number'], preset: 'fade_out', at: outAt, step: 0.05, duration: 0.25 });
      add('tpl_expose', { id: 'Number', label: 'Number', kind: 'text' });
      add('tpl_expose', { id: 'Tag', label: 'Tag', kind: 'text' });
      add('tpl_expose', { id: 'Title', label: 'Title', kind: 'text' });
      add('tpl_expose', { id: 'Backdrop', label: 'Background', kind: 'color' });
      break;
    }
    case 'end_screen': {
      add('tpl_background', { id: 'Backdrop', colors: [c.g85, c.dark, c.deep], kind: 'radial' });
      add('tpl_text', { id: 'Heading', text: t.title ?? 'THANKS FOR WATCHING!', x: W / 2, y: R(170), size: R(100), weight: 900, color: c.primary, stroke: c.dark, strokeWidth: R(8) });
      add('tpl_fit_text', { id: 'Heading', maxWidth: W * 0.9, minSize: R(40) });
      const bw = Math.min(R(720), W * 0.42), bh = bw * 9 / 16;
      add('tpl_shape', { id: 'Video left', shape: 'rect', x: W / 2 - bw / 2 - R(30), y: Hh / 2 + R(20), width: bw, height: bh, cornerRadius: R(18), fill: c.deep, stroke: c.primary, strokeWidth: R(8) });
      add('tpl_duplicate', { id: 'Video left', newId: 'Video right', dx: bw + R(60) });
      add('tpl_text', { id: 'Left label', text: t.left ?? 'NEXT VIDEO', x: W / 2 - bw / 2 - R(30), y: Hh / 2 + R(20) + bh / 2 + R(40), size: R(34), weight: 800, color: c.light, tracking: 6 });
      add('tpl_duplicate', { id: 'Left label', newId: 'Right label', dx: bw + R(60) });
      add('tpl_set', { id: 'Right label', text: t.right ?? 'BEST VIDEO' });
      add('tpl_text', { id: 'Footer', text: t.subtitle ?? 'SUBSCRIBE FOR MORE', x: W / 2, y: Hh - R(90), size: R(34), weight: 800, color: c.light, tracking: 8 });
      add('tpl_text_fx', { id: 'Heading', effect: 'scale_letters', at: 0.1, duration: 0.6 });
      add('tpl_stagger', { ids: ['Video left', 'Video right'], preset: 'pop_in', at: 0.5, step: 0.12, duration: 0.45 });
      add('tpl_stagger', { ids: ['Left label', 'Right label', 'Footer'], preset: 'fade_in', at: 0.9, step: 0.1, duration: 0.3 });
      add('tpl_loop', { id: 'Heading', motion: 'float', speed: 0.4, amount: R(6) });
      add('tpl_expose', { id: 'Heading', label: 'Heading', kind: 'text' });
      add('tpl_expose', { id: 'Left label', label: 'Left label', kind: 'text' });
      add('tpl_expose', { id: 'Right label', label: 'Right label', kind: 'text' });
      add('tpl_expose', { id: 'Footer', label: 'Footer', kind: 'text' });
      add('tpl_expose', { id: 'Heading', label: 'Accent', kind: 'color' });
      break;
    }
    case 'stinger': {
      add('tpl_wipe', { id: 'Wipe', style: o.style ?? 'bars', at: 0, duration: D, colors: [c.secondary, c.primary, c.light], direction: o.direction ?? 'right' });
      add('tpl_sfx', { sound: 'sfx-whoosh', at: 0 });
      break;
    }
    case 'social_handle': {
      add('tpl_shape', { id: 'Pill', shape: 'rect', x: W / 2, y: Hh - R(150), width: R(520), height: R(96), cornerRadius: R(48), fill: c.dark, stroke: c.primary, strokeWidth: R(5) });
      add('tpl_shape', { id: 'Icon bg', shape: 'ellipse', x: W / 2 - R(210), y: Hh - R(150), width: R(76), height: R(76), fill: c.primary });
      add('tpl_icon', { id: 'Icon', icon: o.icon ?? 'play', x: W / 2 - R(210), y: Hh - R(150), size: R(42), color: c.dark });
      add('tpl_text', { id: 'Handle', text: t.title ?? '@yourhandle', x: W / 2 - R(155), y: Hh - R(148), size: R(46), weight: 800, color: c.light, align: 'left' });
      add('tpl_fit_text', { id: 'Handle', maxWidth: R(900), minSize: R(24) });
      add('tpl_fit_box', { box: 'Pill', text: 'Handle', padX: R(40), minWidth: R(420) });
      add('tpl_group', { id: 'Handle group', children: ['Pill', 'Icon bg', 'Icon', 'Handle'] });
      add('tpl_animate', { id: 'Handle group', preset: 'pop_in', at: 0, duration: 0.45 });
      add('tpl_text_fx', { id: 'Handle', effect: 'scramble', at: 0.25, duration: 0.6 });
      add('tpl_loop', { id: 'Icon', motion: 'sway', speed: 0.6, amount: 8 });
      add('tpl_animate', { id: 'Handle group', preset: 'pop_out', at: outAt, duration: 0.35 });
      add('tpl_expose', { id: 'Handle', label: 'Handle', kind: 'text' });
      add('tpl_expose', { id: 'Icon bg', label: 'Icon colour', kind: 'color' });
      break;
    }
    case 'countdown': {
      add('tpl_background', { id: 'Backdrop', colors: [c.dark, c.deep], kind: 'radial' });
      const n = o.from ?? 3, each = D / (n + 0.5);
      for (let i = 0; i < n; i++) {
        const id = `Count ${n - i}`, at = i * each;
        add('tpl_shape', { id: `${id} ring`, shape: 'ellipse', x: W / 2, y: Hh / 2, width: R(420), height: R(420), fill: 'none', stroke: i % 2 ? c.secondary : c.primary, strokeWidth: R(16), start: at, end: at + each });
        add('tpl_text', { id, text: String(n - i), x: W / 2, y: Hh / 2, size: R(300), weight: 900, color: c.light, start: at, end: at + each });
        add('tpl_animate', { id: `${id} ring`, preset: 'pop_in', at, duration: 0.35 });
        add('tpl_animate', { id, preset: 'zoom_in', at, duration: 0.35, from: 1.6 });
        add('tpl_animate', { id, preset: 'fade_out', at: at + each - 0.15, duration: 0.15 });
      }
      add('tpl_text', { id: 'Go', text: t.title ?? 'GO!', x: W / 2, y: Hh / 2, size: R(260), weight: 900, color: c.primary, start: n * each });
      add('tpl_animate', { id: 'Go', preset: 'pop_in', at: n * each, duration: 0.3 });
      add('tpl_expose', { id: 'Go', label: 'Final word', kind: 'text' });
      break;
    }
    case 'facecam_frame': {
      const fw = R(480), fh = R(270), fx = W - fw / 2 - Math.max(R(40), W * 0.05), fy = Hh - fh / 2 - Math.max(R(40), Hh * 0.05) - R(52); /* the name tag under the frame stays in the safe zone */
      add('tpl_shape', { id: 'Frame', shape: 'rect', x: fx, y: fy, width: fw + R(16), height: fh + R(16), cornerRadius: R(20), fill: c.primary });
      add('tpl_media_slot', { id: 'Facecam', x: fx, y: fy, width: fw, height: fh, fit: 'cover', label: 'Facecam', placeholder: c.deep });
      add('tpl_shape', { id: 'Name tag', shape: 'rect', x: fx, y: fy + fh / 2 + R(8), width: R(260), height: R(50), cornerRadius: R(25), fill: c.dark, stroke: c.primary, strokeWidth: R(4) });
      add('tpl_text', { id: 'Name', text: t.title ?? 'YOURNAME', x: fx, y: fy + fh / 2 + R(10), size: R(28), weight: 900, color: c.light, tracking: 2 });
      add('tpl_fit_box', { box: 'Name tag', text: 'Name', padX: R(28), minWidth: R(160) });
      add('tpl_animate', { id: 'Frame', preset: 'pop_in', at: 0, duration: 0.45 });
      add('tpl_animate', { id: 'Facecam frame', preset: 'pop_in', at: 0.05, duration: 0.45 });
      add('tpl_animate', { id: 'Facecam', preset: 'pop_in', at: 0.05, duration: 0.45 });
      add('tpl_animate', { id: 'Name tag', preset: 'slide_in', at: 0.4, duration: 0.35, direction: 'down', distance: R(40) });
      add('tpl_animate', { id: 'Name', preset: 'fade_in', at: 0.5, duration: 0.25 });
      add('tpl_expose', { id: 'Name', label: 'Name', kind: 'text' });
      add('tpl_expose', { id: 'Frame', label: 'Frame colour', kind: 'color' });
      break;
    }
    case 'kill_feed': {
      const y0 = R(150), x = W - R(330);
      add('tpl_shape', { id: 'Row', shape: 'rect', x, y: y0, width: R(560), height: R(64), cornerRadius: R(12), fill: c.deep, stroke: c.secondary, strokeWidth: R(3) });
      add('tpl_text', { id: 'Player', text: t.title ?? 'DUCKYTHEGAMER', x: x - R(260), y: y0 + R(2), size: R(28), weight: 900, color: c.primary, align: 'left' });
      add('tpl_icon', { id: 'Weapon', icon: 'star', x: x + R(40), y: y0, size: R(32), color: c.light });
      add('tpl_text', { id: 'Victim', text: t.subtitle ?? 'PLAYER261', x: x + R(260), y: y0 + R(2), size: R(28), weight: 800, color: c.light, align: 'right' });
      add('tpl_fit_text', { id: 'Player', maxWidth: R(250), minSize: R(16) });
      add('tpl_fit_text', { id: 'Victim', maxWidth: R(190), minSize: R(16) });
      add('tpl_group', { id: 'Feed', children: ['Row', 'Player', 'Weapon', 'Victim'] });
      add('tpl_animate', { id: 'Feed', preset: 'slide_in', at: 0, duration: 0.35, direction: 'right', distance: R(600) });
      add('tpl_animate', { id: 'Row', preset: 'pulse', at: 0.4, duration: 0.25, amount: 1.05 });
      add('tpl_animate', { id: 'Feed', preset: 'slide_out', at: D - 0.45, duration: 0.35, direction: 'right', distance: R(600) });
      add('tpl_expose', { id: 'Player', label: 'Player', kind: 'text' });
      add('tpl_expose', { id: 'Victim', label: 'Eliminated', kind: 'text' });
      add('tpl_expose', { id: 'Row', label: 'Accent', kind: 'color', prop: 'stroke' });
      break;
    }
    case 'victory': {
      add('tpl_particles', { id: 'Confetti', kind: 'confetti', x: W / 2, y: Hh / 2 - R(60), amount: 70 });
      add('tpl_badge', { id: 'Banner', kind: 'ribbon', x: W / 2, y: Hh / 2, width: R(1000), height: R(170), color: c.secondary, stroke: c.dark, strokeWidth: R(8), text: t.title ?? 'VICTORY ROYALE', textColor: c.light });
      add('tpl_icon', { id: 'Trophy', icon: 'trophy', x: W / 2, y: Hh / 2 - R(190), size: R(150), color: c.primary });
      add('tpl_text', { id: 'Sub', text: t.subtitle ?? '#1 OUT OF 100', x: W / 2, y: Hh / 2 + R(150), size: R(44), weight: 900, color: c.primary, tracking: 6 });
      add('tpl_flash', { id: 'Flash', at: 0.05, duration: 0.3 });
      add('tpl_animate', { id: 'Banner', preset: 'grow_x', at: 0.1, duration: 0.45 });
      add('tpl_text_fx', { id: 'Banner text', effect: 'scale_letters', at: 0.35, duration: 0.5 });
      add('tpl_animate', { id: 'Trophy', preset: 'pop_in', at: 0.5, duration: 0.45 });
      add('tpl_loop', { id: 'Trophy', motion: 'float', speed: 0.6, amount: R(8) });
      add('tpl_text_fx', { id: 'Sub', effect: 'tracking_in', at: 0.8, duration: 0.5 });
      add('tpl_screen_shake', { id: 'Impact', at: 0.1, duration: 0.45, amount: R(25) });
      add('tpl_expose', { id: 'Banner text', label: 'Banner', kind: 'text' });
      add('tpl_expose', { id: 'Sub', label: 'Subtitle', kind: 'text' });
      break;
    }
    case 'starting_soon':
    case 'brb': {
      const soon = kind === 'starting_soon';
      add('tpl_background', { id: 'Backdrop', colors: [c.dark, c.deep], kind: 'radial' });
      add('tpl_particles', { id: 'Bubbles', kind: 'bubbles', amount: 20, color: c.primary });
      add('tpl_text', { id: 'Heading', text: t.title ?? (soon ? 'STARTING SOON' : 'BE RIGHT BACK'), x: W / 2, y: Hh / 2 - R(40), size: R(140), weight: 900, color: c.primary, stroke: c.dark, strokeWidth: R(10) });
      add('tpl_fit_text', { id: 'Heading', maxWidth: W * 0.86, minSize: R(48) });
      add('tpl_text', { id: 'Sub', text: t.subtitle ?? (soon ? 'GRAB A SNACK — WE GO LIVE IN A MOMENT' : 'DON\'T GO ANYWHERE'), x: W / 2, y: Hh / 2 + R(90), size: R(40), weight: 800, color: c.light, tracking: 4 });
      add('tpl_fit_text', { id: 'Sub', maxWidth: W * 0.8, minSize: R(20) });
      add('tpl_progress_bar', { id: 'Loader', x: W / 2, y: Hh / 2 + R(180), width: R(700), height: R(22), track: c.deep, fill: c.secondary, from: 0, to: 100, at: 0, duration: D });
      add('tpl_ticker', { id: 'Ticker', items: [t.left ?? 'FOLLOW FOR MORE', t.right ?? 'NEW VIDEOS EVERY WEEK'], y: Hh - R(45), height: R(70), bar: c.secondary, color: c.light });
      add('tpl_text_fx', { id: 'Heading', effect: 'words_in', at: 0, duration: 0.6 });
      add('tpl_loop', { id: 'Heading', motion: 'pulse', speed: 0.5, amount: 0.03 });
      add('tpl_text_fx', { id: 'Heading', effect: 'wave', at: 2, duration: 1.2, amount: R(18) });
      add('tpl_animate', { id: 'Sub', preset: 'fade_in', at: 0.5, duration: 0.4 });
      add('tpl_expose', { id: 'Heading', label: 'Heading', kind: 'text' });
      add('tpl_expose', { id: 'Sub', label: 'Message', kind: 'text' });
      add('tpl_expose', { id: 'Heading', label: 'Accent', kind: 'color' });
      break;
    }
    case 'follower_alert': {
      add('tpl_badge', { id: 'Card', kind: 'pill', x: W / 2, y: R(180), width: R(760), height: R(140), color: c.dark, stroke: c.primary, strokeWidth: R(6) });
      add('tpl_shape', { id: 'Icon bg', shape: 'ellipse', x: W / 2 - R(290), y: R(180), width: R(104), height: R(104), fill: c.primary });
      add('tpl_icon', { id: 'Icon', icon: 'heart', x: W / 2 - R(290), y: R(182), size: R(56), color: c.secondary });
      add('tpl_text', { id: 'Kicker', text: t.subtitle ?? 'NEW FOLLOWER', x: W / 2 - R(210), y: R(148), size: R(30), weight: 800, color: c.primary, align: 'left', tracking: 6 });
      add('tpl_text', { id: 'Name', text: t.title ?? 'QUACKSBLOX', x: W / 2 - R(210), y: R(200), size: R(54), weight: 900, color: c.light, align: 'left' });
      add('tpl_fit_text', { id: 'Name', maxWidth: R(560), minSize: R(24) });
      add('tpl_group', { id: 'Alert', children: ['Card', 'Icon bg', 'Icon', 'Kicker', 'Name'] });
      add('tpl_animate', { id: 'Alert', preset: 'slide_in', at: 0, duration: 0.5, direction: 'up', distance: R(300) });
      add('tpl_animate', { id: 'Icon', preset: 'pulse', at: 0.6, duration: 0.4, amount: 1.25 });
      add('tpl_text_fx', { id: 'Name', effect: 'scramble', at: 0.4, duration: 0.6 });
      add('tpl_particles', { id: 'Hearts', kind: 'sparkles', amount: 40, start: 0.5, end: 2 });
      add('tpl_animate', { id: 'Alert', preset: 'slide_out', at: D - 0.5, duration: 0.45, direction: 'up', distance: R(300) });
      add('tpl_sfx', { sound: 'sfx-click', at: 0.4 });
      add('tpl_expose', { id: 'Name', label: 'Name', kind: 'text' });
      add('tpl_expose', { id: 'Kicker', label: 'Kicker', kind: 'text' });
      break;
    }
    case 'quote': {
      add('tpl_background', { id: 'Backdrop', colors: [c.dark, c.deep], kind: 'linear', angle: 90 });
      add('tpl_text', { id: 'Mark', text: '“', x: W / 2 - R(620), y: Hh / 2 - R(170), size: R(300), weight: 900, color: c.secondary });
      add('tpl_text', { id: 'Quote', text: t.title ?? 'THIS PHONE RUNS FORTNITE AT 120 FPS.', x: W / 2, y: Hh / 2 - R(20), size: R(76), weight: 900, color: c.light });
      add('tpl_fit_text', { id: 'Quote', maxWidth: W * 0.8, minSize: R(32) });
      add('tpl_line', { id: 'Rule', x1: W / 2 - R(80), y1: Hh / 2 + R(90), x2: W / 2 + R(80), y2: Hh / 2 + R(90), color: c.primary, width: R(6), drawAt: 1.2, drawDuration: 0.4 });
      add('tpl_text', { id: 'Author', text: t.subtitle ?? 'DUCKYTHEGAMER', x: W / 2, y: Hh / 2 + R(150), size: R(36), weight: 800, color: c.primary, tracking: 8 });
      add('tpl_animate', { id: 'Mark', preset: 'pop_in', at: 0, duration: 0.4 });
      add('tpl_text_fx', { id: 'Quote', effect: 'words_in', at: 0.2, duration: 1 });
      add('tpl_text_fx', { id: 'Author', effect: 'tracking_in', at: 1.4, duration: 0.5 });
      add('tpl_stagger', { ids: ['Author', 'Rule', 'Quote', 'Mark'], preset: 'fade_out', at: outAt, step: 0.05, duration: 0.3 });
      add('tpl_expose', { id: 'Quote', label: 'Quote', kind: 'text' });
      add('tpl_expose', { id: 'Author', label: 'Author', kind: 'text' });
      break;
    }
    case 'notification': {
      const nx = W - R(380), ny = R(130);
      add('tpl_shape', { id: 'Toast', shape: 'rect', x: nx, y: ny, width: R(660), height: R(150), cornerRadius: R(28), fill: c.light });
      add('tpl_style', { id: 'Toast', style: 'shadow', color: '#000000', size: R(30), opacity: 0.35, distance: R(10), angle: 90 });
      add('tpl_shape', { id: 'App icon', shape: 'rect', x: nx - R(250), y: ny, width: R(96), height: R(96), cornerRadius: R(22), fill: c.secondary });
      add('tpl_icon', { id: 'Glyph', icon: o.icon ?? 'bell', x: nx - R(250), y: ny, size: R(52), color: c.light });
      add('tpl_text', { id: 'App', text: t.subtitle ?? 'YOUTUBE', x: nx - R(180), y: ny - R(36), size: R(24), weight: 800, color: c.g55, align: 'left', tracking: 3 });
      add('tpl_text', { id: 'Message', text: t.title ?? 'DUCKYTHEGAMER uploaded a new video', x: nx - R(180), y: ny + R(14), size: R(32), weight: 800, color: c.dark, align: 'left' });
      add('tpl_fit_text', { id: 'Message', maxWidth: R(470), minSize: R(18) });
      add('tpl_group', { id: 'Notification', children: ['Toast', 'App icon', 'Glyph', 'App', 'Message'] });
      add('tpl_animate', { id: 'Notification', preset: 'slide_in', at: 0, duration: 0.45, direction: 'up', distance: R(260) });
      add('tpl_animate', { id: 'Glyph', preset: 'wiggle_rotate', at: 0.5, duration: 0.6, amount: 16 });
      add('tpl_animate', { id: 'Notification', preset: 'slide_out', at: D - 0.5, duration: 0.4, direction: 'up', distance: R(260) });
      add('tpl_expose', { id: 'Message', label: 'Message', kind: 'text' });
      add('tpl_expose', { id: 'App', label: 'App name', kind: 'text' });
      add('tpl_expose', { id: 'App icon', label: 'Icon colour', kind: 'color' });
      break;
    }
    case 'poll': {
      add('tpl_background', { id: 'Backdrop', colors: [c.dark, c.deep], kind: 'radial' });
      add('tpl_text', { id: 'Question', text: t.title ?? 'WHICH PHONE WINS?', x: W / 2, y: R(200), size: R(90), weight: 900, color: c.primary });
      add('tpl_fit_text', { id: 'Question', maxWidth: W * 0.86, minSize: R(36) });
      const opts = [t.left ?? 'iPHONE 18 PRO', t.right ?? 'GALAXY S27'];
      const pct = [o.from ?? 64, 100 - (o.from ?? 64)];
      for (const [i, label] of opts.entries()) {
        const y = R(470) + i * R(220);
        add('tpl_text', { id: `Option ${i + 1}`, text: label, x: W / 2 - R(520), y: y - R(60), size: R(44), weight: 900, color: c.light, align: 'left' });
        add('tpl_progress_bar', { id: `Bar ${i + 1}`, x: W / 2, y: y + R(10), width: R(1040), height: R(56), track: c.deep, fill: i ? c.secondary : c.primary, from: 0, to: pct[i], at: 0.6 + i * 0.15, duration: 1.4 });
        add('tpl_counter', { id: `Pct ${i + 1}`, from: 0, to: pct[i], x: W / 2 + R(600), y: y + R(10), size: R(56), color: c.light, at: 0.6 + i * 0.15, duration: 1.4 });
        add('tpl_animate', { id: `Option ${i + 1}`, preset: 'slide_in', at: 0.3 + i * 0.12, duration: 0.4, direction: 'left', distance: R(80) });
        add('tpl_expose', { id: `Option ${i + 1}`, label: `Option ${i + 1}`, kind: 'text' });
      }
      add('tpl_text_fx', { id: 'Question', effect: 'words_in', at: 0, duration: 0.5 });
      add('tpl_expose', { id: 'Question', label: 'Question', kind: 'text' });
      break;
    }
    case 'score_bug': {
      const y = R(70);
      add('tpl_shape', { id: 'Bug', shape: 'rect', x: W / 2, y, width: R(620), height: R(84), cornerRadius: R(16), fill: c.dark, stroke: c.primary, strokeWidth: R(4) });
      add('tpl_shape', { id: 'Home tab', shape: 'rect', x: W / 2 - R(195), y, width: R(210), height: R(64), cornerRadius: R(10), fill: c.primary });
      add('tpl_shape', { id: 'Away tab', shape: 'rect', x: W / 2 + R(195), y, width: R(210), height: R(64), cornerRadius: R(10), fill: c.secondary });
      add('tpl_text', { id: 'Home', text: t.left ?? 'DUCKY', x: W / 2 - R(195), y: y + R(2), size: R(34), weight: 900, color: c.dark });
      add('tpl_text', { id: 'Away', text: t.right ?? 'RIVAL', x: W / 2 + R(195), y: y + R(2), size: R(34), weight: 900, color: c.dark });
      add('tpl_fit_text', { id: 'Home', maxWidth: R(190), minSize: R(16) });
      add('tpl_fit_text', { id: 'Away', maxWidth: R(190), minSize: R(16) });
      add('tpl_text', { id: 'Score', text: t.title ?? '3 - 1', x: W / 2, y: y + R(2), size: R(42), weight: 900, color: c.light });
      add('tpl_group', { id: 'Scoreboard', children: ['Bug', 'Home tab', 'Away tab', 'Home', 'Away', 'Score'] });
      add('tpl_animate', { id: 'Scoreboard', preset: 'slide_in', at: 0, duration: 0.5, direction: 'up', distance: R(160) });
      add('tpl_animate', { id: 'Score', preset: 'pulse', at: 0.7, duration: 0.3, amount: 1.2 });
      add('tpl_expose', { id: 'Home', label: 'Home', kind: 'text' });
      add('tpl_expose', { id: 'Away', label: 'Away', kind: 'text' });
      add('tpl_expose', { id: 'Score', label: 'Score', kind: 'text' });
      add('tpl_expose', { id: 'Home tab', label: 'Home colour', kind: 'color' });
      add('tpl_expose', { id: 'Away tab', label: 'Away colour', kind: 'color' });
      break;
    }
    case 'timeline': {
      const items = (o.items?.length ? o.items : ['2019|Founded', '2021|First product', '2023|1M users', '2025|Global launch']).map((x) => String(x).split('|'));
      add('tpl_background', { id: 'Backdrop', colors: [c.dark, c.deep], kind: 'linear', angle: 90 });
      add('tpl_text', { id: 'Title', text: t.title ?? 'OUR JOURNEY', x: W / 2, y: R(170), size: R(84), weight: 900, color: c.primary });
      const x0 = R(160), x1 = W - R(160), ly = Hh / 2 + R(40);
      add('tpl_line', { id: 'Track', x1: x0, y1: ly, x2: x1, y2: ly, color: c.light, width: R(6), drawAt: 0.3, drawDuration: 1.2 });
      items.forEach(([year, label], i) => {
        const x = x0 + ((x1 - x0) * (i + 0.5)) / items.length, at = 0.4 + (1.2 * (i + 0.5)) / items.length;
        add('tpl_shape', { id: `Dot ${i + 1}`, shape: 'ellipse', x, y: ly, width: R(36), height: R(36), fill: c.secondary, stroke: c.light, strokeWidth: R(5) });
        add('tpl_text', { id: `Year ${i + 1}`, text: year ?? '', x, y: ly - R(80), size: R(54), weight: 900, color: c.light });
        add('tpl_text', { id: `Label ${i + 1}`, text: label ?? '', x, y: ly + R(80), size: R(32), weight: 700, color: c.primary });
        add('tpl_fit_text', { id: `Label ${i + 1}`, maxWidth: ((x1 - x0) / items.length) * 0.92, minSize: R(16) });
        add('tpl_animate', { id: `Dot ${i + 1}`, preset: 'pop_in', at, duration: 0.3 });
        add('tpl_animate', { id: `Year ${i + 1}`, preset: 'slide_in', at: at + 0.05, duration: 0.35, direction: 'down', distance: R(30) });
        add('tpl_animate', { id: `Label ${i + 1}`, preset: 'slide_in', at: at + 0.1, duration: 0.35, direction: 'up', distance: R(30) });
      });
      add('tpl_text_fx', { id: 'Title', effect: 'words_in', at: 0, duration: 0.5 });
      add('tpl_expose', { id: 'Title', label: 'Title', kind: 'text' });
      items.forEach((_, i) => { add('tpl_expose', { id: `Year ${i + 1}`, label: `Step ${i + 1} year`, kind: 'text' }); add('tpl_expose', { id: `Label ${i + 1}`, label: `Step ${i + 1} label`, kind: 'text' }); });
      add('tpl_expose', { id: 'Title', label: 'Title colour', kind: 'color' }); add('tpl_expose', { id: 'Dot 1', label: 'Dot colour', kind: 'color' });
      break;
    }
    case 'comparison': {
      const L = o.itemsLeft?.length ? o.itemsLeft : ['Faster', 'Brighter screen', '120 Hz'];
      const Rt = o.itemsRight?.length ? o.itemsRight : ['Cheaper', 'Bigger battery', 'Expandable storage'];
      add('tpl_background', { id: 'Backdrop', colors: [c.dark] });
      add('tpl_shape', { id: 'Left panel', shape: 'rect', x: W / 4, y: Hh / 2, width: W / 2, height: Hh, fill: c.deep });
      add('tpl_text', { id: 'Left title', text: t.left ?? 'OPTION A', x: W / 4, y: R(170), size: R(80), weight: 900, color: c.primary });
      add('tpl_text', { id: 'Right title', text: t.right ?? 'OPTION B', x: (3 * W) / 4, y: R(170), size: R(80), weight: 900, color: c.secondary });
      add('tpl_fit_text', { id: 'Left title', maxWidth: W / 2 - R(120), minSize: R(30) });
      add('tpl_fit_text', { id: 'Right title', maxWidth: W / 2 - R(120), minSize: R(30) });
      add('tpl_bullets', { id: 'Left list', items: L, x: R(140), y: R(320), size: R(46), bullet: 'check', bulletColor: c.primary, at: 0.6, step: 0.15 });
      add('tpl_bullets', { id: 'Right list', items: Rt, x: W / 2 + R(140), y: R(320), size: R(46), bullet: 'check', bulletColor: c.secondary, at: 0.9, step: 0.15 });
      add('tpl_badge', { id: 'VS', kind: 'circle', x: W / 2, y: Hh / 2, width: R(170), height: R(170), color: c.light, stroke: c.dark, strokeWidth: R(10), text: 'VS', textColor: c.dark });
      add('tpl_animate', { id: 'Left panel', preset: 'slide_in', at: 0, duration: 0.5, direction: 'left', distance: W / 2 });
      add('tpl_stagger', { ids: ['Left title', 'Right title'], preset: 'pop_in', at: 0.2, step: 0.1, duration: 0.4 });
      add('tpl_animate', { id: 'VS', preset: 'zoom_in', at: 0.4, duration: 0.35, from: 2 });
      add('tpl_animate', { id: 'VS text', preset: 'zoom_in', at: 0.4, duration: 0.35, from: 2 });
      add('tpl_screen_shake', { id: 'Hit', at: 0.75, duration: 0.3, amount: R(14) });
      add('tpl_expose', { id: 'Left title', label: 'Left title', kind: 'text' });
      add('tpl_expose', { id: 'Right title', label: 'Right title', kind: 'text' });
      L.forEach((_, i) => add('tpl_expose', { id: `Left list ${i + 1}`, label: `Left point ${i + 1}`, kind: 'text' }));
      Rt.forEach((_, i) => add('tpl_expose', { id: `Right list ${i + 1}`, label: `Right point ${i + 1}`, kind: 'text' }));
      add('tpl_expose', { id: 'Left title', label: 'Left colour', kind: 'color' }); add('tpl_expose', { id: 'Right title', label: 'Right colour', kind: 'color' });
      break;
    }
    case 'testimonial': {
      add('tpl_background', { id: 'Backdrop', colors: [c.light] });
      add('tpl_shape', { id: 'Avatar ring', shape: 'ellipse', x: W / 2, y: R(250), width: R(230), height: R(230), fill: c.primary });
      add('tpl_media_slot', { id: 'Avatar', x: W / 2, y: R(250), width: R(200), height: R(200), fit: 'cover', label: 'Photo', placeholder: c.g20, shape: 'circle' });
      add('tpl_paragraph', { id: 'Quote', text: t.title ?? '“The best decision we made this year. Setup took minutes and the results speak for themselves.”', x: W / 2, y: Hh / 2 + R(60), width: W * 0.7, size: R(52), weight: 700, color: c.dark, align: 'center' });
      add('tpl_text', { id: 'Name', text: t.subtitle ?? 'ALEX MORGAN', x: W / 2, y: Hh - R(230), size: R(40), weight: 900, color: c.dark, tracking: 4 });
      add('tpl_text', { id: 'Role', text: t.left ?? 'Head of Marketing, Acme', x: W / 2, y: Hh - R(178), size: R(30), weight: 500, color: c.g55 });
      for (let i = 0; i < 5; i++) {
        add('tpl_icon', { id: `Star ${i + 1}`, icon: 'star', x: W / 2 + (i - 2) * R(56), y: Hh - R(100), size: R(46), color: c.secondary });
      }
      add('tpl_animate', { id: 'Avatar ring', preset: 'pop_in', at: 0, duration: 0.4 });
      add('tpl_animate', { id: 'Avatar frame', preset: 'pop_in', at: 0.05, duration: 0.4 });
      add('tpl_animate', { id: 'Avatar', preset: 'pop_in', at: 0.05, duration: 0.4 });
      add('tpl_text_fx', { id: 'Quote', effect: 'words_in', at: 0.4, duration: 1.4 });
      add('tpl_stagger', { ids: ['Name', 'Role'], preset: 'fade_in', at: 1.6, step: 0.1, duration: 0.3 });
      add('tpl_stagger', { ids: ['Star 1', 'Star 2', 'Star 3', 'Star 4', 'Star 5'], preset: 'pop_in', at: 1.9, step: 0.08, duration: 0.3 });
      add('tpl_expose', { id: 'Quote', label: 'Quote', kind: 'text' });
      add('tpl_expose', { id: 'Name', label: 'Name', kind: 'text' });
      add('tpl_expose', { id: 'Role', label: 'Role', kind: 'text' });
      break;
    }
    case 'product_promo': {
      add('tpl_background', { id: 'Backdrop', colors: [c.light, c.g10], kind: 'radial' });
      add('tpl_media_slot', { id: 'Product', x: W * 0.3, y: Hh / 2, width: R(640), height: R(640), fit: 'contain', label: 'Product image', placeholder: c.g20 });
      add('tpl_text', { id: 'Kicker', text: t.subtitle ?? 'NEW', x: W * 0.56, y: R(260), size: R(36), weight: 900, color: c.secondary, align: 'left', tracking: 10 });
      add('tpl_text', { id: 'Name', text: t.title ?? 'Product Name', x: W * 0.56, y: R(350), size: R(100), weight: 900, color: c.dark, align: 'left' });
      add('tpl_fit_text', { id: 'Name', maxWidth: W * 0.95 - W * 0.56 - R(10), minSize: R(40) }); /* to the safe zone's right edge */
      add('tpl_bullets', { id: 'Features', items: o.items?.length ? o.items : ['All-day battery', 'Water resistant', 'Free shipping'], x: W * 0.56, y: R(440), size: R(40), bullet: 'check', bulletColor: c.secondary, color: c.dark, at: 0.8, step: 0.15 });
      add('tpl_badge', { id: 'Price', kind: 'starburst', x: W * 0.46, y: R(220), width: R(230), height: R(230), color: c.primary, text: t.right ?? '$49', textColor: c.dark, rotation: -10 });
      add('tpl_shape', { id: 'Button', shape: 'rect', x: W * 0.56 + R(170), y: Hh - R(230), width: R(340), height: R(96), cornerRadius: R(48), fill: c.dark });
      add('tpl_text', { id: 'CTA', text: t.left ?? 'SHOP NOW', x: W * 0.56 + R(170), y: Hh - R(228), size: R(38), weight: 900, color: c.light, tracking: 4 });
      add('tpl_fit_box', { box: 'Button', text: 'CTA', padX: R(50), minWidth: R(260) });
      add('tpl_animate', { id: 'Product frame', preset: 'zoom_in', at: 0, duration: 0.6, from: 0.8 });
      add('tpl_animate', { id: 'Product', preset: 'zoom_in', at: 0, duration: 0.6, from: 0.8 });
      add('tpl_loop', { id: 'Product', motion: 'float', speed: 0.4, amount: R(10) });
      add('tpl_text_fx', { id: 'Kicker', effect: 'tracking_in', at: 0.2, duration: 0.4 });
      add('tpl_text_fx', { id: 'Name', effect: 'words_in', at: 0.35, duration: 0.5 });
      add('tpl_animate', { id: 'Price', preset: 'pop_in', at: 1.2, duration: 0.4 });
      add('tpl_animate', { id: 'Price text', preset: 'pop_in', at: 1.25, duration: 0.4 });
      add('tpl_loop', { id: 'Price', motion: 'spin', speed: 0.05 });
      add('tpl_stagger', { ids: ['Button', 'CTA'], preset: 'pop_in', at: 1.6, step: 0.05, duration: 0.35 });
      add('tpl_animate', { id: 'Button', preset: 'pulse', at: 2.6, duration: 0.35, amount: 1.06 });
      add('tpl_expose', { id: 'Name', label: 'Product name', kind: 'text' });
      add('tpl_expose', { id: 'Kicker', label: 'Kicker', kind: 'text' });
      add('tpl_expose', { id: 'Price text', label: 'Price', kind: 'text' });
      add('tpl_expose', { id: 'CTA', label: 'Button', kind: 'text' });
      add('tpl_expose', { id: 'Button', label: 'Button colour', kind: 'color' });
      break;
    }
    case 'event': {
      add('tpl_animated_bg', { id: 'Backdrop', style: 'blobs', colors: [c.dark, c.secondary, c.primary, c.tint], speed: 0.1 });
      add('tpl_shape', { id: 'Date card', shape: 'rect', x: R(300), y: Hh / 2, width: R(300), height: R(330), cornerRadius: R(28), fill: c.light });
      add('tpl_shape', { id: 'Date top', shape: 'rect', x: R(300), y: Hh / 2 - R(125), width: R(300), height: R(80), cornerRadius: R(28), fill: c.secondary });
      add('tpl_text', { id: 'Month', text: t.left ?? 'JUN', x: R(300), y: Hh / 2 - R(123), size: R(44), weight: 900, color: c.light, tracking: 6 });
      add('tpl_text', { id: 'Day', text: t.number ?? '24', x: R(300), y: Hh / 2 + R(45), size: R(170), weight: 900, color: c.dark });
      add('tpl_text', { id: 'Title', text: t.title ?? 'Launch Party', x: R(540), y: Hh / 2 - R(70), size: R(110), weight: 900, color: c.light, align: 'left' });
      add('tpl_fit_text', { id: 'Title', maxWidth: W - R(640), minSize: R(40) });
      add('tpl_text', { id: 'Details', text: t.subtitle ?? '7 PM  •  Main Hall, Downtown', x: R(540), y: Hh / 2 + R(50), size: R(44), weight: 700, color: c.primary, align: 'left' });
      add('tpl_fit_text', { id: 'Details', maxWidth: W - R(640), minSize: R(20) });
      add('tpl_text', { id: 'CTA', text: t.right ?? 'RSVP TODAY', x: R(540), y: Hh / 2 + R(150), size: R(40), weight: 900, color: c.light, align: 'left', tracking: 6 });
      add('tpl_group', { id: 'Date', children: ['Date card', 'Date top', 'Month', 'Day'] });
      add('tpl_animate', { id: 'Date', preset: 'pop_in', at: 0, duration: 0.5 });
      add('tpl_animate', { id: 'Date', preset: 'wiggle_rotate', at: 0.6, duration: 0.6, amount: 6 });
      add('tpl_text_fx', { id: 'Title', effect: 'words_in', at: 0.3, duration: 0.5 });
      add('tpl_animate', { id: 'Details', preset: 'slide_in', at: 0.6, duration: 0.4, direction: 'left', distance: R(60) });
      add('tpl_marker', { id: 'CTA marker', text: 'CTA', color: c.secondary, at: 1, duration: 0.4 });
      add('tpl_animate', { id: 'CTA', preset: 'fade_in', at: 1, duration: 0.3 });
      add('tpl_expose', { id: 'Title', label: 'Event', kind: 'text' });
      add('tpl_expose', { id: 'Details', label: 'Details', kind: 'text' });
      add('tpl_expose', { id: 'Day', label: 'Day', kind: 'text' });
      add('tpl_expose', { id: 'Month', label: 'Month', kind: 'text' });
      add('tpl_expose', { id: 'CTA', label: 'Call to action', kind: 'text' });
      break;
    }
    case 'sale': {
      add('tpl_background', { id: 'Backdrop', colors: [c.secondary, c.deepAccent], kind: 'radial' });
      add('tpl_pattern_bg', { id: 'Stripes', pattern: 'stripes', colors: [c.secondary, c.light], size: R(90), opacity: 10, drift: R(40) });
      add('tpl_badge', { id: 'Discount', kind: 'starburst', x: W / 2, y: Hh / 2 - R(40), width: R(560), height: R(560), color: c.primary, stroke: c.dark, strokeWidth: R(8), text: t.title ?? '50% OFF', textColor: c.dark });
      add('tpl_text', { id: 'Headline', text: t.subtitle ?? 'SUMMER SALE', x: W / 2, y: R(120), size: R(90), weight: 900, color: c.light, stroke: c.dark, strokeWidth: R(8) });
      add('tpl_shape', { id: 'Code pill', shape: 'rect', x: W / 2, y: Hh - R(180), width: R(520), height: R(96), cornerRadius: R(48), fill: c.dark });
      add('tpl_text', { id: 'Code', text: t.left ?? 'CODE: SAVE50', x: W / 2, y: Hh - R(178), size: R(44), weight: 900, color: c.primary, tracking: 4 });
      add('tpl_fit_box', { box: 'Code pill', text: 'Code', padX: R(50), minWidth: R(360) });
      add('tpl_ticker', { id: 'Ticker', items: [t.right ?? 'LIMITED TIME ONLY', 'FREE SHIPPING', 'WHILE STOCKS LAST'], y: Hh - R(40), height: R(64), bar: c.dark, color: c.light });
      add('tpl_flash', { id: 'Flash', at: 0.25, duration: 0.25 });
      add('tpl_animate', { id: 'Discount', preset: 'zoom_in', at: 0.2, duration: 0.35, from: 3 });
      add('tpl_animate', { id: 'Discount text', preset: 'zoom_in', at: 0.2, duration: 0.35, from: 3 });
      add('tpl_loop', { id: 'Discount', motion: 'spin', speed: 0.04 });
      add('tpl_loop', { id: 'Discount text', motion: 'pulse', speed: 1, amount: 0.04 });
      add('tpl_text_fx', { id: 'Headline', effect: 'scale_letters', at: 0, duration: 0.4 });
      add('tpl_stagger', { ids: ['Code pill', 'Code'], preset: 'slide_in', at: 0.7, step: 0.05, duration: 0.4, direction: 'down', distance: R(120) });
      add('tpl_screen_shake', { id: 'Impact', at: 0.55, duration: 0.35, amount: R(20) });
      add('tpl_expose', { id: 'Discount text', label: 'Discount', kind: 'text' });
      add('tpl_expose', { id: 'Headline', label: 'Headline', kind: 'text' });
      add('tpl_expose', { id: 'Code', label: 'Code', kind: 'text' });
      break;
    }
    case 'logo_intro': {
      add('tpl_background', { id: 'Backdrop', colors: [c.dark, c.deep], kind: 'radial' });
      add('tpl_shape', { id: 'Ring', shape: 'ellipse', x: W / 2, y: Hh / 2 - R(40), width: R(420), height: R(420), fill: 'none', stroke: c.primary, strokeWidth: R(10) });
      add('tpl_media_slot', { id: 'Logo', x: W / 2, y: Hh / 2 - R(40), width: R(320), height: R(320), fit: 'contain', label: 'Logo' });
      add('tpl_text', { id: 'Brand', text: t.title ?? 'BRAND', x: W / 2, y: Hh / 2 + R(250), size: R(90), weight: 900, color: c.light, tracking: 12 });
      add('tpl_text', { id: 'Tagline', text: t.subtitle ?? 'MAKE SOMETHING GREAT', x: W / 2, y: Hh / 2 + R(330), size: R(32), weight: 700, color: c.primary, tracking: 10 });
      add('tpl_highlight', { id: 'Ring draw', x: W / 2, y: Hh / 2 - R(40), width: R(470), height: R(470), color: c.secondary, strokeWidth: R(4), at: 0.1, duration: 0.7 });
      add('tpl_animate', { id: 'Ring', preset: 'zoom_in', at: 0.2, duration: 0.5, from: 0.3 });
      add('tpl_animate', { id: 'Logo', preset: 'pop_in', at: 0.45, duration: 0.5 });
      add('tpl_burst', { id: 'Burst', x: W / 2, y: Hh / 2 - R(40), count: 12 });
      add('tpl_flash', { id: 'Flash', at: 0.45, duration: 0.25, peak: 70 });
      add('tpl_text_fx', { id: 'Brand', effect: 'tracking_in', at: 0.8, duration: 0.6, amount: R(80) });
      add('tpl_text_fx', { id: 'Tagline', effect: 'blur_in', at: 1.2, duration: 0.6 });
      add('tpl_expose', { id: 'Brand', label: 'Brand', kind: 'text' });
      add('tpl_expose', { id: 'Tagline', label: 'Tagline', kind: 'text' });
      add('tpl_expose', { id: 'Ring', label: 'Accent', kind: 'color', prop: 'stroke' });
      break;
    }
    case 'credits': {
      const lines = (o.items?.length ? o.items : ['Directed by|Jane Doe', 'Edited by|John Smith', 'Music|Free Music Archive', 'Thanks for watching|']).map((x) => String(x).split('|'));
      add('tpl_background', { id: 'Backdrop', colors: ['#000000'] });
      const gapY = R(200), total = lines.length * gapY;
      lines.forEach(([role, name], i) => {
        const y = Hh + R(120) + i * gapY;
        add('tpl_text', { id: `Role ${i + 1}`, text: role ?? '', x: W / 2, y, size: R(34), weight: 600, color: c.g40, tracking: 6 });
        if (name) add('tpl_text', { id: `Name ${i + 1}`, text: name, x: W / 2, y: y + R(60), size: R(56), weight: 800, color: c.light });
      });
      add('tpl_group', { id: 'Roll', x: W / 2, y: 0, children: lines.flatMap(([, name], i) => (name ? [`Role ${i + 1}`, `Name ${i + 1}`] : [`Role ${i + 1}`])) });
      add('tpl_keys', { id: 'Roll', prop: 'y', keys: [{ t: 0, value: 0, easing: 'linear' }, { t: D, value: -(Hh + total + R(300)) }] });
      break;
    }
    case 'checklist': {
      const items = o.items?.length ? o.items : ['Plan the video', 'Record gameplay', 'Edit and add music', 'Upload and share'];
      add('tpl_background', { id: 'Backdrop', colors: [c.light] });
      add('tpl_text', { id: 'Title', text: t.title ?? 'CHECKLIST', x: R(200), y: R(170), size: R(84), weight: 900, color: c.dark, align: 'left' });
      add('tpl_marker', { id: 'Title marker', text: 'Title', color: c.primary, at: 0.15, duration: 0.4 });
      items.forEach((item, i) => {
        const y = R(320) + i * R(130);
        add('tpl_shape', { id: `Box ${i + 1}`, shape: 'rect', x: R(240), y, width: R(70), height: R(70), cornerRadius: R(14), fill: 'none', stroke: c.dark, strokeWidth: R(6) });
        add('tpl_icon', { id: `Tick ${i + 1}`, icon: 'check', x: R(244), y: y - R(4), size: R(70), color: c.secondary });
        add('tpl_text', { id: `Item ${i + 1}`, text: item, x: R(320), y: y + R(2), size: R(52), weight: 700, color: c.dark, align: 'left' });
        add('tpl_animate', { id: `Box ${i + 1}`, preset: 'pop_in', at: 0.3 + i * 0.12, duration: 0.3 });
        add('tpl_animate', { id: `Item ${i + 1}`, preset: 'slide_in', at: 0.35 + i * 0.12, duration: 0.35, direction: 'left', distance: R(40) });
        add('tpl_animate', { id: `Tick ${i + 1}`, preset: 'pop_in', at: 1.2 + i * 0.45, duration: 0.3 });
        add('tpl_animate', { id: `Item ${i + 1}`, preset: 'pulse', at: 1.2 + i * 0.45, duration: 0.3, amount: 1.04 });
      });
      add('tpl_expose', { id: 'Title', label: 'Title', kind: 'text' });
      items.forEach((_, i) => add('tpl_expose', { id: `Item ${i + 1}`, label: `Item ${i + 1}`, kind: 'text' }));
      add('tpl_expose', { id: 'Backdrop', label: 'Background', kind: 'color' });
      break;
    }
    case 'agenda': {
      add('tpl_animated_bg', { id: 'Backdrop', style: 'blobs', colors: [c.dark, c.tint, '#06B6D4', c.secondary], speed: 0.1 });
      add('tpl_text', { id: 'Heading', text: t.title ?? "TODAY'S AGENDA", x: R(160), y: R(190), size: R(84), weight: 900, color: c.light, align: 'left' });
      add('tpl_line', { id: 'Rule', x1: R(160), y1: R(260), x2: R(560), y2: R(260), color: c.secondary, width: R(8), drawAt: 0.3, drawDuration: 0.4 });
      add('tpl_bullets', { id: 'Items', items: o.items?.length ? o.items : ['Welcome and intros', 'Product roadmap', 'Live demo', 'Q&A'], x: R(170), y: R(330), size: R(56), bullet: 'number', bulletColor: c.secondary, at: 0.5, step: 0.18 });
      add('tpl_text_fx', { id: 'Heading', effect: 'words_in', at: 0, duration: 0.4 });
      add('tpl_expose', { id: 'Heading', label: 'Heading', kind: 'text' });
      (o.items?.length ? o.items : [1, 2, 3, 4]).forEach((_, i) => add('tpl_expose', { id: `Items ${i + 1}`, label: `Item ${i + 1}`, kind: 'text' }));
      add('tpl_expose', { id: 'Rule', label: 'Accent', kind: 'color', prop: 'stroke' });
      break;
    }
    case 'cinematic_opener': {
      add('tpl_background', { id: 'Backdrop', colors: ['#000000'] });
      add('tpl_slideshow', { id: 'Shots', count: 3, each: (D - 2) / 3, transition: 'blur' });
      add('tpl_shape', { id: 'Letterbox top', shape: 'rect', x: W / 2, y: R(60), width: W, height: R(120), fill: '#000000' });
      add('tpl_shape', { id: 'Letterbox bottom', shape: 'rect', x: W / 2, y: Hh - R(60), width: W, height: R(120), fill: '#000000' });
      add('tpl_title', { id: 'Line 1', text: t.subtitle ?? 'THIS SUMMER', style: 'cinematic', y: Hh / 2, size: R(70), at: 0.4, duration: 0.8, color: c.light, accent: c.primary });
      add('tpl_animate', { id: 'Line 1', preset: 'fade_out', at: (D - 2) / 2, duration: 0.5 });
      add('tpl_title', { id: 'Title', text: t.title ?? 'THE JOURNEY', style: 'cinematic', y: Hh / 2, size: R(150), at: D - 2.2, duration: 0.9, color: c.light, accent: c.primary });
      add('tpl_overlay', { id: 'Grain', kind: 'grain', amount: 35 });
      add('tpl_overlay', { id: 'Leaks', kind: 'light_leaks', amount: 30 });
      add('tpl_expose', { id: 'Title', label: 'Title', kind: 'text' });
      add('tpl_expose', { id: 'Line 1', label: 'Opening line', kind: 'text' });
      break;
    }
    case 'glitch_opener': {
      add('tpl_pattern_bg', { id: 'Backdrop', pattern: 'grid', colors: ['#05060A', c.primary], size: R(90), opacity: 18, drift: R(30) });
      add('tpl_title', { id: 'Title', text: t.title ?? 'SYSTEM ONLINE', style: 'glitch', size: R(150), at: 0.3, duration: 0.8, color: c.light, accent: c.primary });
      add('tpl_text', { id: 'Sub', text: t.subtitle ?? 'LOADING…', x: W / 2, y: Hh / 2 + R(140), size: R(40), weight: 700, color: c.primary, tracking: 12 });
      add('tpl_text_fx', { id: 'Sub', effect: 'scramble', at: 1, duration: 0.8 });
      add('tpl_transition', { id: 'Glitch hit', style: 'glitch', at: 0.2, duration: 0.3 });
      add('tpl_transition', { id: 'Glitch out', style: 'pixelate', at: D - 0.5, duration: 0.4 });
      add('tpl_overlay', { id: 'Scanlines', kind: 'scanlines', amount: 60 });
      add('tpl_expose', { id: 'Title', label: 'Title', kind: 'text' });
      add('tpl_expose', { id: 'Sub', label: 'Subtitle', kind: 'text' });
      break;
    }
    case 'neon_sign': {
      add('tpl_pattern_bg', { id: 'Wall', pattern: 'noise', colors: ['#0B0B12', '#FFFFFF'], size: R(60), opacity: 8 });
      add('tpl_title', { id: 'Sign', text: t.title ?? 'OPEN LATE', style: 'neon', size: R(170), at: 0.3, duration: 1, accent: c.secondary });
      add('tpl_title', { id: 'Sub', text: t.subtitle ?? 'since 2026', style: 'neon', y: Hh / 2 + R(170), size: R(60), at: 1.1, duration: 0.8, accent: c.primary, weight: 500 });
      add('tpl_overlay', { id: 'Glow', kind: 'halation', amount: 40, colors: [c.secondary] });
      add('tpl_overlay', { id: 'Vignette', kind: 'vignette', amount: 70 });
      add('tpl_expose', { id: 'Sign', label: 'Sign', kind: 'text' });
      add('tpl_expose', { id: 'Sub', label: 'Small line', kind: 'text' });
      break;
    }
    case 'typographic_promo': {
      add('tpl_background', { id: 'Backdrop', colors: [c.secondary] });
      const lines = o.items?.length ? o.items : ['NEW', 'DROP', 'THIS', 'FRIDAY'];
      add('tpl_kinetic', { id: 'Words', lines, each: (D - 1.6) / lines.length, size: R(220), colors: [c.light, c.dark, c.primary], styles: ['punch', 'slide', 'rotate', 'rise'] });
      add('tpl_title', { id: 'Final', text: t.title ?? 'SHOP NOW', style: 'slam', size: R(180), at: D - 1.5, duration: 0.6, color: c.light, accent: c.dark });
      add('tpl_transition', { id: 'Cut', style: 'flash', at: D - 1.6, duration: 0.3 });
      add('tpl_expose', { id: 'Final', label: 'Final line', kind: 'text' });
      add('tpl_expose', { id: 'Backdrop', label: 'Background', kind: 'color' });
      break;
    }
    case 'instagram_story': {
      add('tpl_media_slot', { id: 'Photo', x: W / 2, y: Hh / 2, width: W, height: Hh, fit: 'cover', label: 'Background photo / video', placeholder: c.tint });
      add('tpl_ken_burns', { id: 'Photo', from: 1.02, to: 1.12 });
      add('tpl_ken_burns', { id: 'Photo frame', from: 1.02, to: 1.12 });
      add('tpl_shape', { id: 'Shade', shape: 'rect', x: W / 2, y: Hh - Hh * 0.18, width: W, height: Hh * 0.36, fill: '#000000', opacity: 45 });
      add('tpl_badge', { id: 'Sticker', kind: 'pill', x: W / 2, y: Hh * 0.16, width: W * 0.5, height: R(110), color: c.primary, text: t.subtitle ?? 'NEW POST', textColor: c.dark });
      add('tpl_title', { id: 'Title', text: t.title ?? 'Weekend vibes', style: 'rise', y: Hh * 0.72, size: R(120), at: 0.3, color: c.light });
      add('tpl_fit_text', { id: 'Title', maxWidth: W * 0.86, minSize: R(48) });
      add('tpl_text', { id: 'Handle', text: t.left ?? '@yourhandle', x: W / 2, y: Hh * 0.82, size: R(46), weight: 700, color: c.light });
      add('tpl_icon', { id: 'Swipe', icon: 'arrow', x: W / 2, y: Hh * 0.92, size: R(70), color: c.light });
      add('tpl_set', { id: 'Swipe', rotation: -90 });
      add('tpl_animate', { id: 'Sticker', preset: 'pop_in', at: 0.2, duration: 0.4 });
      add('tpl_animate', { id: 'Sticker text', preset: 'pop_in', at: 0.25, duration: 0.4 });
      add('tpl_loop', { id: 'Sticker', motion: 'sway', speed: 0.5, amount: 3 });
      add('tpl_animate', { id: 'Handle', preset: 'fade_in', at: 0.8, duration: 0.4 });
      add('tpl_loop', { id: 'Swipe', motion: 'float', speed: 1, amount: R(14) });
      add('tpl_expose', { id: 'Title', label: 'Title', kind: 'text' });
      add('tpl_expose', { id: 'Handle', label: 'Handle', kind: 'text' });
      add('tpl_expose', { id: 'Sticker text', label: 'Sticker', kind: 'text' });
      break;
    }
    case 'youtube_intro': {
      add('tpl_animated_bg', { id: 'Backdrop', style: 'blobs', colors: [c.deep, c.secondary, c.primary, c.tint], speed: 0.15 });
      add('tpl_media_slot', { id: 'Logo', x: W / 2, y: Hh / 2 - R(80), width: R(300), height: R(300), fit: 'contain', label: 'Logo', shape: 'circle', placeholder: c.light });
      add('tpl_highlight', { id: 'Ring', x: W / 2, y: Hh / 2 - R(80), width: R(340), height: R(340), color: c.primary, strokeWidth: R(10), at: 0.2, duration: 0.6 });
      add('tpl_animate', { id: 'Logo frame', preset: 'pop_in', at: 0.5, duration: 0.45 });
      add('tpl_animate', { id: 'Logo', preset: 'pop_in', at: 0.5, duration: 0.45 });
      add('tpl_burst', { id: 'Burst', x: W / 2, y: Hh / 2 - R(80), count: 14, style: 'playful' });
      add('tpl_title', { id: 'Channel', text: t.title ?? 'YOUR CHANNEL', style: 'stomp', y: Hh / 2 + R(170), size: R(110), at: 0.9, duration: 0.6, color: c.light, accent: c.primary });
      add('tpl_text', { id: 'Tagline', text: t.subtitle ?? 'NEW VIDEOS EVERY WEEK', x: W / 2, y: Hh / 2 + R(270), size: R(36), weight: 800, color: c.primary, tracking: 8 });
      add('tpl_text_fx', { id: 'Tagline', effect: 'tracking_in', at: 1.5, duration: 0.6 });
      add('tpl_transition', { id: 'Out', style: 'zoom_blur', at: D - 0.6, duration: 0.6 });
      add('tpl_expose', { id: 'Channel', label: 'Channel name', kind: 'text' });
      add('tpl_expose', { id: 'Tagline', label: 'Tagline', kind: 'text' });
      break;
    }
    case 'photo_slideshow': {
      add('tpl_slideshow', { id: 'Photos', count: o.from ?? 5, each: D / (o.from ?? 5), transition: o.style === 'circle' || o.style === 'bars' || o.style === 'slide' ? o.style : 'light_leak' });
      add('tpl_shape', { id: 'Frame', shape: 'rect', x: W / 2, y: Hh / 2, width: W - R(60), height: Hh - R(60), cornerRadius: R(24), fill: 'none', stroke: c.light, strokeWidth: R(6) });
      add('tpl_title', { id: 'Title', text: t.title ?? 'MEMORIES', style: 'rise', y: Hh - R(150), size: R(110), at: 0.4, color: c.light });
      add('tpl_style', { id: 'Title', style: 'shadow', color: '#000000', size: R(20), opacity: 0.5, distance: R(6), angle: 90 });
      add('tpl_overlay', { id: 'Warmth', kind: 'light_leaks', amount: 12 });
      add('tpl_expose', { id: 'Title', label: 'Title', kind: 'text' });
      break;
    }
    case 'text_reveal_opener': {
      add('tpl_background', { id: 'Backdrop', colors: [c.dark] });
      add('tpl_text_media', { id: 'Word', text: t.title ?? 'EXPLORE', size: R(330), placeholder: c.primary });
      add('tpl_animate', { id: 'Word matte 1', preset: 'zoom_in', at: 0, duration: D, from: 1.25, easing: 'easeOut' });
      add('tpl_animate', { id: 'Word matte 2', preset: 'zoom_in', at: 0, duration: D, from: 1.25, easing: 'easeOut' });
      add('tpl_text', { id: 'Sub', text: t.subtitle ?? 'THE WORLD IS WAITING', x: W / 2, y: Hh / 2 + R(230), size: R(40), weight: 700, color: c.light, tracking: 14 });
      add('tpl_text_fx', { id: 'Sub', effect: 'tracking_in', at: 0.8, duration: 1 });
      add('tpl_overlay', { id: 'Grain', kind: 'grain', amount: 30 });
      add('tpl_expose', { id: 'Sub', label: 'Subtitle', kind: 'text' });
      break;
    }
    case 'minimal_titles': {
      add('tpl_background', { id: 'Backdrop', colors: [c.light] });
      const titles = o.items?.length ? o.items : ['Simple', 'Clean', 'Minimal'];
      const each = D / titles.length;
      titles.forEach((tx, i) => {
        const at = i * each;
        add('tpl_text', { id: `Title ${i + 1}`, text: tx, x: W / 2, y: Hh / 2, size: R(130), weight: 300, color: c.dark, tracking: R(10), start: at, end: at + each });
        add('tpl_text_fx', { id: `Title ${i + 1}`, effect: i % 2 ? 'blur_in' : 'tracking_in', at: at + 0.1, duration: 0.7 });
        add('tpl_line', { id: `Rule ${i + 1}`, x1: W / 2 - R(120), y1: Hh / 2 + R(110), x2: W / 2 + R(120), y2: Hh / 2 + R(110), color: c.secondary, width: R(4), drawAt: at + 0.4, drawDuration: 0.5, start: at, end: at + each });
        add('tpl_animate', { id: `Title ${i + 1}`, preset: 'fade_out', at: at + each - 0.35, duration: 0.3 });
        add('tpl_expose', { id: `Title ${i + 1}`, label: `Title ${i + 1}`, kind: 'text' });
      });
      break;
    }
    case 'transition_pack': {
      // The current transitions, one per second, each shown on a big numbered card so its motion reads (drop footage under it to use it).
      const styles = ['zoom_in', 'whip_left', 'spin_cw', 'zoom_out', 'whip_up', 'spin_ccw', 'whip_right', 'blur'];
      add('tpl_background', { id: 'Backdrop', colors: [c.dark] });
      styles.forEach((st, i) => { const t0 = i, t1 = i === styles.length - 1 ? D : i + 1; /* card i shows between the middles of transitions i-1 and i */
        add('tpl_text', { id: `Card ${i + 1}`, text: `0${i + 1}`, x: W / 2, y: Hh / 2 + R(60), size: R(420), weight: 800, color: i % 2 ? c.primary : c.light, tracking: -R(12), start: t0, end: t1 });
        add('tpl_text', { id: `Card ${i + 1} name`, text: st.replace('_', ' ').toUpperCase(), x: W / 2, y: Hh / 2 + R(220), size: R(30), weight: 500, color: c.g40, tracking: 6, start: t0, end: t1 }); });
      styles.forEach((st, i) => add('tpl_transition', { id: `T ${st}`, style: st, at: i + 0.6, duration: 0.8, colors: [c.secondary, c.primary, c.light] }));
      break;
    }
    case 'gold_title': {
      add('tpl_background', { id: 'Backdrop', colors: ['#1A1408', '#050403'], kind: 'radial' });
      add('tpl_3d_setup', { rig: 'dramatic', accent: '#FFD27A' });
      add('tpl_3d_text', { id: 'Title', text: t.title ?? 'LUXURY', size: R(220), depth: R(70), bevel: R(12), material: 'gold', y: Hh / 2 - R(20) });
      add('tpl_text', { id: 'Sub', text: t.subtitle ?? 'EST. 2026', x: W / 2, y: Hh / 2 + R(170), size: R(44), weight: 600, color: '#E9D8A6', tracking: R(18) });
      add('tpl_animate', { id: 'Title', preset: 'zoom_in', at: 0, duration: 1.2, from: 0.7, easing: 'easeOut' });
      add('tpl_loop', { id: 'Title', motion: 'turntable', speed: 0.25, amount: 10 });
      add('tpl_text_fx', { id: 'Sub', effect: 'tracking_in', at: 1, duration: 1 });
      add('tpl_particles', { id: 'Dust', kind: 'stars', amount: 25, color: '#FFE7A8' });
      add('tpl_lens_flare', { id: 'Flare', x: W * 0.15, y: Hh * 0.25, toX: W * 0.85, toY: Hh * 0.3, brightness: 55 });
      add('tpl_camera', { move: 'push_in', at: 0, duration: D, keep2d: ['Sub'] });
      add('tpl_shine', { id: 'Sub', at: 2.2, duration: 0.9 });
      add('tpl_expose', { id: 'Title', label: 'Title', kind: 'text' });
      add('tpl_expose', { id: 'Sub', label: 'Subtitle', kind: 'text' });
      break;
    }
    case 'chrome_title': {
      add('tpl_pattern_bg', { id: 'Backdrop', pattern: 'grid', colors: ['#06070C', c.g55], size: R(110), opacity: 22 });
      add('tpl_3d_setup', { rig: 'neon', accent: c.primary === c.primary ? c.secondary : c.primary });
      add('tpl_3d_text', { id: 'Title', text: t.title ?? 'CHROME', size: R(230), depth: R(60), bevel: R(14), material: 'chrome' });
      add('tpl_keys', { id: 'Title', prop: 'rotationY', keys: [{ t: 0, value: -70, easing: 'overshoot' }, { t: 1.1, value: 0 }] });
      add('tpl_animate', { id: 'Title', preset: 'fade_in', at: 0, duration: 0.3 });
      add('tpl_loop', { id: 'Title', motion: 'turntable', speed: 0.3, amount: 8 });
      add('tpl_text', { id: 'Sub', text: t.subtitle ?? 'FUTURE IS NOW', x: W / 2, y: Hh / 2 + R(190), size: R(46), weight: 800, color: c.g20, tracking: R(14) });
      add('tpl_title', { id: 'Hit', text: ' ', style: 'slam', size: R(10), at: 1.1, duration: 0.2, accent: c.secondary });
      add('tpl_text_fx', { id: 'Sub', effect: 'scramble', at: 1.2, duration: 0.8 });
      add('tpl_overlay', { id: 'Scan', kind: 'scanlines', amount: 25 });
      add('tpl_expose', { id: 'Title', label: 'Title', kind: 'text' });
      add('tpl_expose', { id: 'Sub', label: 'Subtitle', kind: 'text' });
      break;
    }
    case 'logo_spin_3d': {
      add('tpl_background', { id: 'Backdrop', colors: [c.dark, '#05070D'], kind: 'radial' });
      add('tpl_3d_setup', { rig: 'studio', floor: true, floorColor: '#0B1020' });
      add('tpl_media_slot', { id: 'Logo', x: W / 2, y: Hh / 2 - R(60), width: R(420), height: R(420), fit: 'contain', label: 'Logo', placeholder: c.primary });
      add('tpl_depth', { ids: ['Logo', 'Logo frame'], z: 0 });
      add('tpl_keys', { id: 'Logo', prop: 'rotationY', keys: [{ t: 0, value: -540, easing: 'easeOut' }, { t: 1.6, value: 0 }] });
      add('tpl_keys', { id: 'Logo frame', prop: 'rotationY', keys: [{ t: 0, value: -540, easing: 'easeOut' }, { t: 1.6, value: 0 }] });
      add('tpl_3d_text', { id: 'Brand', text: t.title ?? 'BRAND', size: R(110), depth: R(30), bevel: R(6), material: 'silver', y: Hh / 2 + R(250) });
      add('tpl_animate', { id: 'Brand', preset: 'slide_in', at: 1.3, duration: 0.6, direction: 'down', distance: R(120) });
      add('tpl_flash', { id: 'Flash', at: 1.55, duration: 0.25, peak: 50 });
      add('tpl_camera', { move: 'arc_around', at: 0, duration: D });
      add('tpl_expose', { id: 'Brand', label: 'Brand', kind: 'text' });
      break;
    }
    case 'shapes_3d_opener': {
      add('tpl_background', { id: 'Backdrop', colors: ['#FDF2F8', c.g10], kind: 'radial' });
      add('tpl_3d_setup', { rig: 'product' });
      const shapes = [['sphere', 0.2, 0.3, 160, c.soft], ['torus', 0.8, 0.28, 220, c.soft], ['cube', 0.15, 0.75, 150, c.primary], ['capsule', 0.85, 0.75, 170, c.secondary], ['cone', 0.5, 0.15, 130, c.soft]];
      shapes.forEach(([shape, fx, fy, s, col], i) => {
        const id = `Shape ${i + 1}`;
        add('tpl_3d_shape', { id, shape, x: W * fx, y: Hh * fy, z: (i % 3) * R(150) - R(100), size: R(s), material: 'plastic', color: col });
        add('tpl_animate', { id, preset: 'pop_in', at: 0.1 + i * 0.1, duration: 0.5 });
        add('tpl_loop', { id, motion: i % 2 ? 'spin_y' : 'float', speed: 0.3 + i * 0.05, amount: R(18) });
      });
      add('tpl_title', { id: 'Title', text: t.title ?? 'HELLO 3D', style: 'stomp', size: R(170), at: 0.7, duration: 0.6, color: c.dark });
      add('tpl_text', { id: 'Sub', text: t.subtitle ?? 'playful motion, real depth', x: W / 2, y: Hh / 2 + R(140), size: R(44), weight: 600, color: c.g65 });
      add('tpl_animate', { id: 'Sub', preset: 'fade_in', at: 1.3, duration: 0.5 });
      add('tpl_camera', { move: 'drift_parallax', at: 0, duration: D, keep2d: ['Title', 'Sub'] });
      add('tpl_expose', { id: 'Title', label: 'Title', kind: 'text' });
      add('tpl_expose', { id: 'Sub', label: 'Subtitle', kind: 'text' });
      break;
    }
    case 'product_turntable': {
      add('tpl_background', { id: 'Backdrop', colors: [c.light, c.g20], kind: 'radial' });
      add('tpl_3d_setup', { rig: 'product', floor: true, floorColor: c.g10 });
      add('tpl_3d_shape', { id: 'Pedestal', shape: 'cylinder', x: W / 2, y: Hh / 2 + R(250), size: R(420), height: R(70), material: 'matte', color: c.light });
      add('tpl_media_slot', { id: 'Product', x: W / 2, y: Hh / 2 - R(30), width: R(520), height: R(520), fit: 'contain', label: 'Product image', placeholder: c.g40 });
      add('tpl_depth', { ids: ['Product', 'Product frame'], z: 0 });
      add('tpl_loop', { id: 'Product', motion: 'turntable', speed: 0.25, amount: 18 });
      add('tpl_loop', { id: 'Product frame', motion: 'turntable', speed: 0.25, amount: 18 });
      add('tpl_text', { id: 'Name', text: t.title ?? 'PRODUCT', x: R(260), y: R(200), size: R(90), weight: 900, color: c.dark, align: 'left' });
      add('tpl_text', { id: 'Price', text: t.subtitle ?? '$199', x: R(260), y: R(300), size: R(60), weight: 800, color: c.secondary, align: 'left' });
      add('tpl_text_fx', { id: 'Name', effect: 'words_in', at: 0.4, duration: 0.5 });
      add('tpl_animate', { id: 'Price', preset: 'pop_in', at: 0.8, duration: 0.4 });
      add('tpl_camera', { move: 'orbit_reveal', at: 0, duration: D, keep2d: ['Name', 'Price'] });
      add('tpl_expose', { id: 'Name', label: 'Product name', kind: 'text' });
      add('tpl_expose', { id: 'Price', label: 'Price', kind: 'text' });
      break;
    }
    case 'parallax_photo': {
      // three planes: the photo far back, the title in the middle, the cut-out subject in front of it.
      // The cut-out slot draws no frame: an empty slot shows nothing instead of a slab over the title.
      add('tpl_background', { id: 'Backdrop', colors: [c.deep] });
      add('tpl_media_slot', { id: 'Far', x: W / 2, y: Hh / 2, width: Math.round(W * 1.3), height: Math.round(Hh * 1.3), fit: 'cover', label: 'Background', placeholder: c.g85 });
      add('tpl_text', { id: 'Kicker', text: (t.subtitle ?? 'Chapter one').toUpperCase(), x: W / 2, y: Hh * 0.29, valign: 'caps', size: R(30), weight: 500, color: c.g20, tracking: R(10) });
      add('tpl_title', { id: 'Title', text: t.title ?? 'ADVENTURE', style: 'cinematic', size: R(176), y: Hh * 0.42, color: c.light, at: 0.5, duration: 1.0 });
      add('tpl_fit_text', { id: 'Title', maxWidth: W * 0.84, minSize: R(60) });
      add('tpl_media_slot', { id: 'Near', x: W / 2, y: Hh * 0.64, width: Math.round(W * 0.7), height: Math.round(Hh * 0.72), fit: 'contain', label: 'Foreground cut-out' });
      add('tpl_animate', { id: 'Kicker', preset: 'fade_in', at: 1.2, duration: 0.6 });
      add('tpl_depth', { ids: ['Far', 'Far frame'], z: R(900) });
      add('tpl_depth', { ids: ['Title', 'Kicker'], z: R(300) });
      add('tpl_depth', { ids: ['Near'], z: -R(200) });
      add('tpl_camera', { move: 'drift_parallax', at: 0, duration: D });
      add('tpl_overlay', { id: 'Vignette', kind: 'vignette', amount: 18 });
      add('tpl_overlay', { id: 'Grain', kind: 'grain', amount: 6 });
      add('tpl_expose', { id: 'Title', label: 'Title', kind: 'text' });
      add('tpl_expose', { id: 'Kicker', label: 'Kicker', kind: 'text' });
      break;
    }
    case 'news_flash': {
      add('tpl_pattern_bg', { id: 'Backdrop', pattern: 'grid', colors: [c.dark, c.primary], opacity: 20, drift: 30 });
      add('tpl_transition', { id: 'Open', style: 'flash', at: 0, duration: 0.4 });
      add('tpl_shape', { id: 'Banner', shape: 'rect', x: W / 2, y: Hh / 2, width: W, height: R(220), fill: c.primary });
      add('tpl_animate', { id: 'Banner', preset: 'grow_x', at: 0.1, duration: 0.5 });
      add('tpl_title', { id: 'Title', text: t.title ?? 'BREAKING NEWS', style: 'slam', size: R(140), y: Hh / 2, color: c.light, accent: c.secondary, at: 0.4, duration: 0.5 });
      add('tpl_fit_text', { id: 'Title', maxWidth: W * 0.86, minSize: R(50) });
      add('tpl_ticker', { id: 'Ticker', items: (t.subtitle ?? 'LIVE|LATEST UPDATES|STAY TUNED').split('|'), y: Hh - R(60), height: R(70), color: c.dark, bar: c.light });
      add('tpl_badge', { id: 'Live', kind: 'pill', x: R(150), y: R(90), width: R(160), height: R(64), color: c.primary, text: 'LIVE', textColor: '#FFFFFF' });
      add('tpl_loop', { id: 'Live', motion: 'blink', speed: 1 });
      add('tpl_cam', { id: 'Camera', move: 'push_in', at: 0, duration: D, intensity: 0.6 });
      add('tpl_overlay', { id: 'Grain', kind: 'grain', amount: 25 });
      add('tpl_expose', { id: 'Title', label: 'Headline', kind: 'text' });
      break;
    }
    case 'documentary_opener': {
      add('tpl_background', { id: 'Backdrop', colors: ['#1A1410'] });
      add('tpl_media_slot', { id: 'Footage', x: W / 2, y: Hh / 2, width: W, height: Hh, fit: 'cover', label: 'Archive footage', placeholder: '#3B3228' });
      add('tpl_ken_burns', { id: 'Footage', from: 1.05, to: 1.2, panX: R(-60), at: 0, duration: D });
      add('tpl_ken_burns', { id: 'Footage frame', from: 1.05, to: 1.2, panX: R(-60), at: 0, duration: D });
      add('tpl_grade', { id: 'Grade', look: 'vintage', amount: 70 });
      add('tpl_overlay', { id: 'Dust', kind: 'dust', amount: 50 });
      add('tpl_title', { id: 'Title', text: t.title ?? 'THE UNTOLD STORY', style: 'typewriter', size: R(90), y: Hh * 0.45, color: '#F3E9D2', accent: c.deepAccent, at: 0.8, duration: 0.5 });
      add('tpl_text', { id: 'Year', text: t.subtitle ?? '1969 — 1974', x: W / 2, y: Hh * 0.58, size: R(40), weight: 600, color: '#D6C7A8', tracking: R(12) });
      add('tpl_animate', { id: 'Year', preset: 'fade_in', at: 2.6, duration: 0.8 });
      add('tpl_scribble', { id: 'Underline', kind: 'underline', x: W / 2, y: Hh * 0.62, width: R(420), height: R(20), color: c.deepAccent, at: 3.2, duration: 0.6 });
      add('tpl_cam', { id: 'Camera', move: 'float', intensity: 0.5 });
      add('tpl_expose', { id: 'Year', label: 'Years', kind: 'text' });
      break;
    }
    case 'podcast_intro': {
      add('tpl_animated_bg', { id: 'Backdrop', style: 'blobs', colors: [c.dark, c.primary, c.secondary] });
      add('tpl_media_slot', { id: 'Host', x: W * 0.3, y: Hh / 2, width: R(460), height: R(460), fit: 'cover', shape: 'circle', label: 'Host photo', placeholder: c.secondary });
      add('tpl_animate', { id: 'Host', preset: 'pop_in', at: 0.3, duration: 0.6 });
      add('tpl_animate', { id: 'Host frame', preset: 'pop_in', at: 0.3, duration: 0.6 });
      add('tpl_shape', { id: 'Ring', shape: 'ellipse', x: W * 0.3, y: Hh / 2, width: R(520), height: R(520), fill: 'none', stroke: c.primary, strokeWidth: R(8) });
      add('tpl_loop', { id: 'Ring', motion: 'pulse', speed: 1.2, amount: 0.04 });
      add('tpl_title', { id: 'Title', text: t.title ?? 'THE SHOW', style: 'rise', size: R(130), x: W * 0.66, y: Hh * 0.44, color: c.light, at: 0.6 });
      add('tpl_fit_text', { id: 'Title', maxWidth: W * 0.5, minSize: R(50) });
      add('tpl_text', { id: 'Episode', text: t.subtitle ?? 'EPISODE 01', x: W * 0.66, y: Hh * 0.6, size: R(44), weight: 800, color: c.primary, tracking: R(10) });
      add('tpl_text_fx', { id: 'Episode', effect: 'tracking_in', at: 1.2, duration: 0.8 });
      add('tpl_cam', { id: 'Camera', move: 'push_in', intensity: 0.5 });
      add('tpl_expose', { id: 'Title', label: 'Show name', kind: 'text' });
      add('tpl_expose', { id: 'Episode', label: 'Episode', kind: 'text' });
      break;
    }
    case 'ai_chat': {
      // a quiet product UI: a mono header over a hairline, one column of messages, the prompt field at the foot
      const cw = Math.min(R(1120), W * 0.86), cx = W / 2, left = cx - cw / 2, mono = 'JetBrains Mono';
      add('tpl_background', { id: 'Backdrop', colors: [c.dark] });
      add('tpl_shape', { id: 'Status dot', shape: 'ellipse', x: left + R(7), y: Hh * 0.14, width: R(14), height: R(14), fill: c.primary });
      add('tpl_text', { id: 'Header', text: (t.title ?? 'Assistant').toUpperCase(), x: left + R(30), y: Hh * 0.14, valign: 'caps', size: R(24), font: mono, weight: 500, color: c.g20, tracking: R(4), align: 'left' });
      add('tpl_text', { id: 'Model', text: 'v2 · online', x: left + cw, y: Hh * 0.14, valign: 'caps', size: R(22), font: mono, weight: 400, color: c.g55, align: 'right' });
      add('tpl_shape', { id: 'Header rule', shape: 'rect', x: cx, y: Hh * 0.14 + R(38), width: cw, height: Math.max(1, R(1.5)), fill: c.g75 });
      add('tpl_chat', { id: 'Chat', x: cx, y: Hh * 0.22, width: cw, size: R(48), at: 0.7, step: 1.15, leftColor: c.g85, rightColor: c.primary, dotColor: c.g55,
        messages: [{ text: t.left ?? 'Write me an intro', side: 'right' }, { text: t.subtitle ?? 'Sure — here is a bold, fast opener.' }, { text: t.right ?? 'Make it shorter', side: 'right' }, { text: 'Done. Rendering now.' }] });
      add('tpl_shape', { id: 'Prompt', shape: 'rect', x: cx, y: Hh * 0.86, width: cw, height: R(84), cornerRadius: R(42), fill: 'none', stroke: c.g65, strokeWidth: Math.max(1, R(1.5)) });
      add('tpl_text', { id: 'Prompt text', text: 'Ask anything', x: left + R(40), y: Hh * 0.86, valign: 'caps', size: R(28), weight: 400, color: c.g55, align: 'left' });
      add('tpl_shape', { id: 'Send', shape: 'ellipse', x: left + cw - R(42), y: Hh * 0.86, width: R(52), height: R(52), fill: c.primary });
      add('tpl_stagger', { ids: ['Status dot', 'Header', 'Model'], preset: 'fade_in', at: 0, step: 0.08, duration: 0.5 });
      add('tpl_animate', { id: 'Header rule', preset: 'grow_x', at: 0.1, duration: 0.7 });
      add('tpl_stagger', { ids: ['Prompt', 'Prompt text', 'Send'], preset: 'rise_in', at: 0.25, step: 0.06, duration: 0.6, distance: R(24) });
      add('tpl_cam', { id: 'Camera', move: 'push_in', intensity: 0.25 });
      add('tpl_expose', { id: 'Header', label: 'Assistant name', kind: 'text' });
      add('tpl_expose', { id: 'Status dot', label: 'Accent colour', kind: 'color', alsoIds: ['Send'] });
      break;
    }
    case 'hud_title': {
      add('tpl_pattern_bg', { id: 'Backdrop', pattern: 'grid', colors: ['#03121A', c.secondary], opacity: 15, drift: 20 });
      add('tpl_hud', { id: 'Hud', x: W / 2, y: Hh / 2, size: R(620), color: c.secondary, at: 0 });
      add('tpl_title', { id: 'Title', text: t.title ?? 'SYSTEM ONLINE', style: 'glitch', size: R(110), y: Hh / 2, color: '#E0FBFF', accent: c.secondary, at: 0.8 });
      add('tpl_fit_text', { id: 'Title', maxWidth: R(1100), minSize: R(40) });
      add('tpl_text', { id: 'Status', text: t.subtitle ?? 'ACCESS GRANTED', x: W / 2, y: Hh * 0.8, size: R(36), weight: 700, color: c.secondary, tracking: R(10) });
      add('tpl_text_fx', { id: 'Status', effect: 'scramble', at: 1.6, duration: 0.8 });
      add('tpl_overlay', { id: 'Scan', kind: 'scanlines', amount: 40 });
      add('tpl_cam', { id: 'Camera', move: 'dolly_zoom', intensity: 0.4 });
      add('tpl_expose', { id: 'Title', label: 'Title', kind: 'text' });
      break;
    }
    case 'carousel_gallery': {
      add('tpl_animated_bg', { id: 'Backdrop', style: 'blobs', colors: [c.dark, c.primary, c.secondary] });
      add('tpl_carousel', { id: 'Card', count: 6, y: Hh * 0.55, radius: R(700), cardWidth: R(480), cardHeight: R(300), speed: 0.07 });
      add('tpl_title', { id: 'Title', text: t.title ?? 'OUR WORK', style: 'glow', size: R(110), y: Hh * 0.17, accent: c.primary, at: 0.3 });
      add('tpl_cam', { id: 'Camera', move: 'float', intensity: 0.6 });
      add('tpl_expose', { id: 'Title', label: 'Title', kind: 'text' });
      break;
    }
    case 'map_intro': {
      add('tpl_pattern_bg', { id: 'Backdrop', pattern: 'dots', colors: ['#0B1D2A', c.g75], opacity: 50, size: 40 });
      add('tpl_map_pin', { id: 'Pin', x: W * 0.55, y: Hh * 0.55, label: t.subtitle ?? 'Tokyo', color: c.secondary, size: R(110), at: 1 });
      add('tpl_title', { id: 'Title', text: t.title ?? 'NEXT STOP', style: 'split_reveal', size: R(120), y: Hh * 0.22, color: c.light, accent: c.primary, at: 0.3 });
      add('tpl_cam', { id: 'Camera', move: 'push_in', at: 0, duration: D, intensity: 1.2 });
      add('tpl_overlay', { id: 'Vignette', kind: 'vignette', amount: 60 });
      add('tpl_expose', { id: 'Title', label: 'Title', kind: 'text' });
      add('tpl_expose', { id: 'Pin label text', label: 'Place', kind: 'text' });
      break;
    }
    case 'name_card': {
      // type straight on the picture: a short accent rule, the name rising out of a mask, the role tracked under it
      const x0 = Math.round(W * 0.075), yName = Hh - R(205), yRole = Hh - R(128);
      add('tpl_media_slot', { id: 'Video', x: W / 2, y: Hh / 2, width: W, height: Hh, fit: 'cover', label: 'Background video', placeholder: c.g85 });
      add('tpl_ken_burns', { id: 'Video', from: 1, to: 1.05, at: 0, duration: D });
      add('tpl_ken_burns', { id: 'Video frame', from: 1, to: 1.05, at: 0, duration: D });
      add('tpl_shape', { id: 'Rule', shape: 'rect', x: x0 + R(32), y: yName - R(78), width: R(64), height: Math.max(2, R(3)), fill: c.primary });
      add('tpl_text', { id: 'Name', text: t.title ?? 'Alex Morgan', x: x0, y: yName, valign: 'caps', size: R(92), weight: 400, color: c.light, align: 'left' });
      add('tpl_fit_text', { id: 'Name', maxWidth: W * 0.6, minSize: R(40) });
      add('tpl_clip', { id: 'Name', x: x0 + W * 0.31, y: yName, width: W * 0.64, height: R(130) });
      add('tpl_text', { id: 'Role', text: (t.subtitle ?? 'Creative Director').toUpperCase(), x: x0 + R(2), y: yRole, valign: 'caps', size: R(24), weight: 500, color: c.g10, tracking: R(6), align: 'left' });
      add('tpl_animate', { id: 'Rule', preset: 'grow_x', at: 0.2, duration: 0.6 });
      add('tpl_animate', { id: 'Name', preset: 'rise_in', at: 0.35, duration: 0.8, distance: R(110) });
      add('tpl_animate', { id: 'Role', preset: 'rise_in', at: 0.6, duration: 0.7, distance: R(18) });
      add('tpl_stagger', { ids: ['Role', 'Name', 'Rule'], preset: 'fade_out', at: outAt - 0.2, step: 0.06, duration: 0.35 });
      add('tpl_expose', { id: 'Name', label: 'Name', kind: 'text' });
      add('tpl_expose', { id: 'Role', label: 'Role', kind: 'text' });
      add('tpl_expose', { id: 'Rule', label: 'Accent colour', kind: 'color' });
      break;
    }
    case 'mad_zoom_opener': {
      add('tpl_background', { id: 'Backdrop', colors: [c.dark] });
      add('tpl_slideshow', { id: 'Shot', count: 4, each: 1.4, transition: 'mad_zoom' });
      add('tpl_kinetic', { id: 'Words', lines: (t.title ?? 'FAST. BOLD. LOUD. NOW.').split(/\s+/).slice(0, 6), each: 1.4, size: R(170), colors: [c.light, c.primary], styles: ['punch'] });
      add('tpl_cam', { id: 'Camera', move: 'handheld', intensity: 0.5 });
      add('tpl_overlay', { id: 'Leaks', kind: 'light_leaks', amount: 35 });
      break;
    }
    default: throw new Error(`Unknown kit "${kind}". Kits: ${KITS.join(', ')}`);
  }
  return calls;
}
tools.push({ name: 'tpl_kit', description:
    `Build a complete, animated template with editable fields in ONE call: ${KITS.join(', ')}. texts: title, subtitle (and number / left / right where they apply); ` +
    'colors: primary, secondary, dark, light. The result is an ordinary template (recipe included), so every other function can refine it.',
  inputSchema: { type: 'object', required: ['kind', 'name'], properties: {
    kind: { type: 'string', enum: KITS }, name: STR, duration: NUM, width: { type: 'integer', default: 1920 }, height: { type: 'integer', default: 1080 }, fps: { type: 'number', default: 30 },
    style: { type: 'string', enum: STYLE_NAMES, description: 'Type and palette: the headline and text faces and the colours (picked per template when omitted; colors override the palette).' }, life: { type: 'boolean', default: true, description: 'false: no hold motion and no camera breath after the build.' }, classic: { type: 'boolean', description: 'Keep the kit\'s original (older) devices instead of the modern pass.' }, sound: { type: 'boolean', default: true, description: 'false: no sound effects on its moments.' }, platform: { type: 'string', enum: ['generic', 'youtube', 'reels', 'tiktok', 'shorts'] },
    texts: { type: 'object', properties: { title: STR, subtitle: STR, number: STR, left: STR, right: STR } },
    colors: { type: 'object', properties: { primary: COLOR, secondary: COLOR, dark: COLOR, light: COLOR } },
    icon: { type: 'string', enum: Object.keys(ICONS) }, style: { type: 'string', enum: ['bars', 'slide', 'circle'] }, direction: { type: 'string', enum: ['left', 'right', 'up', 'down'] },
    from: { type: 'integer', minimum: 1, maximum: 10, description: 'countdown: start number; poll: first option %.' }, background: COLOR,
    items: { type: 'array', items: STR, description: 'List kits: timeline "YEAR|label", credits "Role|Name", checklist / agenda / product_promo features.' },
    itemsLeft: { type: 'array', items: STR, description: 'comparison: left column.' }, itemsRight: { type: 'array', items: STR, description: 'comparison: right column.' } } } });
NOT_RECORDED.add('tpl_kit');
const KIT_LENGTH = { lower_third: 5, subscribe: 4, title_card: 4, chapter: 3.5, end_screen: 10, stinger: 1.2, social_handle: 4, countdown: 4,
  facecam_frame: 10, kill_feed: 3, victory: 4, starting_soon: 10, brb: 10, follower_alert: 4, quote: 6, notification: 4, poll: 6, score_bug: 10,
  timeline: 5, comparison: 5, testimonial: 6, product_promo: 6, event: 5, sale: 5, logo_intro: 4, credits: 10, checklist: 4.5, agenda: 5,
  cinematic_opener: 10, glitch_opener: 5, neon_sign: 5, typographic_promo: 6, instagram_story: 8, youtube_intro: 5, photo_slideshow: 12, text_reveal_opener: 5, minimal_titles: 6, transition_pack: 9,
  gold_title: 5, chrome_title: 4, logo_spin_3d: 4, shapes_3d_opener: 5, product_turntable: 8, parallax_photo: 6,
  news_flash: 6, documentary_opener: 7, podcast_intro: 6, ai_chat: 7, hud_title: 5, carousel_gallery: 8, map_intro: 6, name_card: 5, mad_zoom_opener: 6 };
/**
 * Every text readable on what is behind it: a text (or a bullet list) over a shape drawn before it, or over the ground,
 * under 3:1 contrast takes whichever of the palette's ink / paper (or near-black / off-white) reads best there.
 * A new palette must never leave a white label on a white button.
 */
function fixContrast(calls, pal, ground) {
  const rgb = (h) => { const v = parseInt(String(h).replace('#', '').slice(0, 6).padEnd(6, '0'), 16); return [v >> 16, (v >> 8) & 255, v & 255]; };
  const L = (h) => { const [r, g, b] = rgb(h).map((v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
  const ratio = (p, q) => { const a = L(p), b = L(q); return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05); };
  const hex = (h) => typeof h === 'string' && /^#[0-9a-f]{6}/i.test(h);
  const bg = calls.find((c) => c.tool === 'tpl_background')?.args?.colors?.[0] ?? ground ?? '#0B0B0C';
  const inks = [pal.light, pal.dark, '#0B0B0C', '#F5F5F4'].filter(hex), shapes = [];
  return calls.map((c) => {
    const a = c.args ?? {};
    if (c.tool === 'tpl_shape' && hex(a.fill) && (a.opacity ?? 100) >= 50 && a.width && a.height) { shapes.push(a); return c; }
    if (!['tpl_text', 'tpl_bullets'].includes(c.tool) || a.x == null || a.y == null) return c;
    const col = a.color ?? (c.tool === 'tpl_bullets' ? '#FAFAF7' : null); if (!hex(col)) return c;
    const px = c.tool === 'tpl_bullets' ? a.x + (a.size ?? 48) : a.x, py = a.y;
    const on = (x) => [x.start ?? 0, x.end ?? 1e9], [t0, t1] = on(a); // a shape only counts while both are on screen (a wipe passing over does not)
    const under = [...shapes].reverse().find((sh) => Math.abs(px - sh.x) <= sh.width / 2 && Math.abs(py - sh.y) <= sh.height / 2 && Math.min(t1, on(sh)[1]) - Math.max(t0, on(sh)[0]) > 0.5);
    const behind = under?.fill ?? bg;
    if (ratio(col, behind) >= 3) return c;
    const best = [...inks].sort((p, q) => ratio(q, behind) - ratio(p, behind))[0];
    return { ...c, args: { ...a, color: best } };
  });
}
/** Pick a kit's type and palette so it is not same-y with the open pack's other templates. Returns { type, calls, alike }. */
async function pickKitLook(a, D, buildWith, { width, height, duration }) {
  const R = D.rng(`${a.name}|${a.kind}`), style = a.style ?? D.KIND_STYLE[a.kind] ?? 'modern';
  const first = D.typeFor(style, D.rng(`${a.name}|${a.kind}`));
  if (a.colors?.primary && a.style) return { type: first, calls: buildWith(first), alike: [] }; // the caller chose the look
  const { styleFingerprint, sameY } = await import('./checks.mjs');
  let siblings = {};
  try {
    const key = await keyOf(a.name), pre = key.slice(0, key.lastIndexOf('/') + 1).replace(/[\\/:*?"<>|]+/g, '_'), self = path.basename(recipeFile(key));
    const dir = path.join(RECIPE_DIR, 'packs');
    for (const f of fs.existsSync(dir) ? fs.readdirSync(dir) : []) if (f.startsWith(pre) && f.endsWith('.json') && f !== self) { try { siblings[f.slice(pre.length, -5)] = styleFingerprint(JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8'))); } catch { /* unreadable */ } }
  } catch { siblings = {}; }
  if (!Object.keys(siblings).length) return { type: first, calls: buildWith(first), alike: [] };
  // the kind's style first; with no style named, the other styles after it
  const styles = a.style ? [style] : [style, ...STYLE_NAMES.filter((x) => x !== style)];
  let best = null;
  for (const st of styles) {
    for (const t of D.typeCandidates(st, R).slice(0, 18)) {
      const type = a.colors ? { ...t, palette: { ...t.palette, ...a.colors } } : t, calls = buildWith(type);
      const fp = styleFingerprint({ template: { name: a.name, width, height, duration }, calls });
      const alike = sameY({ __self: fp, ...siblings }).filter((p) => p.a === '__self' || p.b === '__self').map((p) => (p.a === '__self' ? p.b : p.a));
      if (!best || alike.length < best.alike.length) best = { type, calls, alike };
      if (!alike.length) return best;
    }
  }
  return best;
}
H.tpl_kit = async (a) => {
  const vertical = a.kind === 'instagram_story';
  const width = a.width ?? (vertical ? 1080 : 1920), height = a.height ?? (vertical ? 1920 : 1080), duration = a.duration ?? KIT_LENGTH[a.kind];
  // the style (given, or picked per template name) decides the faces and the palette: no kit is Inter-on-navy by default
  const D = await import('./director.mjs');
  // the kit's own build, through the modern pass (classic: true keeps the original devices)
  const buildWith = (type) => { const built = kitRecipe(a.kind, { ...a, width, height, duration, type }), pal = { ...(type.palette ?? {}), ...(a.colors ?? {}) };
    const calls = a.classic ? built : fixContrast(modernise(built, pal, type, width, height), pal, a.background ?? type.palette?.dark);
    calls.unshift({ tool: 'tpl_type_style', args: { style: type.style, display: type.display, text: type.text, upper: type.upper, big: Math.round(Math.min(width, height) * 0.055) } });
    return calls; };
  // the look: the style named, or the kind's own (KIND_STYLE); then, against the pack's other templates, the first face ×
  // palette that makes this kit look like none of them (the same-y check of tpl_pack_check), tried on the recipe alone
  const { type, calls, alike } = await pickKitLook(a, D, buildWith, { width, height, duration });
  // nothing stands still: after the build, every element keeps a quiet motion of its own to the last frame
  if (a.life !== false) calls.push({ tool: 'tpl_life', args: { hold: 'auto', at: 0.3, together: true } });
  // a slow camera breath over the whole piece (unless the kit drives a camera of its own), and sound on its own moments
  if (a.life !== false && !calls.some((c) => ['tpl_cam', 'tpl_camera', 'tpl_3d_setup', 'tpl_carousel'].includes(c.tool))) calls.push({ tool: 'tpl_cam', args: { id: 'Breath', move: D.rng(a.name).pick(['push_in', 'float', 'push_in']), at: 0, duration, intensity: 0.25 } });
  if (a.sound !== false) for (const sx of D.soundsForRecipe(calls, duration, D.rng(`${a.name}|sound`))) calls.push({ tool: 'tpl_sfx', args: sx });
  const recipe = { template: { name: a.name, width, height, fps: a.fps ?? 30, duration, background: a.background ?? type.palette.dark }, calls };
  const { failed } = await buildFromRecipe(recipe, { name: a.name });
  writeRecipe(await keyOf(a.name), recipe);
  await call('save_project').catch(() => {});
  return ok(`Kit "${a.kind}" built as "${a.name}" (${width}×${height}, ${duration}s, ${calls.length} steps; style ${type.style}: ${type.display.font} + ${type.text.font}, accent ${type.palette?.primary ?? '—'}${alike.length ? `; still close to ${alike.join(', ')}` : ''}).${skipped(failed)}${await planCheckLine(recipe, { platform: a.platform })}`);
};

// ── annotations and screen effects ───────────────────────────────────────────
ICONS.cursor = '<path d="M22 6V84L40 67L53 94L66 88L53 61H78Z" stroke="#14213D" stroke-width="4" stroke-linejoin="round"/>';
const LOOKS = ['warm', 'cool', 'punchy', 'vintage', 'noir', 'dreamy', 'teal_orange', 'vhs', 'old_film', 'duotone'];
tools.push(
  { name: 'tpl_flash', description: 'A full-frame flash at a time (a hit, a cut, a reveal).',
    inputSchema: { type: 'object', required: ['id', 'at'], properties: { id: ID, at: NUM, duration: { type: 'number', default: 0.25 }, color: COLOR, peak: { type: 'number', default: 90 } } } },
  { name: 'tpl_glitch', description: 'A digital glitch over everything below, between at and at+duration.',
    inputSchema: { type: 'object', required: ['id', 'at'], properties: { id: ID, at: NUM, duration: { type: 'number', default: 0.4 }, amount: { type: 'number', default: 60 } } } },
  { name: 'tpl_screen_shake', description: 'Shake everything below (an impact), easing back to still over the duration.',
    inputSchema: { type: 'object', required: ['id', 'at'], properties: { id: ID, at: NUM, duration: { type: 'number', default: 0.5 }, amount: { type: 'number', default: 30, description: 'px' } } } },
  { name: 'tpl_grade', description: `A colour look over everything below: ${LOOKS.join(', ')}. amount 0–100.`,
    inputSchema: { type: 'object', required: ['id', 'look'], properties: { id: ID, look: { type: 'string', enum: LOOKS }, amount: { type: 'number', default: 70 }, shadows: COLOR, highlights: COLOR, ...TIMING } } },
  { name: 'tpl_ticker', description: 'A news-style ticker: a bar across the frame at y with text scrolling forever (items joined by a separator).',
    inputSchema: { type: 'object', required: ['id', 'items', 'y'], properties: { id: ID, items: { type: 'array', items: STR, minItems: 1 }, y: NUM, height: { type: 'number', default: 70 }, speed: { type: 'number', default: 160, description: 'px per second' }, bar: COLOR, color: COLOR, size: NUM, separator: { type: 'string', default: '  •  ' }, ...TIMING } } },
  { name: 'tpl_callout', description: 'Point at something: a dot at the target x/y, a line that draws out to a label pill with text. side = where the label sits.',
    inputSchema: { type: 'object', required: ['id', 'x', 'y', 'text'], properties: { id: ID, x: NUM, y: NUM, text: STR, side: { type: 'string', enum: ['left', 'right', 'top', 'bottom', 'top_left', 'top_right', 'bottom_left', 'bottom_right'], default: 'top_right' }, distance: { type: 'number', default: 180 }, labelX: { type: 'number', description: 'Put the label centre exactly here (with labelY) instead of side + distance.' }, labelY: NUM, ring: { type: 'string', description: 'Ring round the dot: a colour or "none" (default white).' }, color: COLOR, textColor: COLOR, size: { type: 'number', default: 36 }, at: { type: 'number', default: 0 } } } },
  { name: 'tpl_highlight', description: 'Draw a circle or box around a spot (it draws itself on).',
    inputSchema: { type: 'object', required: ['id', 'x', 'y', 'width', 'height'], properties: { id: ID, x: NUM, y: NUM, width: NUM, height: NUM, shape: { type: 'string', enum: ['circle', 'box'], default: 'circle' }, color: COLOR, strokeWidth: { type: 'number', default: 8 }, at: { type: 'number', default: 0 }, duration: { type: 'number', default: 0.5 } } } },
  { name: 'tpl_spotlight', description: 'Darken everything except a round area around x/y (draw the eye to it).',
    inputSchema: { type: 'object', required: ['id', 'x', 'y', 'radius'], properties: { id: ID, x: NUM, y: NUM, radius: NUM, darkness: { type: 'number', default: 70 }, feather: { type: 'number', default: 60 }, at: { type: 'number', default: 0 }, duration: { type: 'number', default: 0.4 }, ...TIMING } } },
  { name: 'tpl_split_screen', description: 'Two media slots side by side (or stacked), with a divider and optional labels — each slot an editable field.',
    inputSchema: { type: 'object', required: ['id'], properties: { id: ID, direction: { type: 'string', enum: ['horizontal', 'vertical'], default: 'horizontal' }, gap: { type: 'number', default: 12 }, divider: COLOR, labels: { type: 'array', items: STR, maxItems: 2 }, fit: { type: 'string', enum: ['cover', 'contain'], default: 'cover' }, placeholder: COLOR } } },
  { name: 'tpl_cursor_click', description: 'A mouse cursor that glides from (fromX,fromY) to (x,y) and clicks, with a ripple.',
    inputSchema: { type: 'object', required: ['id', 'x', 'y'], properties: { id: ID, x: NUM, y: NUM, fromX: NUM, fromY: NUM, at: { type: 'number', default: 0 }, duration: { type: 'number', default: 0.8 }, color: COLOR, size: { type: 'number', default: 70 } } } },
);

/** A full-frame adjustment layer (effects on it apply to everything below). */
async function adjustment(id, start, end) {
  await ensureUnique(id);
  const comp = await activeComp();
  await call('create_layer', { kind: 'adjustment', name: id, x: comp.width / 2, y: comp.height / 2, width: comp.width, height: comp.height });
  const l = await layer(id);
  await setTiming(l.id, start, end);
  return l;
}
async function addFx(nodeId, type, params) {
  const r = await call('add_effect', { nodeId, type, ...(params ? { params } : {}) });
  return r.match(/effectId '([^']+)'/)?.[1] ?? r.match(/effectId[":\s]+([\w:-]+)/)?.[1];
}
/** Trim-path draw-on for a shape layer, 0 → 100 between at and at+duration. */
async function drawOn(l, at, duration) {
  const r = await call('set_trim_path', { nodeId: l.id, start: 0, end: 0 });
  const opId = r.match(/opId[":\s]+([\w-]+)/)?.[1] ?? r.match(/\b(op_[\w-]+)\b/)?.[1];
  if (!opId) throw new Error(`Could not read the trim id from: ${r.slice(0, 160)}`);
  await call('set_keyframes', { keyframes: [
    { nodeId: l.id, prop: `pathop.${opId}.end`, t: at, value: 0, easing: 'easeInOut' },
    { nodeId: l.id, prop: `pathop.${opId}.end`, t: at + duration, value: 100, easing: 'easeInOut' }] });
}

H.tpl_flash = async ({ id, at, duration = 0.25, color = '#FFFFFF', peak = 90 }) => {
  const comp = await activeComp();
  await H.tpl_shape({ id, shape: 'rect', x: comp.width / 2, y: comp.height / 2, width: comp.width, height: comp.height, fill: color, start: at, end: at + duration });
  await H.tpl_keys({ id, prop: 'opacity', keys: [{ t: at, value: peak, easing: 'easeOut' }, { t: at + duration, value: 0 }] });
  return ok(`Flash "${id}" at ${at}s (${duration}s).`);
};
H.tpl_glitch = async ({ id, at, duration = 0.4, amount = 60 }) => {
  const l = await adjustment(id, at, at + duration);
  await addFx(l.id, 'digital-glitch', { amount, rgbSplit: Math.round(amount / 3), scanlines: 30, corruption: Math.round(amount / 2), speed: 18, followCompTime: true });
  await addFx(l.id, 'chromatic-aberration', { amount: Math.round(amount / 6) });
  return ok(`Glitch "${id}" ${at}s → ${at + duration}s.`);
};
H.tpl_screen_shake = async ({ id, at, duration = 0.5, amount = 30 }) => {
  const l = await adjustment(id, at, at + duration);
  const fx = await addFx(l.id, 'camera-shake', { amount, rotation: 2, zoom: 4, frequency: 14, motionBlur: 40, edges: 'Scale to Fill', followCompTime: true });
  if (fx) await call('set_keyframes', { keyframes: [
    { nodeId: l.id, prop: `effect.${fx}.amount`, t: at, value: amount, easing: 'easeOut' },
    { nodeId: l.id, prop: `effect.${fx}.amount`, t: at + duration, value: 0, easing: 'linear' }] });
  return ok(`Screen shake "${id}" at ${at}s, ${amount}px easing out over ${duration}s.`);
};
H.tpl_grade = async ({ id, look, amount = 70, shadows, highlights, start, end }) => {
  const l = await adjustment(id, start, end);
  const k = amount / 100;
  const looks = {
    warm: [['lumetri', { temperature: 35 * k, saturation: 100 + 15 * k, contrast: 10 * k }]],
    cool: [['lumetri', { temperature: -35 * k, tint: -5 * k, contrast: 8 * k }]],
    punchy: [['lumetri', { contrast: 30 * k, vibrance: 40 * k, saturation: 100 + 20 * k, blacks: -10 * k }], ['vignette', { amount: 25 * k, size: 110, feather: 80 }]],
    vintage: [['lumetri', { fadedFilm: 40 * k, saturation: 100 - 25 * k, temperature: 20 * k }], ['vignette', { amount: 35 * k, size: 100, feather: 90 }]],
    noir: [['lumetri', { saturation: 100 - 100 * k, contrast: 35 * k }], ['vignette', { amount: 45 * k, size: 95, feather: 80 }]],
    dreamy: [['soft-glow', {}], ['lumetri', { highlights: 20 * k, saturation: 100 + 10 * k }]],
    teal_orange: [['split-toning', { highlightHue: 30, highlightSaturation: 45 * k, shadowHue: 190, shadowSaturation: 45 * k }], ['lumetri', { contrast: 15 * k }]],
    vhs: [['vhs', { amount: 70 * k, followCompTime: true }]],
    old_film: [['old-film', { sepia: 70 * k, grain: 40 * k, scratches: 30 * k, dust: 30 * k, flicker: 20 * k, followCompTime: true }]],
    duotone: [['duotone', { shadows: shadows ?? '#14213D', highlights: highlights ?? '#FFCF2E', blend: 100 * k }]],
  }[look];
  for (const [type, params] of looks) await addFx(l.id, type, Object.fromEntries(Object.entries(params).map(([p, v]) => [p, typeof v === 'number' ? Math.round(v * 10) / 10 : v])));
  return ok(`Grade "${id}": ${look} at ${amount}%.`);
};

H.tpl_ticker = async (a) => {
  const comp = await activeComp();
  const h = a.height ?? 70, size = a.size ?? Math.round(h * 0.5);
  await H.tpl_shape({ id: `${a.id} bar`, shape: 'rect', x: comp.width / 2, y: a.y, width: comp.width, height: h, fill: a.bar ?? '#14213D', start: a.start, end: a.end });
  const unit = a.items.join(a.separator ?? '  •  ') + (a.separator ?? '  •  ');
  // Enough copies to cover twice the frame, so the scroll can wrap seamlessly by one copy's width.
  await H.tpl_text({ id: a.id, text: unit, x: 0, y: a.y, size, weight: 800, color: a.color ?? '#FAFAF7', align: 'left', start: a.start, end: a.end });
  const uw = (await boxes([a.id]))[a.id].w;
  const copies = Math.max(2, Math.ceil((comp.width * 2) / uw) + 1);
  await call('update_layer', { nodeId: (await layer(a.id)).id, text: unit.repeat(copies) });
  await call('set_expression', { nodeId: (await layer(a.id)).id, prop: 'x', expression: `value - ((time * ${a.speed ?? 160}) % ${Math.round(uw * 100) / 100})` });
  return ok(`Ticker "${a.id}" at y ${a.y}: ${a.items.length} item(s), ${a.speed ?? 160} px/s, looping (bar "${a.id} bar").`);
};

H.tpl_callout = async (a) => {
  const d = a.distance ?? 180, side = a.side ?? 'top_right', at = a.at ?? 0;
  const dx = side.includes('left') ? -1 : side.includes('right') ? 1 : 0;
  const dy = side.includes('top') ? -1 : side.includes('bottom') ? 1 : 0;
  const n = Math.hypot(dx, dy) || 1;
  // labelX / labelY: the label exactly there (a tidy row of labels); else side + distance
  const lx = a.labelX ?? a.x + (dx / n) * d, ly = a.labelY ?? a.y + (dy / n) * d;
  const color = a.color ?? '#FFCF2E';
  await H.tpl_shape({ id: `${a.id} dot`, shape: 'ellipse', x: a.x, y: a.y, width: 22, height: 22, fill: color, stroke: a.ring ?? '#FFFFFF', strokeWidth: a.ring === 'none' ? 0 : 3 }); // the ring reads on dark and light pictures; ring: 'none' or a colour
  await H.tpl_line({ id: `${a.id} line`, x1: a.x, y1: a.y, x2: lx, y2: ly, color, width: 5, drawAt: at + 0.15, drawDuration: 0.3 });
  const size = a.size ?? 36;
  const placed = a.labelX != null && a.labelY != null;
  const tx = placed ? lx : dx < 0 ? lx - 24 : dx > 0 ? lx + 24 : lx, align = placed ? 'center' : dx < 0 ? 'right' : dx > 0 ? 'left' : 'center';
  const ty = placed ? ly : dy < 0 && dx === 0 ? ly - size : dy > 0 && dx === 0 ? ly + size : ly;
  await H.tpl_shape({ id: `${a.id} pill`, shape: 'rect', x: tx, y: ty, width: 200, height: size * 1.9, cornerRadius: size * 0.95, fill: color });
  await H.tpl_text({ id: a.id, text: a.text, x: tx, y: ty + 2, size, weight: 900, color: a.textColor ?? '#14213D', align });
  await H.tpl_fit_box({ box: `${a.id} pill`, text: a.id, padX: size * 0.7, keep: true });
  await H.tpl_animate({ id: `${a.id} dot`, preset: 'pop_in', at, duration: 0.3 });
  await H.tpl_animate({ id: `${a.id} pill`, preset: 'pop_in', at: at + 0.4, duration: 0.35 });
  await H.tpl_animate({ id: a.id, preset: 'fade_in', at: at + 0.5, duration: 0.2 });
  await H.tpl_loop({ id: `${a.id} dot`, motion: 'pulse', speed: 1.2, amount: 0.25 });
  return ok(`Callout "${a.id}" → ${Math.round(a.x)},${Math.round(a.y)} (${side}): layers "${a.id} dot", "${a.id} line", "${a.id} pill", "${a.id}".`);
};

H.tpl_highlight = async (a) => {
  await H.tpl_shape({ id: a.id, shape: a.shape === 'box' ? 'rect' : 'ellipse', x: a.x, y: a.y, width: a.width, height: a.height, fill: 'none', stroke: a.color ?? '#FFCF2E', strokeWidth: a.strokeWidth ?? 8, cornerRadius: a.shape === 'box' ? 12 : undefined });
  await drawOn(await layer(a.id), a.at ?? 0, a.duration ?? 0.5);
  return ok(`Highlight "${a.id}" (${a.shape ?? 'circle'}) around ${a.x},${a.y}, draws on at ${a.at ?? 0}s.`);
};

H.tpl_spotlight = async (a) => {
  const comp = await activeComp();
  await H.tpl_shape({ id: a.id, shape: 'rect', x: comp.width / 2, y: comp.height / 2, width: comp.width, height: comp.height, fill: '#000000', start: a.start, end: a.end });
  const l = await layer(a.id);
  await call('create_mask', { nodeId: l.id, shape: 'ellipse', width: a.radius * 2, height: a.radius * 2, x: a.x - comp.width / 2, y: a.y - comp.height / 2, feather: a.feather ?? 60, inverted: true });
  await H.tpl_keys({ id: a.id, prop: 'opacity', keys: [{ t: a.at ?? 0, value: 0, easing: 'easeOut' }, { t: (a.at ?? 0) + (a.duration ?? 0.4), value: a.darkness ?? 70 }] });
  return ok(`Spotlight "${a.id}" on ${a.x},${a.y} (r ${a.radius}), ${a.darkness ?? 70}% dark.`);
};

H.tpl_split_screen = async (a) => {
  const comp = await activeComp();
  const W = comp.width, Hh = comp.height, g = a.gap ?? 12, horiz = (a.direction ?? 'horizontal') === 'horizontal';
  const w = horiz ? (W - g) / 2 : W, h = horiz ? Hh : (Hh - g) / 2;
  const centres = horiz ? [[w / 2, Hh / 2], [W - w / 2, Hh / 2]] : [[W / 2, h / 2], [W / 2, Hh - h / 2]];
  const names = [`${a.id} A`, `${a.id} B`];
  for (const [i, [x, y]] of centres.entries()) {
    await H.tpl_media_slot({ id: names[i], x, y, width: Math.round(w), height: Math.round(h), fit: a.fit ?? 'cover', label: a.labels?.[i] ?? `Clip ${i + 1}`, placeholder: a.placeholder ?? (i ? '#1E3160' : '#24396B') });
  }
  await H.tpl_shape({ id: `${a.id} divider`, shape: 'rect', x: W / 2, y: Hh / 2, width: horiz ? g : W, height: horiz ? Hh : g, fill: a.divider ?? '#FFCF2E' });
  return ok(`Split screen "${a.id}": slots "${names[0]}" and "${names[1]}" (${Math.round(w)}×${Math.round(h)}), divider "${a.id} divider".`);
};

H.tpl_cursor_click = async (a) => {
  const at = a.at ?? 0, d = a.duration ?? 0.8, size = a.size ?? 70;
  const fx = a.fromX ?? a.x + 260, fy = a.fromY ?? a.y + 200;
  // The cursor's tip is its top-left: offset the icon so the tip lands on x/y.
  const ox = size * 0.28, oy = size * 0.45;
  await H.tpl_shape({ id: `${a.id} ripple`, shape: 'ellipse', x: a.x, y: a.y, width: 70, height: 70, fill: 'none', stroke: a.color ?? '#FAFAF7', strokeWidth: 6, start: at + d, end: at + d + 0.5 });
  await H.tpl_icon({ id: a.id, icon: 'cursor', x: fx + ox, y: fy + oy, size, color: a.color ?? '#FAFAF7' });
  await H.tpl_keys({ id: a.id, prop: 'x', keys: [{ t: at, value: fx + ox, easing: 'easeInOut' }, { t: at + d, value: a.x + ox }] });
  await H.tpl_keys({ id: a.id, prop: 'y', keys: [{ t: at, value: fy + oy, easing: 'easeInOut' }, { t: at + d, value: a.y + oy }] });
  await H.tpl_keys({ id: a.id, prop: 'scale', keys: [{ t: at + d, value: 1, easing: 'easeOut' }, { t: at + d + 0.08, value: 0.82, easing: 'easeOut' }, { t: at + d + 0.2, value: 1 }] });
  await H.tpl_keys({ id: `${a.id} ripple`, prop: 'scale', keys: [{ t: at + d, value: 0.2, easing: 'easeOut' }, { t: at + d + 0.45, value: 2.2 }] });
  await H.tpl_keys({ id: `${a.id} ripple`, prop: 'opacity', keys: [{ t: at + d, value: 100, easing: 'easeIn' }, { t: at + d + 0.45, value: 0 }] });
  return ok(`Cursor "${a.id}" glides to ${a.x},${a.y} by ${at + d}s and clicks (ripple "${a.id} ripple").`);
};

// ── charts, text tools, patterns, guides ─────────────────────────────────────
const PATTERNS = ['grid', 'dots', 'stripes', 'checker', 'noise', 'cells'];
const BULLETS = ['dot', 'check', 'number', 'arrow', 'star'];
tools.push(
  { name: 'tpl_bar_chart', description: 'An animated bar chart in a box (x/y = centre): bars grow from the baseline one after another, labels under, values on top.',
    inputSchema: { type: 'object', required: ['id', 'x', 'y', 'width', 'height', 'values'], properties: { id: ID, x: NUM, y: NUM, width: NUM, height: NUM, values: { type: 'array', items: NUM, minItems: 1, maxItems: 12 }, labels: { type: 'array', items: STR }, colors: { type: 'array', items: COLOR }, max: NUM, suffix: { type: 'string', description: 'After each value, e.g. "%".' }, textColor: COLOR, at: { type: 'number', default: 0 }, step: { type: 'number', default: 0.12 }, duration: { type: 'number', default: 0.6 } } } },
  { name: 'tpl_donut_chart', description: 'An animated donut / pie chart at x/y: segments draw around the ring in turn. Optional centre text.',
    inputSchema: { type: 'object', required: ['id', 'x', 'y', 'radius', 'values'], properties: { id: ID, x: NUM, y: NUM, radius: NUM, values: { type: 'array', items: NUM, minItems: 1, maxItems: 8 }, colors: { type: 'array', items: COLOR }, thickness: { type: 'number', default: 60 }, centerText: STR, textColor: COLOR, at: { type: 'number', default: 0 }, duration: { type: 'number', default: 1.2 } } } },
  { name: 'tpl_line_chart', description: 'An animated line chart in a box (x/y = centre): the line draws point to point, with a dot on each point.',
    inputSchema: { type: 'object', required: ['id', 'x', 'y', 'width', 'height', 'values'], properties: { id: ID, x: NUM, y: NUM, width: NUM, height: NUM, values: { type: 'array', items: NUM, minItems: 2, maxItems: 20 }, color: COLOR, lineWidth: { type: 'number', default: 8 }, dots: { type: 'boolean', default: true }, axis: COLOR, min: NUM, max: NUM, at: { type: 'number', default: 0 }, duration: { type: 'number', default: 1.4 } } } },
  { name: 'tpl_stat', description: 'A big number that counts up with a label under it (a KPI): "12,450 / SUBSCRIBERS".',
    inputSchema: { type: 'object', required: ['id', 'value', 'label', 'x', 'y'], properties: { id: ID, value: NUM, from: { type: 'number', default: 0 }, label: STR, x: NUM, y: NUM, size: { type: 'number', default: 140 }, color: COLOR, labelColor: COLOR, decimals: { type: 'integer', default: 0 }, at: { type: 'number', default: 0 }, duration: { type: 'number', default: 1.4 } } } },
  { name: 'tpl_arrow', description: 'An arrow from (x1,y1) to (x2,y2) that draws itself on, head last.',
    inputSchema: { type: 'object', required: ['id', 'x1', 'y1', 'x2', 'y2'], properties: { id: ID, x1: NUM, y1: NUM, x2: NUM, y2: NUM, color: COLOR, width: { type: 'number', default: 10 }, head: { type: 'number', default: 44 }, drawAt: { type: 'number', default: 0 }, drawDuration: { type: 'number', default: 0.5 } } } },
  { name: 'tpl_dashed', description: 'Make a shape\'s outline dashed or dotted (dot: true), optionally marching around (speed px/s).',
    inputSchema: { type: 'object', required: ['id'], properties: { id: ID, dash: { type: 'number', default: 24 }, gap: { type: 'number', default: 16 }, dot: { type: 'boolean' }, speed: NUM } } },
  { name: 'tpl_paragraph', description: 'Wrapped text in a box `width` px wide (x/y = box centre): body copy, descriptions, captions.',
    inputSchema: { type: 'object', required: ['id', 'text', 'x', 'y', 'width'], properties: { id: ID, text: STR, x: NUM, y: NUM, width: NUM, size: { type: 'number', default: 40 }, weight: { type: 'number', default: 500 }, color: COLOR, align: { type: 'string', enum: ['left', 'center', 'right', 'justify'], default: 'left' }, lineHeight: { type: 'number', default: 1.35 }, font: STR, ...TIMING } } },
  { name: 'tpl_marker', description: 'A highlighter swipe behind a text layer (it wipes in from the left).',
    inputSchema: { type: 'object', required: ['id', 'text'], properties: { id: ID, text: { type: 'string', description: 'The text layer id.' }, color: COLOR, padX: { type: 'number', default: 16 }, padY: { type: 'number', default: 6 }, skew: NUM, at: { type: 'number', default: 0 }, duration: { type: 'number', default: 0.4 } } } },
  { name: 'tpl_bullets', description: `A bulleted list (x/y = top-left of the first item): bullet ${BULLETS.join(' / ')}, items slide in one by one.`,
    inputSchema: { type: 'object', required: ['id', 'items', 'x', 'y'], properties: { id: ID, items: { type: 'array', items: STR, minItems: 1, maxItems: 12 }, x: NUM, y: NUM, size: { type: 'number', default: 48 }, gap: { type: 'number', default: 28 }, bullet: { type: 'string', enum: BULLETS, default: 'dot' }, color: COLOR, bulletColor: COLOR, weight: { type: 'number', default: 700 }, at: { type: 'number', default: 0 }, step: { type: 'number', default: 0.15 } } } },
  { name: 'tpl_pattern_bg', description: `A patterned full-frame background at the bottom: ${PATTERNS.join(', ')}. colors: [base, pattern]. drift: px/s scroll (grid / dots / stripes).`,
    inputSchema: { type: 'object', required: ['id', 'pattern'], properties: { id: ID, pattern: { type: 'string', enum: PATTERNS }, colors: { type: 'array', items: COLOR, maxItems: 2 }, size: { type: 'number', default: 80 }, opacity: { type: 'number', default: 35 }, drift: NUM } } },
  { name: 'tpl_animated_bg', description: 'A living background at the bottom: blobs (soft colour shapes drifting, like an aurora) or hue_cycle (the colours slowly rotate).',
    inputSchema: { type: 'object', required: ['id', 'style'], properties: { id: ID, style: { type: 'string', enum: ['blobs', 'hue_cycle'] }, colors: { type: 'array', items: COLOR, minItems: 1, maxItems: 4 }, speed: { type: 'number', default: 0.15 } } } },
  { name: 'tpl_safe_area', description: 'Show (or remove) title-safe / action-safe guide boxes. Guides are hidden automatically in tpl_export.',
    inputSchema: { type: 'object', properties: { show: { type: 'boolean', default: true } } } },
);

H.tpl_bar_chart = async (a) => {
  const n = a.values.length, max = a.max ?? Math.max(...a.values), at = a.at ?? 0, step = a.step ?? 0.12, d = a.duration ?? 0.6;
  const colors = a.colors?.length ? a.colors : ['#FFCF2E'];
  const left = a.x - a.width / 2, base = a.y + a.height / 2 - 50, usable = a.height - 110;
  const slot = a.width / n, bw = slot * 0.62;
  await H.tpl_line({ id: `${a.id} axis`, x1: left, y1: base, x2: left + a.width, y2: base, color: a.textColor ?? '#FAFAF7', width: 4, drawAt: at, drawDuration: 0.3 });
  for (const [i, v] of a.values.entries()) {
    const h = Math.max(4, (v / max) * usable), cx = left + slot * (i + 0.5);
    const bar = `${a.id} bar ${i + 1}`;
    await H.tpl_shape({ id: bar, shape: 'rect', x: cx, y: base - h / 2, width: bw, height: h, cornerRadius: Math.min(12, bw / 6), fill: colors[i % colors.length] });
    await H.tpl_anchor({ id: bar, point: 'bottom' });
    await H.tpl_animate({ id: bar, preset: 'grow_y', at: at + 0.2 + i * step, duration: d });
    await H.tpl_text({ id: `${a.id} value ${i + 1}`, text: `${v}${a.suffix ?? ''}`, x: cx, y: base - h - 30, size: Math.round(Math.min(40, bw * 0.4)), weight: 900, color: a.textColor ?? '#FAFAF7' });
    await H.tpl_animate({ id: `${a.id} value ${i + 1}`, preset: 'fade_in', at: at + 0.2 + i * step + d * 0.8, duration: 0.25 });
    if (a.labels?.[i]) {
      await H.tpl_text({ id: `${a.id} label ${i + 1}`, text: a.labels[i], x: cx, y: base + 34, size: Math.round(Math.min(30, slot * 0.22)), weight: 700, color: a.textColor ?? '#FAFAF7' });
      await H.tpl_fit_text({ id: `${a.id} label ${i + 1}`, maxWidth: slot * 0.95, minSize: 12, keep: false });
    }
  }
  return ok(`Bar chart "${a.id}": ${n} bars (max ${max}), growing from ${at + 0.2}s.`);
};

H.tpl_donut_chart = async (a) => {
  const total = a.values.reduce((s, v) => s + v, 0), at = a.at ?? 0, d = a.duration ?? 1.2;
  const colors = a.colors?.length ? a.colors : ['#FFCF2E', '#FF7A1A', '#22D3EE', '#A78BFA', '#34D399', '#F472B6'];
  const D = a.radius * 2 - (a.thickness ?? 60);
  let acc = 0;
  for (const [i, v] of a.values.entries()) {
    const id = `${a.id} ${i + 1}`;
    await H.tpl_shape({ id, shape: 'ellipse', x: a.x, y: a.y, width: D, height: D, fill: 'none', stroke: colors[i % colors.length], strokeWidth: a.thickness ?? 60 });
    const l = await layer(id);
    const s0 = (acc / total) * 100, s1 = ((acc + v) / total) * 100;
    const r = await call('set_trim_path', { nodeId: l.id, start: s0, end: s0, offset: -25 });
    const opId = r.match(/opId[":\s]+([\w-]+)/)?.[1] ?? r.match(/\b(op_[\w-]+)\b/)?.[1];
    const t0 = at + (s0 / 100) * d, t1 = at + (s1 / 100) * d;
    await call('set_keyframes', { keyframes: [
      { nodeId: l.id, prop: `pathop.${opId}.end`, t: t0, value: s0, easing: 'linear' },
      { nodeId: l.id, prop: `pathop.${opId}.end`, t: t1, value: s1, easing: 'linear' }] });
    acc += v;
  }
  if (a.centerText) {
    await H.tpl_text({ id: `${a.id} label`, text: a.centerText, x: a.x, y: a.y, size: Math.round(a.radius * 0.36), weight: 900, color: a.textColor ?? '#FAFAF7' });
    await H.tpl_fit_text({ id: `${a.id} label`, maxWidth: D * 0.7, keep: false });
    await H.tpl_animate({ id: `${a.id} label`, preset: 'pop_in', at: at + d * 0.5, duration: 0.4 });
  }
  return ok(`Donut "${a.id}": ${a.values.length} segments drawing ${at}s → ${at + d}s.`);
};

H.tpl_line_chart = async (a) => {
  const n = a.values.length, min = a.min ?? Math.min(...a.values), max = a.max ?? Math.max(...a.values), at = a.at ?? 0, d = a.duration ?? 1.4;
  const left = a.x - a.width / 2, top = a.y - a.height / 2;
  const P = a.values.map((v, i) => [left + (a.width * i) / (n - 1), top + a.height - ((v - min) / (max - min || 1)) * a.height]);
  if (a.axis) await H.tpl_line({ id: `${a.id} axis`, x1: left, y1: top + a.height + 20, x2: left + a.width, y2: top + a.height + 20, color: a.axis, width: 3 });
  const seg = d / (n - 1);
  for (let i = 0; i < n - 1; i++) {
    await H.tpl_line({ id: `${a.id} seg ${i + 1}`, x1: P[i][0], y1: P[i][1], x2: P[i + 1][0], y2: P[i + 1][1], color: a.color ?? '#FFCF2E', width: a.lineWidth ?? 8, drawAt: at + i * seg, drawDuration: seg });
  }
  if (a.dots ?? true) {
    for (const [i, [px, py]] of P.entries()) {
      const id = `${a.id} dot ${i + 1}`;
      await H.tpl_shape({ id, shape: 'ellipse', x: px, y: py, width: (a.lineWidth ?? 8) * 2.6, height: (a.lineWidth ?? 8) * 2.6, fill: '#FAFAF7', stroke: a.color ?? '#FFCF2E', strokeWidth: 4 });
      await H.tpl_animate({ id, preset: 'pop_in', at: at + i * seg, duration: 0.25 });
    }
  }
  return ok(`Line chart "${a.id}": ${n} points drawing ${at}s → ${at + d}s.`);
};

H.tpl_stat = async (a) => {
  await H.tpl_counter({ id: a.id, from: a.from ?? 0, to: a.value, x: a.x, y: a.y, size: a.size ?? 140, color: a.color ?? '#FFCF2E', decimals: a.decimals ?? 0, at: a.at ?? 0, duration: a.duration ?? 1.4 });
  await H.tpl_text({ id: `${a.id} label`, text: a.label, x: a.x, y: a.y + (a.size ?? 140) * 0.72, size: Math.round((a.size ?? 140) * 0.26), weight: 800, color: a.labelColor ?? '#FAFAF7', tracking: 6 });
  await H.tpl_animate({ id: `${a.id} label`, preset: 'fade_in', at: (a.at ?? 0) + 0.2, duration: 0.4 });
  return ok(`Stat "${a.id}": ${a.from ?? 0} → ${a.value}, label "${a.label}".`);
};

H.tpl_arrow = async (a) => {
  const ang = Math.atan2(a.y2 - a.y1, a.x2 - a.x1), head = a.head ?? 44, w = a.width ?? 10;
  // The shaft stops under the head; the head is a triangle pointing along the line.
  const sx = a.x2 - Math.cos(ang) * head * 0.6, sy = a.y2 - Math.sin(ang) * head * 0.6;
  await H.tpl_line({ id: a.id, x1: a.x1, y1: a.y1, x2: sx, y2: sy, color: a.color ?? '#FFCF2E', width: w, drawAt: a.drawAt ?? 0, drawDuration: a.drawDuration ?? 0.5 });
  await H.tpl_shape({ id: `${a.id} head`, shape: 'polygon', points: 3, x: a.x2 - Math.cos(ang) * head * 0.25, y: a.y2 - Math.sin(ang) * head * 0.25, width: head, height: head, fill: a.color ?? '#FFCF2E', rotation: (ang * 180) / Math.PI + 90 });
  await H.tpl_animate({ id: `${a.id} head`, preset: 'pop_in', at: (a.drawAt ?? 0) + (a.drawDuration ?? 0.5) * 0.85, duration: 0.25 });
  return ok(`Arrow "${a.id}" (${Math.round(a.x1)},${Math.round(a.y1)} → ${Math.round(a.x2)},${Math.round(a.y2)}), head "${a.id} head".`);
};

H.tpl_dashed = async ({ id, dash = 24, gap = 16, dot, speed }) => {
  const l = await layer(id);
  await call('update_layer', { nodeId: l.id, strokeDash: dot ? [0.1, gap] : [dash, gap], strokeCap: dot ? 'round' : 'butt' });
  if (speed) {
    const comp = await activeComp();
    // Dash offset is not animatable: a full trim window whose offset rotates the path start carries the dashes round.
    const r = await call('set_trim_path', { nodeId: l.id, start: 0, end: 100, offset: 0 });
    const opId = r.match(/opId[":\s]+([\w-]+)/)?.[1] ?? r.match(/\b(op_[\w-]+)\b/)?.[1];
    const perimeter = 2 * ((l.width ?? 400) + (l.height ?? 400));
    await call('set_keyframes', { keyframes: [
      { nodeId: l.id, prop: `pathop.${opId}.offset`, t: 0, value: 0, easing: 'linear' },
      { nodeId: l.id, prop: `pathop.${opId}.offset`, t: comp.durationSeconds, value: Math.round(((speed * comp.durationSeconds) / perimeter) * 10000) / 100, easing: 'linear' }] });
  }
  return ok(`"${id}" outline ${dot ? 'dotted' : `dashed ${dash}/${gap}`}${speed ? `, marching ${speed}px/s` : ''}.`);
};

H.tpl_paragraph = async (a) => {
  await H.tpl_text({ id: a.id, text: a.text, x: a.x, y: a.y, size: a.size ?? 40, weight: a.weight ?? 500, color: a.color ?? '#FAFAF7', font: a.font, start: a.start, end: a.end });
  const l = await layer(a.id);
  await call('update_layer', { nodeId: l.id, boxWidth: a.width, align: a.align ?? 'left', lineHeight: a.lineHeight ?? 1.35, x: a.x, y: a.y });
  const L = lib(); L.align[await layerKey(a.id)] = 'center'; saveLib(L); // a paragraph box is centred on x
  return ok(`Paragraph "${a.id}" ${a.width}px wide at ${a.x},${a.y}.`);
};

H.tpl_marker = async (a) => {
  const t = (await boxes([a.text]))[a.text];
  const padX = a.padX ?? 16, padY = a.padY ?? 6;
  await H.tpl_shape({ id: a.id, shape: 'rect', x: t.x0 + t.w / 2, y: t.y0 + t.h / 2 + t.h * 0.08, width: t.w + padX * 2, height: t.h * 0.72 + padY * 2, cornerRadius: 6, fill: a.color ?? '#FFCF2E', rotation: a.skew ?? -1.5 });
  await H.tpl_order({ id: a.id, position: 'below', relativeTo: a.text });
  await H.tpl_anchor({ id: a.id, point: 'left' });
  await H.tpl_animate({ id: a.id, preset: 'grow_x', at: a.at ?? 0, duration: a.duration ?? 0.4, easing: 'easeOut' });
  return ok(`Marker "${a.id}" behind "${a.text}", swiping in at ${a.at ?? 0}s.`);
};

H.tpl_bullets = async (a) => {
  const size = a.size ?? 48, gap = a.gap ?? 28, at = a.at ?? 0, step = a.step ?? 0.15, bc = a.bulletColor ?? '#FFCF2E';
  for (const [i, item] of a.items.entries()) {
    const y = a.y + size / 2 + i * (size * 1.25 + gap), tx = a.x + size * 1.1;
    const id = `${a.id} ${i + 1}`, bid = `${id} bullet`;
    if (a.bullet === 'number') await H.tpl_text({ id: bid, text: `${i + 1}.`, x: a.x, y, size, weight: 900, color: bc, align: 'left' });
    else if (a.bullet === 'check' || a.bullet === 'arrow' || a.bullet === 'star') await H.tpl_icon({ id: bid, icon: a.bullet, x: a.x + size * 0.35, y, size: size * 0.8, color: bc });
    else await H.tpl_shape({ id: bid, shape: 'ellipse', x: a.x + size * 0.3, y, width: size * 0.36, height: size * 0.36, fill: bc });
    await H.tpl_text({ id, text: item, x: tx, y: y + 2, size, weight: a.weight ?? 700, color: a.color ?? '#FAFAF7', align: 'left' });
    await H.tpl_animate({ id: bid, preset: 'pop_in', at: at + i * step, duration: 0.3 });
    await H.tpl_animate({ id, preset: 'slide_in', at: at + i * step + 0.05, duration: 0.4, direction: 'left', distance: 60 });
  }
  return ok(`List "${a.id}": ${a.items.length} items ("${a.id} 1" …), bullets ${a.bullet ?? 'dot'}.`);
};

H.tpl_pattern_bg = async (a) => {
  const comp = await activeComp();
  const W = comp.width, Hh = comp.height, size = a.size ?? 80;
  const [base, ink] = [a.colors?.[0] ?? '#14213D', a.colors?.[1] ?? '#FFFFFF'];
  await H.tpl_background({ id: a.id, colors: [base] });
  const pid = `${a.id} pattern`;
  if (a.pattern === 'grid' || a.pattern === 'checker' || a.pattern === 'noise' || a.pattern === 'cells') {
    await call('create_layer', { kind: 'shape', shape: 'rect', name: pid, x: W / 2, y: Hh / 2, width: W, height: Hh, fill: 'none' });
    const l = await layer(pid);
    const fx = a.pattern === 'grid' ? ['grid', { width: size, height: size, thickness: Math.max(1, size / 40), color: ink, opacity: 100 }]
      : a.pattern === 'checker' ? ['checkerboard', { width: size, height: size, colorA: ink, colorB: base, opacity: 100 }]
      : a.pattern === 'noise' ? ['turbulent-noise', { scale: size * 4, complexity: 4, contrast: 120 }]
      : ['cell-pattern', { size }];
    const fxId = await addFx(l.id, fx[0], fx[1]);
    if (a.drift && fxId && (a.pattern === 'grid' || a.pattern === 'checker')) await call('set_expression', { nodeId: l.id, prop: `effect.${fxId}.anchorX`, expression: `time * ${a.drift}` }).catch(() => {});
    await call('update_layer', { nodeId: l.id, opacity: a.opacity ?? 35 });
  } else {
    // dots / stripes: one mark, repeated across and down by stacked repeaters.
    const stripes = a.pattern === 'stripes';
    const cols = Math.ceil((W * (stripes ? 1.6 : 1)) / size) + 2, rows = stripes ? 1 : Math.ceil(Hh / size) + 2;
    await H.tpl_shape({ id: pid, shape: stripes ? 'rect' : 'ellipse', x: -size, y: stripes ? Hh / 2 : -size, width: stripes ? size * 0.4 : size * 0.18, height: stripes ? Hh * 2 : size * 0.18, fill: ink, opacity: a.opacity ?? 35, rotation: stripes ? 30 : 0 });
    const l = await layer(pid);
    await call('add_repeater', { nodeId: l.id, copies: Math.min(100, cols), positionX: size });
    if (!stripes) await call('add_repeater', { nodeId: l.id, copies: Math.min(100, rows), positionY: size });
    if (a.drift) await call('set_expression', { nodeId: l.id, prop: 'x', expression: `value + ((time * ${a.drift}) % ${size})` });
  }
  await call('reorder_layer', { nodeIds: [(await layer(pid)).id], position: 'above', relativeTo: (await layer(a.id)).id });
  await markFlat(a.id); await markFlat(pid);
  return ok(`Pattern background "${a.id}" (${a.pattern}${a.drift ? `, drifting ${a.drift}px/s` : ''}); pattern layer "${pid}".`);
};

H.tpl_animated_bg = async (a) => {
  const comp = await activeComp();
  const W = comp.width, Hh = comp.height, colors = a.colors?.length ? a.colors : ['#24396B', '#FF7A1A', '#FFCF2E', '#22D3EE'];
  if (a.style === 'hue_cycle') {
    await H.tpl_background({ id: a.id, colors: colors.length > 1 ? colors.slice(0, 4) : [colors[0], '#0B1328'], kind: 'linear', angle: 135 });
    const l = await adjustment(`${a.id} hue`);
    const fx = await addFx(l.id, 'hue-rotate', { amount: 0 });
    await call('set_expression', { nodeId: l.id, prop: `effect.${fx}.amount`, expression: `(time * ${(a.speed ?? 0.15) * 360}) % 360` });
    await call('reorder_layer', { nodeIds: [l.id], position: 'above', relativeTo: (await layer(a.id)).id });
    return ok(`Animated background "${a.id}" (hue cycle, ${a.speed ?? 0.15} turns/s) — note: the hue layer tints everything below it.`);
  }
  await H.tpl_background({ id: a.id, colors: ['#0B1328'] });
  const spots = [[0.25, 0.3], [0.75, 0.35], [0.4, 0.75], [0.8, 0.8]];
  let below = a.id;
  for (const [i, [fx, fy]] of spots.entries()) {
    const id = `${a.id} blob ${i + 1}`, r = Math.round(Math.max(W, Hh) * 0.42);
    await H.tpl_shape({ id, shape: 'ellipse', x: W * fx, y: Hh * fy, width: r, height: r, fill: colors[(i + 1) % colors.length], opacity: 55 });
    await H.tpl_effect({ id, type: 'gaussian-blur', params: { blurriness: Math.round(r * 0.35) } });
    const sp = (a.speed ?? 0.15) * (0.7 + i * 0.25);
    const l = await layer(id);
    await call('set_expression', { nodeId: l.id, prop: 'x', expression: `value + Math.sin(time * ${sp} * 2 * Math.PI + ${i}) * ${Math.round(W * 0.08)}` });
    await call('set_expression', { nodeId: l.id, prop: 'y', expression: `value + Math.cos(time * ${sp * 0.8} * 2 * Math.PI + ${i * 2}) * ${Math.round(Hh * 0.08)}` });
    await call('reorder_layer', { nodeIds: [l.id], position: 'above', relativeTo: (await layer(below)).id });
    await markFlat(id);
    below = id;
  }
  return ok(`Animated background "${a.id}" (4 drifting blobs).`);
};

H.tpl_safe_area = async ({ show = true }) => {
  const existing = (await layers()).filter((l) => l.name.startsWith('Guide '));
  if (existing.length) await call('delete_layer', { nodeIds: existing.map((l) => l.id) });
  if (!show) return ok('Safe-area guides removed.');
  const comp = await activeComp();
  for (const [name, f, color] of [['Guide action safe', 0.93, '#22D3EE'], ['Guide title safe', 0.9, '#F472B6']]) {
    await H.tpl_shape({ id: name, shape: 'rect', x: comp.width / 2, y: comp.height / 2, width: Math.round(comp.width * f), height: Math.round(comp.height * f), fill: 'none', stroke: color, strokeWidth: 3 });
    await H.tpl_dashed({ id: name, dash: 20, gap: 14 });
  }
  return ok('Guides: action safe (93%, cyan), title safe (90%, pink). Hidden in exports; tpl_safe_area {show:false} removes them.');
};

// ── motion-design building blocks: titles, transitions, media, overlays ───────
const TITLE_STYLES = ['cinematic', 'glitch', 'slam', 'split_reveal', 'rise', 'neon', 'flip', 'stomp', 'typewriter', 'outline', 'glow', 'liquid', 'gold', 'pop', 'burn'];
const TRANSITIONS = ['zoom_in', 'zoom_out', 'spin_cw', 'spin_ccw', 'whip_left', 'whip_right', 'whip_up', 'whip_down', 'zoom_blur', 'spin', 'pixelate', 'light_leak', 'blur', 'glitch', 'flash', 'slide', 'circle', 'bars', 'mad_zoom', 'split', 'camera_roll', 'shake_zoom', 'burn', 'liquid'];
const OVERLAYS = ['grain', 'light_leaks', 'dust', 'scanlines', 'vignette', 'halation', 'vhs', 'grunge', 'paper', 'film_burn', 'dreamy', 'chrome'];
tools.push(
  { name: 'tpl_title', description: `An animated title in one call, in a motion-design style: ${TITLE_STYLES.join(', ')}. Optional subtitle under it.`,
    inputSchema: { type: 'object', required: ['id', 'text', 'style'], properties: { id: ID, text: STR, style: { type: 'string', enum: TITLE_STYLES }, subtitle: STR, x: NUM, y: NUM, size: { type: 'number', default: 140 }, color: COLOR, accent: COLOR, font: STR, weight: { type: 'number', default: 900 }, at: { type: 'number', default: 0 }, duration: { type: 'number', default: 0.8 } } } },
  { name: 'tpl_transition', description: `A transition over everything below it, peaking at at+duration/2: ${TRANSITIONS.join(', ')}.`,
    inputSchema: { type: 'object', required: ['id', 'style', 'at'], properties: { id: ID, style: { type: 'string', enum: TRANSITIONS }, at: NUM, duration: { type: 'number', default: 0.8 }, colors: { type: 'array', items: COLOR }, direction: { type: 'string', enum: ['left', 'right', 'up', 'down'] }, strength: { type: 'number', default: 1, description: 'Seamless styles (zoom / spin / whip): how far it travels.' }, blur: { type: 'number', description: 'Seamless styles: peak motion blur.' } } } },
  { name: 'tpl_ken_burns', description: 'A slow zoom and pan on a layer (photos, video, backgrounds).',
    inputSchema: { type: 'object', required: ['id'], properties: { id: ID, from: { type: 'number', default: 1 }, to: { type: 'number', default: 1.15 }, panX: { type: 'number', default: 0 }, panY: { type: 'number', default: 0 }, at: { type: 'number', default: 0 }, duration: NUM } } },
  { name: 'tpl_slideshow', description: 'A full-frame slideshow of media slots (each an editable field "Photo n"): each holds `each` seconds with a Ken Burns move, joined by a transition.',
    inputSchema: { type: 'object', required: ['id', 'count'], properties: { id: ID, count: { type: 'integer', minimum: 2, maximum: 12 }, each: { type: 'number', default: 2.5 }, transition: { type: 'string', enum: TRANSITIONS, default: 'zoom_blur' }, fit: { type: 'string', enum: ['cover', 'contain'], default: 'cover' }, labels: { type: 'array', items: STR }, placeholders: { type: 'array', items: COLOR } } } },
  { name: 'tpl_text_media', description: 'Video / picture inside text: a media slot seen through the letters (a track matte). Until filled, a colour shows through.',
    inputSchema: { type: 'object', required: ['id', 'text'], properties: { id: ID, text: STR, x: NUM, y: NUM, size: { type: 'number', default: 260 }, weight: { type: 'number', default: 900 }, font: STR, label: { type: 'string', default: 'Video in text' }, placeholder: COLOR, media: { type: 'string', description: 'Fill it now with an imported clip.' }, in: { type: 'number', description: 'Clip time (s) at the start.' }, ...TIMING } } },
  { name: 'tpl_kinetic', description: 'Kinetic typography: lines appear one after another in the centre, each with its own move (punch, slide, rotate, rise), holding `each` seconds.',
    inputSchema: { type: 'object', required: ['id', 'lines'], properties: { id: ID, lines: { type: 'array', items: STR, minItems: 1, maxItems: 16 }, each: { type: 'number', default: 0.9 }, size: { type: 'number', default: 150 }, colors: { type: 'array', items: COLOR }, at: { type: 'number', default: 0 }, styles: { type: 'array', items: { type: 'string', enum: ['punch', 'slide', 'rotate', 'rise'] } } } } },
  { name: 'tpl_overlay', description: `A finishing overlay over everything below: ${OVERLAYS.join(', ')}.`,
    inputSchema: { type: 'object', required: ['id', 'kind'], properties: { id: ID, kind: { type: 'string', enum: OVERLAYS }, amount: { type: 'number', default: 50 }, colors: { type: 'array', items: COLOR }, ...TIMING } } },
);

async function fxKeys(nodeId, fx, param, keys) {
  await call('set_keyframes', { keyframes: keys.map(([t, value, easing]) => ({ nodeId, prop: `effect.${fx}.${param}`, t: Math.max(0, t), value, easing: easing ?? 'easeInOut' })) });
}

H.tpl_title = async (a) => {
  const comp = await activeComp();
  const x = a.x ?? comp.width / 2, y = a.y ?? comp.height / 2, size = a.size ?? 140, at = a.at ?? 0, d = a.duration ?? 0.8;
  const color = a.color ?? '#FAFAF7', accent = a.accent ?? '#FFCF2E';
  const base = { id: a.id, text: a.text, x, y, size, weight: a.weight ?? 900, color, font: a.font };
  switch (a.style) {
    case 'cinematic': {
      await H.tpl_text({ ...base, tracking: Math.round(size * 0.12) });
      await H.tpl_text_fx({ id: a.id, effect: 'blur_in', at, duration: d * 1.4, amount: 30 });
      await H.tpl_text_fx({ id: a.id, effect: 'tracking_in', at, duration: d * 1.8, amount: Math.round(size * 0.4) });
      const l = await layer(a.id);
      const fx = await addFx(l.id, 'light-sweep', { position: -100, sweepWidth: Math.round(size * 2), angle: 20, color: '#FFFFFF', intensity: 70, softness: 70, composite: 0 });
      if (fx) await fxKeys(l.id, fx, 'position', [[at + d, -60], [at + d * 2.4, 160]]);
      await H.tpl_animate({ id: a.id, preset: 'zoom_in', at, duration: d * 4, from: 0.94, easing: 'easeOut' });
      break;
    }
    case 'glitch': {
      await H.tpl_text(base);
      await H.tpl_text_fx({ id: a.id, effect: 'scramble', at, duration: d });
      const l = await layer(a.id);
      const fx = await addFx(l.id, 'digital-glitch', { amount: 90, rgbSplit: Math.round(size * 0.2), corruption: 60, speed: 24, followCompTime: true });
      if (fx) await fxKeys(l.id, fx, 'amount', [[at, 90, 'easeIn'], [at + d, 0, 'hold'], [at + d * 2.2, 0, 'easeOut'], [at + d * 2.35, 70, 'easeIn'], [at + d * 2.5, 0]]);
      await addFx(l.id, 'chromatic-aberration', { amount: 3 });
      break;
    }
    case 'slam': {
      await H.tpl_text({ ...base, stroke: accent, strokeWidth: Math.round(size * 0.06) });
      await H.tpl_animate({ id: a.id, preset: 'zoom_in', at, duration: d * 0.35, from: 3.2, easing: 'easeIn' });
      await H.tpl_flash({ id: `${a.id} flash`, at: at + d * 0.35, duration: 0.2, color: accent, peak: 60 });
      await H.tpl_screen_shake({ id: `${a.id} shake`, at: at + d * 0.35, duration: 0.45, amount: Math.round(size * 0.18) });
      break;
    }
    case 'split_reveal': {
      await H.tpl_text(base);
      const bw = Math.max(size * a.text.length * 0.62, size * 3), bh = size * 0.62;
      for (const [k, dir] of [['top', -1], ['bottom', 1]]) {
        const id = `${a.id} bar ${k}`;
        await H.tpl_shape({ id, shape: 'rect', x, y: y + dir * bh / 2, width: bw, height: bh, fill: accent });
        await H.tpl_keys({ id, prop: 'y', keys: [{ t: at, value: y + dir * bh / 2, easing: 'easeInOut' }, { t: at + d, value: y + dir * (size * 0.9 + bh / 2) }] });
        await H.tpl_animate({ id, preset: 'shrink_x', at: at + d * 1.1, duration: d * 0.6 });
      }
      await H.tpl_animate({ id: a.id, preset: 'zoom_in', at, duration: d * 1.3, from: 0.85 });
      break;
    }
    case 'rise': {
      await H.tpl_text(base);
      await H.tpl_text_fx({ id: a.id, effect: 'words_in', at, duration: d, amount: Math.round(size * 0.7) });
      await H.tpl_text_fx({ id: a.id, effect: 'blur_in', at, duration: d, amount: 18 });
      break;
    }
    case 'neon': {
      await H.tpl_text({ ...base, color: '#FFFFFF', weight: a.weight ?? 700 });
      const l = await layer(a.id);
      await addFx(l.id, 'neon', { color: accent, coreColor: '#FFFFFF', tubeWidth: Math.max(2, Math.round(size / 30)), glowRadius: Math.round(size * 0.25), intensity: 140, fill: 0 });
      const fl = await addFx(l.id, 'flicker', { amount: 80, speed: 14, mode: 'Opacity', followCompTime: true });
      if (fl) await fxKeys(l.id, fl, 'amount', [[at, 90, 'linear'], [at + d * 1.2, 0, 'linear']]);
      await H.tpl_animate({ id: a.id, preset: 'fade_in', at, duration: 0.15 });
      break;
    }
    case 'flip': {
      await H.tpl_text(base);
      const l = await layer(a.id);
      await call('update_layer', { nodeId: l.id, threeD: true });
      await H.tpl_keys({ id: a.id, prop: 'rotationX', keys: [{ t: at, value: -90, easing: 'overshoot' }, { t: at + d, value: 0 }] });
      await H.tpl_animate({ id: a.id, preset: 'fade_in', at, duration: d * 0.3 });
      break;
    }
    case 'stomp': {
      await H.tpl_text(base);
      const l = await layer(a.id);
      await call('text_animator', { nodeId: l.id, basedOn: 'words', shape: 'square', opacity: 0, scale: 2.2, sweep: { fromSec: at, toSec: at + d, fromOffset: 0, toOffset: 100, easing: 'linear' } });
      if (at > 0) await call('set_keyframes', { keyframes: [{ nodeId: l.id, prop: 'opacity', t: 0, value: 0, easing: 'hold' }, { nodeId: l.id, prop: 'opacity', t: at, value: 100, easing: 'hold' }] });
      await H.tpl_screen_shake({ id: `${a.id} shake`, at: at + d * 0.15, duration: d, amount: Math.round(size * 0.08) });
      break;
    }
    case 'typewriter': {
      await H.tpl_text({ ...base, font: a.font ?? 'Noto Sans', weight: a.weight ?? 700, align: 'left', x: x - size * a.text.length * 0.28 });
      const l = await layer(a.id);
      await call('text_animator', { nodeId: l.id, basedOn: 'characters', shape: 'square', opacity: 0, sweep: { fromSec: at, toSec: at + d * a.text.length / 6, fromOffset: 0, toOffset: 100, easing: 'linear' } });
      const b = (await boxes([a.id], at + d * a.text.length / 6 + 0.1))[a.id];
      await H.tpl_shape({ id: `${a.id} cursor`, shape: 'rect', x: b.x0 + b.w + size * 0.12, y, width: Math.max(4, size * 0.07), height: size * 0.9, fill: accent });
      await H.tpl_keys({ id: `${a.id} cursor`, prop: 'x', keys: [{ t: at, value: b.x0, easing: 'linear' }, { t: at + d * a.text.length / 6, value: b.x0 + b.w + size * 0.12 }] });
      await H.tpl_loop({ id: `${a.id} cursor`, motion: 'blink', speed: 1.6 });
      break;
    }
    case 'outline': {
      await H.tpl_text({ ...base, stroke: accent, strokeWidth: Math.max(3, Math.round(size / 35)) });
      await H.tpl_text_fx({ id: a.id, effect: 'outline_fill', at: at + d * 0.6, duration: d });
      await H.tpl_text_fx({ id: a.id, effect: 'tracking_in', at, duration: d, amount: Math.round(size * 0.3) });
      break;
    }
    case 'glow': {
      await H.tpl_text({ ...base, color: '#FFFFFF' });
      const l = await layer(a.id);
      const g = await addFx(l.id, 'deep-glow', { radius: Math.round(size * 0.6), exposure: 0, tint: accent, tintAmount: 80 });
      if (g) await fxKeys(l.id, g, 'exposure', [[at, 3, 'easeOut'], [at + d * 1.5, 0.6]]);
      await H.tpl_text_fx({ id: a.id, effect: 'blur_in', at, duration: d, amount: 24 });
      await H.tpl_text_fx({ id: a.id, effect: 'tracking_in', at, duration: d * 2, amount: Math.round(size * 0.25) });
      break;
    }
    case 'liquid': {
      await H.tpl_text(base);
      const l = await layer(a.id);
      const m = await addFx(l.id, 'liquid-morph', { completion: 100, distortion: Math.round(size * 1.2), scale: Math.round(size * 1.6), chroma: 30, softness: 40, flowAngle: -90 });
      if (m) await fxKeys(l.id, m, 'completion', [[at, 100, 'easeOut'], [at + d * 1.4, 0]]);
      await H.tpl_animate({ id: a.id, preset: 'fade_in', at, duration: d * 0.4 });
      break;
    }
    case 'gold': {
      await H.tpl_text({ ...base, color: '#F5D27A' });
      const l = await layer(a.id);
      await call('apply_layer_style', { nodeId: l.id, styleType: 'gradient_overlay', from: '#FFF1B8', to: '#B8860B', angle: 90 }).catch(() => {});
      await addFx(l.id, 'bevel-alpha', { thickness: Math.max(2, Math.round(size / 40)), lightAngle: -135, intensity: 70 });
      await addFx(l.id, 'drop-shadow', { color: '#000000', opacity: 60, distance: Math.round(size * 0.05), softness: Math.round(size * 0.12) });
      await H.tpl_text_fx({ id: a.id, effect: 'tracking_in', at, duration: d * 1.6, amount: Math.round(size * 0.3) });
      await H.tpl_text_fx({ id: a.id, effect: 'blur_in', at, duration: d, amount: 16 });
      await H.tpl_shine({ id: a.id, at: at + d * 1.2, duration: d, color: '#FFFFFF' }).catch(() => {});
      break;
    }
    case 'pop': {
      await H.tpl_text({ ...base, color, stroke: '#111111', strokeWidth: Math.max(4, Math.round(size / 18)) });
      await H.tpl_text_fx({ id: a.id, effect: 'scale_letters', at, duration: d });
      await H.tpl_long_shadow({ id: a.id, angle: 45, length: Math.round(size * 0.25), color: accent, opacity: 100, fade: 0 }).catch(() => {});
      await H.tpl_loop({ id: a.id, motion: 'sway', speed: 0.4, amount: 2 });
      break;
    }
    case 'burn': {
      await H.tpl_text(base);
      const l = await layer(a.id);
      const b = await addFx(l.id, 'burn-dissolve', { completion: 100, scale: Math.round(size * 1.2), edgeWidth: 12, glow: 160 });
      if (b) await fxKeys(l.id, b, 'completion', [[at, 100, 'easeOut'], [at + d * 1.6, 0]]);
      break;
    }
  }
  if (a.subtitle) {
    await H.tpl_text({ id: `${a.id} subtitle`, text: a.subtitle, x, y: y + size * 0.85, size: Math.round(size * 0.26), weight: 700, color: accent, tracking: Math.round(size * 0.05) });
    await H.tpl_text_fx({ id: `${a.id} subtitle`, effect: 'tracking_in', at: at + d * 0.8, duration: d });
  }
  return ok(`Title "${a.id}" (${a.style}) at ${Math.round(x)},${Math.round(y)}, from ${at}s.`);
};

H.tpl_transition = async (a) => {
  const at = a.at, d = a.duration ?? 0.8, mid = at + d / 2;
  if (a.style === 'glitch') return H.tpl_glitch({ id: a.id, at, duration: d, amount: 80 });
  if (a.style === 'flash') return H.tpl_flash({ id: a.id, at: mid - 0.05, duration: d / 2, color: a.colors?.[0] ?? '#FFFFFF', peak: 100 });
  if (a.style === 'slide' || a.style === 'circle' || a.style === 'bars') return H.tpl_wipe({ id: a.id, style: a.style, at, duration: d, colors: a.colors, direction: a.direction });
  // ── the seamless family: one continuous move through the cut — accelerating out of shot A, decelerating into shot B,
  // the same way on both sides — with the frame ALWAYS covered (this engine build has no working edge tiling, so the
  // cover is by construction): a whip is scaled up by exactly twice its travel, a spin by the cover scale of its
  // angle; a zoom-in is carried by the outgoing shot (which can only grow), a zoom-out by the incoming one.
  const SEAM = { zoom_in: 1, zoom_out: 1, spin_cw: 1, spin_ccw: 1, whip_left: 1, whip_right: 1, whip_up: 1, whip_down: 1, zoom_blur: 1, spin: 1, mad_zoom: 1, camera_roll: 1 };
  if (SEAM[a.style]) {
    const comp = await activeComp(), W = comp.width, Hh = comp.height, k = Math.max(0.3, Math.min(2, a.strength ?? 1)), e = 0.001;
    const st = { zoom_blur: 'zoom_in', spin: 'spin_cw', mad_zoom: 'zoom_in', camera_roll: 'spin_cw' }[a.style] ?? a.style;
    const l = await adjustment(a.id, at, at + d);
    const tf = await addFx(l.id, 'transform', { scale: 100, rotation: 0, positionX: 0, positionY: 0 });
    const through = (param, v0, vOut, vIn, v1) => fxKeys(l.id, tf, param, [[at, v0, 'easeIn'], [mid, vOut, 'hold'], [mid + e, vIn, 'easeOut'], [at + d, v1]]);
    if (st === 'zoom_in' || st === 'zoom_out') {
      const z = 100 * (a.style === 'mad_zoom' ? 3.6 : 2.7) * k, into = st === 'zoom_in';
      await through('scale', 100, into ? z : 100, into ? 100 : z, 100); // in: A rushes forward, B resolves out of the streaks; out: B pulls back from deep inside
      const rb = await addFx(l.id, 'radial-fast-blur', { amount: 0, centerX: 0, centerY: 0 }); // centre 0,0 = the frame centre (an offset, not a position)
      if (rb) await fxKeys(l.id, rb, 'amount', [[at, 0, 'easeIn'], [mid, Math.min(100, (a.blur ?? 75) * k), 'easeOut'], [at + d, 0]]);
    } else if (st === 'spin_cw' || st === 'spin_ccw') {
      const sgn = st === 'spin_cw' ? 1 : -1, ang = Math.min(80, (a.style === 'camera_roll' ? 75 : 55) * k), r = Math.max(W / Hh, Hh / W);
      // the scale that keeps a rotated frame covered: cos θ + (long / short) · sin θ, taken at the largest angle of the move (+14 %: the rotational blur reads past the frame corners)
      const cover = 114 * Math.max(...[ang, Math.min(ang, (Math.atan(r) * 180) / Math.PI)].map((t) => Math.cos((t * Math.PI) / 180) + r * Math.sin((t * Math.PI) / 180)));
      await through('rotation', 0, sgn * ang, -sgn * ang, 0);
      await fxKeys(l.id, tf, 'scale', [[at, 100, 'easeIn'], [mid, cover, 'easeOut'], [at + d, 100]]);
      const rb = await addFx(l.id, 'radial-blur', { amount: 0, quality: 24, centerX: 0, centerY: 0 }); // rotational, in degrees
      if (rb) await fxKeys(l.id, rb, 'amount', [[at, 0, 'easeIn'], [mid, Math.min(30, (a.blur ?? 16) * k), 'easeOut'], [at + d, 0]]);
    } else {
      // a whip: travel p of the frame at scale 1 + 2p (+2 % margin), position and scale on the same curve, so the edge never enters
      const horiz = st === 'whip_left' || st === 'whip_right', sgn = st === 'whip_left' || st === 'whip_up' ? -1 : 1, p = Math.min(0.6, 0.38 * k), dist = (horiz ? W : Hh) * p;
      await through(horiz ? 'positionX' : 'positionY', 0, sgn * dist, -sgn * dist, 0);
      await fxKeys(l.id, tf, 'scale', [[at, 100, 'easeIn'], [mid, 100 * (1 + 2 * p) + 2, 'easeOut'], [at + d, 100]]);
      const db = await addFx(l.id, 'directional-blur', { direction: horiz ? 0 : 90, length: 0 });
      if (db) await fxKeys(l.id, db, 'length', [[at, 0, 'easeIn'], [mid, (a.blur ?? 190) * k, 'easeOut'], [at + d, 0]]);
    }
    return ok(`Transition "${a.id}": ${st} (seamless) ${at}s → ${(at + d).toFixed(2)}s.`);
  }
  const l = await adjustment(a.id, at, at + d);
  if (a.style === 'zoom_blur' || a.style === 'spin') {
    const comp = await activeComp();
    const rb = await addFx(l.id, 'radial-fast-blur', { amount: 0, centerX: 0, centerY: 0 });
    if (rb) await fxKeys(l.id, rb, 'amount', [[at, 0, 'easeIn'], [mid, a.style === 'spin' ? 60 : 120, 'easeOut'], [at + d, 0]]);
    const tf = await addFx(l.id, 'transform', { scale: 100, rotation: 0 });
    if (tf && a.style === 'zoom_blur') await fxKeys(l.id, tf, 'scale', [[at, 100, 'easeIn'], [mid, 160, 'easeOut'], [at + d, 100]]);
    if (tf && a.style === 'spin') { await fxKeys(l.id, tf, 'rotation', [[at, 0, 'easeIn'], [mid, 180, 'easeOut'], [at + d, 360]]); await fxKeys(l.id, tf, 'scale', [[at, 100, 'easeIn'], [mid, 190, 'easeOut'], [at + d, 100]]); }
  } else if (a.style === 'pixelate') {
    const fx = await addFx(l.id, 'mosaic', { horizontalBlocks: 500, verticalBlocks: 280, sharpColors: true });
    if (fx) { await fxKeys(l.id, fx, 'horizontalBlocks', [[at, 500, 'easeIn'], [mid, 12, 'easeOut'], [at + d, 500]]); await fxKeys(l.id, fx, 'verticalBlocks', [[at, 280, 'easeIn'], [mid, 7, 'easeOut'], [at + d, 280]]); }
  } else if (a.style === 'light_leak') {
    const c = a.colors ?? ['#FF7A1A', '#FFCF2E', '#F472B6'];
    const fx = await addFx(l.id, 'light-leaks', { intensity: 0, color1: c[0], color2: c[1] ?? c[0], color3: c[2] ?? c[0], speed: 3, mode: 'Screen', followCompTime: true });
    if (fx) await fxKeys(l.id, fx, 'intensity', [[at, 0, 'easeIn'], [mid, 260, 'easeOut'], [at + d, 0]]);
  } else if (a.style === 'mad_zoom' || a.style === 'shake_zoom' || a.style === 'camera_roll') {
    // Camera-style cuts: zoom hard into the cut point, land zoomed-out on the other side.
    const comp = await activeComp();
    const tf = await addFx(l.id, 'transform', { scale: 100, rotation: 0 });
    const rb = await addFx(l.id, 'radial-fast-blur', { amount: 0, centerX: 0, centerY: 0 });
    if (a.style === 'mad_zoom') { await fxKeys(l.id, tf, 'scale', [[at, 100, 'easeIn'], [mid, 320, 'hold'], [mid + 0.001, 60, 'easeOut'], [at + d, 100]]); await fxKeys(l.id, rb, 'amount', [[at, 0, 'easeIn'], [mid, 140, 'easeOut'], [at + d, 0]]); }
    if (a.style === 'camera_roll') { await fxKeys(l.id, tf, 'rotation', [[at, 0, 'easeIn'], [mid, 90, 'hold'], [mid + 0.001, -90, 'easeOut'], [at + d, 0]]); await fxKeys(l.id, tf, 'scale', [[at, 100, 'easeIn'], [mid, 180, 'easeOut'], [at + d, 100]]); await fxKeys(l.id, rb, 'amount', [[at, 0, 'easeIn'], [mid, 70, 'easeOut'], [at + d, 0]]); }
    if (a.style === 'shake_zoom') {
      await fxKeys(l.id, tf, 'scale', [[at, 100, 'easeOut'], [mid, 150, 'easeIn'], [at + d, 100]]);
      await fxKeys(l.id, rb, 'amount', [[at, 0, 'easeIn'], [mid, 60, 'easeOut'], [at + d, 0]]);
      await addFx(l.id, 'camera-shake', { amount: 60, rotation: 4, zoom: 8, frequency: 18, motionBlur: 60, edges: 'Scale to Fill', followCompTime: true });
    }
  } else if (a.style === 'split') {
    const comp = await activeComp();
    const fx = await addFx(l.id, 'split', { splitOffset: 0, angle: a.direction === 'up' || a.direction === 'down' ? 90 : 0, centerX: 0, centerY: 0 });
    if (fx) await fxKeys(l.id, fx, 'splitOffset', [[at, 0, 'easeIn'], [mid, comp.height * 0.6, 'easeOut'], [at + d, 0]]);
  } else if (a.style === 'burn' || a.style === 'liquid') {
    // The incoming picture burns / melts in over a flash of the cut.
    const fx = await addFx(l.id, a.style === 'burn' ? 'burn-dissolve' : 'liquid-morph', a.style === 'burn' ? { completion: 0, glow: 180 } : { completion: 0, distortion: 400, scale: 300 });
    if (fx) await fxKeys(l.id, fx, 'completion', [[at, 0, 'easeIn'], [mid, 100, 'easeOut'], [at + d, 0]]);
  } else if (a.style === 'blur') {
    const fx = await addFx(l.id, 'gaussian-blur', { blurriness: 0 });
    if (fx) await fxKeys(l.id, fx, 'blurriness', [[at, 0, 'easeIn'], [mid, 80, 'easeOut'], [at + d, 0]]);
  }
  return ok(`Transition "${a.id}" (${a.style}) ${at}s → ${at + d}s, peak at ${mid.toFixed(2)}s.`);
};

H.tpl_ken_burns = async ({ id, from = 1, to = 1.15, panX = 0, panY = 0, at = 0, duration }) => {
  const l = await layer(id);
  const end = at + (duration ?? (await activeComp()).durationSeconds - at);
  const keys = [{ nodeId: l.id, prop: 'scale', t: at, value: from, easing: 'linear' }, { nodeId: l.id, prop: 'scale', t: end, value: to, easing: 'linear' }];
  if (panX) keys.push({ nodeId: l.id, prop: 'x', t: at, value: l.x, easing: 'linear' }, { nodeId: l.id, prop: 'x', t: end, value: l.x + panX, easing: 'linear' });
  if (panY) keys.push({ nodeId: l.id, prop: 'y', t: at, value: l.y, easing: 'linear' }, { nodeId: l.id, prop: 'y', t: end, value: l.y + panY, easing: 'linear' });
  await call('set_keyframes', { keyframes: keys });
  return ok(`"${id}": Ken Burns ${from} → ${to}${panX || panY ? `, pan ${panX},${panY}` : ''} over ${at}s → ${end}s.`);
};

H.tpl_slideshow = async (a) => {
  const comp = await activeComp();
  const W = comp.width, Hh = comp.height, each = a.each ?? 2.5, tr = a.transition ?? 'zoom_blur', td = 0.6;
  const tints = a.placeholders ?? ['#24396B', '#3B2A6B', '#1F4F5B', '#5B2A3B', '#2A5B3B', '#5B4A2A'];
  for (let i = 0; i < a.count; i++) {
    const id = `${a.id} ${i + 1}`, start = i * each, end = i === a.count - 1 ? comp.durationSeconds : (i + 1) * each + td / 2;
    await H.tpl_media_slot({ id, x: W / 2, y: Hh / 2, width: W, height: Hh, fit: a.fit ?? 'cover', label: a.labels?.[i] ?? `Photo ${i + 1}`, placeholder: tints[i % tints.length], start, end });
    const dir = i % 2 ? -1 : 1;
    for (const n of [id, `${id} frame`]) await H.tpl_ken_burns({ id: n, from: 1.02, to: 1.14, panX: dir * W * 0.02, at: start, duration: end - start });
    if (i > 0) await H.tpl_transition({ id: `${a.id} transition ${i}`, style: tr, at: start - td / 2, duration: td });
  }
  // Transitions sit above every slide.
  for (let i = 1; i < a.count; i++) await H.tpl_order({ id: `${a.id} transition ${i}`, position: 'front' }).catch(() => {});
  return ok(`Slideshow "${a.id}": ${a.count} slots × ${each}s, ${tr} transitions; fields "Photo 1…${a.count}".`);
};

H.tpl_text_media = async (a) => {
  const comp = await activeComp();
  const x = a.x ?? comp.width / 2, y = a.y ?? comp.height / 2, size = a.size ?? 260;
  // Bottom → top: frame, its matte text, the slot, its matte text (a track matte uses the layer right above).
  const tm = { start: a.start, end: a.end };
  await H.tpl_shape({ id: `${a.id} fill`, shape: 'rect', x, y, width: comp.width, height: comp.height, fill: a.placeholder ?? '#FFCF2E', ...tm });
  await H.tpl_text({ id: `${a.id} matte 1`, text: a.text, x, y, size, weight: a.weight ?? 900, font: a.font, color: '#FFFFFF', ...tm });
  await H.tpl_media_slot({ id: a.id, x, y, width: comp.width, height: comp.height, fit: 'cover', label: a.label ?? 'Video in text', media: a.media, in: a.in, ...tm });
  await H.tpl_text({ id: `${a.id} matte 2`, text: a.text, x, y, size, weight: a.weight ?? 900, font: a.font, color: '#FFFFFF', ...tm });
  await call('update_layer', { nodeId: (await layer(`${a.id} fill`)).id, matte: { mode: 'alpha', sourceId: (await layer(`${a.id} matte 1`)).id } });
  await call('update_layer', { nodeId: (await layer(a.id)).id, matte: { mode: 'alpha', sourceId: (await layer(`${a.id} matte 2`)).id } });
  await H.tpl_order({ id: `${a.id} matte 1`, position: 'above', relativeTo: `${a.id} fill` });
  await H.tpl_order({ id: `${a.id} matte 2`, position: 'above', relativeTo: a.id });
  return ok(`"${a.id}": media seen through "${a.text}" (field "${a.label ?? 'Video in text'}"); animate "${a.id} matte 2" and "${a.id} matte 1" together to move the letters.`);
};

H.tpl_kinetic = async (a) => {
  const comp = await activeComp();
  const each = a.each ?? 0.9, at = a.at ?? 0, size = a.size ?? 150;
  const colors = a.colors?.length ? a.colors : ['#FAFAF7', '#FFCF2E', '#FF7A1A'];
  const styles = a.styles?.length ? a.styles : ['punch', 'slide', 'rotate', 'rise'];
  for (const [i, line] of a.lines.entries()) {
    const id = `${a.id} ${i + 1}`, t0 = at + i * each, t1 = t0 + each;
    await H.tpl_text({ id, text: line, x: comp.width / 2, y: comp.height / 2, size, weight: 900, color: colors[i % colors.length], start: t0, end: t1 });
    await H.tpl_fit_text({ id, maxWidth: comp.width * 0.86, keep: false });
    const st = styles[i % styles.length];
    if (st === 'punch') await H.tpl_animate({ id, preset: 'zoom_in', at: t0, duration: 0.2, from: 2.4 });
    if (st === 'slide') await H.tpl_animate({ id, preset: 'slide_in', at: t0, duration: 0.25, direction: i % 2 ? 'right' : 'left', distance: comp.width * 0.4 });
    if (st === 'rotate') { await H.tpl_keys({ id, prop: 'rotation', keys: [{ t: t0, value: -20, easing: 'overshoot' }, { t: t0 + 0.3, value: 0 }] }); await H.tpl_animate({ id, preset: 'pop_in', at: t0, duration: 0.3 }); }
    if (st === 'rise') await H.tpl_text_fx({ id, effect: 'words_in', at: t0, duration: 0.3, amount: size * 0.6 });
    await H.tpl_keys({ id, prop: 'scale', keys: [{ t: t0 + 0.3, value: 1, easing: 'linear' }, { t: t1, value: 1.06 }] }).catch(() => {});
  }
  return ok(`Kinetic "${a.id}": ${a.lines.length} lines × ${each}s from ${at}s.`);
};

H.tpl_overlay = async (a) => {
  const l = await adjustment(a.id, a.start, a.end);
  const k = (a.amount ?? 50) / 100, c = a.colors ?? [];
  const fx = {
    grain: [['add-grain', { intensity: 60 * k, size: 1.2, saturation: 10 }]],
    light_leaks: [['light-leaks', { intensity: 160 * k, color1: c[0] ?? '#FF7A1A', color2: c[1] ?? '#FFCF2E', color3: c[2] ?? '#F472B6', speed: 1.5, mode: 'Screen', followCompTime: true }]],
    dust: [['old-film', { sepia: 0, grain: 30 * k, scratches: 50 * k, dust: 60 * k, flicker: 10 * k, weave: 0, vignette: 20 * k, followCompTime: true }]],
    scanlines: [['crt', { curvature: 8 * k, scanlines: 60 * k, mask: 'None', glow: 40 * k, vignette: 30 * k }]],
    vignette: [['vignette', { amount: 60 * k, size: 100, feather: 80, roundness: 60 }]],
    halation: [['halation', { threshold: 60, radius: 120, amount: 200 * k, tint: c[0] ?? '#FF7A1A' }]],
    vhs: [['vhs', { amount: 80 * k, followCompTime: true }]],
    grunge: [['texturize', { contrast: 60 * k, scale: 140, lightAngle: 135 }], ['add-grain', { intensity: 40 * k, size: 2, saturation: 0 }], ['vignette', { amount: 40 * k, size: 100, feather: 80, roundness: 60 }]],
    paper: [['paper', { color: c[0] ?? '#ECE4D2', fibre: 60 * k, grain: 50 * k, mottle: 50 * k, scale: 100, seed: 3 }]],
    film_burn: [['old-film', { sepia: 10 * k, grain: 30 * k, scratches: 20 * k, dust: 30 * k, flicker: 20 * k, weave: 10 * k, vignette: 40 * k, followCompTime: true }], ['light-leaks', { intensity: 120 * k, color1: '#FF7A1A', color2: '#FFCF2E', color3: '#FF3B30', speed: 2, mode: 'Screen', followCompTime: true }]],
    dreamy: [['soft-glow', {}], ['halation', { threshold: 50, radius: 140, amount: 160 * k, tint: c[0] ?? '#FFB3C7' }]],
    chrome: [['bleach-bypass', {}], ['add-grain', { intensity: 20 * k, size: 1, saturation: 0 }]],
  }[a.kind];
  for (const [type, params] of fx) await addFx(l.id, type, Object.fromEntries(Object.entries(params).map(([p, v]) => [p, typeof v === 'number' ? Math.round(v * 10) / 10 : v])));
  return ok(`Overlay "${a.id}": ${a.kind} at ${a.amount ?? 50}%.`);
};

// ── real 3D and finishing ─────────────────────────────────────────────────────
const MATERIALS = {
  gold: { fill: '#D4AF37', shading: 'pbr', metal: 100, roughness: 22 },
  silver: { fill: '#C9CED6', shading: 'pbr', metal: 100, roughness: 18 },
  chrome: { fill: '#EDEFF2', shading: 'pbr', metal: 100, roughness: 5, reflectionIntensity: 80, reflectionSharpness: 90 },
  copper: { fill: '#C46A3A', shading: 'pbr', metal: 100, roughness: 28 },
  plastic: { shading: 'pbr', metal: 0, roughness: 22 },
  clay: { shading: 'pbr', metal: 0, roughness: 85 },
  matte: { shading: 'pbr', metal: 0, roughness: 60 },
  glass: { shading: 'pbr', metal: 0, roughness: 4, transparency: 70, ior: 1.52, reflectionIntensity: 50 },
  toon: { shading: 'toon', toonBands: 3 },
};
const RIGS = ['studio', 'sunset', 'neon', 'product', 'dramatic'];
const PRIMITIVES = ['sphere', 'cube', 'box', 'cylinder', 'cone', 'torus', 'capsule', 'plane'];
tools.push(
  { name: 'tpl_3d_setup', description: `Light the active template for real 3D: ${RIGS.join(', ')} rig (key, fill, rim and an environment for reflections), an optional floor that catches shadows, and a camera to move.`,
    inputSchema: { type: 'object', required: ['rig'], properties: { rig: { type: 'string', enum: RIGS }, floor: { type: 'boolean', default: false }, floorColor: COLOR, camera: { type: 'boolean', default: true }, accent: COLOR } } },
  { name: 'tpl_3d_text', description: `Extruded, bevelled 3D text with a material: ${Object.keys(MATERIALS).join(', ')}. Light it with tpl_3d_setup.`,
    inputSchema: { type: 'object', required: ['id', 'text'], properties: { id: ID, text: STR, x: NUM, y: NUM, z: { type: 'number', default: 0 }, size: { type: 'number', default: 180 }, depth: { type: 'number', default: 40 }, bevel: { type: 'number', default: 8 }, material: { type: 'string', enum: Object.keys(MATERIALS), default: 'gold' }, color: COLOR, font: STR, weight: { type: 'number', default: 900 }, rotationY: NUM, rotationX: NUM } } },
  { name: 'tpl_3d_shape', description: `A real 3D shape (${PRIMITIVES.join(', ')}) with a material, lit and shadow-casting.`,
    inputSchema: { type: 'object', required: ['id', 'shape', 'x', 'y'], properties: { id: ID, shape: { type: 'string', enum: PRIMITIVES }, x: NUM, y: NUM, z: { type: 'number', default: 0 }, size: { type: 'number', default: 200 }, height: { type: 'number', description: 'cylinder / cone / capsule / box height (default: size).' }, color: COLOR, material: { type: 'string', enum: Object.keys(MATERIALS), default: 'plastic' }, rotationX: NUM, rotationY: NUM } } },
  { name: 'tpl_depth', description: 'Put layers in 3D space at a depth z (positive = further back), so camera moves give real parallax.',
    inputSchema: { type: 'object', required: ['ids', 'z'], properties: { ids: { type: 'array', items: STR }, z: NUM } } },
  { name: 'tpl_shine', description: 'A light sheen that sweeps across one layer (text, logo, badge) at a time.',
    inputSchema: { type: 'object', required: ['id'], properties: { id: ID, at: { type: 'number', default: 1 }, duration: { type: 'number', default: 0.8 }, color: COLOR, angle: { type: 'number', default: 20 }, width: { type: 'number', default: 240 }, intensity: { type: 'number', default: 70 } } } },
  { name: 'tpl_gradient_text', description: 'Fill a layer (text or shape) with a two-colour gradient.',
    inputSchema: { type: 'object', required: ['id', 'from', 'to'], properties: { id: ID, from: COLOR, to: COLOR, angle: { type: 'number', default: 90, description: '0 = left→right, 90 = top→bottom.' } } } },
  { name: 'tpl_long_shadow', description: 'A long flat-design shadow behind a layer.',
    inputSchema: { type: 'object', required: ['id'], properties: { id: ID, angle: { type: 'number', default: 45 }, length: { type: 'number', default: 400 }, color: COLOR, opacity: { type: 'number', default: 40 }, fade: { type: 'number', default: 80 } } } },
  { name: 'tpl_morph', description: 'Morph a shape\'s outline: bloat (+) / pucker (−) or zigzag, from → amount, optionally back again.',
    inputSchema: { type: 'object', required: ['id'], properties: { id: ID, op: { type: 'string', enum: ['puckerBloat', 'zigzag'], default: 'puckerBloat' }, amount: { type: 'number', default: 35 }, from: { type: 'number', default: 0 }, at: { type: 'number', default: 0 }, duration: { type: 'number', default: 1.2 }, pingPong: { type: 'boolean', default: false } } } },
  { name: 'tpl_lens_flare', description: 'A lens flare at x/y that can travel to toX/toY over the template (a cinematic sun / light hit).',
    inputSchema: { type: 'object', required: ['id', 'x', 'y'], properties: { id: ID, x: NUM, y: NUM, toX: NUM, toY: NUM, color: COLOR, brightness: { type: 'number', default: 80 }, at: { type: 'number', default: 0 }, duration: NUM, ...TIMING } } },
);

H.tpl_3d_setup = async ({ rig, floor = false, floorColor, camera = true, accent }) => {
  const comp = await activeComp();
  const W = comp.width, Hh = comp.height, cx = W / 2, cy = Hh / 2;
  const specs = {
    studio: [['Light key', 'spot', '#FFF4E0', 120, -W * 0.3, -Hh * 0.5, -900], ['Light fill', 'ambient', '#DCE6FF', 35], ['Light rim', 'point', '#A8D8FF', 70, W * 0.35, -Hh * 0.2, 600], ['Light env', 'environment', '#FFFFFF', 55, 0, 0, 0, 'studio']],
    sunset: [['Light key', 'parallel', '#FFB36B', 130, -W * 0.4, -Hh * 0.1, -700], ['Light fill', 'ambient', '#6B5BD6', 40], ['Light rim', 'point', '#FF6FA8', 80, W * 0.4, -Hh * 0.3, 500], ['Light env', 'environment', '#FFFFFF', 60, 0, 0, 0, 'sunset']],
    neon: [['Light key', 'point', accent ?? '#22D3EE', 150, -W * 0.35, 0, -500], ['Light fill', 'ambient', '#1E1B4B', 30], ['Light rim', 'point', '#F472B6', 140, W * 0.35, 0, -400], ['Light env', 'environment', '#FFFFFF', 30, 0, 0, 0, 'studio']],
    product: [['Light key', 'spot', '#FFFFFF', 110, -W * 0.2, -Hh * 0.6, -1000], ['Light fill', 'ambient', '#FFFFFF', 45], ['Light rim', 'spot', '#FFFFFF', 90, W * 0.3, -Hh * 0.4, 800], ['Light env', 'environment', '#FFFFFF', 70, 0, 0, 0, 'studio']],
    dramatic: [['Light key', 'spot', '#FFE7C2', 160, -W * 0.25, -Hh * 0.7, -600], ['Light fill', 'ambient', '#0B1020', 15], ['Light rim', 'point', accent ?? '#FFCF2E', 110, W * 0.3, -Hh * 0.1, 700], ['Light env', 'environment', '#FFFFFF', 35, 0, 0, 0, 'studio']],
  }[rig];
  const existing = (await layers()).filter((l) => l.name.startsWith('Light ') || l.name === 'Camera' || l.name === 'Floor');
  if (existing.length) await call('delete_layer', { nodeIds: existing.map((l) => l.id) });
  for (const [name, type, color, intensity, dx = 0, dy = 0, z = 0, env] of specs) {
    await call('create_layer', { kind: 'light', name, x: cx + dx, y: cy + dy });
    const l = await layer(name);
    if (z) await call('update_layer', { nodeId: l.id, z });
    await call('set_light', { nodeId: l.id, type, color, intensity, ...(type === 'spot' || type === 'parallel' ? { pointOfInterest: { x: cx, y: cy, z: 0 }, castsShadows: true, shadowDarkness: 45, shadowDiffusion: 40, coneAngle: 90, coneFeather: 60 } : {}), ...(env ? { environment: env, environmentVisible: false } : {}) });
  }
  if (floor) {
    await H.tpl_shape({ id: 'Floor', shape: 'rect', x: cx, y: cy + Hh * 0.32, width: W * 3, height: W * 3, fill: floorColor ?? '#1A1F2E' });
    await call('update_layer', { nodeId: (await layer('Floor')).id, threeD: true, rotationX: 90, acceptsShadows: true, acceptsLights: true, shading: 'pbr', roughness: 70 });
    await H.tpl_order({ id: 'Floor', position: 'back' });
  }
  if (camera) await call('create_layer', { kind: 'camera', name: 'Camera', x: cx, y: cy });
  return ok(`3D "${rig}" rig: key, fill, rim and environment lights${floor ? ', a floor' : ''}${camera ? ', a camera (move it with tpl_camera)' : ''}.`);
};

async function material3d(nodeId, material, color) {
  const m = { ...MATERIALS[material ?? 'plastic'] };
  if (color) m.fill = color;
  await call('update_layer', { nodeId, threeD: true, acceptsLights: true, castsShadows: 'on', acceptsShadows: true, ...m });
}
H.tpl_3d_text = async (a) => {
  const comp = await activeComp();
  await H.tpl_text({ id: a.id, text: a.text, x: a.x ?? comp.width / 2, y: a.y ?? comp.height / 2, size: a.size ?? 180, weight: a.weight ?? 900, font: a.font, color: a.color ?? MATERIALS[a.material ?? 'gold']?.fill ?? '#FFCF2E' });
  const l = await layer(a.id);
  await material3d(l.id, a.material ?? 'gold', a.color);
  await call('update_layer', { nodeId: l.id, extrusionDepth: a.depth ?? 40, bevelDepth: a.bevel ?? 8, bevelStyle: 'convex', z: a.z ?? 0, ...pick(a, ['rotationX', 'rotationY']) });
  return ok(`3D text "${a.id}": "${a.text}", ${a.material ?? 'gold'}, ${a.depth ?? 40}px deep${a.z ? `, z ${a.z}` : ''}.`);
};
H.tpl_3d_shape = async (a) => {
  await ensureUnique(a.id);
  const s = a.size ?? 200, prim = a.shape === 'cube' ? 'cube' : a.shape;
  await call('create_layer', { kind: 'primitive', primitive: prim, name: a.id, x: a.x, y: a.y, radius: Math.round(s / 2), ...(['cylinder', 'cone', 'capsule', 'box'].includes(prim) ? { height: a.height ?? s } : {}), ...(prim === 'box' ? { width: s, depth: s } : {}), ...(prim === 'torus' ? { tube: Math.round(s * 0.16) } : {}) });
  const l = await layer(a.id);
  await material3d(l.id, a.material ?? 'plastic', a.color ?? (MATERIALS[a.material ?? 'plastic']?.fill ? undefined : '#FFCF2E'));
  await call('update_layer', { nodeId: l.id, z: a.z ?? 0, ...pick(a, ['rotationX', 'rotationY']) });
  return ok(`3D ${a.shape} "${a.id}" (${s}px, ${a.material ?? 'plastic'}) at ${a.x},${a.y},${a.z ?? 0}.`);
};
// The depths tpl_depth set, by template: a camera move (drift_parallax keys a z hold on every layer it
// targets) must not move them, so tpl_camera puts them back afterwards.
async function markDepth(id, z) { const L = lib(); L.depth = L.depth ?? {}; const k = await compKey(); L.depth[k] = { ...(L.depth[k] ?? {}), [id]: z }; saveLib(L); }
async function setDepth(id, z) {
  const l = await layer(id);
  if ((l.animated ?? []).includes('z')) await call('remove_keyframes', { targets: [{ nodeId: l.id, prop: 'z' }] });
  await call('update_layer', { nodeId: l.id, threeD: true, z });
}
H.tpl_depth = async ({ ids, z }) => {
  for (const id of ids) { await setDepth(id, z); await markDepth(id, z); }
  return ok(`${ids.join(', ')} at depth z ${z}.`);
};
H.tpl_shine = async (a) => {
  const l = await layer(a.id);
  const fx = await addFx(l.id, 'light-sweep', { position: -100, sweepWidth: a.width ?? 240, angle: a.angle ?? 20, color: a.color ?? '#FFFFFF', intensity: a.intensity ?? 70, softness: 60, composite: 0 });
  if (fx) await fxKeys(l.id, fx, 'position', [[a.at ?? 1, -60, 'easeInOut'], [(a.at ?? 1) + (a.duration ?? 0.8), 160]]);
  return ok(`Shine on "${a.id}" at ${a.at ?? 1}s.`);
};
H.tpl_gradient_text = async ({ id, from, to, angle = 90 }) => ok(await call('apply_layer_style', { nodeId: (await layer(id)).id, styleType: 'gradient_overlay', from, to, angle, opacity: 1 }));
H.tpl_long_shadow = async ({ id, angle = 45, length = 400, color = '#000000', opacity = 40, fade = 80 }) => {
  await addFx((await layer(id)).id, 'long-shadow', { angle, length, color, shadowOpacity: opacity, fade });
  return ok(`Long shadow on "${id}" (${angle}°, ${length}px).`);
};
H.tpl_morph = async ({ id, op = 'puckerBloat', amount = 35, from = 0, at = 0, duration = 1.2, pingPong = false }) =>
  ok(await call('add_path_morph', { nodeId: (await layer(id)).id, op, amount, fromAmount: from, startSec: at, durationSec: duration, pingPong }));
H.tpl_lens_flare = async (a) => {
  await ensureUnique(a.id);
  const comp = await activeComp();
  await call('create_layer', { kind: 'adjustment', name: a.id, x: comp.width / 2, y: comp.height / 2, width: comp.width, height: comp.height });
  const l = await layer(a.id);
  const fx = await addFx(l.id, 'lens-flare', { centerX: a.x, centerY: a.y, brightness: a.brightness ?? 80, ...(a.color ? { color: a.color } : {}) });
  if (fx && (a.toX !== undefined || a.toY !== undefined)) {
    const t0 = a.at ?? 0, t1 = t0 + (a.duration ?? comp.durationSeconds - t0);
    if (a.toX !== undefined) await fxKeys(l.id, fx, 'centerX', [[t0, a.x, 'easeInOut'], [t1, a.toX]]);
    if (a.toY !== undefined) await fxKeys(l.id, fx, 'centerY', [[t0, a.y, 'easeInOut'], [t1, a.toY]]);
  }
  // a flare lives only while it moves (its ghosts would otherwise sit over every other scene), unless start/end say otherwise
  const fs0 = a.start ?? (a.duration !== undefined ? a.at ?? 0 : undefined), fs1 = a.end ?? (a.duration !== undefined ? (a.at ?? 0) + a.duration : undefined);
  await setTiming(l.id, fs0, fs1);
  return ok(`Lens flare "${a.id}" at ${a.x},${a.y}${a.toX !== undefined ? ` → ${a.toX},${a.toY ?? a.y}` : ''}.`);
};

// ── named visual techniques (a vocabulary, after the Eyecandy technique library) ─
// Each technique: a one-line description, when to reach for it, and the effects that make it.
// Applied over everything below (an adjustment layer) or on one `target` layer, for a time window.
const TECHNIQUES = {
  echo_print: ['A trail of the image lingers behind moving things, then catches up (trail printing).', 'dance, sport, fast action', [['echo', (k) => ({ echoTime: -0.035, numEchoes: Math.round(4 + 8 * k), startIntensity: 100, decay: 55, echoOperator: 'Maximum' })]]],
  step_print: ['Choppy, smeared motion: a low frame rate with echoes, like step-printed film.', 'music videos, dreamy action', [['posterize-time', () => ({ frameRate: 8 })], ['echo', (k) => ({ echoTime: -0.06, numEchoes: Math.round(2 + 4 * k), decay: 50, echoOperator: 'Screen' })]]],
  stutter: ['Frames repeat and skip: a jittery, glitchy rhythm on the beat.', 'beat drops, energetic edits', [['posterize-time', (k) => ({ frameRate: Math.round(14 - 8 * k) })]]],
  datamosh: ['Compression-glitch smearing: pixels of one shot bleed into the next.', 'transitions, glitch aesthetics', [['digital-glitch', (k) => ({ amount: Math.round(40 + 50 * k), blockSize: 64, rgbSplit: 0, corruption: Math.round(50 + 40 * k), scanlines: 0, speed: 6, followCompTime: true })], ['turbulent-displace', (k) => ({ amount: Math.round(20 + 40 * k), size: 220, complexity: 2 })]]],
  kaleidoscope: ['Mirrored, rotating symmetry, like a kaleidoscope.', 'psychedelic intros, abstract loops', [['kaleidoscope', (k) => ({ segments: Math.round(4 + 8 * k), zoom: 120 })]], { spin: ['kaleidoscope', 'rotation', 90] }],
  tilt_shift: ['A narrow band in focus with blurred top and bottom: the scene reads as a miniature.', 'cities, aerials, crowds', [['tilt-shift', (k) => ({ focusWidth: 220, transition: 260, blurRadius: Math.round(10 + 30 * k), saturation: 140 })]]],
  thermal: ['Heat-camera colours: cold blues to hot yellows.', 'tech, sci-fi, surveillance', [['gradient-map', () => ({ color1: '#0B0033', color2: '#7A00B5', position2: 40, color3: '#FF5A00', position3: 72, color4: '#FFF34D' })]]],
  x_ray: ['A ghostly negative glow, like an X-ray.', 'reveals, mystery, product insides', [['invert', () => ({ amount: 100 })], ['tint', () => ({ mapBlack: '#000814', mapWhite: '#9BE7FF', amount: 100 })], ['glow', (k) => ({ radius: Math.round(10 + 30 * k), intensity: 60 })]]],
  night_vision: ['Green amplified low-light image with noise and scanlines.', 'stealth, surveillance, horror', [['night-vision', (k) => ({ gain: Math.round(200 + 300 * k), noise: 30, scanlines: 40, followCompTime: true })]]],
  pixel_art: ['The image breaks into big pixels, like an old game.', 'retro, gaming, transitions', [['mosaic', (k) => ({ horizontalBlocks: Math.round(160 - 120 * k), verticalBlocks: Math.round(90 - 68 * k), sharpColors: true })]]],
  dither: ['Retro ordered-dither colour, like early computer graphics.', 'retro games, lo-fi', [['dither', (k) => ({ method: 'Bayer 4x4', levels: Math.round(8 - 5 * k), pixelSize: Math.round(2 + 4 * k) })]]],
  ascii: ['The picture re-drawn as text characters.', 'hacker, terminal, tech', [['ascii', (k) => ({ cellSize: Math.round(8 + 10 * k), colorMode: 'Green Terminal' })]]],
  halftone: ['Printed-comic dots.', 'pop art, comics, posters', [['color-halftone', (k) => ({ radius: Math.round(4 + 10 * k) })]]],
  color_shift: ['Colours jump to new hues in sudden steps.', 'music beats, surreal moments', [['hue-rotate', () => ({ amount: 0 })]], { steps: ['hue-rotate', 'amount', [0, 120, 240, 60, 300, 180]] }],
  wigglegram: ['The view jumps between slightly different angles in a fast loop (camera wiggle).', 'portraits, beats, hip-hop', [['transform', () => ({ positionX: 0 })]], { steps: ['transform', 'positionX', [-14, 14]], rate: 8 }],
  feedback: ['Video feedback: the image repeats into itself, a trailing tunnel.', 'trippy intros, music', [['echo', (k) => ({ echoTime: -0.05, numEchoes: Math.round(6 + 10 * k), decay: 70, echoOperator: 'Screen' })], ['transform', () => ({ scale: 103, rotation: 1.5 })]]],
  fisheye: ['Wide, bulging lens distortion.', 'skate, action, POV', [['lens-distortion', (k) => ({ curvature: Math.round(30 + 50 * k), chromatic: 20, vignette: 30, fill: true })]]],
  distortions: ['Liquid warping and wobble.', 'dreams, drugs, transitions', [['turbulent-displace', (k) => ({ amount: Math.round(20 + 80 * k), size: 140, complexity: 3, evolution: 0 })]], { evolve: ['turbulent-displace', 'evolution', 400] }],
  motion_blur: ['Real smear on everything that moves.', 'speed, energy', [['pixel-motion-blur', (k) => ({ shutterAngle: Math.round(180 + 360 * k), shutterSamples: 16 })]]],
  strobe: ['Hard flashes on a beat.', 'clubs, drops, impact', [['strobe-light', (k) => ({ strobePeriod: 0.12, strobeDuty: 35, intensity: Math.round(40 + 60 * k), strobeColor: '#FFFFFF' })]]],
  vintage: ['Old film: sepia, grain, scratches, gate weave.', 'nostalgia, flashbacks', [['old-film', (k) => ({ sepia: Math.round(60 * k), grain: 40, scratches: 40, dust: 40, flicker: 20, weave: 4, vignette: 40, followCompTime: true })]]],
  vhs: ['VHS tape: colour bleed, tracking errors, noise.', '90s, nostalgia, lo-fi', [['vhs', (k) => ({ amount: Math.round(50 + 50 * k), followCompTime: true })]]],
  halation: ['A warm glow bleeds around bright areas, like film.', 'cinematic, nights, neon', [['halation', (k) => ({ threshold: 60, radius: 140, amount: Math.round(100 + 250 * k), tint: '#FF6A3D' })]]],
  duplication: ['The image repeats as a grid of clones.', 'pop, product, rhythm', [['cc-tiler', (k) => ({ scale: Math.round(50 - 25 * k) })]]],
  mirror: ['The frame folds into a mirror image.', 'symmetry, surreal', [['mirror', () => ({ angle: 0 })]]],
  whip_pan: ['A violent sideways blur-pan from one moment to the next.', 'transitions, comedy timing', [['directional-blur', () => ({ direction: 90, length: 0 })], ['transform', () => ({ positionX: 0 })]], { whip: true }],
  crash_cut: ['A crash zoom into the frame, cut on the flash.', 'reveals, punchlines', [['transform', () => ({ scale: 100 })], ['radial-blur', () => ({ amount: 0, quality: 16 })]], { crash: true }],
  freeze_frame: ['The picture holds still for a beat (up to a second).', 'character intros, punchlines', [['posterize-time', () => ({ frameRate: 1 })]]],
};
tools.push(
  { name: 'tpl_techniques', description: 'The named visual techniques tpl_technique applies, each with what it looks like and when to use it.',
    inputSchema: { type: 'object', properties: { search: STR } } },
  { name: 'tpl_technique', description: `Apply a named visual technique over everything below (or on one target layer) for a time window: ${Object.keys(TECHNIQUES).join(', ')}. amount 0–100.`,
    inputSchema: { type: 'object', required: ['id', 'technique'], properties: { id: ID, technique: { type: 'string', enum: Object.keys(TECHNIQUES) }, target: { type: 'string', description: 'Apply to this layer only (default: everything below).' }, at: { type: 'number', default: 0 }, duration: NUM, amount: { type: 'number', default: 60 } } } },
);
H.tpl_techniques = async ({ search }) => {
  const q = (search ?? '').toLowerCase();
  const rows = Object.entries(TECHNIQUES).filter(([n, [d, use]]) => !q || `${n} ${d} ${use}`.toLowerCase().includes(q));
  return ok(rows.map(([n, [d, use]]) => `${n} — ${d} (good for: ${use})`).join('\n') || 'No technique matches.');
};
H.tpl_technique = async ({ id, technique, target, at = 0, duration, amount = 60 }) => {
  const [, , fxList, extra = {}] = TECHNIQUES[technique];
  const comp = await activeComp();
  const end = duration !== undefined ? at + duration : comp.durationSeconds;
  const k = Math.max(0, Math.min(1, amount / 100));
  let host;
  if (target) host = await layer(target);
  else host = await adjustment(id, at, end);
  const ids = {};
  for (const [type, params] of fxList) ids[type] = await addFx(host.id, type, params(k));
  // Motion inside the technique.
  if (extra.spin && ids[extra.spin[0]]) await fxKeys(host.id, ids[extra.spin[0]], extra.spin[1], [[at, 0, 'linear'], [end, extra.spin[2] * (end - at)]]);
  if (extra.evolve && ids[extra.evolve[0]]) await fxKeys(host.id, ids[extra.evolve[0]], extra.evolve[1], [[at, 0, 'linear'], [end, extra.evolve[2] * (end - at)]]);
  if (extra.steps && ids[extra.steps[0]]) {
    const [type, param, values] = extra.steps; const rate = extra.rate ?? 4;
    const keys = []; for (let t = at, i = 0; t < end; t += 1 / rate, i++) keys.push([t, values[i % values.length], 'hold']);
    await fxKeys(host.id, ids[type], param, keys.slice(0, 200));
  }
  if (extra.whip) {
    const mid = (at + end) / 2;
    await fxKeys(host.id, ids['directional-blur'], 'length', [[at, 0, 'easeIn'], [mid, 160, 'easeOut'], [end, 0]]);
    await fxKeys(host.id, ids.transform, 'positionX', [[at, 0, 'easeIn'], [mid, -comp.width * 0.4, 'hold'], [mid + 0.001, comp.width * 0.4, 'easeOut'], [end, 0]]);
  }
  if (extra.crash) {
    await fxKeys(host.id, ids.transform, 'scale', [[at, 100, 'easeIn'], [end, 100 + 260 * k]]);
    await fxKeys(host.id, ids['radial-blur'], 'amount', [[at, 0, 'easeIn'], [end, 80]]);
    await H.tpl_flash({ id: `${id} flash`, at: Math.max(0, end - 0.08), duration: 0.25 });
  }
  return ok(`"${id}": ${technique} ${target ? `on "${target}"` : 'over everything below'} ${at}s → ${end}s at ${amount}%.`);
};

// ── virtual camera, template elements (learned from popular template catalogues) ─
ICONS.pin = '<path d="M50 4C31 4 17 18 17 37c0 25 33 59 33 59s33-34 33-59C83 18 69 4 50 4zm0 47a14 14 0 110-28 14 14 0 010 28z"/>';
const CAM_MOVES = ['push_in', 'pull_out', 'punch_zoom', 'mad_zoom', 'bounce_zoom', 'pan_left', 'pan_right', 'tilt_up', 'tilt_down', 'roll', 'dutch', 'handheld', 'float', 'whip_left', 'whip_right', 'earthquake', 'dolly_zoom'];
const SCRIBBLES = ['circle', 'underline', 'arrow', 'cross', 'check', 'box'];
tools.push(
  { name: 'tpl_cam', description: `A virtual camera move over everything below it (2D, no 3D setup needed): ${CAM_MOVES.join(', ')}. intensity 0.2–2 scales the move.`,
    inputSchema: { type: 'object', required: ['id', 'move'], properties: { id: ID, move: { type: 'string', enum: CAM_MOVES }, at: { type: 'number', default: 0 }, duration: NUM, intensity: { type: 'number', default: 1 } } } },
  { name: 'tpl_carousel', description: 'A 3D card carousel: media slots ("Card n" fields) arranged in a ring that turns.',
    inputSchema: { type: 'object', required: ['id', 'count'], properties: { id: ID, count: { type: 'integer', minimum: 3, maximum: 12 }, x: NUM, y: NUM, radius: { type: 'number', default: 620 }, cardWidth: { type: 'number', default: 520 }, cardHeight: { type: 'number', default: 320 }, speed: { type: 'number', default: 0.08, description: 'turns per second' }, labels: { type: 'array', items: STR }, placeholders: { type: 'array', items: COLOR } } } },
  { name: 'tpl_glass_card', description: 'A glassmorphism name card (frosted glass over the scene, soft border) with a title and subtitle, floating gently.',
    inputSchema: { type: 'object', required: ['id', 'title'], properties: { id: ID, title: STR, subtitle: STR, x: NUM, y: NUM, width: { type: 'number', default: 760 }, height: { type: 'number', default: 220 }, tint: COLOR, color: COLOR, at: { type: 'number', default: 0 } } } },
  { name: 'tpl_scribble', description: `A hand-drawn mark that draws itself on: ${SCRIBBLES.join(', ')} (wobbly marker lines).`,
    inputSchema: { type: 'object', required: ['id', 'kind', 'x', 'y'], properties: { id: ID, kind: { type: 'string', enum: SCRIBBLES }, x: NUM, y: NUM, width: { type: 'number', default: 320 }, height: { type: 'number', default: 180 }, color: COLOR, strokeWidth: { type: 'number', default: 10 }, at: { type: 'number', default: 0 }, duration: { type: 'number', default: 0.5 } } } },
  { name: 'tpl_hud', description: 'A sci-fi HUD / FUI element at x/y: spinning rings, tick marks, a crosshair and a label (call-outs, tech intros).',
    inputSchema: { type: 'object', required: ['id', 'x', 'y'], properties: { id: ID, x: NUM, y: NUM, size: { type: 'number', default: 360 }, color: COLOR, label: STR, at: { type: 'number', default: 0 } } } },
  { name: 'tpl_chat', description: 'A chat conversation: message bubbles pop in one after another (left = them, right = you), optionally after a typing indicator.',
    inputSchema: { type: 'object', required: ['id', 'messages'], properties: { id: ID, messages: { type: 'array', minItems: 1, maxItems: 10, items: { type: 'object', required: ['text'], properties: { text: STR, side: { type: 'string', enum: ['left', 'right'], default: 'left' } } } }, x: NUM, y: NUM, width: { type: 'number', default: 900 }, size: { type: 'number', default: 38 }, leftColor: COLOR, rightColor: COLOR, dotColor: { ...COLOR, description: 'Typing-indicator dots.' }, at: { type: 'number', default: 0 }, step: { type: 'number', default: 0.8 }, typing: { type: 'boolean', default: true } } } },
  { name: 'tpl_map_pin', description: 'A map pin that drops in with a bounce and pulsing rings, with a label.',
    inputSchema: { type: 'object', required: ['id', 'x', 'y'], properties: { id: ID, x: NUM, y: NUM, label: STR, color: COLOR, size: { type: 'number', default: 90 }, at: { type: 'number', default: 0 } } } },
);

H.tpl_cam = async ({ id, move, at = 0, duration, intensity = 1 }) => {
  const comp = await activeComp();
  const W = comp.width, Hh = comp.height, end = at + (duration ?? comp.durationSeconds - at), mid = (at + end) / 2, k = intensity;
  const l = await adjustment(id, at, end);
  const tf = await addFx(l.id, 'transform', { scale: 100, rotation: 0, positionX: 0, positionY: 0 });
  const K = (param, keys) => fxKeys(l.id, tf, param, keys);
  // 'radial-blur' here means a zoom blur from the frame centre (radial-fast-blur, centre 0,0 = the middle; amount capped: it is a streak length, not degrees)
  const blur = async (type, peakAt, peak) => { const zoom = type === 'radial-blur', b = await addFx(l.id, zoom ? 'radial-fast-blur' : type, zoom ? { amount: 0, centerX: 0, centerY: 0 } : { direction: 90, length: 0 }); if (b) await fxKeys(l.id, b, zoom ? 'amount' : 'length', [[at, 0, 'easeIn'], [peakAt, zoom ? Math.min(80, peak * 0.6) : peak, 'easeOut'], [end, 0]]); return b; };
  switch (move) {
    case 'push_in': await K('scale', [[at, 100, 'easeInOut'], [end, 100 + 14 * k]]); break;
    case 'pull_out': await K('scale', [[at, 100 + 14 * k, 'easeInOut'], [end, 100]]); break;
    case 'punch_zoom': await K('scale', [[at, 100, 'easeOut'], [at + 0.12, 100 + 28 * k, 'easeInOut'], [at + 0.5, 100 + 20 * k, 'hold'], [end, 100 + 20 * k]]); await blur('radial-blur', at + 0.1, 40 * k); break;
    case 'mad_zoom': await K('scale', [[at, 100, 'easeIn'], [end - 0.001, 100 + 300 * k, 'hold'], [end, 100]]); await blur('radial-blur', end - 0.05, 120 * k); break;
    case 'bounce_zoom': await call('set_keyframes', { keyframes: [{ nodeId: l.id, prop: `effect.${tf}.scale`, t: at, value: 100, easing: 'bezier', bezier: [0.34, 1.56, 0.64, 1] }, { nodeId: l.id, prop: `effect.${tf}.scale`, t: at + 0.5, value: 100 + 16 * k, easing: 'easeInOut' }, { nodeId: l.id, prop: `effect.${tf}.scale`, t: end, value: 100 }] }); break;
    case 'pan_left': case 'pan_right': { const s = move === 'pan_left' ? 1 : -1; await K('scale', [[at, 100 + 12 * k, 'linear'], [end, 100 + 12 * k]]); await K('positionX', [[at, -s * W * 0.05 * k, 'easeInOut'], [end, s * W * 0.05 * k]]); break; }
    case 'tilt_up': case 'tilt_down': { const s = move === 'tilt_up' ? 1 : -1; await K('scale', [[at, 100 + 12 * k, 'linear'], [end, 100 + 12 * k]]); await K('positionY', [[at, -s * Hh * 0.05 * k, 'easeInOut'], [end, s * Hh * 0.05 * k]]); break; }
    case 'roll': await K('rotation', [[at, 0, 'easeInOut'], [end, 360]]); await K('scale', [[at, 100, 'easeIn'], [mid, 100 + 60 * k, 'easeOut'], [end, 100]]); await blur('directional-blur', mid, 60 * k); break;
    case 'dutch': await K('rotation', [[at, 0, 'easeOut'], [at + 0.4, 8 * k, 'hold'], [end, 8 * k]]); await K('scale', [[at, 100, 'easeOut'], [at + 0.4, 100 + 14 * k, 'hold'], [end, 100 + 14 * k]]); break;
    case 'handheld': case 'float': {
      const amp = move === 'handheld' ? 10 * k : 6 * k, f = move === 'handheld' ? 1.6 : 0.35;
      await K('scale', [[at, 100 + amp / 2 + 4, 'linear'], [end, 100 + amp / 2 + 4]]);
      for (const [p, a] of [['positionX', amp], ['positionY', amp * 0.7], ['rotation', amp * 0.08]]) await call('set_expression', { nodeId: l.id, prop: `effect.${tf}.${p}`, expression: move === 'handheld' ? `wiggle(${f}, ${a})` : `Math.sin(time * ${f} * 2 * Math.PI) * ${a}` });
      break;
    }
    case 'whip_left': case 'whip_right': { const s = move === 'whip_left' ? 1 : -1; await K('positionX', [[at, 0, 'easeIn'], [mid, s * W * 0.45, 'hold'], [mid + 0.001, -s * W * 0.45, 'easeOut'], [end, 0]]); await blur('directional-blur', mid, 160 * k); break; }
    case 'earthquake': { const sh = await addFx(l.id, 'camera-shake', { amount: Math.round(40 * k), rotation: 3, zoom: 6, frequency: 16, motionBlur: 50, edges: 'Scale to Fill', followCompTime: true }); if (sh) await fxKeys(l.id, sh, 'amount', [[at, 40 * k, 'linear'], [end, 8 * k]]); break; }
    case 'dolly_zoom': { await K('scale', [[at, 100, 'easeInOut'], [end, 100 + 35 * k]]); const ld = await addFx(l.id, 'lens-distortion', { curvature: 0, chromatic: 0, fill: true }); if (ld) await fxKeys(l.id, ld, 'curvature', [[at, 0, 'easeInOut'], [end, -35 * k]]); break; }
  }
  return ok(`Camera "${id}": ${move} ${at}s → ${end.toFixed(2)}s (×${intensity}) over everything below.`);
};

H.tpl_carousel = async (a) => {
  const comp = await activeComp();
  const cx = a.x ?? comp.width / 2, cy = a.y ?? comp.height / 2, r = a.radius ?? 620, sp = a.speed ?? 0.08;
  const tints = a.placeholders ?? ['#F472B6', '#60A5FA', '#FBBF24', '#34D399', '#A78BFA', '#F87171'];
  for (let i = 0; i < a.count; i++) {
    const id = `${a.id} ${i + 1}`, phase = (i / a.count) * 2 * Math.PI;
    await H.tpl_media_slot({ id, x: cx, y: cy, width: a.cardWidth ?? 520, height: a.cardHeight ?? 320, fit: 'cover', label: a.labels?.[i] ?? `Card ${i + 1}`, placeholder: tints[i % tints.length] });
    for (const n of [id, `${id} frame`]) {
      const l = await layer(n);
      await call('update_layer', { nodeId: l.id, threeD: true });
      const ang = `(time * ${sp} * 2 * Math.PI + ${phase.toFixed(4)})`;
      await call('set_expression', { nodeId: l.id, prop: 'x', expression: `${cx} + Math.sin(${ang}) * ${r}` });
      await call('set_expression', { nodeId: l.id, prop: 'z', expression: `${r} - Math.cos(${ang}) * ${r}` });
      await call('set_expression', { nodeId: l.id, prop: 'rotationY', expression: `${ang} * 180 / Math.PI` });
    }
  }
  return ok(`Carousel "${a.id}": ${a.count} cards on a ${r}px ring, ${sp} turns/s; fields "Card 1…${a.count}".`);
};

H.tpl_glass_card = async (a) => {
  const comp = await activeComp();
  const x = a.x ?? comp.width / 2, y = a.y ?? comp.height / 2, w = a.width ?? 760, h = a.height ?? 220, at = a.at ?? 0;
  await H.tpl_shape({ id: a.id, shape: 'rect', x, y, width: w, height: h, cornerRadius: Math.round(h * 0.18), fill: a.tint ?? '#FFFFFF', stroke: '#FFFFFF', strokeWidth: 2, opacity: 100 });
  await call('apply_layer_style', { nodeId: (await layer(a.id)).id, styleType: 'glass', glass: { blur: 30, saturation: 1.8, tintColor: a.tint ?? '#FFFFFF', tintOpacity: 0.14 } });
  await H.tpl_text({ id: `${a.id} title`, text: a.title, x: x - w / 2 + 56, y: y - (a.subtitle ? h * 0.13 : 0), size: Math.round(h * 0.28), weight: 800, color: a.color ?? '#FFFFFF', align: 'left' });
  await H.tpl_fit_text({ id: `${a.id} title`, maxWidth: w - 112, keep: true });
  if (a.subtitle) await H.tpl_text({ id: `${a.id} subtitle`, text: a.subtitle, x: x - w / 2 + 56, y: y + h * 0.2, size: Math.round(h * 0.14), weight: 500, color: a.color ?? '#E2E8F0', align: 'left' });
  await H.tpl_group({ id: `${a.id} group`, children: [a.id, `${a.id} title`, ...(a.subtitle ? [`${a.id} subtitle`] : [])], x, y });
  await H.tpl_animate({ id: `${a.id} group`, preset: 'slide_in', at, duration: 0.6, direction: 'up', distance: 60 });
  await H.tpl_loop({ id: `${a.id} group`, motion: 'float', speed: 0.3, amount: 8 });
  return ok(`Glass card "${a.id}" at ${x},${y} (${w}×${h}); move it with "${a.id} group".`);
};

H.tpl_scribble = async (a) => {
  const w = a.width ?? 320, h = a.height ?? 180, at = a.at ?? 0, d = a.duration ?? 0.5, col = a.color ?? '#FF3B30', sw = a.strokeWidth ?? 10;
  const rough = async (name, amt) => { const r = await call('add_path_operator', { nodeId: (await layer(name)).id, op: 'roughen', amount: amt }).catch(() => ''); return r; };
  const lines = [];
  if (a.kind === 'circle' || a.kind === 'box') {
    await H.tpl_shape({ id: a.id, shape: a.kind === 'circle' ? 'ellipse' : 'rect', x: a.x, y: a.y, width: w, height: h, fill: 'none', stroke: col, strokeWidth: sw, rotation: -4 });
    await rough(a.id, 4); await drawOn(await layer(a.id), at, d);
    return ok(`Scribble "${a.id}" (${a.kind}) around ${a.x},${a.y}.`);
  }
  if (a.kind === 'underline') lines.push([a.x - w / 2, a.y, a.x + w / 2, a.y + 6]);
  if (a.kind === 'cross') lines.push([a.x - w / 2, a.y - h / 2, a.x + w / 2, a.y + h / 2], [a.x + w / 2, a.y - h / 2, a.x - w / 2, a.y + h / 2]);
  if (a.kind === 'check') lines.push([a.x - w / 2, a.y, a.x - w / 6, a.y + h / 2], [a.x - w / 6, a.y + h / 2, a.x + w / 2, a.y - h / 2]);
  if (a.kind === 'arrow') { await H.tpl_arrow({ id: a.id, x1: a.x - w / 2, y1: a.y + h / 2, x2: a.x + w / 2, y2: a.y - h / 2, color: col, width: sw, drawAt: at, drawDuration: d }); await rough(a.id, 3); return ok(`Scribble "${a.id}" (arrow).`); }
  for (const [i, [x1, y1, x2, y2]] of lines.entries()) {
    const n = i ? `${a.id} ${i + 1}` : a.id;
    await H.tpl_line({ id: n, x1, y1, x2, y2, color: col, width: sw, drawAt: at + i * d * 0.6, drawDuration: d * 0.6 });
    await rough(n, 3);
  }
  return ok(`Scribble "${a.id}" (${a.kind}) at ${a.x},${a.y}.`);
};

H.tpl_hud = async (a) => {
  const s = a.size ?? 360, col = a.color ?? '#22D3EE', at = a.at ?? 0;
  await H.tpl_shape({ id: `${a.id} ring`, shape: 'ellipse', x: a.x, y: a.y, width: s, height: s, fill: 'none', stroke: col, strokeWidth: Math.max(3, s / 70) });
  await H.tpl_dashed({ id: `${a.id} ring`, dash: s / 9, gap: s / 18 });
  await H.tpl_shape({ id: `${a.id} inner`, shape: 'ellipse', x: a.x, y: a.y, width: s * 0.72, height: s * 0.72, fill: 'none', stroke: col, strokeWidth: Math.max(2, s / 120), opacity: 70 });
  await H.tpl_shape({ id: `${a.id} ticks`, shape: 'rect', x: a.x, y: a.y - s * 0.6, width: Math.max(2, s / 120), height: s * 0.05, fill: col });
  await call('add_repeater', { nodeId: (await layer(`${a.id} ticks`)).id, copies: 36, rotation: 10, anchorY: s * 0.6 });
  await H.tpl_line({ id: `${a.id} cross h`, x1: a.x - s * 0.18, y1: a.y, x2: a.x + s * 0.18, y2: a.y, color: col, width: 2, drawAt: at + 0.3, drawDuration: 0.3 });
  await H.tpl_line({ id: `${a.id} cross v`, x1: a.x, y1: a.y - s * 0.18, x2: a.x, y2: a.y + s * 0.18, color: col, width: 2, drawAt: at + 0.35, drawDuration: 0.3 });
  await H.tpl_animate({ id: `${a.id} ring`, preset: 'zoom_in', at, duration: 0.5, from: 0.4 });
  await H.tpl_animate({ id: `${a.id} inner`, preset: 'zoom_in', at: at + 0.1, duration: 0.5, from: 1.6 });
  await H.tpl_animate({ id: `${a.id} ticks`, preset: 'fade_in', at: at + 0.2, duration: 0.4 });
  await H.tpl_loop({ id: `${a.id} ring`, motion: 'spin', speed: 0.08 });
  await H.tpl_loop({ id: `${a.id} ticks`, motion: 'spin', speed: -0.04 });
  if (a.label) {
    await H.tpl_text({ id: `${a.id} label`, text: a.label, x: a.x + s * 0.62, y: a.y - s * 0.42, size: Math.round(s * 0.08), weight: 700, color: col, align: 'left', tracking: 4 });
    await H.tpl_line({ id: `${a.id} leader`, x1: a.x + s * 0.36, y1: a.y - s * 0.28, x2: a.x + s * 0.58, y2: a.y - s * 0.42, color: col, width: 2, drawAt: at + 0.4, drawDuration: 0.3 });
    await H.tpl_text_fx({ id: `${a.id} label`, effect: 'scramble', at: at + 0.6, duration: 0.6 });
  }
  return ok(`HUD "${a.id}" at ${a.x},${a.y} (${s}px).`);
};

H.tpl_chat = async (a) => {
  const comp = await activeComp();
  const w = a.width ?? 900, x0 = (a.x ?? comp.width / 2) - w / 2, size = a.size ?? 38, at = a.at ?? 0, step = a.step ?? 0.8;
  let y = a.y ?? comp.height * 0.2;
  for (const [i, m] of a.messages.entries()) {
    const right = m.side === 'right', pad = size * 0.7, bubbleColor = right ? (a.rightColor ?? '#2563EB') : (a.leftColor ?? '#E5E7EB');
    const lum = (h) => { const n = parseInt(h.replace('#', '').slice(0, 6), 16); return (0.299 * (n >> 16) + 0.587 * ((n >> 8) & 255) + 0.114 * (n & 255)) / 255; };
    const id = `${a.id} ${i + 1}`, t0 = at + i * step + (a.typing === false ? 0 : 0.35);
    await H.tpl_text({ id, text: m.text, x: right ? x0 + w - pad : x0 + pad, y: y + size, size, weight: 600, color: lum(bubbleColor) > 0.55 ? '#111827' : '#FFFFFF', align: right ? 'right' : 'left' });
    await H.tpl_fit_text({ id, maxWidth: w * 0.72, minSize: Math.round(size * 0.6), keep: true });
    await H.tpl_shape({ id: `${id} bubble`, shape: 'rect', x: x0 + w / 2, y: y + size, width: 300, height: size * 2, cornerRadius: size, fill: bubbleColor });
    await H.tpl_fit_box({ box: `${id} bubble`, text: id, padX: pad, keep: true });
    await H.tpl_order({ id: `${id} bubble`, position: 'below', relativeTo: id });
    if (a.typing !== false && !right) {
      for (let d = 0; d < 3; d++) {
        const dot = `${id} typing ${d + 1}`;
        await H.tpl_shape({ id: dot, shape: 'ellipse', x: x0 + pad + d * size * 0.55, y: y + size, width: size * 0.35, height: size * 0.35, fill: a.dotColor ?? '#9CA3AF', start: t0 - 0.35, end: t0 });
        await H.tpl_animate({ id: dot, preset: 'fade_in', at: t0 - 0.35 + d * 0.06, duration: 0.15 });
      }
    }
    // a message settles up into place (expo), it does not pop
    for (const l of [`${id} bubble`, id]) await H.tpl_animate({ id: l, preset: 'rise_in', at: t0, duration: 0.5, distance: size * 0.6, curve: 'expo' });
    y += size * 2.6;
  }
  return ok(`Chat "${a.id}": ${a.messages.length} messages from ${at}s, ${step}s apart.`);
};

H.tpl_map_pin = async (a) => {
  const s = a.size ?? 90, col = a.color ?? '#EF4444', at = a.at ?? 0;
  for (let i = 0; i < 2; i++) {
    const n = `${a.id} pulse ${i + 1}`;
    await H.tpl_shape({ id: n, shape: 'ellipse', x: a.x, y: a.y, width: s * 0.8, height: s * 0.3, fill: 'none', stroke: col, strokeWidth: 4 });
    const l = await layer(n);
    await call('set_expression', { nodeId: l.id, prop: 'scaleX', expression: `t = (time - ${at + 0.4 + i * 0.5}); t < 0 ? 0 : 100 * (1 + (t % 1) * 2.5)` });
    await call('set_expression', { nodeId: l.id, prop: 'scaleY', expression: `t = (time - ${at + 0.4 + i * 0.5}); t < 0 ? 0 : 100 * (1 + (t % 1) * 2.5)` });
    await call('set_expression', { nodeId: l.id, prop: 'opacity', expression: `t = (time - ${at + 0.4 + i * 0.5}); t < 0 ? 0 : 100 * (1 - (t % 1))` });
  }
  await H.tpl_icon({ id: a.id, icon: 'pin', x: a.x, y: a.y - s * 0.5, size: s, color: col });
  await H.tpl_keys({ id: a.id, prop: 'y', keys: [{ t: at, value: a.y - s * 0.5 - 300, easing: 'easeIn' }, { t: at + 0.35, value: a.y - s * 0.5, easing: 'overshoot' }, { t: at + 0.6, value: a.y - s * 0.5 }] });
  await H.tpl_animate({ id: a.id, preset: 'fade_in', at, duration: 0.15 });
  if (a.label) {
    await H.tpl_badge({ id: `${a.id} label`, kind: 'pill', x: a.x, y: a.y - s * 1.35, width: Math.max(160, Math.round(textWidth(await fontMetrics(), a.label, 'Inter', s * 0.45 * 0.42, 900) + s * 0.5)), height: s * 0.45, color: '#111827', text: a.label, textColor: '#FFFFFF' });
    await H.tpl_animate({ id: `${a.id} label`, preset: 'pop_in', at: at + 0.4, duration: 0.3 });
    await H.tpl_animate({ id: `${a.id} label text`, preset: 'pop_in', at: at + 0.45, duration: 0.3 });
  }
  return ok(`Map pin "${a.id}" at ${a.x},${a.y}${a.label ? ` "${a.label}"` : ''}.`);
};

// ── custom vector shapes (characters, mascots, logos drawn as parts) ─────────
const PATH_ITEM = { type: 'object', required: ['d'], properties: {
  d: { type: 'string', description: 'SVG path data in design units, e.g. "M10 10 L90 10 L50 80 Z".' },
  fill: { type: 'string', description: 'Hex colour or "none".' }, gradient: { type: 'array', items: COLOR, minItems: 2, maxItems: 4, description: 'Fill with a gradient instead (top-left → bottom-right unless angle).' },
  angle: { type: 'number', description: 'Gradient angle, 0 = left→right, 90 = top→bottom (default 45).' },
  stroke: COLOR, strokeWidth: NUM, opacity: { type: 'number', description: '0–1.' }, cap: { type: 'string', enum: ['butt', 'round', 'square'] } } };
tools.push({ name: 'tpl_path', description: 'A custom vector shape drawn from SVG path data — for mascots, characters, logos and props built as separately animatable parts. ' +
    'Draw every part of one character in the SAME design space (e.g. 0–400) and give every part the same x/y/scale: x/y is where the design point (0,0) lands, scale is px per design unit, so the parts line up. ' +
    'box [x, y, w, h] is the part\'s own area in design units: the layer is cut to it, and it rotates / scales around the box centre (a hat around the hat).',
  inputSchema: { type: 'object', required: ['id', 'paths', 'box'], properties: { id: ID, paths: { type: 'array', minItems: 1, maxItems: 40, items: PATH_ITEM },
    box: { type: 'array', items: NUM, minItems: 4, maxItems: 4 }, x: { type: 'number', default: 0 }, y: { type: 'number', default: 0 }, scale: { type: 'number', default: 1 }, ...TIMING } } });
H.tpl_path = async (a) => {
  await ensureUnique(a.id);
  const [bx, by, bw, bh] = a.box, s = a.scale ?? 1, pad = 4;
  const defs = [], els = [];
  for (const [i, p] of a.paths.entries()) {
    let fill = p.fill ?? (p.stroke ? 'none' : '#000000');
    if (p.gradient) {
      const ang = ((p.angle ?? 45) * Math.PI) / 180, dx = Math.cos(ang) / 2, dy = Math.sin(ang) / 2;
      defs.push(`<linearGradient id="g${i}" x1="${0.5 - dx}" y1="${0.5 - dy}" x2="${0.5 + dx}" y2="${0.5 + dy}">${p.gradient.map((c, k) => `<stop offset="${k / (p.gradient.length - 1)}" stop-color="${c}"/>`).join('')}</linearGradient>`);
      fill = `url(#g${i})`;
    }
    els.push(`<path d="${p.d}" fill="${fill}"${p.stroke ? ` stroke="${p.stroke}" stroke-width="${p.strokeWidth ?? 2}" stroke-linecap="${p.cap ?? 'round'}" stroke-linejoin="round"` : ''}${p.opacity !== undefined ? ` opacity="${p.opacity}"` : ''}/>`);
  }
  const W = Math.round((bw + pad * 2) * s), Hh = Math.round((bh + pad * 2) * s);
  const markup = `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${Hh}" viewBox="${bx - pad} ${by - pad} ${bw + pad * 2} ${bh + pad * 2}">${defs.length ? `<defs>${defs.join('')}</defs>` : ''}${els.join('')}</svg>`;
  const cx = (a.x ?? 0) + (bx + bw / 2) * s, cy = (a.y ?? 0) + (by + bh / 2) * s;
  await call('import_svg', { name: a.id, markup, x: cx, y: cy });
  const l = await layer(a.id);
  await setTiming(l.id, a.start, a.end);
  return ok(`Path "${a.id}": ${a.paths.length} path(s), ${W}×${Hh} px centred at ${Math.round(cx)},${Math.round(cy)}.`);
};

// ── layers from a picture (PSD / SVG real layers; flat images through Image Trace) ─
const layerReader = () => import('./layers.mjs');
const FFMPEG = () => process.env.FFMPEG_PATH || path.join(process.env.PREMATION_APP_DIR || (process.platform === 'win32' ? 'E:\\AI\\premation-dl\\app' : '/home/user/premation-dl/squashfs-root'), 'resources', 'ffmpeg', process.platform === 'win32' ? 'ffmpeg.exe' : 'ffmpeg');
const layersDir = (file) => path.join(OUT_DIR, 'layers', path.basename(file).replace(/\.[^.]+$/, '').replace(/[^\w-]+/g, '-'));
const TRACE = ['logo', 'poster', 'detailed', 'flat'];
tools.push(
  { name: 'tpl_read_layers', description: 'Read a picture as separate layers and describe each one as JSON: name, z (stack order, 0 = bottom), bounds, centre, area, dominant colour, fill, opacity, blend, visibility, and its own SVG / PNG. ' +
      'PSD/PSB: the file\'s real layers. SVG: its real groups and shapes. PNG/JPG: Segment Anything (Premation\'s Object Matte model: objects, then thin parts such as a brim) with the hidden part of each layer filled, depth from Depth Anything when installed (method "trace": Image Trace with VTracer instead). ' +
      `Also returns a contact sheet (each layer on its own). Coordinates are in the picture's pixels. trace presets: ${TRACE.join(', ')}.`,
    inputSchema: { type: 'object', required: ['file'], properties: { file: STR, fold: { type: 'boolean', default: false, description: 'Fold outlines / details into the layers they sit on (for rigging: they move with their part).' }, maxLayers: { type: 'integer', default: 0, description: 'At most this many object layers (busy photos); 0 = no cap.' }, semantic: { type: 'boolean', default: true, description: 'Name layers by meaning (Florence-2 object detection: "Hat", "Cat", "Penguin · yellow (bottom left)").' }, method: { type: 'string', enum: ['auto', 'trace'], default: 'auto' }, trace: { type: 'string', enum: TRACE, default: 'logo' }, minArea: { type: 'number', default: 0.004, description: 'Smallest shape kept as its own layer, as a share of the picture (traced pictures).' }, full: { type: 'boolean', default: false, description: 'Return the whole layers.json instead of the summary.' } } } },
  { name: 'tpl_import_layers', description: 'Bring a picture into the active template as separate, named layers (one template layer per picture layer, bottom → top), each placed where it sits in the picture. ' +
      'Names are prefix + the layer names tpl_read_layers gives, so every part can be animated on its own (tpl_keys, tpl_animate, …). Raster PSD layers are traced to vector on the way in.',
    inputSchema: { type: 'object', required: ['file'], properties: { file: STR, prefix: { type: 'string', default: '' }, x: { type: 'number', description: 'Picture centre X in the comp (default: comp centre).' }, y: NUM, width: { type: 'number', description: 'Picture width in the comp (default: fit the comp).' },
      only: { type: 'array', items: STR, description: 'Layer names to bring in (default: all but details). Names or the colour/position descriptions they had before naming.' }, exclude: { type: 'array', items: STR, description: 'Layer names to leave out (names that do not exist are ignored).' }, details: { type: 'boolean', default: false }, rename: { type: 'object', additionalProperties: STR, description: 'Picture layer name → template layer id, e.g. {"Black shape (top centre)": "Hat crown"}.' },
      trace: { type: 'string', enum: TRACE, default: 'logo' }, reread: { type: 'boolean', default: false, description: 'Read the picture again instead of using the layers read (and split) before.' }, mode: { type: 'string', enum: ['layers', 'subject', 'flat'], default: 'layers', description: 'flat: the whole picture as one real-pixel layer (Ken Burns, backdrops); layers: every object / part / depth plane; subject: a clean background plate (subjects removed, holes painted by LaMa) + the detected subjects cut out — the photo-parallax construction.' }, pixels: { type: 'string', enum: ['auto', 'vector', 'raster'], default: 'auto', description: 'auto: real pixels (embedded PNG) for photographic and raster layers, vector for flat art.' }, fold: { type: 'boolean', default: false, description: 'Outlines and details inside the layer they sit on (for parallax or any motion; rig implies it).' }, rig: { type: 'boolean', default: false, description: 'Anchor every layer on its pivot (where it attaches) and parent it to its holder: move the body, its parts follow; rotate a part, it turns on its joint.' }, editableText: { type: 'boolean', default: false, description: 'Replace the text the picture holds (OCR) with real, editable text layers (template fields) over a patch of the surrounding colour.' }, ...TIMING } } },
  { name: 'tpl_layer_info', description: 'Where an imported picture layer is in the template: its box, centre, pivot (joint), depth (0 far … 1 near), holder, label. Without id: every imported layer, so you can animate by meaning.', inputSchema: { type: 'object', properties: { id: { type: 'string', description: 'Template layer id (as tpl_import_layers named it).' } } } },
  { name: 'tpl_parallax', description: 'Real 2.5D parallax from the picture\'s measured depth: every imported layer goes into 3D at a z from its depth (far layers further back, scaled up so the frame looks the same), then a camera move reveals the depth (the After Effects photo-parallax look).', inputSchema: { type: 'object', properties: { strength: { type: 'number', default: 900, description: 'z distance between the nearest and the farthest layer (px).' }, move: { type: 'string', enum: ['push_in', 'pull_out', 'drift_parallax', 'orbit_reveal', 'dolly_zoom', 'crane_down', 'arc_around'], default: 'drift_parallax' }, style: { type: 'string', enum: ['slide', 'camera'], default: 'slide', description: 'slide: flat layers move at depth-set speeds (framing stays as designed — the photo-parallax template look); camera: real 3D + a camera move.' }, direction: { type: 'string', enum: ['left', 'right', 'up', 'down'], default: 'left' }, amount: { type: 'number', default: 0.05, description: 'slide: how far the nearest layer travels, share of the frame width.' }, push: { type: 'number', default: 0.06, description: 'slide: gentle zoom, more on near layers.' }, at: { type: 'number', default: 0 }, duration: NUM, insert: { type: 'object', additionalProperties: NUM, description: 'Other layers to put into the depth: { layer id: depth 0 far … 1 near } (a title between the background and the subject).' }, overscan: { type: 'number', default: 1.25, description: 'Frame-filling layers are scaled this much past the frame so the camera never shows their edges.' }, minShift: { type: 'number', default: 0.04, description: 'Wanted parallax: how far near and far layers drift apart, as a share of the frame width (measured; depth is raised until it shows).' } } } },
  { name: 'tpl_split_layer', description: 'Cut one layer of a read picture in two along a polygon (picture px, from tpl_read_layers bounds): what lies inside becomes a new layer right above, the rest stays. ' +
      'For parts no model can see apart — same colour touching (a black brim on a black head). After Effects does this with a duplicate + mask.',
    inputSchema: { type: 'object', required: ['file', 'layer', 'polygon', 'name'], properties: { file: STR, layer: { type: 'string', description: 'Layer name from tpl_read_layers.' }, polygon: { type: 'array', minItems: 3, items: { type: 'array', items: NUM, minItems: 2, maxItems: 2 } }, name: { type: 'string', description: 'Name of the new layer.' }, trace: { type: 'string', enum: TRACE, default: 'logo' } } } },
);
const layerSummary = (doc) => ({ file: doc.file, source: doc.source, width: doc.width, height: doc.height, json: path.join(path.dirname(doc.sheet), 'layers.json'),
  layers: doc.layers.map((l) => ({ z: l.z, name: l.name, type: l.type, bbox: l.bbox, center: l.center, area: l.area, colour: l.colour, ...(l.fill?.type === 'gradient' ? { gradient: l.fill.stops } : {}), ...(l.details ? { details: true } : {}), ...(l.opacity !== 1 ? { opacity: l.opacity } : {}), ...(l.blendMode !== 'normal' ? { blend: l.blendMode } : {}), ...(l.visible === false ? { hidden: true } : {}), ...(l.group ? { group: l.group } : {}), ...(l.depth != null ? { depth: l.depth } : {}), ...(l.part ? { part: true, parent: l.parent } : {}), ...(l.visibleShare != null && l.visibleShare < 1 ? { visibleShare: l.visibleShare } : {}), ...(l.partOf ? { partOf: l.partOf } : {}), ...(l.labelledBy ? { namedBy: l.labelledBy } : {}), ...(l.description ? { description: l.description } : {}) })), ...(doc.caption ? { caption: doc.caption, objects: (doc.objects ?? []).map((o) => o.label) } : {}), ...(doc.depth ? { depth: doc.depth, segmentation: doc.segmentation } : {}) });
H.tpl_split_layer = async ({ file, layer: name, polygon, name: newName, trace = 'logo' }) => {
  const { splitLayer } = await layerReader();
  const dir = layersDir(file);
  if (!fs.existsSync(path.join(dir, 'layers.json'))) throw new Error('Read the picture first (tpl_read_layers).');
  const { part, kept } = await splitLayer(dir, name, polygon, newName, { ffmpeg: FFMPEG(), trace });
  return ok(`${newName} cut from ${name}: bounds ${JSON.stringify(part.bbox)}${kept ? `; ${name} keeps ${JSON.stringify(kept.bbox)}` : ' (nothing left of it)'}. tpl_import_layers uses the split layers.`);
};
H.tpl_read_layers = async ({ file, trace = 'logo', minArea = 0.004, full = false, method = 'auto', semantic = true, fold = false, maxLayers = 0 }) => {
  if (!fs.existsSync(file)) throw new Error(`Not found: ${file}`);
  const { readLayers } = await layerReader();
  const doc = await readLayers(file, { outDir: layersDir(file) + (fold ? '-rig' : ''), ffmpeg: FFMPEG(), trace, minArea, method, semantic, fold, maxLayers });
  const text = JSON.stringify(full ? doc : layerSummary(doc), null, 1);
  return { content: [{ type: 'text', text: `${doc.layers.length} layers from ${doc.source} (${doc.width}×${doc.height}). Files: ${path.dirname(doc.sheet)}\n${text}` }, { type: 'image', data: fs.readFileSync(doc.sheet).toString('base64'), mimeType: 'image/png' }] };
};
H.tpl_import_layers = async (a) => {
  if (!fs.existsSync(a.file)) throw new Error(`Not found: ${a.file}`);
  const { readLayers, layerMarkup, traceToMarkup, splitLayer } = await layerReader();
  // A rig wants every outline inside the part it outlines (folded details), read into its own folder.
  const fold = !!(a.rig || a.fold), mode = a.mode ?? 'layers';
  const dir = layersDir(a.file) + (fold ? '-rig' : '') + (mode === 'subject' ? '-subject' : mode === 'flat' ? '-flat' : ''), saved = path.join(dir, 'layers.json');
  // The layers already read (and maybe split) are used as they are; reread: true reads the picture again.
  let doc = !a.reread && fs.existsSync(saved) && JSON.parse(fs.readFileSync(saved, 'utf8')).file === a.file ? JSON.parse(fs.readFileSync(saved, 'utf8')) : await readLayers(a.file, { outDir: dir, ffmpeg: FFMPEG(), trace: a.trace ?? 'logo', fold, mode });
  // Editable text: the text's ink lives in the details layer (layer fills leave it out) — cut it out there.
  const inkOf = {};
  if (a.editableText && doc.texts?.length) {
    const det = doc.layers.find((l) => l.details);
    for (const [i, t] of doc.texts.entries()) {
      const nm = `Text ink ${i + 1}`, b = t.bbox, pad = Math.max(2, b.height * 0.08);
      if (det && !doc.layers.some((l) => l.name === nm)) {
        try { ({ doc } = await splitLayer(dir, det.name, [[b.x - pad, b.y - pad], [b.x + b.width + pad, b.y - pad], [b.x + b.width + pad, b.y + b.height + pad], [b.x - pad, b.y + b.height + pad]], nm, { ffmpeg: FFMPEG() })); } catch { /* no ink there */ }
      }
      const ink = doc.layers.find((l) => l.name === nm); if (ink) inkOf[i] = ink.colour;
    }
  }
  const comp = await activeComp();
  const s = a.width ? a.width / doc.width : Math.min(comp.width / doc.width, comp.height / doc.height);
  const ox = (a.x ?? comp.width / 2) - (doc.width * s) / 2, oy = (a.y ?? comp.height / 2) - (doc.height * s) / 2;
  const known = (l, list) => list.includes(l.name) || (l.description && list.includes(l.description));
  // Replacing text: layers that lie mostly inside a text box are the old glyphs — left out.
  const glyph = (l) => a.editableText && (doc.texts ?? []).some((t) => { const b = t.bbox, x0 = Math.max(b.x, l.bbox.x), y0 = Math.max(b.y, l.bbox.y), x1 = Math.min(b.x + b.width, l.bbox.x + l.bbox.width), y1 = Math.min(b.y + b.height, l.bbox.y + l.bbox.height); return Math.max(0, x1 - x0) * Math.max(0, y1 - y0) >= 0.8 * l.bbox.width * l.bbox.height && l.area < 0.02; });
  const pick = doc.layers.filter((l) => !(a.exclude && known(l, a.exclude)) && !glyph(l) && (a.only ? known(l, a.only) : (a.details || !l.details) && !(a.editableText && /^Text ink \d+$/.test(l.name))) && l.visible !== false);
  if (a.only) { const miss = a.only.filter((n) => !doc.layers.some((l) => l.name === n || l.description === n)); if (miss.length) throw new Error(`No layer ${miss.map((m) => `"${m}"`).join(', ')}. Layers: ${doc.layers.map((l) => l.name).join(', ')}`); }
  const made = [], ids = {};
  // A mostly photographic picture: its background keeps its pixels too.
  const photoDoc = doc.photo || doc.layers.filter((l) => l.fill?.type === 'photo').reduce((t, l) => t + (l.area ?? 0), 0) >= 0.3;
  for (const l of pick) {
    const id = a.rename?.[l.name] ?? (l.description && a.rename?.[l.description]) ?? `${a.prefix ?? ''}${l.name}`;
    await ensureUnique(id);
    // Real pixels (embedded PNG, drawn by Premation as is) for photographic and raster layers; vector for flat art.
    const raster = (a.pixels ?? 'auto') === 'raster' || ((a.pixels ?? 'auto') === 'auto' && (l.type === 'raster' || l.fill?.type === 'photo' || (photoDoc && (l.kind === 'background' || l.name === 'Background'))));
    let markup = raster && l.png && fs.existsSync(path.join(dir, l.png))
      ? `<svg xmlns="http://www.w3.org/2000/svg" width="${Math.round(l.bbox.width + 2)}" height="${Math.round(l.bbox.height + 2)}" viewBox="${l.bbox.x - 1} ${l.bbox.y - 1} ${l.bbox.width + 2} ${l.bbox.height + 2}"><image x="${l.bbox.x}" y="${l.bbox.y}" width="${l.bbox.width}" height="${l.bbox.height}" preserveAspectRatio="none" href="${await embedImage(path.join(dir, l.png))}"/></svg>`
      : l.type === 'raster' ? await traceToMarkup(path.join(dir, l.png), l.bbox) : layerMarkup(doc, l, dir);
    // Display size: the layer's own size × the picture's scale in the comp.
    markup = markup.replace(/<svg([^>]*?)\swidth="[^"]*"\s+height="[^"]*"/, `<svg$1 width="${Math.max(1, Math.round((l.bbox.width + 2) * s))}" height="${Math.max(1, Math.round((l.bbox.height + 2) * s))}"`);
    const cx = ox + l.center.x * s, cy = oy + l.center.y * s;
    await call('import_svg', { name: id, markup, x: cx, y: cy });
    const nl = await layer(id);
    const patch = { ...(l.opacity !== 1 ? { opacity: Math.round(l.opacity * 100) } : {}), ...(l.blendMode && l.blendMode !== 'normal' ? { blendMode: l.blendMode } : {}) };
    if (Object.keys(patch).length) await call('update_layer', { nodeId: nl.id, ...patch }).catch(() => {});
    await setTiming(nl.id, a.start, a.end);
    made.push(`${id} @ ${Math.round(cx)},${Math.round(cy)} (${Math.round(l.bbox.width * s)}×${Math.round(l.bbox.height * s)})`);
    ids[l.name] = id;
  }
  // Rig: every layer turns on its pivot (where it attaches to its holder) and rides on its holder.
  let rigged = 0;
  if (a.rig) {
    for (const l of pick) {
      if (!l.pivot || !ids[l.name]) continue;
      const nl = await layer(ids[l.name]), px = ox + l.pivot.x * s, py = oy + l.pivot.y * s;
      await call('update_layer', { nodeId: nl.id, anchorX: px - (ox + l.center.x * s), anchorY: py - (oy + l.center.y * s), x: px, y: py });
    }
    for (const l of pick) {
      if (!l.holder || !ids[l.name] || !ids[l.holder]) continue;
      await call('reparent_layer', { nodeId: (await layer(ids[l.name])).id, parentId: (await layer(ids[l.holder])).id });
      rigged++;
    }
  }
  // Editable text: each text the picture holds becomes a real text layer (a template field) over a patch of
  // the colour around it.
  const texts = [];
  if (a.editableText && doc.texts?.length) {
    const { decodeRgba } = await import('./sam-layers.mjs');
    const { matchText, fontFaces } = await import('./text-match.mjs');
    const img = await decodeRgba(a.file, FFMPEG(), 100000), k = img.w / doc.width;
    img.k = k;
    const faces = fontFaces(FONTS_DIR());
    const looks = doc.texts.map((t) => { try { return matchText(img, t, faces); } catch { return null; } });
    // A poster keeps one typeface: weak or curved matches take the picture's best straight match.
    const sure = looks.filter((l) => l?.font && !l.curve && l.font.iou >= 0.3).sort((p, q) => q.font.iou - p.font.iou)[0]?.font;
    for (const [i, t] of doc.texts.entries()) {
      const look = looks[i], f = look?.font && !look.curve && look.font.iou >= 0.3 ? look.font : sure;
      if (look) {
        const id = `${a.prefix ?? ''}Text ${i + 1}`, bx = look.box, cxp = bx.x + bx.width / 2, cyp = bx.y + bx.height / 2;
        const color = look.ink ?? inkOf[i], family = f?.family ?? 'Poppins', weight = f?.weight ?? 800;
        if (look.curve) {
          const arcLen = bx.width * (1 + (8 / 3) * (look.curve.sagitta / bx.width) ** 2), size = Math.round(Math.max(8, bx.height - Math.abs(look.curve.sagitta)) * 0.9 * s);
          const letterH = Math.max(8, Math.min(bx.height, (arcLen / Math.max(1, t.text.length)) * 1.3));
          const apexY = look.curve.bowed === 'arch' ? bx.y + letterH / 2 : bx.y + bx.height - letterH / 2;
          await H.tpl_text_arc({ id, text: t.text, x: ox + cxp * s, y: oy + apexY * s, radius: look.curve.radius * s, bend: look.curve.bowed, size: Math.max(8, size), fitWidth: arcLen * s * 0.96, font: family, weight, color, tracking: 0 });
          texts.push(`${id}: "${t.text}" (arc, ${family} ${weight})`);
        } else {
          const size = Math.round((f?.size ?? bx.height * 0.78) * s);
          await H.tpl_text({ id, text: t.text, x: ox + cxp * s, y: oy + cyp * s, size, weight, font: family, color, rotation: look.angle || undefined, tracking: f?.tracking ? Math.round((Math.max(-100, Math.min(600, f.tracking)) / 1000) * size * 10) / 10 : undefined }); // tpl_text tracking = letter spacing in px
          await H.tpl_fit_text({ id, maxWidth: Math.round(bx.width * s * 1.06), keep: true }).catch(() => {});
          await H.tpl_expose({ id, label: `Text ${i + 1}`, kind: 'text' }).catch(() => {});
          texts.push(`${id}: "${t.text}" (${family} ${weight}${f?.iou ? `, match ${f.iou.toFixed(2)}` : ''})`);
        }
        continue;
      }
      const b = t.bbox, px = [];
      for (let y = Math.max(0, Math.floor(b.y * k)); y < Math.min(img.h, Math.ceil((b.y + b.height) * k)); y++) for (let x = Math.max(0, Math.floor(b.x * k)); x < Math.min(img.w, Math.ceil((b.x + b.width) * k)); x++) { const o = (y * img.w + x) * 4; px.push([img.rgba[o], img.rgba[o + 1], img.rgba[o + 2]]); }
      if (!px.length) continue;
      const med = [0, 1, 2].map((c) => px.map((p) => p[c]).sort((u, v) => u - v)[px.length >> 1]);
      const ink = px.filter((p) => Math.abs(p[0] - med[0]) + Math.abs(p[1] - med[1]) + Math.abs(p[2] - med[2]) > 120);
      const inkC = ink.length ? [0, 1, 2].map((c) => ink.reduce((u, p) => u + p[c], 0) / ink.length) : med.map((v) => 255 - v);
      const hx = (c) => '#' + c.map((v) => Math.round(v).toString(16).padStart(2, '0')).join('').toUpperCase();
      const id = `${a.prefix ?? ''}Text ${i + 1}`, cx = ox + (b.x + b.width / 2) * s, cy = oy + (b.y + b.height / 2) * s;
      // Where the ink came out of the details layer nothing needs covering; otherwise a patch of the surrounding colour.
      if (inkOf[i] == null) await H.tpl_shape({ id: `${id} patch`, shape: 'rect', x: cx, y: cy, width: b.width * s * 1.04 + 4, height: b.height * s * 1.1 + 4, fill: hx(med) });
      await H.tpl_text({ id, text: t.text, x: cx, y: cy, size: Math.max(8, Math.round(b.height * s * 0.78)), weight: 800, color: inkOf[i] ?? hx(inkC) });
      await H.tpl_fit_text({ id, maxWidth: b.width * s, keep: true });
      await H.tpl_expose({ id, label: `Text ${i + 1}`, kind: 'text' }).catch(() => {});
      texts.push(`${id}: "${t.text}"`);
    }
  }
  // Remember how the picture sits in this template (tpl_layer_info / tpl_parallax read it).
  const L = lib(); L.imports = L.imports ?? {}; const key = await compKey();
  L.imports[key] = [...(L.imports[key] ?? []).filter((m) => !(m.file === a.file && m.prefix === (a.prefix ?? ''))), { file: a.file, prefix: a.prefix ?? '', dir, s, ox, oy, ids }];
  saveLib(L);
  return ok(`Imported ${made.length} layer(s) from ${path.basename(a.file)} (${doc.source}), picture at scale ${s.toFixed(3)}, top-left ${Math.round(ox)},${Math.round(oy)}:\n${made.join('\n')}${a.rig ? `\nRigged: anchors on pivots, ${rigged} layer(s) parented to their holders.` : ''}${texts.length ? `\nEditable text: ${texts.join('; ')}` : ''}`);
};

// ── text on an arc (Premation draws straight lines; an arc is letters set one by one along it) ─
/** The ONE font folder: the manifest Premation was started with, else the repo's resources/fonts (the full set, with the style-pack families), else the installed app's. */
function FONTS_DIR() {
  if (process.env.PREMATION_FONTS_MANIFEST) return path.dirname(process.env.PREMATION_FONTS_MANIFEST);
  const repo = path.join(REPO, 'resources', 'fonts');
  if (fs.existsSync(path.join(repo, 'fonts.json'))) return repo;
  return path.join(process.env.PREMATION_APP_DIR || (process.platform === 'win32' ? 'E:\\AI\\premation-dl\\app' : '/home/user/premation-dl/squashfs-root'), 'resources', 'fonts');
}
tools.push({ name: 'tpl_text_arc', description: 'Text set along an arc (a banner, a badge, a curved title): one layer per letter, spaced with the font\'s real glyph widths, all in a group "id". arch = middle high (ends lower), smile = middle low.',
  inputSchema: { type: 'object', required: ['id', 'text', 'x', 'y', 'radius'], properties: { id: ID, text: STR, x: { type: 'number', description: 'Centre of the line (the middle letter).' }, y: NUM, radius: NUM, bend: { type: 'string', enum: ['arch', 'smile'], default: 'arch' }, fitWidth: { type: 'number', description: 'Size the letters so the line is this long along the arc.' }, size: { type: 'number', default: 72 }, font: { type: 'string', default: 'Poppins' }, weight: { type: 'number', default: 800 }, color: COLOR, tracking: { type: 'number', default: 0, description: '1/1000 em between letters.' }, ...TIMING } } });
H.tpl_text_arc = async (a) => {
  const { fontFaces } = await import('./text-match.mjs');
  const { Resvg } = (await import('node:module')).createRequire(import.meta.url)('@resvg/resvg-js');
  const faces = fontFaces(FONTS_DIR()), weight = a.weight ?? 800;
  let size = a.size ?? 72;
  const face = faces.filter((f) => f.family === (a.font ?? 'Poppins')).sort((p, q) => Math.abs(p.weight - weight) - Math.abs(q.weight - weight))[0] ?? faces[0];
  const esc = (c) => c.replace(/&/g, '&amp;').replace(/</g, '&lt;');
  // advance of each letter = width of (prefix + letter) − width of prefix, measured on the font file
  const width = (str) => { const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="8000" height="400"><text x="0" y="300" font-family="${face.family}" font-weight="${face.weight}" font-size="${size}" xml:space="preserve">${esc(str)}|</text></svg>`; const b = new Resvg(svg, { font: { fontFiles: [face.path], loadSystemFonts: false, defaultFontFamily: face.family } }).getBBox(); return b ? b.x + b.width : 0; };
  const bar = width('');
  let chars = [...a.text], adv = chars.map((c, i) => width(chars.slice(0, i + 1).join('')) - width(chars.slice(0, i).join('')));
  // fitWidth: the size at which the line's length along the arc matches (advances scale with the size).
  if (a.fitWidth) { const tr = ((a.tracking ?? 0) / 1000) * (chars.length - 1), L0 = adv.reduce((p, q) => p + q, 0) / size; size = Math.max(6, a.fitWidth / (L0 + tr)); adv = adv.map((v) => (v * size) / (a.size ?? 72)); }
  const track = ((a.tracking ?? 0) / 1000) * size, total = adv.reduce((p, q) => p + q, 0) + track * (chars.length - 1);
  const R = Math.max(size, a.radius), sign = (a.bend ?? 'arch') === 'arch' ? 1 : -1;
  const ids = [];
  let s0 = -total / 2;
  for (const [i, c] of chars.entries()) {
    const mid = s0 + adv[i] / 2; s0 += adv[i] + track;
    if (!c.trim()) continue;
    const th = mid / R, x = a.x + R * Math.sin(th), y = a.y + sign * R * (1 - Math.cos(th));
    const id = `${a.id} ${i + 1}`;
    await H.tpl_text({ id, text: c, x, y, size, weight: face.weight, font: face.family, color: a.color, rotation: sign * (th * 180) / Math.PI, start: a.start, end: a.end });
    ids.push(id);
  }
  await H.tpl_group({ id: a.id, children: ids, x: a.x, y: a.y });
  void bar;
  return ok(`"${a.text}" on a ${a.bend ?? 'arch'} of radius ${Math.round(R)} in ${face.family} ${face.weight}, ${ids.length} letters in group "${a.id}".`);
};

function importedLayers(key) {
  const L = lib(), out = [];
  for (const m of L.imports?.[key] ?? []) {
    const f = path.join(m.dir, 'layers.json'); if (!fs.existsSync(f)) continue;
    const doc = JSON.parse(fs.readFileSync(f, 'utf8'));
    for (const l of doc.layers) { const id = m.ids[l.name]; if (!id) continue;
      const T = (x, y) => ({ x: Math.round(m.ox + x * m.s), y: Math.round(m.oy + y * m.s) });
      out.push({ id, name: l.name, label: l.label ?? l.partOf ?? null, depth: l.depth ?? null, holder: l.holder ? m.ids[l.holder] ?? null : null,
        box: { ...T(l.bbox.x, l.bbox.y), width: Math.round(l.bbox.width * m.s), height: Math.round(l.bbox.height * m.s) }, centre: T(l.center.x, l.center.y), pivot: l.pivot ? { ...T(l.pivot.x, l.pivot.y), kind: l.pivot.kind } : null }); }
  }
  return out;
}
H.tpl_layer_info = async ({ id }) => {
  const all = importedLayers(await compKey());
  if (!all.length) throw new Error('No picture imported into this template (tpl_import_layers).');
  if (id) { const one = all.find((l) => l.id === id); if (!one) throw new Error(`"${id}" is not an imported picture layer. Imported: ${all.map((l) => l.id).join(', ')}`); return ok(JSON.stringify(one, null, 1)); }
  return ok(JSON.stringify(all, null, 1));
};
H.tpl_parallax = async (a) => (a.style ?? 'slide') === 'slide' ? slideParallax(a) : cameraParallax(a);
/** 2.5D the way photo-parallax templates do it: flat layers slide at speeds set by their depth (near moves more,
 *  far less) with a gentle push — framing stays exactly as designed, stack order keeps working. */
async function slideParallax({ direction = 'left', amount = 0.05, push = 0.06, at = 0, duration, insert = {}, overscan = 1.08 }) {
  const comp = await activeComp(), scene = await layers(), end = at + (duration ?? comp.durationSeconds - at);
  const all = importedLayers(await compKey()).filter((l) => l.depth != null && !scene.find((x) => x.name === l.id)?.parent);
  for (const [id, depth] of Object.entries(insert)) { await layer(id); all.push({ id, depth }); }
  if (!all.length) throw new Error('No imported layers with depth (read the picture with SAM / Depth Anything, then tpl_import_layers).');
  const ds = all.map((l) => l.depth), dMin = Math.min(...ds), dMax = Math.max(...ds), span = Math.max(0.05, dMax - dMin);
  const dx = { left: -1, right: 1, up: 0, down: 0 }[direction], dy = { up: -1, down: 1, left: 0, right: 0 }[direction];
  const keys = [];
  for (const l of all) {
    const nl = await layer(l.id), rel = (l.depth - dMin) / span; // 0 far … 1 near
    const travel = amount * comp.width * (0.15 + 0.85 * rel), sc = 1 + push * (0.3 + 0.7 * rel);
    const fills = (await boxes([l.id], at))[l.id], cover = fills.w >= 0.9 * comp.width && fills.h >= 0.9 * comp.height ? overscan : 1;
    keys.push({ nodeId: nl.id, prop: 'x', t: at, value: nl.x - (dx * travel) / 2, easing: 'easeInOut' }, { nodeId: nl.id, prop: 'x', t: end, value: nl.x + (dx * travel) / 2, easing: 'easeInOut' });
    if (dy) keys.push({ nodeId: nl.id, prop: 'y', t: at, value: nl.y - (dy * travel) / 2, easing: 'easeInOut' }, { nodeId: nl.id, prop: 'y', t: end, value: nl.y + (dy * travel) / 2, easing: 'easeInOut' });
    keys.push({ nodeId: nl.id, prop: 'scale', t: at, value: cover, easing: 'easeInOut' }, { nodeId: nl.id, prop: 'scale', t: end, value: cover * sc, easing: 'easeInOut' });
  }
  await call('set_keyframes', { keyframes: keys });
  return ok(`Parallax (slide ${direction}): ${all.length} layer(s), near layers travel ${Math.round(amount * comp.width)} px and far ones ${Math.round(amount * comp.width * 0.15)} px, with a ${Math.round(push * 100)} % push, ${at}s → ${end.toFixed(2)}s.`);
}
async function cameraParallax({ strength = 900, move = 'drift_parallax', at = 0, duration, minShift = 0.04, overscan = 1.25, insert = {} }) {
  // Top-level layers go into depth; a layer parented to another (a rigged part) rides on it.
  const scene = await layers();
  const all = importedLayers(await compKey()).filter((l) => l.depth != null && !scene.find((x) => x.name === l.id)?.parent);
  // Other layers placed in the picture's depth (a title between the background and the subject).
  for (const [id, depth] of Object.entries(insert)) { await layer(id); all.push({ id, depth }); }
  if (!all.length) throw new Error('No imported layers with depth (read the picture with SAM / Depth Anything, then tpl_import_layers).');
  const comp = await activeComp(), ids = all.map((l) => l.id), end = at + (duration ?? comp.durationSeconds - at);
  for (const l of all) await call('update_layer', { nodeId: (await layer(l.id)).id, threeD: false, scaleX: 1, scaleY: 1 });
  const before = await boxes(ids, at);
  // Depth → z, then scale compensation measured on what the engine draws (the frame looks the same at the start).
  const place = async (k) => {
    for (const l of all) await call('update_layer', { nodeId: (await layer(l.id)).id, threeD: true, z: Math.round((1 - l.depth) * k), scaleX: 1, scaleY: 1 });
    const after = await boxes(ids, at);
    // Frame-filling layers (the backdrop) are scaled a little past the frame so the move never shows their edges.
    for (const l of all) { const b = before[l.id], fills = b.w >= 0.9 * comp.width && b.h >= 0.9 * comp.height, f = (before[l.id].w / Math.max(1, after[l.id].w)) * (fills ? overscan : 1); await call('update_layer', { nodeId: (await layer(l.id)).id, scaleX: f, scaleY: f }); }
  };
  await place(strength);
  await H.tpl_camera({ move, at, duration });
  // How much depth shows: how differently the nearest and the farthest layer travel over the move.
  const near = all.reduce((p, q) => (q.depth > p.depth ? q : p)), far = all.reduce((p, q) => (q.depth < p.depth ? q : p));
  const shift = async () => { const s0 = await boxes([near.id, far.id], at), s1 = await boxes([near.id, far.id], Math.max(at, end - 0.02)); const d = (id) => [s1[id].x0 + s1[id].w / 2 - (s0[id].x0 + s0[id].w / 2), s1[id].y0 + s1[id].h / 2 - (s0[id].y0 + s0[id].h / 2)]; const [a1, b1] = d(near.id), [a2, b2] = d(far.id); return Math.hypot(a1 - a2, b1 - b2) / comp.width; };
  let k = strength, got = await shift();
  for (let i = 0; i < 2 && got < minShift && near !== far; i++) { k = Math.min(k * Math.min(4, minShift / Math.max(0.002, got)), 6000); await place(k); got = await shift(); }
  return ok(`Parallax: ${all.length} layer(s) in depth (z 0…${Math.round(k)}), ${move} ${at}s → ${end.toFixed(2)}s. Near / far layers drift apart by ${(got * 100).toFixed(1)} % of the frame width${got < minShift ? ' (the camera move is gentle; try orbit_reveal or arc_around)' : ''}. Parts ride on their holders.`);
};

// ── photo kits: complete templates from your own pictures, laid out from what the picture holds ─
tools.push({ name: 'tpl_read_video', description: 'Read a video clip with Premation (analyse_video, no model): duration, brightness, its own cuts, the busiest moments (1 s windows by motion energy) and a motion curve per half second — to pick each shot\'s moment from the footage.',
  inputSchema: { type: 'object', required: ['file'], properties: { file: STR, top: { type: 'integer', default: 5 } } } });
/** A clip read by Premation itself (analyse_video, decoded in the app): motion, cuts, brightness, direction, peaks — cached per file. */
async function videoInfo(file, rate = 10) {
  const cf = layersDir(file) + '-motion-pm.json', mtime = fs.statSync(file).mtimeMs;
  if (fs.existsSync(cf)) { const c = JSON.parse(fs.readFileSync(cf, 'utf8')); if (c.mtime === mtime && c.rate === rate) return c; }
  const have = new Set((json(await call('list_assets')).assets ?? []).map((x) => x.name));
  if (!have.has(path.basename(file))) await H.tpl_import({ paths: [file] });
  const asset = await assetFor(path.basename(file)), r = await raw('analyse_video', { assetId: asset.id, rate });
  if (r.isError) throw new Error(`analyse_video: ${textOf(r).slice(0, 200)}`);
  const d = json(textOf(r));
  const info = { file, mtime, rate, duration: d.durationSec, motion: d.motion, cuts: d.cuts ?? [], brightness: d.brightness?.overall, direction: d.direction?.overall, peaks: d.peaks };
  fs.mkdirSync(path.dirname(cf), { recursive: true }); fs.writeFileSync(cf, JSON.stringify(info));
  return info;
}
H.tpl_read_video = async (a) => { const { summarize } = await import('./video-read.mjs'); if (!fs.existsSync(a.file)) throw new Error(`Not found: ${a.file}`);
  const info = await videoInfo(a.file);
  return ok(JSON.stringify({ ...summarize(info, a.top ?? 5), direction: info.direction }, null, 1)); };

// ── several assets in one frame ──────────────────────────────────────────────────────────────────────────────────
/** A media slot with rounded corners: a rounded rect as its alpha matte, both in a rig (a null) that moves as one. */
async function roundedSlot({ id, media, in: srcIn, x, y, width, height, radius = 24, start, end, label, shadow = false, border }) {
  if (shadow) { await H.tpl_shape({ id: `${id} shadow`, shape: 'rect', x, y: y + height * 0.03, width: width * 0.98, height: height * 0.98, fill: '#000000', opacity: 55, cornerRadius: radius, start, end });
    await H.tpl_effect({ id: `${id} shadow`, type: 'gaussian-blur', params: { blurriness: Math.round(Math.min(width, height) * 0.08) } }); }
  await H.tpl_media_slot({ id, x, y, width, height, fit: 'cover', label: label ?? id, ...(media ? { media, in: srcIn ?? 0 } : { placeholder: '#1E2A38' }), start, end });
  await H.tpl_shape({ id: `${id} round`, shape: 'rect', x, y, width, height, fill: '#FFFFFF', cornerRadius: radius, start, end });
  await call('update_layer', { nodeId: (await layer(id)).id, matte: { mode: 'alpha', sourceId: (await layer(`${id} round`)).id } });
  await H.tpl_order({ id: `${id} round`, position: 'above', relativeTo: id });
  if (border) await H.tpl_shape({ id: `${id} border`, shape: 'rect', x, y, width, height, fill: 'none', stroke: border, strokeWidth: 4, cornerRadius: radius, start, end });
  const kids = [...(shadow ? [`${id} shadow`] : []), id, `${id} round`, ...(border ? [`${id} border`] : [])];
  await H.tpl_group({ id: `${id} rig`, children: kids, x, y });
  return `${id} rig`;
}
tools.push({ name: 'tpl_pip', description: 'Picture-in-picture: a second clip / picture in a rounded inset with a soft shadow (and border), floating gently, entering on `at` (pop / slide / none). Animate "<id> rig" to move it.',
  inputSchema: { type: 'object', required: ['id', 'media', 'x', 'y', 'width', 'height'], properties: { id: ID, media: STR, in: NUM, x: NUM, y: NUM, width: NUM, height: NUM, radius: { type: 'number', default: 28 }, border: COLOR,
    float: { type: 'boolean', default: true }, enter: { type: 'string', enum: ['pop', 'slide', 'none'], default: 'pop' }, at: { type: 'number', default: 0 }, ...TIMING } } });
H.tpl_pip = async (a) => {
  const rig = await roundedSlot({ ...a, shadow: true });
  const at = a.at ?? a.start ?? 0;
  if (a.enter !== 'none') await H.tpl_animate(a.enter === 'slide' ? { id: rig, preset: 'slide_in', direction: 'right', distance: Math.round(a.width * 0.6), at, duration: 0.45 } : { id: rig, preset: 'pop_in', at, duration: 0.4 });
  if (a.float !== false) await H.tpl_loop({ id: rig, motion: 'float', speed: 0.3, amount: 8 });
  return ok(`Picture-in-picture "${a.id}" (${a.width}×${a.height}, radius ${a.radius ?? 28}) — move it with "${rig}".`);
};
tools.push({ name: 'tpl_collage', description: 'A collage / grid build: several clips or pictures in rounded cells (columns × rows over the box) popping in one after another (step s apart, e.g. on beats); optionally one cell is promoted to full frame (promote: {index, at, duration}) while the others fall away.',
  inputSchema: { type: 'object', required: ['id', 'media'], properties: { id: ID, media: { type: 'array', items: STR, minItems: 2, maxItems: 12 }, ins: { type: 'array', items: NUM }, columns: { type: 'integer', minimum: 1, maximum: 4 },
    x: NUM, y: NUM, width: NUM, height: NUM, gap: { type: 'number', default: 18 }, radius: { type: 'number', default: 20 }, at: { type: 'number', default: 0 }, step: { type: 'number', default: 0.25 },
    promote: { type: 'object', properties: { index: { type: 'integer' }, at: NUM, duration: NUM } }, ...TIMING } } });
H.tpl_collage = async (a) => {
  const comp = await activeComp(), W = comp.width, Hh = comp.height, n = a.media.length, cols = a.columns ?? Math.max(1, Math.round(Math.sqrt(n * (W / Hh) / 1.2))), rows = Math.ceil(n / cols);
  const bw = a.width ?? W * 0.9, bh = a.height ?? Hh * 0.86, bx = (a.x ?? W / 2) - bw / 2, by = (a.y ?? Hh / 2) - bh / 2, g = a.gap ?? 18;
  const cw = (bw - g * (cols - 1)) / cols, ch = (bh - g * (rows - 1)) / rows, rigs = [];
  for (let i = 0; i < n; i++) {
    const c = i % cols, r = Math.floor(i / cols), x = bx + c * (cw + g) + cw / 2, y = by + r * (ch + g) + ch / 2;
    rigs.push(await roundedSlot({ id: `${a.id} ${i + 1}`, media: a.media[i], in: a.ins?.[i], x, y, width: Math.round(cw), height: Math.round(ch), radius: a.radius ?? 20, start: a.start, end: a.end }));
    await H.tpl_animate({ id: rigs[i], preset: 'settle_in', from: 1.08, curve: 'expo', at: +((a.at ?? 0) + i * (a.step ?? 0.25)).toFixed(3), duration: 0.7 });
  }
  if (a.promote) {
    const k = Math.min(n - 1, a.promote.index ?? 0), t = a.promote.at ?? (a.at ?? 0) + n * (a.step ?? 0.25) + 1, d = a.promote.duration ?? 0.6;
    const c = k % cols, r = Math.floor(k / cols), x = bx + c * (cw + g) + cw / 2, y = by + r * (ch + g) + ch / 2, s = Math.max(W / cw, Hh / ch) * 1.02;
    await H.tpl_keys({ id: rigs[k], prop: 'x', keys: [{ t, value: x, easing: 'expoInOut' }, { t: t + d, value: W / 2 }] });
    await H.tpl_keys({ id: rigs[k], prop: 'y', keys: [{ t, value: y, easing: 'expoInOut' }, { t: t + d, value: Hh / 2 }] });
    await H.tpl_keys({ id: rigs[k], prop: 'scale', keys: [{ t, value: 1, easing: 'expoInOut' }, { t: t + d, value: +s.toFixed(3) }] });
    // (the other cells pop out as it grows, so its place in the stack does not matter)
    for (const [i, rg] of rigs.entries()) if (i !== k) await H.tpl_animate({ id: rg, preset: 'fade_out', curve: 'expo', at: t + i * 0.03, duration: 0.35 });
  }
  return ok(`Collage "${a.id}": ${n} cells (${cols}×${rows}, ${Math.round(cw)}×${Math.round(ch)})${a.promote ? `, cell ${(a.promote.index ?? 0) + 1} promoted to full frame` : ''}.`);
};
tools.push({ name: 'tpl_matte_reveal', description: 'Reveal one layer (a clip, a picture, a scene) THROUGH a growing shape — circle, rect or a word — from x/y, between at and at+duration: the transition between two assets that grows out of the picture (e.g. from the subject).',
  inputSchema: { type: 'object', required: ['id', 'at'], properties: { id: ID, shape: { type: 'string', enum: ['circle', 'rect', 'text'], default: 'circle' }, text: STR, font: STR, x: NUM, y: NUM, at: NUM, duration: { type: 'number', default: 0.8 }, feather: { type: 'number', default: 0 }, ...TIMING } } });
H.tpl_matte_reveal = async (a) => {
  const comp = await activeComp(), W = comp.width, Hh = comp.height, x = a.x ?? W / 2, y = a.y ?? Hh / 2, m = `${a.id} reveal`, t = a.at, d = a.duration ?? 0.8;
  const target = await layer(a.id);
  // the matte lives exactly as long as what it reveals: a leftover matte shape would draw itself once its layer ends
  if (a.shape === 'text') await H.tpl_text({ id: m, text: a.text ?? 'REVEAL', x, y, size: Math.round(Hh * 0.3), font: a.font ?? 'Anton', weight: 400, color: '#FFFFFF', start: a.start ?? t, end: a.end });
  else await H.tpl_shape({ id: m, shape: a.shape === 'rect' ? 'rect' : 'ellipse', x, y, width: 100, height: 100, fill: '#FFFFFF', start: a.start ?? t, end: a.end });
  // big enough to cover the frame from (x, y) at the end
  const reach = 2 * Math.hypot(Math.max(x, W - x), Math.max(y, Hh - y)), endScale = a.shape === 'text' ? 30 : reach / 100 * 1.05;
  await H.tpl_keys({ id: m, prop: 'scale', keys: [{ t, value: a.shape === 'text' ? 0.6 : 0.01, easing: 'easeIn' }, { t: t + d, value: +endScale.toFixed(3) }] });
  if (a.feather) await H.tpl_effect({ id: m, type: 'gaussian-blur', params: { blurriness: a.feather } });
  await call('update_layer', { nodeId: target.id, matte: { mode: 'alpha', sourceId: (await layer(m)).id } });
  await H.tpl_order({ id: m, position: 'above', relativeTo: a.id });
  return ok(`"${a.id}" is revealed through a growing ${a.shape ?? 'circle'} from ${Math.round(x)},${Math.round(y)} at ${t}s over ${d}s.`);
};
tools.push({ name: 'tpl_depth_stack', description: 'Layered depth from DIFFERENT pictures: each entry {file, depth 0 far … 1 near, mode subject|flat, x, y, width, only?} is imported (subjects cut out) and the stack moves in parallax — nearer layers travel further (move slide|push|rise) between at and at+duration.',
  inputSchema: { type: 'object', required: ['id', 'layers'], properties: { id: ID, layers: { type: 'array', minItems: 2, maxItems: 5, items: { type: 'object', required: ['file', 'depth'], properties: { file: STR, depth: NUM, mode: { type: 'string', enum: ['subject', 'flat'] }, only: { type: 'array', items: STR }, x: NUM, y: NUM, width: NUM } } },
    move: { type: 'string', enum: ['slide', 'push', 'rise'], default: 'slide' }, amount: { type: 'number', default: 0.08 }, at: { type: 'number', default: 0 }, duration: NUM, ...TIMING } } });
H.tpl_depth_stack = async (a) => {
  const comp = await activeComp(), W = comp.width, Hh = comp.height, t0 = a.at ?? 0, t1 = t0 + (a.duration ?? comp.durationSeconds - t0), made = [];
  const order = [...a.layers].sort((p, q) => p.depth - q.depth); // far first = bottom
  for (const [k, L] of order.entries()) {
    const prefix = `${a.id} ${k + 1} `, before = new Set((await layers()).map((l) => l.name));
    await H.tpl_import_layers({ file: L.file, mode: L.mode ?? (k === 0 ? 'flat' : 'subject'), prefix, x: L.x ?? W / 2, y: L.y ?? Hh / 2, width: L.width ?? Math.round(W * (1 + (a.amount ?? 0.08) * 1.4)), /* overscan: the far plate never shows its edge as it slides */ ...(L.only ? { only: L.only } : (L.mode ?? (k === 0 ? 'flat' : 'subject')) === 'subject' ? { exclude: ['Background'] } : {}), start: a.start, end: a.end });
    const ids = (await layers()).filter((l) => !before.has(l.name) && l.name.startsWith(prefix)).map((l) => l.name);
    for (const id of ids) {
      const l = await layer(id), amt = (a.amount ?? 0.08) * (0.3 + L.depth);
      if ((a.move ?? 'slide') === 'slide') await H.tpl_keys({ id, prop: 'x', keys: [{ t: t0, value: +(l.x + W * amt / 2).toFixed(1), easing: 'easeInOut' }, { t: t1, value: +(l.x - W * amt / 2).toFixed(1) }] });
      else if (a.move === 'rise') await H.tpl_keys({ id, prop: 'y', keys: [{ t: t0, value: +(l.y + Hh * amt / 2).toFixed(1), easing: 'easeInOut' }, { t: t1, value: +(l.y - Hh * amt / 2).toFixed(1) }] });
      else await H.tpl_keys({ id, prop: 'scale', keys: [{ t: t0, value: 1, easing: 'easeInOut' }, { t: t1, value: +(1 + amt * 1.5).toFixed(3) }] });
      made.push(id);
    }
  }
  return ok(`Depth stack "${a.id}": ${made.length} layers from ${a.layers.length} pictures, ${a.move ?? 'slide'} parallax ${t0}–${t1.toFixed(2)}s.`);
};

// ── checks before a render (checks.mjs) ─────────────────────────────────────────────────────────────────────────
const PLATFORMS = ['generic', 'youtube', 'reels', 'tiktok', 'shorts'];
/** The plan checks of a recipe as one line for a kit's answer. */
async function planCheckLine(recipe, o = {}) {
  try { const { checkRecipe } = await import('./checks.mjs'), r = checkRecipe(recipe, o);
    return r.problems.length ? ` CHECKS: ${r.problems.length} problem(s) — ${r.problems.join('; ')}.` : ` Checks passed (${r.notes.join('; ')}).`; }
  catch (e) { return ` Checks could not run: ${e.message}.`; }
}
tools.push({ name: 'tpl_check', description: 'Check a template BEFORE its full render. Plan checks from its recipe with real font metrics (text inside the platform safe zone — ' + PLATFORMS.join(', ') +
    ' — text size, overlapping texts, a transition or camera move repeated, sound present, media slots filled; ad: hook by 1.5 s and a call to action to the end), ' +
    'then a motion check on small frames (motion: false skips it): any stretch that stands still for a second or more is listed. ' +
    'Then the TASTE gates (taste: false skips them): type families / weights / stock display faces, dated effects and presets, entrance and exit timing, stagger, linear moves, reading-time holds, camera push, ' +
    'transition budget (2–4 per 30 s) and signature, whip length, cuts on the music\'s beats, sound hits (5–8 per 30 s, spaced, not repeated), ducking. Taste notes are listed apart; strict: true makes them problems.',
  inputSchema: { type: 'object', properties: { name: STR, platform: { type: 'string', enum: PLATFORMS, default: 'generic' }, ad: { type: 'boolean' }, motion: { type: 'boolean', default: true }, taste: { type: 'boolean', default: true }, strict: { type: 'boolean', description: 'Taste notes count as problems.' },
    cuts: { type: 'array', items: NUM, description: 'Hard-cut times (s) to check against the beat, on top of the transitions.' },
    floor: { type: 'number', default: 0.0008, description: 'Share of pixels (on a 160 px frame) that must change between samples for the frame to count as moving.' } } } });
H.tpl_check = async (a = {}) => {
  const { checkRecipe, motionCheck } = await import('./checks.mjs');
  if (a.name) await H.tpl_select({ name: a.name });
  const comp = await activeComp(), recipe = readRecipe(await keyOf(a.name));
  const out = [], problems = [];
  let taste = [];
  if (recipe) { const r = checkRecipe(recipe, { platform: a.platform ?? 'generic', ad: !!a.ad }); problems.push(...r.problems); out.push(...r.notes);
    if (a.taste !== false) {
      const { checkTaste } = await import('./checks.mjs');
      // the beat grid of the template's music (cached analysis), moved onto the template clock
      let beats = null; const m = recipe.calls.find((c) => c.tool === 'tpl_music');
      if (m) try { const d = await musicSource(m.args.media); const off = (m.args.at ?? 0) - (m.args.in ?? 0); beats = (d?.beats ?? []).map((t) => t + off).filter((t) => t >= (m.args.at ?? 0) - 1e-3); } catch { /* no analysis: beats unchecked */ }
      const t = checkTaste(recipe, { fps: comp.fps ?? recipe.template.fps ?? 30, ad: !!a.ad, beats, cuts: a.cuts ?? [] });
      taste = t.taste; if (a.strict) problems.push(...taste);
      out.push(`taste: ${t.stats.transitions} transition(s) in ${t.stats.families.length} famil${t.stats.families.length === 1 ? 'y' : 'ies'}, ${t.stats.sfxHits} sound hit(s)${t.stats.onBeat !== null ? `, ${t.stats.onBeat}/${t.stats.cuts} cuts on the beat` : ''}, type ${t.stats.fonts.join(' + ') || '—'}`);
    } }
  else out.push('no recipe recorded for this template: plan checks skipped');
  if (a.motion !== false) {
    const sharp = (await import('sharp')).default, T = comp.durationSeconds, frames = [], times = [];
    for (let t = 0; t < T - 1e-6; t += 0.5) {
      const r = await raw('render_frame', { time: +t.toFixed(3), maxSize: 160 }), im = (r.content ?? []).find((x) => x.type === 'image');
      if (!im) continue;
      frames.push(new Uint8Array(await sharp(Buffer.from(im.data, 'base64')).greyscale().raw().toBuffer())); times.push(t);
    }
    const m = motionCheck(frames, times.slice(1), a.floor !== undefined ? { floor: a.floor } : {});
    for (const [s, e] of m.still) problems.push(`nothing moves from ${s}s to ${e}s`);
    out.push(`motion: ${(m.mean * 100).toFixed(1)} % of pixels change per half second on average (${frames.length} frames; lowest ${(Math.min(...m.motion) * 100).toFixed(2)} %)`);
  }
  return ok(`${comp.name}: ${problems.length ? `${problems.length} PROBLEM(S)\n- ${problems.join('\n- ')}` : 'all checks passed'}${taste.length && !a.strict ? `\n${taste.length} TASTE NOTE(S)\n- ${taste.join('\n- ')}` : ''}\n${out.join('; ')}.`);
};
tools.push({ name: 'tpl_audio_qc', description: 'Check the MIX of a rendered video or audio file with Premation\'s own audio analysis (analyse_audio): overall level (an RMS proxy for LUFS — aim for about -14 to -16 dB on social, -16 to -18 for a calm piece), the loudest window, how far accents rise over the bed, silent stretches and silence at the end. file: a full path (imported for you) or an imported asset name.',
  inputSchema: { type: 'object', required: ['file'], properties: { file: STR, target: { type: 'number', default: -14, description: 'Target level, dB.' } } } });
H.tpl_audio_qc = async ({ file, target = -14 }) => {
  if (fs.existsSync(file)) await H.tpl_import({ paths: [file] });
  const asset = await assetFor(file), cf = musicCacheFile(asset);
  if (fs.existsSync(cf)) fs.rmSync(cf); // a render changes under the same name: analyse it afresh
  const d = await musicSource(file); if (!d?.energy?.length) return ok(`No audio analysis for "${asset.name}" (no audio track?).`);
  const { mixReport } = await import('./checks.mjs');
  const r = mixReport(d.energy, d.energyWindowSec ?? 0.5, { target });
  return ok(`${asset.name}: ${r.problems.length ? `${r.problems.length} PROBLEM(S)\n- ${r.problems.join('\n- ')}` : 'mix checks passed'}\n${r.notes.join('; ')}.`);
};
tools.push({ name: 'tpl_pack_check', description: 'Check a whole pack for SAME-Y templates: each template\'s style fingerprint (display face, palette accent / ground, curve family, transition signature, hero layout) and every pair that differs on fewer than 3 of the 5 axes.',
  inputSchema: { type: 'object', properties: { pack: { type: 'string', description: 'Project (pack) name; default the open one.' }, minDiff: { type: 'number', default: 3 } } } });
H.tpl_pack_check = async (a = {}) => {
  const { styleFingerprint, sameY } = await import('./checks.mjs');
  const pack = a.pack ?? json(await call('get_app_state')).project?.name, pre = `${pack}/`.replace(/[\\/:*?"<>|]+/g, '_');
  const dir = path.join(RECIPE_DIR, 'packs'), prints = {};
  for (const f of fs.existsSync(dir) ? fs.readdirSync(dir) : []) if (f.startsWith(pre) && f.endsWith('.json')) { try { prints[f.slice(pre.length, -5)] = styleFingerprint(JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8'))); } catch { /* unreadable recipe */ } }
  const n = Object.keys(prints).length; if (!n) return ok(`No recipes recorded for pack "${pack}".`);
  const pairs = sameY(prints, { minDiff: a.minDiff ?? 3 });
  const rows = Object.entries(prints).map(([k, p]) => `${k}: ${p.type} · ${p.palette} · ${p.curve} · ${p.transitions} · ${p.layout}`);
  return ok(`${pack}: ${n} template(s), ${pairs.length ? `${pairs.length} SAME-Y PAIR(S)\n- ${pairs.map((q) => `${q.a} ≈ ${q.b} (same ${q.same.join(', ')})`).join('\n- ')}` : 'no same-y pairs'}\n${rows.join('\n')}`);
};

tools.push({ name: 'tpl_type_style', description: 'Set the template\'s type style: from now on any text whose call names no font takes the style\'s headline face (headline-sized text) or text face — in every tool that draws text. style: sport, tech, luxury, editorial, playful, cinematic, minimal, retro (the faces are picked per template, so two templates in one style differ); or give display / text faces yourself.',
  inputSchema: { type: 'object', properties: { style: { type: 'string', enum: STYLE_NAMES }, seed: STR,
    display: { type: 'object', properties: { font: STR, weight: NUM, tracking: NUM } }, text: { type: 'object', properties: { font: STR, weight: NUM, bold: NUM } }, big: { type: 'number', description: 'Size in px from which text counts as a headline.' } } } });
tools.push({ name: 'tpl_clip', description: 'Clip a layer to a fixed rectangle on screen (a track matte that does NOT move with the layer): the layer is only seen inside the box — animate the layer into / out of it for masked reveals (a line of type rising from behind an edge).',
  inputSchema: { type: 'object', required: ['id', 'x', 'y', 'width', 'height'], properties: { id: ID, x: NUM, y: NUM, width: NUM, height: NUM, ...TIMING } } });
H.tpl_clip = async (a) => {
  const m = `${a.id} clip`;
  await H.tpl_shape({ id: m, shape: 'rect', x: a.x, y: a.y, width: a.width, height: a.height, fill: '#FFFFFF', start: a.start, end: a.end });
  await call('update_layer', { nodeId: (await layer(a.id)).id, matte: { mode: 'alpha', sourceId: (await layer(m)).id } });
  await H.tpl_order({ id: m, position: 'above', relativeTo: a.id });
  return ok(`"${a.id}" is clipped to ${a.width}×${a.height} at ${a.x},${a.y}.`);
};
tools.push({ name: 'tpl_profile', description: 'Where the time went since the last call: Premation round trips by tool (count, total ms), then resets.', inputSchema: { type: 'object', properties: {} } });
H.tpl_profile = async () => { const rows = [...PROFILE.entries()].sort((p, q) => q[1].ms - p[1].ms), tot = rows.reduce((p, [, v]) => p + v.ms, 0), n = rows.reduce((p, [, v]) => p + v.n, 0);
  PROFILE.clear(); return ok(`${n} round trips, ${(tot / 1000).toFixed(1)} s\n` + rows.map(([k, v]) => `${k}: ${v.n} × ${(v.ms / v.n).toFixed(0)} ms = ${(v.ms / 1000).toFixed(1)} s`).join('\n')); };

const PHOTO_KITS = ['product_reveal', 'photo_opener', 'destination_series', 'event_poster', 'action_reel', 'image_story'];
tools.push({ name: 'tpl_photo_kit', description: 'A complete, designed template from your own photo(s), laid out from what the reader finds in them: ' +
    'product_reveal — the product cut out on a studio backdrop, a light sweep, callouts placed along the product\'s own axis, title / specs / price / call to action; ' +
    'photo_opener — depth parallax with the title BEHIND the subject, kicker and place line; ' +
    'destination_series — one scene per photo (the first in depth if it has one clean compact subject — depth:false turns it off — the rest Ken Burns), chapter captions, light-leak transitions, end card. ' +
    'event_poster — the headliner (file 1) cut out in front of a stacked full-width headline and a colour glow, an optional texture plate (file 2, duotone), date / venue, price sticker, lineup ticker (items); any aspect ratio. ' +
    'action_reel — a FOOTAGE edit on a beat grid (bpm): cold-open hook, whip / flash / glitch quick cuts, the title as a window onto a clip that the camera flies through, split screen, a cut-out athlete photo (file 1) over blurred footage with a stat counter, a one-beat burst, end card; sound on every hit. clips: video files (or {file, in}). ' +
    'image_story — ONE picture → a 30 s film cut on the music (music: an audio file, musicIn): iris open, a camera tour of what the reader finds in it (focus brackets + names), the subject in depth with the title behind it, light (leak, glints, a crossing flare), a pull back under the end title. look: a grade (warm…), font / font2. ' +
    'texts: eyebrow, title, subtitle, specs, price, cta, place, region, date, stat, statLabel; items: callout labels (product) or "PLACE|REGION" per photo (series). Every step is a recipe step (tpl_edit_step, tpl_retheme…).',
  inputSchema: { type: 'object', required: ['kind', 'name', 'files'], properties: { kind: { type: 'string', enum: PHOTO_KITS }, name: STR, files: { type: 'array', items: STR, minItems: 0, maxItems: 8 }, clips: { type: 'array', items: {}, maxItems: 16, description: 'Video files (path, or {file, in: seconds}).' }, bpm: { type: 'number', default: 120 }, music: STR, musicIn: NUM, look: STR, font: STR, font2: STR, style: { type: 'string', enum: STYLE_NAMES, description: 'Type by style: headline and text faces picked per template (colors still come from colors / the picture).' }, platform: { type: 'string', enum: ['generic', 'youtube', 'reels', 'tiktok', 'shorts'], description: 'Safe zone the checks use.' },
    texts: { type: 'object', properties: { eyebrow: STR, title: STR, subtitle: STR, specs: STR, price: STR, cta: STR, place: STR, region: STR, date: STR, stat: STR, statLabel: STR } }, items: { type: 'array', items: STR },
    colors: { type: 'object', properties: { accent: COLOR, dark: COLOR, light: COLOR } }, depth: { type: 'boolean' }, width: { type: 'integer', default: 1920 }, height: { type: 'integer', default: 1080 }, duration: NUM } } });

/** A raster for an SVG <image>: JPEG when it has no transparency (photos, plates: ~10× smaller in the project), else PNG. */
const EMBED = new Map();
async function embedImage(file) {
  const key = file + '|' + fs.statSync(file).mtimeMs; if (EMBED.has(key)) return EMBED.get(key);
  let uri;
  try { const sharp = (await import('sharp')).default, st = await sharp(file).stats();
    uri = st.isOpaque ? `data:image/jpeg;base64,${(await sharp(file).jpeg({ quality: 88, mozjpeg: true }).toBuffer()).toString('base64')}` : null; } catch { uri = null; }
  uri ??= `data:image/png;base64,${fs.readFileSync(file).toString('base64')}`;
  EMBED.set(key, uri); return uri;
}
/** A picture's layers and their placement in a W×H frame (x, y = picture centre; width = picture width in the frame). */
async function photoLayout(file, mode, W, H, place) {
  const { readLayers } = await layerReader();
  const dir = layersDir(file) + (mode === 'subject' ? '-subject' : mode === 'flat' ? '-flat' : ''), saved = path.join(dir, 'layers.json');
  const doc = fs.existsSync(saved) && JSON.parse(fs.readFileSync(saved, 'utf8')).file === file ? JSON.parse(fs.readFileSync(saved, 'utf8')) : await readLayers(file, { outDir: dir, ffmpeg: FFMPEG(), mode });
  const s = place.width / doc.width, ox = place.x - (doc.width * s) / 2, oy = place.y - (doc.height * s) / 2;
  return { doc, dir, s, T: (x, y) => [ox + x * s, oy + y * s] };
}
/** The main axis of a cut-out (from its alpha): two far points along it, in picture px. */
async function subjectAxis(dir, layer, doc) {
  const { decodeRgba } = await import('./sam-layers.mjs');
  const img = await decodeRgba(path.join(dir, layer.png), FFMPEG(), 100000), k = img.w / layer.bbox.width;
  let n = 0, mx = 0, my = 0; const pts = [];
  for (let y = 0; y < img.h; y += 2) for (let x = 0; x < img.w; x += 2) if (img.rgba[(y * img.w + x) * 4 + 3] > 128) { pts.push([x, y]); mx += x; my += y; n++; }
  mx /= n; my /= n; let sxx = 0, syy = 0, sxy = 0; for (const [x, y] of pts) { sxx += (x - mx) ** 2; syy += (y - my) ** 2; sxy += (x - mx) * (y - my); }
  const a = 0.5 * Math.atan2(2 * sxy, sxx - syy), ux = Math.cos(a), uy = Math.sin(a);
  let lo = Infinity, hi = -Infinity; for (const [x, y] of pts) { const t = (x - mx) * ux + (y - my) * uy; if (t < lo) lo = t; if (t > hi) hi = t; }
  const P = (t) => [layer.bbox.x + (mx + ux * t) / k, layer.bbox.y + (my + uy * t) / k];
  // along the axis from its upper-left end
  const [p0, p1] = [P(lo), P(hi)]; return p0[0] + p0[1] <= p1[0] + p1[1] ? [p0, p1] : [p1, p0];
}

/** Font metrics from the shipped font files (fonts.mjs): real widths and cap boxes, never a guess. */
let FM = null;
async function fontMetrics() { return (FM ??= await import('./fonts.mjs')); }
const textWidth = (F, text, font, size, weight = 400, tracking = 0) => { try { return F.measure(text, { font, size, weight, tracking }).width; } catch { return [...String(text)].length * size * 0.55; } };

// ── direction shared by every kit (director.mjs): music plan, seeded choices, transitions with their sound ─────────
const musicCacheFile = (asset) => path.join(OUT_DIR, 'cache', `music-${asset.name.replace(/[^\w.-]+/g, '_')}-${asset.duration ?? 'x'}.json`);
/** The full analysis of a music asset on its own clock (Premation's analyse_audio), analysed once and cached. */
async function musicSource(media) {
  const asset = await assetFor(media), cf = musicCacheFile(asset);
  if (fs.existsSync(cf)) { const c = JSON.parse(fs.readFileSync(cf, 'utf8')); if (c.energy?.length || c.__noEnergy) return c; } // an older analysis (no energy curve) is redone
  const probe = `__music ${Date.now()}`;
  await H.tpl_new({ name: probe, width: 320, height: 180, duration: Math.min(290, Math.ceil(asset.duration ?? 120) + 1), fps: 30 });
  try { await H.tpl_music({ media, analyse: true }); } finally { await H.tpl_delete_template({ name: probe }).catch(() => {}); }
  return fs.existsSync(cf) ? JSON.parse(fs.readFileSync(cf, 'utf8')) : null;
}
/** The director for one piece: the music plan (a real track, or a steady grid at bpm) and a generator seeded by the content. */
async function direct(a, T, seedText) {
  const D = await import('./director.mjs');
  let src = null;
  if (a.music) {
    const have = new Set((json(await call('list_assets')).assets ?? []).map((x) => x.name));
    if (!have.has(path.basename(a.music))) await H.tpl_import({ paths: [a.music] });
    src = await musicSource(path.basename(a.music));
  }
  if (!src) { const b = 60 / (a.bpm ?? 100), beats = Array.from({ length: Math.ceil(T / b) + 8 }, (_, i) => +(i * b).toFixed(3)); src = { bpm: a.bpm ?? 100, tempoConfidence: 1, beats, onsets: beats, durationSec: T + 4 }; }
  const plan = D.musicPlan(src, T, { musicIn: a.musicIn ?? (a.music ? undefined : 0) });
  return { D, plan, R: D.rng(`${seedText}|${a.music ?? a.bpm ?? ''}`) };
}
/** The director's transitions as calls: the style (light leaks in the picture's colours, flashes in its light), its sound and level. */
function applyTransitions(add, trans, pal, prefix = 'Cut') {
  const hits = trans.filter((tr) => tr.family === 'impact' || tr.cls === 'drop').map((tr) => tr.t);
  trans.forEach((tr, i) => {
    const id = `${prefix} ${i + 1}`;
    if (tr.style === 'flash') add('tpl_flash', { id, at: tr.t, duration: 0.14, color: pal?.light ?? '#FFFFFF', peak: 45 });
    else if (tr.style !== 'cut') add('tpl_transition', { id, style: tr.style, at: +(tr.t - tr.duration / 2).toFixed(3), duration: tr.duration, ...(tr.style === 'light_leak' && pal ? { colors: [pal.accent, pal.light, pal.palette[1] ?? pal.accent] } : {}) });
    if (tr.sfx) add('tpl_sfx', { sound: tr.sfx, at: +Math.max(0, tr.t - 0.12).toFixed(3), level: tr.level });
  });
  return hits; // the big hits: the music ducks under them (tpl_music duck)
}
/** Where a title can sit BEHIND the lead subject and stay legible: candidate spots scored by how much of the title box the
 *  subject's real cut-out covers (about a quarter reads as "behind", the first and last letters stay clear). front: no
 *  spot works (the subject fills the frame) — the title then goes in front, low, with a shadow. */
async function titleSpot(L, lead, W, Hh, text, size = Hh * 0.3, font = 'Anton') {
  const F = await fontMetrics();
  let best = { x: W / 2, y: Hh * 0.35, d: Infinity };
  if (lead) {
    const { decodeRgba } = await import('./sam-layers.mjs');
    const img = await decodeRgba(path.join(L.dir, lead.png), FFMPEG(), 100000), k = img.w / lead.bbox.width;
    const covered = (cx, cy, bw, bh) => { let c = 0, n = 0; for (let y = cy - bh / 2; y < cy + bh / 2; y += 4) for (let x = cx - bw / 2; x < cx + bw / 2; x += 4) { n++; const [ux, uy] = [(x - L.T(0, 0)[0]) / L.s, (y - L.T(0, 0)[1]) / L.s]; const ix = Math.floor((ux - lead.bbox.x) * k), iy = Math.floor((uy - lead.bbox.y) * k); if (ix >= 0 && iy >= 0 && ix < img.w && iy < img.h && img.rgba[(iy * img.w + ix) * 4 + 3] > 128) c++; } return n ? c / n : 0; };
    // the title box at the size it will render (Anton caps ≈ 0.5 × size wide each, 0.86 × size tall), kept inside title-safe
    const bw = Math.min(W * 0.8, textWidth(F, text, font, size, 400, 6)), bh = F.measure('H', { font, size }).capHeight;
    for (const cy of [0.24, 0.32, 0.4, 0.48, 0.56].map((f) => f * Hh).filter((y) => y - bh / 2 >= Hh * 0.11)) for (const cx of [0.32, 0.5, 0.68].map((f) => f * W)) {
      const cov = covered(cx, cy, bw, bh), edges = (covered(cx - bw * 0.4, cy, bw * 0.2, bh) + covered(cx + bw * 0.4, cy, bw * 0.2, bh)) / 2;
      const d = Math.abs(cov - 0.22) + edges * 6 + Math.abs(cx - W / 2) / W * 0.15 + (cy / Hh) * 0.05;
      if (d < best.d) best = { x: cx, y: cy, d, cov, edges };
    }
  }
  const front = !lead || best.cov > 0.35 || (best.edges ?? 0) > 0.06;
  // candidates are where the CAPITALS are centred; the text's own y for that comes from the font (centred text is not centred on its caps)
  return front ? { x: W / 2, y: Hh * 0.8, front } : { x: best.x, y: F.yForCapCentre(best.y, { font, size }), front };
}
H.tpl_photo_kit = async (a) => {
  const F = await fontMetrics();
  // type by style (the director's pick for this template), else the kits' own faces
  const TY = a.style ? (await import('./director.mjs')).typeFor(a.style, (await import('./director.mjs')).rng(`${a.name}|${a.kind}`)) : null;
  const FD = TY?.display.font ?? 'Anton', WD = TY?.display.weight ?? 400, FT = TY?.text.font ?? 'DM Sans', FS = TY ? TY.display.font : 'Playfair Display', WS = TY ? TY.display.weight : 700;
  const W = a.width ?? 1920, Hh = a.height ?? 1080, t = a.texts ?? {}, c = { accent: '#C9A96E', dark: '#0B0B0A', light: '#F5F1EA', ...(a.colors ?? {}) };
  const calls = [], add = (tool, args) => calls.push({ tool, args });
  let duration = a.duration, note = '';
  const kitCuts = []; // scene changes a kit leaves to the director (transition + sound chosen from the music there)
  const block = (n, total, place, region, t0, t1) => { const p = `S${n} `; return [
    ['tpl_shape', { id: `${p}Scrim`, shape: 'ellipse', x: W * 0.17, y: Hh * 0.935, width: W * 0.78, height: Hh * 0.57, fill: '#000000', opacity: 60, start: t0, end: t1 }],
    ['tpl_effect', { id: `${p}Scrim`, type: 'gaussian-blur', params: { blurriness: 140 } }],
    ['tpl_text', { id: `${p}No`, text: `${String(n).padStart(2, '0')}  /  ${String(total).padStart(2, '0')}`, x: W * 0.05, y: Hh * 0.804, size: Math.round(Hh * 0.022), font: FT, weight: 700, color: '#FFFFFF', tracking: 6, align: 'left', start: t0, end: t1 }],
    ['tpl_shape', { id: `${p}Rule`, shape: 'rect', x: W * 0.05 + 40, y: Hh * 0.826, width: 80, height: 3, fill: c.accent, start: t0, end: t1 }],
    ['tpl_text', { id: `${p}Place`, text: place, x: W * 0.048, y: Hh * 0.88, size: Math.round(Hh * 0.078), font: FD, weight: WD, color: '#FFFFFF', tracking: 4, align: 'left', start: t0, end: t1 }],
    ['tpl_text', { id: `${p}Region`, text: region, x: W * 0.05, y: Hh * 0.935, size: Math.round(Hh * 0.022), font: FT, weight: 600, color: '#F2EEE7', tracking: 6, align: 'left', start: t0, end: t1 }],
    ['tpl_animate', { id: `${p}No`, preset: 'fade_in', at: t0 + 0.4, duration: 0.5 }], ['tpl_animate', { id: `${p}Rule`, preset: 'grow_x', at: t0 + 0.5, duration: 0.5 }],
    ['tpl_animate', { id: `${p}Place`, preset: 'slide_in', at: t0 + 0.55, duration: 0.7, direction: 'up', distance: 40 }], ['tpl_animate', { id: `${p}Region`, preset: 'fade_in', at: t0 + 0.8, duration: 0.6 }]]; };

  if (a.kind === 'product_reveal') {
    duration = duration ?? 8;
    const probe = await photoLayout(a.files[0], 'subject', W, Hh, { width: W, x: W / 2, y: Hh / 2 });
    const subj = probe.doc.layers.filter((l) => !(l.name === 'Background')).sort((p, q) => q.area - p.area)[0];
    if (!subj) throw new Error(`No product found in ${a.files[0]} (Florence-2 detected: ${(probe.doc.objects ?? []).map((o) => o.label).join(', ') || 'nothing'}).`);
    // Layout by aspect: wide frames put the product right of a text column; tall and square frames put it above a
    // centred text block. Sizes follow Us (the frame height when wide, most of the width when tall).
    // (tall frames lay everything out inside the platform's safe band: under a phone app's header, above its caption and buttons)
    const { SAFE } = await import('./checks.mjs'), sz = SAFE[a.platform] ?? SAFE.generic, band = (f) => sz.top + (1 - sz.top - sz.bottom) * f;
    const wide = W > Hh * 1.15, Us = wide ? Hh : W * 0.85 * Math.min(1, (1 - sz.top - sz.bottom) / 0.82), safe = Math.max(sz.left, sz.right);
    const reg = wide ? { x0: W * 0.47, x1: W * 0.96, y0: Hh * 0.12, y1: Hh * 0.9 } : { x0: W * (safe + 0.04), x1: W * (1 - safe - 0.04), y0: Hh * band(0.14), y1: Hh * band(0.5) }; /* room above the product for the callout label row */
    const sFit = Math.min((reg.x1 - reg.x0) / subj.bbox.width, (reg.y1 - reg.y0) / subj.bbox.height);
    const place = { width: probe.doc.width * sFit, x: (reg.x0 + reg.x1) / 2 - (subj.bbox.x + subj.bbox.width / 2 - probe.doc.width / 2) * sFit, y: (reg.y0 + reg.y1) / 2 - (subj.bbox.y + subj.bbox.height / 2 - probe.doc.height / 2) * sFit };
    const L = await photoLayout(a.files[0], 'subject', W, Hh, place);
    const [e0, e1] = await subjectAxis(L.dir, subj, L.doc), at = (f) => L.T(e0[0] + (e1[0] - e0[0]) * f, e0[1] + (e1[1] - e0[1]) * f);
    add('tpl_background', { id: 'Backdrop', colors: ['#2B2A28', c.dark], kind: 'radial', centerX: wide ? 60 : 50, centerY: wide ? 48 : 32, radius: 110 });
    add('tpl_overlay', { id: 'Paper', kind: 'grain', amount: 10 });
    add('tpl_import_layers', { file: a.files[0], mode: 'subject', only: [subj.name], rename: { [subj.name]: 'Product' }, ...place });
    add('tpl_style', { id: 'Product', style: 'shadow', color: '#000000', opacity: 0.7, distance: 26, size: 38, angle: 120 });
    // the product arrives from its own side (right when wide, below when tall) and keeps drifting to the last frame
    const px = (reg.x0 + reg.x1) / 2, py = (reg.y0 + reg.y1) / 2; // the layer's own centre
    if (wide) add('tpl_keys', { id: 'Product', prop: 'x', keys: [{ t: 0, value: px + W * 0.2, easing: 'easeOut' }, { t: 1.3, value: px - 24, easing: 'linear' }, { t: duration, value: px - 50 }] });
    else add('tpl_keys', { id: 'Product', prop: 'y', keys: [{ t: 0, value: py + Hh * 0.14, easing: 'easeOut' }, { t: 1.3, value: py + 12, easing: 'linear' }, { t: duration, value: py - 14 }] });
    add('tpl_keys', { id: 'Product', prop: 'rotation', keys: [{ t: 0, value: wide ? 9 : -6, easing: 'easeOut' }, { t: 1.3, value: 0 }] });
    add('tpl_animate', { id: 'Product', preset: 'fade_in', at: 0, duration: 0.5 });
    add('tpl_shine', { id: 'Product', at: 1.5, duration: 1.1, width: 180, intensity: 80, angle: 35 });
    add('tpl_shine', { id: 'Product', at: +(duration - 1.9).toFixed(2), duration: 0.9, width: 140, intensity: 60, angle: 35 });
    // the text block: a left column when wide, centred under the product when tall
    const x0 = wide ? W * 0.0625 : W / 2, al = wide ? { align: 'left' } : {}, ty = wide ? { eyebrow: 0.433, title: 0.567, rule: 0.639, specs: 0.683, price: 0.778, cta: 0.765 } : { eyebrow: band(0.56), title: band(0.665), rule: band(0.725), specs: band(0.775), price: band(0.87), cta: band(0.955) };
    add('tpl_text', { id: 'Eyebrow', text: t.eyebrow ?? 'NEW', x: x0, y: Hh * ty.eyebrow, size: Math.max(Math.round(Us * 0.022), Math.round(Math.min(W, Hh) * 0.024)), font: FT, weight: 700, color: c.accent, tracking: 7, ...al });
    add('tpl_text', { id: 'Title', text: t.title ?? 'Product', x: wide ? x0 - 4 : x0, y: Hh * ty.title, size: Math.round(Us * 0.128), font: FS, weight: WS, color: c.light, ...al });
    add('tpl_fit_text', { id: 'Title', maxWidth: wide ? W * 0.36 : W * (1 - 2 * safe - 0.04), minSize: 48 });
    add('tpl_shape', { id: 'Rule', shape: 'rect', x: wide ? x0 + 40 : x0, y: Hh * ty.rule, width: 80, height: 3, fill: c.accent });
    if (t.specs) { add('tpl_text', { id: 'Specs', text: t.specs, x: x0, y: Hh * ty.specs, size: Math.max(Math.round(Us * 0.026), Math.round(Math.min(W, Hh) * 0.026)), font: FT, weight: 500, color: '#B9B4AC', ...al }); add('tpl_fit_text', { id: 'Specs', maxWidth: wide ? W * 0.4 : W * (1 - 2 * safe - 0.04), minSize: 16 }); }
    if (t.price) add('tpl_text', { id: 'Price', text: t.price, x: x0, y: Hh * ty.price, size: Math.round(Us * 0.059), font: FS, weight: WS, color: c.accent, ...al });
    if (t.cta) add('tpl_badge', { id: 'CTA', kind: 'pill', x: wide ? x0 + W * 0.162 : x0, y: Hh * ty.cta, width: Math.max(220, Math.round(textWidth(F, t.cta, 'Inter', 22, 800) + 84)), height: 58, color: c.accent, text: t.cta, textColor: c.dark, size: 22, weight: 800 });
    add('tpl_animate', { id: 'Eyebrow', preset: 'fade_in', at: 0.9, duration: 0.6 }); add('tpl_text_fx', { id: 'Eyebrow', effect: 'tracking_in', at: 0.9, duration: 1.0 });
    add('tpl_text_fx', { id: 'Title', effect: 'blur_in', at: 1.1, duration: 0.9, amount: 18 }); add('tpl_animate', { id: 'Title', preset: 'slide_in', at: 1.1, duration: 0.9, direction: 'up', distance: 30 });
    add('tpl_animate', { id: 'Rule', preset: 'grow_x', at: 1.7, duration: 0.6 });
    if (t.specs) add('tpl_animate', { id: 'Specs', preset: 'fade_in', at: 1.9, duration: 0.7 });
    // callouts along the product's own axis; their labels in one row beside the product, kept inside the safe zone and
    // apart from each other; they arrive spread over the piece, not all at once
    const pts = (a.items ?? []).slice(0, 3).map((label, i) => { const [qx, qy] = at([0.18, 0.58, 0.92][i]); return { label, px: qx, py: qy, w: Math.round(textWidth(F, label, 'Inter', 20, 700) + 56) }; });
    const pTop = L.T(0, subj.bbox.y)[1], pBot = L.T(0, subj.bbox.y + subj.bbox.height)[1];
    const rowY = pTop - 46 > Hh * (sz.top + 0.02) ? pTop - 46 : Math.min(Hh * (1 - sz.bottom), pBot + 46);
    const minX = wide ? W * 0.45 : W * safe, maxX = W * (1 - safe);
    const order = [...pts].sort((p, q) => p.px - q.px); let edge = minX;
    for (const p of order) { p.lx = Math.max(edge + p.w / 2, Math.min(maxX - p.w / 2, p.px)); edge = p.lx + p.w / 2 + 24; }
    for (let i = order.length - 1, right = maxX; i >= 0; i--) { const p = order[i]; p.lx = Math.max(minX + p.w / 2, Math.min(p.lx, right - p.w / 2)); right = p.lx - p.w / 2 - 24; }
    const cStep = pts.length ? Math.max(0.45, (duration - 5.6) / pts.length) : 0;
    for (const [i, p] of pts.entries()) add('tpl_callout', { id: `Callout ${i + 1}`, x: p.px, y: p.py, text: p.label, labelX: p.lx, labelY: rowY, color: c.accent, textColor: c.dark, ring: c.dark, size: 20, at: +(2.4 + i * cStep).toFixed(2) });
    // price, then the call to action, which keeps pulsing to the end
    if (t.price) add('tpl_animate', { id: 'Price', preset: 'slide_in', at: +(duration - 3).toFixed(2), duration: 0.7, direction: 'up', distance: 24 });
    if (t.cta) { const ct = +(duration - 2.5).toFixed(2);
      add('tpl_animate', { id: 'CTA', preset: 'pop_in', at: ct, duration: 0.5 }); add('tpl_animate', { id: 'CTA text', preset: 'pop_in', at: ct, duration: 0.5 });
      for (const q of [1.3, 0.6]) { add('tpl_animate', { id: 'CTA', preset: 'pulse', at: +(duration - q).toFixed(2), duration: 0.4, amount: 1.07 }); add('tpl_animate', { id: 'CTA text', preset: 'pulse', at: +(duration - q).toFixed(2), duration: 0.4, amount: 1.07 }); } }
    add('tpl_overlay', { id: 'Vignette', kind: 'vignette', amount: 55 });
  } else if (a.kind === 'photo_opener') {
    duration = duration ?? 6;
    const place = { width: W, x: W / 2, y: Hh * 0.52 };
    const L = await photoLayout(a.files[0], 'subject', W, Hh, place);
    const subs = L.doc.layers.filter((l) => l.name !== 'Background' && l.depth != null).sort((p, q) => q.depth - p.depth), lead = subs[0];
    const bg = L.doc.layers.find((l) => l.name === 'Background');
    add('tpl_import_layers', { file: a.files[0], mode: 'subject', ...place });
    // the title behind the subject where it stays legible (titleSpot), else in front, low
    const best = await titleSpot(L, lead, W, Hh, t.title ?? 'TITLE'), front = best.front;

    add('tpl_text', { id: 'Title', text: t.title ?? 'TITLE', x: best.x, y: best.y, size: Math.round(Hh * (front ? 0.16 : 0.3)), font: FD, weight: WD, color: '#FFFFFF', tracking: 6 });
    add('tpl_fit_text', { id: 'Title', maxWidth: W * 0.7, minSize: 80 });
    // directly on the background plate: behind every subject layer (or on top when it has to stay in front)
    if (lead && !front) add('tpl_order', { id: 'Title', position: 'above', relativeTo: 'Background' });
    if (front) add('tpl_style', { id: 'Title', style: 'shadow', color: '#000000', opacity: 0.45, distance: 6, size: 30 });
    add('tpl_parallax', { style: 'slide', direction: 'left', amount: 0.04, push: 0.07, duration, ...(front ? {} : { insert: { Title: lead && bg ? ((bg.depth ?? 0.1) + lead.depth) / 2 : 0.4 } }) });
    add('tpl_animate', { id: 'Title', preset: 'fade_in', at: 0.3, duration: 0.9 });
    if (t.subtitle) { add('tpl_text', { id: 'Kicker', text: t.subtitle, x: W * 0.24, y: Hh * 0.09, size: Math.round(Hh * 0.03), font: FT, weight: 700, color: '#FFFFFF', tracking: 10, align: 'left' }); add('tpl_shape', { id: 'Accent', shape: 'rect', x: W * 0.24 + 60, y: Hh * 0.12, width: 120, height: 5, fill: c.accent }); add('tpl_text_fx', { id: 'Kicker', effect: 'tracking_in', at: 0.8, duration: 1.0 }); add('tpl_animate', { id: 'Kicker', preset: 'fade_in', at: 0.8, duration: 0.6 }); add('tpl_animate', { id: 'Accent', preset: 'grow_x', at: 1.2, duration: 0.6 }); }
    if (t.place) { add('tpl_text', { id: 'Place', text: t.place, x: W * 0.05, y: Hh * 0.926, size: Math.round(Hh * 0.028), font: FT, weight: 700, color: '#FFFFFF', tracking: 6, align: 'left' }); add('tpl_animate', { id: 'Place', preset: 'slide_in', at: 1.4, duration: 0.7, direction: 'left', distance: 60 }); }
    add('tpl_grade', { id: 'Grade', look: 'punchy', amount: 25 }); add('tpl_overlay', { id: 'Vignette', kind: 'vignette', amount: 40 });
  } else if (a.kind === 'event_poster') {
    duration = duration ?? 7;
    const probe = await photoLayout(a.files[0], 'subject', W, Hh, { width: W, x: W / 2, y: Hh / 2 });
    const D = probe.doc, star = D.layers.filter((l) => l.name !== 'Background').sort((p, q) => q.area - p.area)[0];
    if (!star) throw new Error(`No performer found in ${a.files[0]} (Florence-2 detected: ${(D.objects ?? []).map((o) => o.label).join(', ') || 'nothing'}).`);
    const u = Math.min(W, Hh), wide = W > Hh * 1.15, tickH = a.items?.length ? Math.round(Hh * 0.046) : 0, b = star.bbox, m = 4;
    // where the photo crops the performer, that side sits on the frame edge (a straight cut never shows mid-frame)
    const cropB = b.y + b.height > D.height - m, cropL = b.x < m, cropR = b.x + b.width > D.width - m;
    // wide frames: performer in one half, headline column in the other (the performer's cropped side decides which)
    const side = wide && cropL && !cropR ? 'left' : 'right';
    const reg = !wide ? { x0: 0, x1: W } : side === 'right' ? { x0: W * 0.46, x1: W } : { x0: 0, x1: W * 0.54 };
    const col = !wide ? { x0: W * 0.05, x1: W * 0.95 } : side === 'right' ? { x0: W * 0.06, x1: W * 0.5 } : { x0: W * 0.55, x1: W * 0.95 };
    const bottomY = cropB ? Hh - tickH * 0.5 : Hh * (wide ? 0.9 : 0.88);
    // cropped on both sides (a bust): it fills the width and moves down instead of shrinking, so no straight edge shows
    const both = cropL && cropR, sMax = both ? (reg.x1 - reg.x0) / b.width : Math.min((Hh * (wide ? 0.86 : cropB ? 0.72 : 0.66)) / b.height, ((reg.x1 - reg.x0) * (cropL || cropR ? 1 : 0.92)) / b.width);
    const placeAt = (s, dy = 0) => {
      const half = (b.width * s) / 2; // a full figure stands right of centre in portrait frames, clear of the date block bottom-left
      let cx = !wide ? (cropB ? W / 2 : W * 0.6) : side === 'right' ? W * 0.7 : W * 0.3;
      if (cropR && !cropL) cx = (wide ? W : reg.x1) - half; else if (cropL && !cropR) cx = (wide ? 0 : reg.x0) + half;
      return { s, width: D.width * s, x: cx - (b.x + b.width / 2 - D.width / 2) * s, y: bottomY + dy - (b.y + b.height - D.height / 2) * s };
    };
    // the headline: words stacked into up to three lines filling the column; the last line in the accent
    const words = (t.title ?? 'LIVE').toUpperCase().split(/\s+/).filter(Boolean), nl = Math.min(3, words.length), lines = [];
    { const per = words.join(' ').length / nl; let cur = ''; for (const w of words) { if (cur && (cur + ' ' + w).length > per * 1.15 && lines.length < nl - 1) { lines.push(cur); cur = w; } else cur = cur ? cur + ' ' + w : w; } lines.push(cur); }
    // measured on Anton: caps are 0.86 × size tall; centred text has its caps from y − 0.58·size to y + 0.28·size,
    // left-aligned text sits on y (baseline). Lines are laid out by their real cap boxes.
    const colW = col.x1 - col.x0, capRatio = F.measure('H', { font: FD, weight: WD, size: 1000 }).capHeight / 1000, capH = (z) => z * capRatio /* the headline face's real cap height */, lead = (z) => z * 0.14;
    let sizes = lines.map((ln) => F.fitSize(ln, { font: FD, maxWidth: colW, maxSize: Hh * (wide ? 0.19 : lines.length === 1 ? 0.32 : 0.21), tracking: 2 }));
    const tot = () => sizes.reduce((p, z, i) => p + capH(z) + (i ? lead(z) : 0), 0), cap = Hh * (wide ? 0.46 : Hh / W > 1.5 ? 0.36 : 0.42);
    if (tot() > cap) sizes = sizes.map((z) => (z * cap) / tot());
    sizes = sizes.map(Math.round);
    const eyeH = t.eyebrow ? Hh * 0.045 : 0;
    let y = wide ? Hh * 0.46 - (eyeH + tot() + Hh * 0.2) / 2 + eyeH : Hh * 0.075 + eyeH;
    const boxes = lines.map((ln, i) => { if (i) y += lead(sizes[i]); const z = sizes[i], w = Math.min(colW, textWidth(F, ln, FD, z, 400, 2)), top = y; y += capH(z);
      return { ln, size: z, top, cy: top + capH(z) / 2, h: capH(z), w, cx: wide ? col.x0 + w / 2 : W / 2, ty: wide ? top + capH(z) : top - F.measure('H', { font: FD, weight: WD, size: z }).capTop /* centred text: y that puts the cap top at 'top' */ }; });
    const headBottom = y;
    // the performer as large as possible while every headline line stays readable behind them (≤ 28 % of a line covered)
    const { decodeRgba } = await import('./sam-layers.mjs');
    const img = await decodeRgba(path.join(probe.dir, star.png), FFMPEG(), 100000), k = img.w / b.width;
    const cover = (p, bx) => { const cols = []; let c = 0, n = 0; const ox = p.x - p.width / 2, oy = p.y - (D.height * p.s) / 2, bh = bx.h;
      for (let xx = bx.cx - bx.w / 2; xx < bx.cx + bx.w / 2; xx += 4) { let cc = 0, nn = 0; for (let yy = bx.cy - bh / 2; yy < bx.cy + bh / 2; yy += 4) { nn++;
        const ix = Math.floor(((xx - ox) / p.s - b.x) * k), iy = Math.floor(((yy - oy) / p.s - b.y) * k);
        if (ix >= 0 && iy >= 0 && ix < img.w && iy < img.h && img.rgba[(iy * img.w + ix) * 4 + 3] > 128) cc++; } cols.push(nn ? cc / nn : 0); }
      const win = Math.max(1, Math.round((bx.size * 0.92) / 4)); let worst = 0;
      for (let i = 0; i + win <= cols.length; i++) { let q = 0; for (let j = i; j < i + win; j++) q += cols[j]; worst = Math.max(worst, q / win); }
      return { line: cols.reduce((p, q) => p + q, 0) / (cols.length || 1), worst }; };
    // readable: at most a quarter of a line hidden, and never two neighbouring letters mostly gone
    const legible = (p) => boxes.every((bx) => { const r = cover(p, bx); return r.line <= 0.25 && r.worst <= 0.5; });
    let place = null;
    search: for (const f of both ? [1] : [1, 0.92, 0.84, 0.76, 0.68, 0.6]) for (const dy of cropB ? [0, 0.06, 0.12, 0.18, 0.24, 0.3].map((q) => q * Hh) : [0]) { const p = placeAt(sMax * f, dy); if (legible(p)) { place = p; break search; } }
    const front = !place; if (front) place = placeAt(sMax);
    const top = place.y + (b.y - D.height / 2) * place.s, cxStar = place.x + (b.x + b.width / 2 - D.width / 2) * place.s, wStar = b.width * place.s;
    add('tpl_background', { id: 'Backdrop', colors: [c.dark, '#000000'], kind: 'radial', centerX: Math.round((cxStar / W) * 100), centerY: 45, radius: 95 });
    // a second picture is a texture plate behind everything: duotone, soft, low
    if (a.files[1]) {
      add('tpl_import_layers', { file: a.files[1], mode: 'flat', prefix: 'Plate ', width: Math.max(W, (Hh * 16) / 9), x: W / 2, y: Hh / 2 });
      add('tpl_effect', { id: 'Plate Picture', type: 'gaussian-blur', params: { blurriness: 18 } });
      add('tpl_set', { id: 'Plate Picture', opacity: 28 });
      add('tpl_ken_burns', { id: 'Plate Picture', from: 1.04, to: 1.14, at: 0, duration });
      add('tpl_grade', { id: 'Plate Tone', look: 'duotone', amount: 70 });
    }
    add('tpl_shape', { id: 'Glow', shape: 'ellipse', x: cxStar, y: top + (bottomY - top) * 0.42, width: Math.min(W * 0.9, wStar * 1.4), height: (bottomY - top) * 0.95, fill: c.accent, opacity: 55 });
    add('tpl_effect', { id: 'Glow', type: 'gaussian-blur', params: { blurriness: Math.round(u * 0.16) } });
    if (t.eyebrow) { add('tpl_text', { id: 'Eyebrow', text: t.eyebrow.toUpperCase(), x: wide ? col.x0 + 4 : W / 2, y: boxes[0].top - Hh * 0.03, size: Math.round(u * 0.026), font: FT, weight: 700, color: c.light, tracking: 12, ...(wide ? { align: 'left' } : {}) }); add('tpl_animate', { id: 'Eyebrow', preset: 'fade_in', at: 0, duration: 0.6 }); }
    boxes.forEach((bx, i) => { const id = `Head ${i + 1}`;
      add('tpl_text', { id, text: bx.ln, x: wide ? col.x0 : W / 2, y: bx.ty, size: bx.size, font: FD, weight: WD, color: i === boxes.length - 1 && boxes.length > 1 ? c.accent : c.light, tracking: 2, ...(wide ? { align: 'left' } : {}) });
      add('tpl_fit_text', { id, maxWidth: colW, minSize: 40 });
      add('tpl_animate', { id, preset: 'slide_in', direction: 'down', distance: Math.round(Hh * 0.05), at: 0.15 + i * 0.12, duration: 0.7 });
      add('tpl_animate', { id, preset: 'fade_in', at: 0.15 + i * 0.12, duration: 0.45 }); });
    // the headliner: cut out, rises into place, then breathes
    add('tpl_import_layers', { file: a.files[0], mode: 'subject', only: [star.name], rename: { [star.name]: 'Star' }, width: place.width, x: place.x, y: place.y });
    add('tpl_style', { id: 'Star', style: 'shadow', color: '#000000', opacity: 0.55, distance: 0, size: 60 });
    const sy = place.y + (b.y + b.height / 2 - D.height / 2) * place.s;
    add('tpl_keys', { id: 'Star', prop: 'y', keys: [{ t: 0.35, value: sy + Hh * 0.1, easing: 'easeOut' }, { t: 1.5, value: sy, easing: 'linear' }, { t: duration, value: sy - Hh * 0.012 }] });
    add('tpl_animate', { id: 'Star', preset: 'fade_in', at: 0.35, duration: 0.6 });
    add('tpl_animate', { id: 'Glow', preset: 'fade_in', at: 0.2, duration: 1.2 });
    // no size keeps the headline readable behind the performer: it comes in front, with a soft shadow
    if (front) boxes.forEach((bx, i) => { add('tpl_order', { id: `Head ${i + 1}`, position: 'above', relativeTo: 'Star' }); add('tpl_style', { id: `Head ${i + 1}`, style: 'shadow', color: '#000000', opacity: 0.5, distance: 8, size: 30 }); });
    // the info: a soft dark floor, date + venue (under the headline column when wide), price sticker, lineup ticker
    const ix0 = wide ? col.x0 : W * 0.06, dateY = wide ? headBottom + Hh * 0.07 + u * 0.073 : Hh - tickH - u * 0.135, venueY = dateY + u * 0.06;
    if (!wide) { add('tpl_shape', { id: 'Floor', shape: 'ellipse', x: W * 0.3, y: Hh, width: W * 1.1, height: Hh * 0.42, fill: '#000000', opacity: 70 }); add('tpl_effect', { id: 'Floor', type: 'gaussian-blur', params: { blurriness: Math.round(u * 0.12) } }); }
    if (t.date) { add('tpl_text', { id: 'Date', text: t.date.toUpperCase(), x: ix0, y: dateY, size: F.fitSize(t.date.toUpperCase(), { font: FD, weight: WD, tracking: 2, maxSize: Math.round(u * 0.085), maxWidth: (wide ? colW : W * (t.price ? 0.6 : 0.88)) }) /* clear of the price sticker */, font: FD, weight: WD, color: c.light, tracking: 2, align: 'left' }); add('tpl_animate', { id: 'Date', preset: 'slide_in', direction: 'left', distance: 60, at: 1.3, duration: 0.6 }); }
    if (t.place) { add('tpl_text', { id: 'Venue', text: [t.place, t.region].filter(Boolean).join('  ·  ').toUpperCase(), x: ix0 + 2, y: venueY, size: Math.round(u * 0.024), font: FT, weight: 700, color: c.light, tracking: 6, align: 'left' }); add('tpl_animate', { id: 'Venue', preset: 'fade_in', at: 1.6, duration: 0.6 }); }
    if (t.price) { const r = u * 0.17, px = wide && side === 'left' ? col.x1 - r * 0.6 : W - r * 0.72, py = wide ? Hh - tickH - r * 0.75 : dateY - u * 0.01;
      add('tpl_badge', { id: 'Price', kind: 'starburst', x: px, y: py, width: r, height: r, color: c.accent, text: t.price.toUpperCase(), textColor: c.dark, size: Math.round(r * 0.2), weight: 800, rotation: -12, start: 1.8, end: duration });
      add('tpl_animate', { id: 'Price', preset: 'pop_in', at: 1.8, duration: 0.5 }); add('tpl_animate', { id: 'Price', preset: 'wiggle_rotate', amount: 4, at: 2.4, duration: duration - 2.4 }); }
    if (tickH) add('tpl_ticker', { id: 'Lineup', items: a.items.map((x) => x.toUpperCase()), y: Hh - tickH / 2, height: tickH, speed: Math.round(W * 0.09), bar: c.accent, color: c.dark, size: Math.round(tickH * 0.42) });
    add('tpl_overlay', { id: 'Grain', kind: 'grain', amount: 14 }); add('tpl_overlay', { id: 'Vignette', kind: 'vignette', amount: 30 });
  } else if (a.kind === 'action_reel') {
    // An edit on a beat grid: every shot moves, cuts land on beats, sound on the hits.
    const clips = (a.clips ?? []).map((c) => (typeof c === 'string' ? { file: c, in: 0 } : c)), n = clips.length;
    if (n < 2) throw new Error('action_reel needs `clips`: at least 2 video files (4–8 reads best).');
    // the beat: the music's own (Premation's analysis), else bpm; a 32-beat edit placed on the track's strongest stretch
    let B = 60 / (a.bpm ?? 120); const vertical = Hh > W, u = Math.min(W, Hh);
    if (a.music) { await direct(a, 30, 'probe'); const src = await musicSource(path.basename(a.music));
      if ((src?.tempoConfidence ?? 0) >= 0.25 && src.beats?.length > 8) { B = (src.beats[src.beats.length - 1] - src.beats[0]) / (src.beats.length - 1); if (B < 0.36) B *= 2; } }
    duration = duration ?? +(32 * B).toFixed(3);
    const { D, plan, R: Rd } = await direct(a, duration, clips.map((c) => path.basename(c.file)).join('|')), dcuts = [];
    // the footage in the pack: what is missing is imported in ONE call (Premation asks the user to Allow it)
    const have = new Set((json(await call('list_assets')).assets ?? []).flatMap((x) => [x.name, x.name.replace(/\.[^.]+$/, '')]));
    const missing = [...new Set(clips.map((c) => c.file).filter((f) => !have.has(path.basename(f)) && !have.has(path.basename(f).replace(/\.[^.]+$/, ''))))];
    let footage = true;
    if (missing.length) { try { await H.tpl_import({ paths: missing }); } catch (e) { footage = false; note = ` Footage NOT in the pack (${String(e.message).split('.')[0]}): the clip slots are empty fields "Clip 1…${n}" — import the clips (the user allows it in Premation) and run this again, or fill the fields.`; } }
    const base = [], mattes = [], fx = [], gfx = [], snd = [], uses = new Array(n).fill(0), PH = ['#1E2A38', '#2B1E38', '#1E3830', '#38301E'];
    const B_ = (x) => +(x * B).toFixed(3);
    // one shot = one media slot playing clip i from its next unused moment, with a slow push so it never sits still
    // each shot starts on its clip's busiest moment that this edit has not used yet (motion energy, tpl_read_video);
    // a clip given as {file, in} keeps its in-point
    const { bestWindow } = await import('./video-read.mjs'), usedW = clips.map(() => []);
    const vinfo = []; for (const c of clips) { try { vinfo.push(await videoInfo(c.file)); } catch { vinfo.push(null); } } // Premation's analyse_video
    const pick = (i, len) => { const k = i % n, c = clips[k]; let s0;
      if (c.in !== undefined || !vinfo[k]) s0 = (c.in ?? 0) + uses[k] * 3.3; else s0 = bestWindow(vinfo[k], len, usedW[k]);
      usedW[k].push([s0, s0 + len]); return +s0.toFixed(2); };
    const shot = (k, i, t0, t1, box = {}) => {
      const c = clips[i % n], inPt = pick(i, t1 - t0), use = uses[i % n]++, id = `Shot ${k}`;
      base.push(['tpl_media_slot', { id, x: box.x ?? W / 2, y: box.y ?? Hh / 2, width: box.w ?? W, height: box.h ?? Hh, fit: 'cover', label: use ? `Clip ${(i % n) + 1} · shot ${k}` : `Clip ${(i % n) + 1}`,
        ...(footage ? { media: path.basename(c.file), in: inPt } : { placeholder: PH[k % PH.length] }), start: t0, end: t1 }]);
      // push in or pull out, harder when the music is: never the same Ken Burns on every shot
      { const e = plan.energyAt(t0), amp = 0.06 + e * 0.1, inward = Rd.next() < 0.5; base.push(['tpl_ken_burns', { id, from: box.from ?? +(inward ? 1.02 : 1.02 + amp).toFixed(3), to: box.to ?? +(inward ? 1.02 + amp : 1.02).toFixed(3), panX: +((Rd.next() - 0.5) * W * 0.04).toFixed(1), at: t0, duration: t1 - t0 }]); }
      return { id, inPt };
    };
    // a cut handed to the director: it picks the transition and its sound from the music there
    const whoosh = (t) => dcuts.push(+t.toFixed(3));
    const caption = (k, text, t0, t1) => { if (!text) return; const x0 = Math.max(u * 0.06, W * 0.052), yb = Hh - u * 0.08; /* inside the 5 % safe zone on any frame */
      gfx.push(['tpl_shape', { id: `Cap ${k} bar`, shape: 'rect', x: x0 + 4, y: yb - u * 0.028, width: 8, height: u * 0.07, fill: c.accent, start: t0, end: t1 }]);
      gfx.push(['tpl_text', { id: `Cap ${k}`, text: text.toUpperCase(), x: x0 + 22, y: yb, size: Math.round(u * 0.052), font: FD, weight: WD, color: '#FFFFFF', tracking: 3, align: 'left', start: t0, end: t1 }]);
      gfx.push(['tpl_style', { id: `Cap ${k}`, style: 'shadow', color: '#000000', opacity: 0.5, distance: 3, size: 14 }]);
      gfx.push(['tpl_animate', { id: `Cap ${k}`, preset: 'slide_in', direction: 'left', distance: 50, at: t0 + 0.08, duration: 0.35 }]);
      gfx.push(['tpl_animate', { id: `Cap ${k} bar`, preset: 'grow_y', at: t0, duration: 0.25 }]); };
    const it = a.items ?? [];
    // 0–4: cold open on the first clip, the hook punches in on the beat
    shot(1, 0, 0, B_(4), { from: 1.12, to: 1.0 });
    fx.push(['tpl_flash', { id: 'Hit 0', at: 0, duration: 0.3, color: '#FFFFFF', peak: 70 }]); snd.push(['tpl_sfx', { sound: 'sfx-impact', at: 0, level: -10 }]);
    if (t.eyebrow) { gfx.push(['tpl_text', { id: 'Hook', text: t.eyebrow.toUpperCase(), x: W / 2, y: Hh * 0.55, size: Math.round(u * 0.2), font: FD, weight: WD, color: '#FFFFFF', tracking: 4, start: B_(1), end: B_(3.6) }]);
      gfx.push(['tpl_fit_text', { id: 'Hook', maxWidth: W * 0.86, minSize: 60 }]); gfx.push(['tpl_style', { id: 'Hook', style: 'shadow', color: '#000000', opacity: 0.45, distance: 6, size: 30 }]);
      gfx.push(['tpl_animate', { id: 'Hook', preset: 'zoom_in', at: B_(1), duration: 0.25, from: 2.2 }]); gfx.push(['tpl_animate', { id: 'Hook', preset: 'fade_out', at: B_(3.3), duration: 0.15 }]);
      snd.push(['tpl_sfx', { sound: 'sfx-thud', at: B_(1) }]); }
    // 4–8: quick cuts — 2 beats, 1, 1 — whip, flash, glitch
    shot(2, 1, B_(4), B_(6)); caption(2, it[1], B_(4), B_(6));
    shot(3, 2, B_(6), B_(7), { from: 1.0, to: 1.08 }); shot(4, 3, B_(7), B_(8), { from: 1.15, to: 1.05 });
    whoosh(B_(4)); whoosh(B_(6)); whoosh(B_(7));
    // 8–12: the title as a window onto the footage, then the camera flies through the letters into the shot
    const mi = 4 % n, mc = clips[mi], min = pick(mi, 8 * B), muse = uses[mi]++, mt = (t.title ?? 'SEND IT').toUpperCase();
    // a vertical frame stacks the title's words, so the window onto the footage fills the frame instead of a thin strip
    const wl = vertical && mt.includes(' ') ? mt.split(/\s+/) : [mt], wlong = Math.max(...wl.map((x) => x.length));
    mattes.push(['tpl_text_media', { id: 'Window', text: wl.join('\n'), size: Math.min(Math.round(u * (vertical ? 0.5 : 0.42)), ...wl.map((x) => F.fitSize(x, { font: FD, maxWidth: W * 0.86 })), Math.round((Hh * 0.8) / (wl.length * 1.05))), /* each word measured in Anton */ font: FD, weight: WD, placeholder: c.accent, label: `Clip ${mi + 1} · title`, start: B_(8), end: B_(12), ...(footage ? { media: path.basename(mc.file), in: min } : {}) }]);
    for (const m of ['Window matte 1', 'Window matte 2']) mattes.push(['tpl_keys', { id: m, prop: 'scale', keys: [{ t: B_(8), value: 0.7, easing: 'overshoot' }, { t: B_(8) + 0.35, value: 1, easing: 'linear' }, { t: B_(11), value: 1.12, easing: 'easeIn' }, { t: B_(12), value: 22 }] }]);
    fx.push(['tpl_flash', { id: 'Hit 2', at: B_(8), duration: 0.18, color: c.accent, peak: 70 }]); if (!a.music || plan.drop != null) snd.push(['tpl_sfx', { sound: 'sfx-riser', at: B_(9.6), level: -12 }]);
    // 12–16: the same clip continues full frame (the letters opened onto it), on the drop
    const s5 = clips[mi]; base.push(['tpl_media_slot', { id: 'Shot 5', x: W / 2, y: Hh / 2, width: W, height: Hh, fit: 'cover', label: `Clip ${mi + 1} · shot 5`, ...(footage ? { media: path.basename(s5.file), in: +(min + 4 * B).toFixed(2) } : { placeholder: PH[1] }), start: B_(12), end: B_(16) }]);
    base.push(['tpl_ken_burns', { id: 'Shot 5', from: 1.18, to: 1.04, at: B_(12), duration: 4 * B }]);
    fx.push(['tpl_screen_shake', { id: 'Shake 1', at: B_(12), duration: 0.5, amount: Math.round(u * 0.02) }]); snd.push(['tpl_sfx', { sound: 'sfx-boom', at: B_(12), level: +(-16 + plan.energyAt(B_(12)) * 8).toFixed(1) }]);
    caption(5, it[4 % Math.max(1, it.length)] && it[4], B_(12.5), B_(16));
    // 16–20: two clips at once — side by side (stacked on a vertical frame), sliding in from opposite sides
    const half = vertical ? { w: W, h: Hh / 2 } : { w: W / 2, h: Hh };
    const L = shot(6, 5, B_(16), B_(20), { x: vertical ? W / 2 : W / 4, y: vertical ? Hh / 4 : Hh / 2, ...half }), R = shot(7, 6, B_(16), B_(20), { x: vertical ? W / 2 : (W * 3) / 4, y: vertical ? (Hh * 3) / 4 : Hh / 2, ...half });
    if (vertical) { base.push(['tpl_keys', { id: L.id, prop: 'x', keys: [{ t: B_(16), value: -W / 2, easing: 'easeOut' }, { t: B_(16) + 0.35, value: W / 2 }] }]); base.push(['tpl_keys', { id: R.id, prop: 'x', keys: [{ t: B_(16), value: W * 1.5, easing: 'easeOut' }, { t: B_(16) + 0.35, value: W / 2 }] }]); }
    else { base.push(['tpl_keys', { id: L.id, prop: 'y', keys: [{ t: B_(16), value: -Hh / 2, easing: 'easeOut' }, { t: B_(16) + 0.35, value: Hh / 2 }] }]); base.push(['tpl_keys', { id: R.id, prop: 'y', keys: [{ t: B_(16), value: Hh * 1.5, easing: 'easeOut' }, { t: B_(16) + 0.35, value: Hh / 2 }] }]); }
    gfx.push(['tpl_shape', { id: 'Split line', shape: 'rect', x: W / 2, y: Hh / 2, width: vertical ? W : 10, height: vertical ? 10 : Hh, fill: c.accent, start: B_(16), end: B_(20) }]);
    gfx.push(['tpl_animate', { id: 'Split line', preset: vertical ? 'grow_x' : 'grow_y', at: B_(16) + 0.2, duration: 0.3 }]); whoosh(B_(16));
    // 20–24: the athlete (a photo, cut out) over blurred footage, with the stat counting up
    shot(8, 7, B_(20), B_(24), { from: 1.1, to: 1.2 });
    base.push(['tpl_effect', { id: 'Shot 8', type: 'gaussian-blur', params: { blurriness: 22 } }]);
    base.push(['tpl_shape', { id: 'Shade', shape: 'rect', x: W / 2, y: Hh / 2, width: W, height: Hh, fill: '#000000', opacity: 45, start: B_(20), end: B_(24) }]);
    if (a.files?.[0]) {
      const probe = await photoLayout(a.files[0], 'subject', W, Hh, { width: W, x: W / 2, y: Hh / 2 });
      // the athlete: the nearest subject that does not span the frame (a crowd strip does), with what overlaps it at
      // a similar depth (the bike under the rider) — grouped as one "Athlete"
      const D = probe.doc, subs = D.layers.filter((l) => l.name !== 'Background' && l.bbox.width < D.width * 0.85);
      const lead = [...subs].sort((p, q) => (q.depth ?? 0) - (p.depth ?? 0))[0];
      const ov = (p, q) => { const w = Math.min(p.x + p.width, q.x + q.width) - Math.max(p.x, q.x), h = Math.min(p.y + p.height, q.y + q.height) - Math.max(p.y, q.y); return w > 0 && h > 0 ? (w * h) / (q.width * q.height) : 0; };
      const parts = lead ? subs.filter((l) => l === lead || (ov(lead.bbox, l.bbox) > 0.3 && Math.abs((l.depth ?? 0) - (lead.depth ?? 0)) < 0.25)) : [];
      if (parts.length) { const x0 = Math.min(...parts.map((l) => l.bbox.x)), y0 = Math.min(...parts.map((l) => l.bbox.y)), b = { x: x0, y: y0, width: Math.max(...parts.map((l) => l.bbox.x + l.bbox.width)) - x0, height: Math.max(...parts.map((l) => l.bbox.y + l.bbox.height)) - y0 };
        const reg = vertical ? { x0: W * 0.08, x1: W * 0.92, y0: Hh * 0.36, y1: Hh * 0.98 } : { x0: W * 0.44, x1: W * 0.97, y0: Hh * 0.06, y1: Hh * 0.98 };
        const s = Math.min((reg.x1 - reg.x0) / b.width, (reg.y1 - reg.y0) / b.height);
        const px = (reg.x0 + reg.x1) / 2, py = reg.y1 - (b.height * s) / 2; // the athlete's own centre, standing on the region's bottom
        const names = Object.fromEntries(parts.map((l, k) => [l.name, `Athlete ${k + 1}`]));
        base.push(['tpl_import_layers', { file: a.files[0], mode: 'subject', only: parts.map((l) => l.name), rename: names, width: D.width * s, x: px - (b.x + b.width / 2 - D.width / 2) * s, y: py - (b.y + b.height / 2 - D.height / 2) * s, start: B_(20), end: B_(24) }]);
        for (const id of Object.values(names)) base.push(['tpl_style', { id, style: 'shadow', color: '#000000', opacity: 0.6, distance: 0, size: 50 }]);
        base.push(['tpl_group', { id: 'Athlete', children: Object.values(names), x: px, y: py }]);
        base.push(['tpl_keys', { id: 'Athlete', prop: vertical ? 'y' : 'x', keys: [{ t: B_(20), value: (vertical ? py : px) + (vertical ? Hh : W) * 0.5, easing: 'easeOut' }, { t: B_(20) + 0.4, value: vertical ? py : px, easing: 'linear' }, { t: B_(24), value: (vertical ? py : px) - u * 0.03 }] }]);
        fx.push(['tpl_screen_shake', { id: 'Shake 2', at: B_(20) + 0.38, duration: 0.4, amount: Math.round(u * 0.015) }]); snd.push(['tpl_sfx', { sound: 'sfx-impact', at: B_(20) + 0.36 }]); }
    }
    if (t.stat) { const sx = vertical ? W / 2 : W * 0.24, sy = vertical ? Hh * 0.2 : Hh * 0.47, num = parseFloat(String(t.stat).replace(/[^\d.]/g, '')) || 0;
      gfx.push(['tpl_counter', { id: 'Stat', from: 0, to: num, x: sx, y: sy, at: B_(20.5), duration: 1.4, size: Math.round(u * 0.3), font: FD, color: '#FFFFFF', decimals: String(t.stat).includes('.') ? 1 : 0, start: B_(20), end: B_(24) }]);
      if (t.statLabel) { gfx.push(['tpl_text', { id: 'Stat label', text: t.statLabel.toUpperCase(), x: sx, y: sy + u * 0.2, size: Math.round(u * 0.046), font: FT, weight: 800, color: c.accent, tracking: 10, start: B_(20), end: B_(24) }]); gfx.push(['tpl_animate', { id: 'Stat label', preset: 'fade_in', at: B_(21), duration: 0.4 }]); }
      for (let q = 0; q < 6; q++) snd.push(['tpl_sfx', { sound: 'sfx-tick', at: B_(20.5) + q * 0.22, level: -8 }]); }
    whoosh(B_(20));
    // 24–28: the burst — four one-beat cuts, each hit different
    for (let q = 0; q < 4; q++) { const t0 = B_(24 + q); shot(9 + q, 8 + q, t0, t0 + B, { from: q % 2 ? 1.2 : 1.0, to: q % 2 ? 1.05 : 1.15 });
      whoosh(t0); }
    // 28–32: end card over the opening clip, darkened, on the sub drop
    shot(13, 0, B_(28), duration, { from: 1.0, to: 1.1 });
    base.push(['tpl_shape', { id: 'End shade', shape: 'rect', x: W / 2, y: Hh / 2, width: W, height: Hh, fill: c.dark, opacity: 62, start: B_(28), end: duration }]);
    base.push(['tpl_animate', { id: 'End shade', preset: 'fade_in', at: B_(28), duration: 0.3 }]);
    fx.push(['tpl_flash', { id: 'Hit end', at: B_(28), duration: 0.3, color: c.accent, peak: 60 }]); snd.push(['tpl_sfx', { sound: 'sfx-subdrop', at: B_(28) }]);
    const ey = Hh * 0.47;
    gfx.push(['tpl_text', { id: 'End title', text: mt, x: W / 2, y: ey, size: F.fitSize(mt, { font: FD, maxWidth: W * 0.86, maxSize: u * 0.26, tracking: 4 }), font: FD, weight: WD, color: '#FFFFFF', tracking: 4, start: B_(28), end: duration }]);
    gfx.push(['tpl_fit_text', { id: 'End title', maxWidth: W * 0.86, minSize: 60 }]); gfx.push(['tpl_text_fx', { id: 'End title', effect: 'tracking_in', at: B_(28), duration: 0.8, amount: 120 }]); gfx.push(['tpl_animate', { id: 'End title', preset: 'fade_in', at: B_(28), duration: 0.3 }]);
    if (t.subtitle) { gfx.push(['tpl_text', { id: 'End kicker', text: t.subtitle.toUpperCase(), x: W / 2, y: ey - u * 0.2, size: Math.round(u * 0.03), font: FT, weight: 800, color: c.accent, tracking: 14, start: B_(28), end: duration }]); gfx.push(['tpl_animate', { id: 'End kicker', preset: 'fade_in', at: B_(28.5), duration: 0.4 }]); }
    const info = [t.date, t.place].filter(Boolean).join('  ·  ');
    if (info) { gfx.push(['tpl_text', { id: 'End info', text: info.toUpperCase(), x: W / 2, y: ey + u * 0.1, size: Math.round(u * 0.034), font: FT, weight: 700, color: '#FFFFFF', tracking: 8, start: B_(28), end: duration }]); gfx.push(['tpl_animate', { id: 'End info', preset: 'slide_in', direction: 'down', distance: 30, at: B_(29), duration: 0.4 }]); }
    if (t.cta) { gfx.push(['tpl_badge', { id: 'End cta', kind: 'pill', x: W / 2, y: ey + u * 0.22, width: Math.max(u * 0.3, textWidth(F, t.cta.toUpperCase(), 'Inter', Math.round(u * 0.03), 800) + u * 0.08), height: u * 0.075, color: c.accent, text: t.cta.toUpperCase(), textColor: c.dark, size: Math.round(u * 0.03), weight: 800, start: B_(29.5), end: duration }]); gfx.push(['tpl_animate', { id: 'End cta', preset: 'pop_in', at: B_(29.5), duration: 0.35 }]); snd.push(['tpl_sfx', { sound: 'sfx-pop', at: B_(29.5) }]); }
    for (const [tool, args] of [...base, ...mattes, ...fx, ...gfx]) add(tool, args);
    add('tpl_overlay', { id: 'Grain', kind: 'grain', amount: 10 }); add('tpl_overlay', { id: 'Vignette', kind: 'vignette', amount: 28 });
    // the director's transitions + sounds on every cut, its camera hits on the hook, the quick cuts and the burst
    const reelHits = applyTransitions((tool, args) => add(tool, args), D.transitions(plan, dcuts, Rd), { accent: c.accent, light: '#FFFFFF', palette: [c.accent, '#FFFFFF'] });
    for (const [s0, s1] of [[0, B_(4)], [B_(4), B_(8)], [B_(24), B_(28)]]) for (const [j, h] of D.cameraHits(plan, s0, s1, Rd).entries()) add('tpl_cam', { id: `Hit ${s0.toFixed(1)}-${j + 1}`, move: h.move, at: h.at, duration: h.duration, intensity: h.intensity });
    for (const [tool, args] of snd) add(tool, args);
    if (a.music) add('tpl_music', { id: 'Music', media: path.basename(a.music), at: 0, in: plan.musicIn, duration, level: -3, fadeIn: 0.1, fadeOut: 1.5, analyse: false, duck: [...reelHits, B_(12), B_(28)] });
  } else if (a.kind === 'image_story') {
    // ONE picture → a film. Everything is decided by the director from the picture and the music: where the sections
    // fall (phrases, the drop), how long shots last (energy), each shot's camera move (its subject's shape), each cut's
    // transition and sound (the music there), the grade and every colour (the picture's palette).
    duration = duration ?? 30;
    const file = a.files[0], u = Math.min(W, Hh), T = duration, r3 = (x) => +(+x).toFixed(3);
    const { D, plan, R } = await direct(a, T, path.basename(file));
    const probe = await photoLayout(file, 'subject', W, Hh, { width: W, x: W / 2, y: Hh / 2 }), Doc = probe.doc, Dw = Doc.width, Dh = Doc.height;
    const pal = await D.paletteOf(file), painting = /painting|drawing|illustration|artwork|sketch/i.test(Doc.caption ?? '') || /^art-/.test(path.basename(file));
    const grade = a.look ? { look: a.look, amount: 20 } : D.gradeFor(pal, { kind: painting ? 'painting' : 'photo' });
    const accent = a.colors?.accent ?? pal.accent;
    const S = Object.fromEntries(D.sections(plan, [{ id: 'open', w: 1.2 }, { id: 'tour', w: 5 }, { id: 'depth', w: 2.4, onDrop: true }, { id: 'light', w: 1.4 }, { id: 'end', w: 1.4 }]).map((s) => [s.id, s]));
    // the camera null, its framing (an image point at the frame centre at zoom z, never past the picture's edge), its resolution limit
    const k0 = Math.max(W / Dw, Hh / Dh), zmax = Math.max(1.15, Math.min(2.4, 1 / (0.7 * k0)));
    const frame = (cx, cy, z) => { const hx = (Dw * k0 * z) / 2, hy = (Dh * k0 * z) / 2;
      return { x: r3(Math.min(hx, Math.max(W - hx, W / 2 - (cx - Dw / 2) * k0 * z))), y: r3(Math.min(hy, Math.max(Hh - hy, Hh / 2 - (cy - Dh / 2) * k0 * z))), z: r3(z) }; };
    // detail shots: named things, then cut-out subjects, then textured regions (edge energy ≥ 60 % of the picture's)
    const sharp = (await import('sharp')).default, area = Dw * Dh;
    const edgeOf = async (b) => { try { const left = Math.max(0, Math.round(b.x)), top = Math.max(0, Math.round(b.y));
      const crop = await sharp(file, { limitInputPixels: false }).extract({ left, top, width: Math.max(8, Math.min(Dw - left, Math.round(b.width))), height: Math.max(8, Math.min(Dh - top, Math.round(b.height))) }).toBuffer();
      return (await sharp(crop).greyscale().resize(256).convolve({ width: 3, height: 3, kernel: [0, 1, 0, 1, -4, 1, 0, 1, 0], scale: 1, offset: 128 }).stats()).channels[0].stdev; } catch { return 0; } };
    const edge0 = await edgeOf({ x: 0, y: 0, width: Dw, height: Dh });
    const iou = (p, q) => { const w = Math.min(p.x + p.width, q.x + q.width) - Math.max(p.x, q.x), h = Math.min(p.y + p.height, q.y + q.height) - Math.max(p.y, q.y); return w > 0 && h > 0 ? (w * h) / Math.min(p.width * p.height, q.width * q.height) : 0; };
    const cands = [];
    const push = async (label, b) => { const ar = (b.width * b.height) / area; if (ar < 0.004 || ar > 0.55) return; if (0.8 * Math.min(W / (b.width * k0), Hh / (b.height * k0)) < 1.15) return;
      if (cands.some((c) => iou(c.b, b) > 0.5)) return; if ((await edgeOf(b)) < 0.6 * edge0) return; cands.push({ label, b }); };
    for (const o of [...(Doc.objects ?? [])].sort((p, q) => q.bbox.width * q.bbox.height - p.bbox.width * p.bbox.height)) await push(o.label, o.bbox);
    for (const l of Doc.layers.filter((x) => x.name !== 'Background')) await push(l.name.replace(/\s*\d+$/, '').toLowerCase(), l.bbox);
    for (const [fx, fy] of [[0.25, 0.4], [0.75, 0.4], [0.5, 0.65], [0.3, 0.7], [0.7, 0.7]]) if (cands.length < 6) await push('', { x: Dw * (fx - 0.2), y: Dh * (fy - 0.2), width: Dw * 0.4, height: Dh * 0.4 });
    const shots = []; for (const c of cands) { const cx = c.b.x + c.b.width / 2, cy = c.b.y + c.b.height / 2; if (shots.every((s) => Math.hypot(s.cx - cx, s.cy - cy) > 0.12 * Math.hypot(Dw, Dh))) shots.push({ ...c, cx, cy }); if (shots.length === 7) break; }
    for (const fx of [0.38, 0.62, 0.5]) if (shots.length < 3) shots.push({ label: '', cx: Dw * fx, cy: Dh * 0.5, b: { x: Dw * (fx - 0.35), y: Dh * 0.15, width: Dw * 0.7, height: Dh * 0.7 } });
    // a name only once: the second "fruit" gets no tag
    const seen = new Set(); for (const s of shots) { if (s.label && seen.has(s.label)) s.label = ''; else if (s.label) seen.add(s.label); }
    // ── the camera: keys on a null that carries the picture and its annotations
    const camKeys = { x: [], y: [], scale: [] }, key = (t, f, easing) => { camKeys.x.push({ t: r3(t), value: f.x, easing }); camKeys.y.push({ t: r3(t), value: f.y, easing }); camKeys.scale.push({ t: r3(t), value: f.z, easing }); };
    add('tpl_background', { id: 'Black', colors: ['#000000'] });
    add('tpl_import_layers', { file, mode: 'flat', width: r3(Dw * k0), x: W / 2, y: Hh / 2 });
    const annot = [], planned = [], hist = [];
    // open: the whole picture, a reveal chosen by the music (iris when it is calm, a fast push when it is not)
    const eOpen = plan.energyAt(0.5);
    key(0, frame(Dw / 2, Dh / 2, eOpen > 0.6 ? 1.18 : 1.0), eOpen > 0.6 ? 'easeOut' : 'linear'); key(S.open.t1 - 0.02, frame(Dw / 2, Dh / 2, eOpen > 0.6 ? 1.0 : 1.08), 'hold');
    if (eOpen <= 0.6) add('tpl_reveal', { id: 'Picture', style: R.pick(['iris', 'wipe_right', 'wipe_up']), at: 0, duration: r3(Math.min(1.4, S.open.t1 * 0.6)), feather: 40 });
    // tour: cut grid by energy, one shot per cut, a move per shot by its subject and the music
    const cuts = D.cutGrid(plan, S.tour.t0, S.tour.t1, { max: shots.length, min: Math.min(3, shots.length) });
    cuts.forEach((t0, i) => {
      const t1 = i === cuts.length - 1 ? S.tour.t1 : cuts[i + 1], s = shots[i % shots.length];
      const z = Math.min(zmax, Math.max(1.15, 0.8 * Math.min(W / (s.b.width * k0), Hh / (s.b.height * k0))));
      const mv0 = D.cameraMove(plan, t0, s.b, R, hist), { f0, f1, mv, travel } = D.framings(mv0, s, z, frame, { Dw, minPx: 40 });
      hist.push(mv.move); planned.push({ move: mv.move, travel, fixed: mv.fixed });
      key(t0, f0, mv.ease); key(t1 - 0.02, f1, 'hold');
      if (s.label) {
        // focus brackets on the subject (in picture pixels, so they ride the camera) and its name, in the accent
        const pad = Math.min(s.b.width, s.b.height) * 0.08, bx = s.b.x - pad, by = s.b.y - pad, bw = s.b.width + pad * 2, bh = s.b.height + pad * 2, L = Math.min(bw, bh) * 0.2, sw = 5 / (k0 * z);
        const dd = `M${bx} ${by + L} V${by} H${bx + L} M${bx + bw - L} ${by} H${bx + bw} V${by + L} M${bx + bw} ${by + bh - L} V${by + bh} H${bx + bw - L} M${bx + L} ${by + bh} H${bx} V${by + bh - L}`;
        add('tpl_path', { id: `Focus ${i + 1}`, paths: [{ d: dd, fill: 'none', stroke: '#FFFFFF', strokeWidth: r3(sw), cap: 'square' }], box: [r3(bx - sw), r3(by - sw), r3(bw + 2 * sw), r3(bh + 2 * sw)], x: r3(W / 2 - (Dw * k0) / 2), y: r3(Hh / 2 - (Dh * k0) / 2), scale: r3(k0), start: r3(t0 + 0.12), end: r3(t1) });
        add('tpl_animate', { id: `Focus ${i + 1}`, preset: 'zoom_in', at: r3(t0 + 0.12), duration: 0.3, from: 1.25 });
        add('tpl_text', { id: `Tag ${i + 1}`, text: s.label.toUpperCase(), x: r3(W / 2 + (bx - Dw / 2) * k0), y: r3(Hh / 2 + (by - Dh / 2) * k0 - 18 / z), size: r3(40 / z), font: FT, weight: 700, color: '#FFFFFF', tracking: 4, align: 'left', start: r3(t0 + 0.2), end: r3(t1) });
        add('tpl_style', { id: `Tag ${i + 1}`, style: 'shadow', color: '#000000', opacity: 0.6, distance: 0, size: 12 });
        add('tpl_text_fx', { id: `Tag ${i + 1}`, effect: R.pick(['scramble', 'tracking_in', 'blur_in']), at: r3(t0 + 0.2), duration: 0.5 });
        annot.push(`Focus ${i + 1}`, `Tag ${i + 1}`);
      }
    });
    key(S.tour.t1, frame(Dw / 2, Dh / 2, 1.0), 'hold');
    // light: the whole picture drifting the way the light falls; end: a pull back under the title
    const dirL = R.next() < 0.5 ? -1 : 1;
    key(S.light.t0, frame(Dw * (0.5 - 0.05 * dirL), Dh / 2, 1.12), 'easeInOut'); key(S.light.t1 - 0.02, frame(Dw * (0.5 + 0.05 * dirL), Dh / 2, 1.06), 'hold');
    key(S.end.t0, frame(Dw / 2, Dh / 2, 1.12), 'easeOut'); key(T, frame(Dw / 2, Dh / 2, 1.0), 'linear');
    add('tpl_group', { id: 'Cam', children: ['Picture', ...annot], x: W / 2, y: Hh / 2 });
    for (const p of ['x', 'y', 'scale']) add('tpl_keys', { id: 'Cam', prop: p, keys: camKeys[p] });
    // colour on the music: the measured grade, held back before the drop and full after it
    if (grade.look !== 'none') { add('tpl_grade', { id: 'Look', look: grade.look, amount: r3(grade.amount * 0.6), start: 0, end: S.depth.t0 }); add('tpl_grade', { id: 'Look drop', look: grade.look, amount: r3(grade.amount * 1.2), start: S.depth.t0, end: T }); }
    const trans = D.transitions(plan, [...cuts.slice(1), S.depth.t0, S.light.t0, S.end.t0], R);
    const hitTimes = applyTransitions(add, trans, pal);
    for (const [j, h] of D.cameraHits(plan, S.tour.t0, S.tour.t1, R).entries()) add('tpl_cam', { id: `Hit ${j + 1}`, move: h.move, at: h.at, duration: h.duration, intensity: h.intensity });
    // ── depth: the subject cut out over its inpainted plate, the title between them, everything alive
    const subs = Doc.layers.filter((l) => l.name !== 'Background' && l.depth != null).sort((p, q) => q.depth - p.depth), lead = subs[0], bgl = Doc.layers.find((l) => l.name === 'Background');
    const title = (t.title ?? Doc.caption?.replace(/\.$/, '') ?? 'Untitled').toUpperCase(), font = a.font ?? (painting ? FS : FD);
    const toImg = (x, y) => [Dw / 2 + (x - W / 2) / k0, Dh / 2 + (y - Hh / 2) / k0];
    const textColour = async (x, y, w, h) => { const [ix, iy] = toImg(x - w / 2, y - h / 2); return D.textOn(file, { x: ix, y: iy, width: w / k0, height: h / k0 }, pal); };
    if (lead) {
      const place = { width: r3(Dw * k0), x: W / 2, y: Hh / 2 };
      add('tpl_import_layers', { file, mode: 'subject', prefix: 'D ', ...place, start: S.depth.t0, end: S.depth.t1 });
      const spot = await titleSpot(probe, lead, W, Hh, title, Hh * 0.24, font), tsize = F.fitSize(title, { font, weight: painting ? WS : WD, maxWidth: W * 0.8, maxSize: Hh * (spot.front ? 0.14 : 0.24), tracking: 6 });
      const tc = await textColour(spot.x, spot.y, textWidth(F, title, font, tsize, painting ? WS : WD, 6), tsize);
      add('tpl_text', { id: 'Title', text: title, x: spot.x, y: spot.y, size: tsize, font, weight: painting ? WS : WD, color: tc.color, tracking: 6, start: S.depth.t0, end: S.depth.t1 });
      add('tpl_fit_text', { id: 'Title', maxWidth: W * 0.8, minSize: 60 });
      if (!spot.front) add('tpl_order', { id: 'Title', position: 'above', relativeTo: 'D Background' });
      if (spot.front || tc.scrim) add('tpl_style', { id: 'Title', style: 'shadow', color: '#000000', opacity: 0.55, distance: 6, size: 34 });
      const pdir = R.pick(['left', 'right']), e = plan.energyAt(S.depth.t0 + 0.5);
      add('tpl_parallax', { style: 'slide', direction: pdir, amount: r3(0.04 + e * 0.04), push: r3(0.06 + e * 0.06), at: S.depth.t0, duration: r3(S.depth.t1 - S.depth.t0), ...(spot.front ? {} : { insert: { Title: bgl ? ((bgl.depth ?? 0.1) + lead.depth) / 2 : 0.4 } }) });
      add('tpl_text_fx', { id: 'Title', effect: R.pick(['tracking_in', 'blur_in', 'words_in']), at: r3(S.depth.t0 + 0.1), duration: 1.2, amount: 80 });
      add('tpl_animate', { id: 'Title', preset: 'fade_in', at: r3(S.depth.t0 + 0.1), duration: 0.5 });
      // the picture comes alive: subjects rock and breathe at their own pace, harder when the music is
      subs.forEach((l, i) => { add('tpl_loop', { id: `D ${l.name}`, motion: 'sway', speed: r3(0.2 + 0.1 * (i % 3) + e * 0.2), amount: r3(2.2 + e * 2 - 0.4 * (i % 3)) }); });
      for (const [j, h] of D.cameraHits(plan, S.depth.t0, S.depth.t1, R).entries()) add('tpl_cam', { id: `Depth hit ${j + 1}`, move: h.move, at: h.at, duration: h.duration, intensity: h.intensity });
    }
    // ── light: a leak / glints / a flare that starts at the picture's brightest point
    const thumb = await sharp(file, { limitInputPixels: false }).greyscale().resize(16, 9, { fit: 'fill' }).raw().toBuffer();
    let bi = 0; for (let i = 1; i < thumb.length; i++) if (thumb[i] > thumb[bi]) bi = i;
    const bx0 = ((bi % 16) + 0.5) / 16 * W, by0 = (Math.floor(bi / 16) + 0.5) / 9 * Hh;
    if (pal.key > 0.22 || pal.warmth > 0.15) add('tpl_particles', { id: 'Glints', kind: 'sparkles', amount: r3(20 + plan.energyAt(S.light.t0) * 30), start: S.light.t0, end: S.light.t1 });
    else add('tpl_overlay', { id: 'Halation', kind: 'halation', amount: 30 });
    add('tpl_lens_flare', { id: 'Light', x: r3(bx0), y: r3(by0), toX: r3(W - bx0), toY: r3(by0 * 0.9 + Hh * 0.05), color: accent, brightness: 40, at: S.light.t0, duration: r3(S.light.t1 - S.light.t0) });
    if (t.subtitle) { const tc = await textColour(W / 2, Hh * 0.86, W * 0.7, u * 0.06);
      add('tpl_text', { id: 'Line', text: t.subtitle, x: W / 2, y: Hh * 0.86, size: Math.round(u * 0.05), font: a.font2 ?? FS, weight: 700, color: tc.color, start: r3(S.light.t0 + 0.2), end: S.light.t1 });
      add('tpl_style', { id: 'Line', style: 'shadow', color: '#000000', opacity: tc.scrim ? 0.75 : 0.45, distance: 0, size: 24 }); add('tpl_text_fx', { id: 'Line', effect: R.pick(['words_in', 'lines_in', 'blur_in']), at: r3(S.light.t0 + 0.2), duration: 0.8 }); }
    // a riser into the depth reveal when it sits on the music's drop, fitted to the time the tour leaves (short / standard / long)
    if (plan.drop != null && Math.abs(plan.drop - S.depth.t0) < plan.beat) { const rz = D.riserFor(S.depth.t0 - S.tour.t0); add('tpl_sfx', { sound: rz.sound, at: r3(Math.max(0, S.depth.t0 - rz.length)), level: -13 }); }
    // ── end card in the picture's own colours
    add('tpl_shape', { id: 'Shade', shape: 'rect', x: W / 2, y: Hh / 2, width: W, height: Hh, fill: pal.dark, opacity: 55, start: S.end.t0, end: T });
    add('tpl_animate', { id: 'Shade', preset: 'fade_in', at: S.end.t0, duration: 0.6 });
    add('tpl_text', { id: 'End title', text: title, x: W / 2, y: Hh * 0.5, size: Math.round(u * 0.16), font, weight: painting ? WS : WD, color: pal.light, tracking: 8, start: S.end.t0, end: T });
    add('tpl_fit_text', { id: 'End title', maxWidth: W * 0.84, minSize: 50 });
    add('tpl_text_fx', { id: 'End title', effect: R.pick(['tracking_in', 'blur_in']), at: S.end.t0, duration: 1.2, amount: 120 }); add('tpl_animate', { id: 'End title', preset: 'fade_in', at: S.end.t0, duration: 0.6 });
    if (t.eyebrow) { add('tpl_text', { id: 'End kicker', text: t.eyebrow.toUpperCase(), x: W / 2, y: Hh * 0.36, size: Math.round(u * 0.028), font: FT, weight: 700, color: accent, tracking: 12, start: S.end.t0, end: T }); add('tpl_animate', { id: 'End kicker', preset: 'fade_in', at: r3(S.end.t0 + 0.4), duration: 0.5 }); }
    if (t.place) { add('tpl_text', { id: 'End place', text: t.place.toUpperCase(), x: W / 2, y: Hh * 0.62, size: Math.round(u * 0.03), font: FT, weight: 600, color: pal.light, tracking: 10, start: S.end.t0, end: T }); add('tpl_animate', { id: 'End place', preset: 'slide_in', direction: 'down', distance: 24, at: r3(S.end.t0 + 0.6), duration: 0.5 }); }
    add('tpl_cam', { id: 'Out', move: 'float', at: S.end.t0, duration: r3(T - S.end.t0), intensity: 0.5 });
    add('tpl_shape', { id: 'Fade out', shape: 'rect', x: W / 2, y: Hh / 2, width: W, height: Hh, fill: '#000000', start: r3(T - 0.9), end: T });
    add('tpl_animate', { id: 'Fade out', preset: 'fade_in', at: r3(T - 0.9), duration: 0.9 });
    add('tpl_overlay', { id: 'Grain', kind: 'grain', amount: painting ? 4 : 8 }); add('tpl_overlay', { id: 'Vignette', kind: 'vignette', amount: 30 });
    if (a.music) add('tpl_music', { id: 'Music', media: path.basename(a.music), at: 0, in: plan.musicIn, duration: T, level: -3, fadeIn: 0.4, fadeOut: 2, analyse: false, duck: hitTimes });
    // the plan checked before anything renders
    const problems = D.checkPlan({ shots: planned, trans, W, H: Hh });
    note += ` Music in at ${plan.musicIn}s (${Math.round(plan.bpm)} bpm${plan.drop != null ? `, drop ${plan.drop}s` : ''}); grade ${grade.look} ${grade.amount}; accent ${accent}; ${cuts.length} shots (${hist.join(', ')}); transitions ${trans.map((x) => x.style).join(', ')}.` + (problems.length ? ` Plan warnings: ${problems.join('; ')}.` : ' Plan checks passed.');
  } else if (a.kind === 'destination_series') {
    const n = a.files.length, per = 3.1, endLen = 1.5; duration = duration ?? n * per + endLen;
    for (const [i, file] of a.files.entries()) {
      const [place, region] = (a.items?.[i] ?? `PLACE ${i + 1}|`).split('|'), t0 = i * per, t1 = i === n - 1 ? n * per + 0.2 : (i + 1) * per + 0.25;
      // the first picture in depth when it has a subject; the others Ken Burns
      let deep = false;
      if (i === 0) { const L = await photoLayout(file, 'subject', W, Hh, { width: W, x: W / 2, y: Hh / 2 }); const subs = L.doc.layers.filter((l) => l.name !== 'Background'); const lead0 = subs.sort((p, q) => q.depth - p.depth)[0], b0 = lead0?.bbox, D = L.doc, m = 4;
        // depth only for a clean, compact subject: wide scenery (trees, crowds touching the sides) reveals inpaint mush when it slides
        const sides = b0 ? [b0.x < m, b0.y < m, b0.x + b0.width > D.width - m].filter(Boolean).length : 9;
        if (subs.length && a.depth !== false && sides === 0 && b0.width * b0.height < 0.45 * D.width * D.height) {
        deep = true; const lead = lead0, bg = L.doc.layers.find((l) => l.name === 'Background');
        add('tpl_import_layers', { file, mode: 'subject', width: W, y: Hh / 2, start: t0, end: t1 });
        if (t.title) { add('tpl_text', { id: 'S1 Title', text: t.title, x: W / 2, y: Math.max(Hh * 0.3, Math.min(Hh * 0.62, L.T(0, lead.bbox.y + lead.bbox.height * 0.18)[1])), size: Math.round(Hh * 0.28), font: FD, weight: WD, color: '#FFFFFF', tracking: 20, start: t0, end: t1 }); add('tpl_fit_text', { id: 'S1 Title', maxWidth: W * 0.75, minSize: 80 }); add('tpl_order', { id: 'S1 Title', position: 'above', relativeTo: 'Background' }); }
        add('tpl_parallax', { style: 'slide', direction: 'right', amount: 0.05, push: 0.07, at: t0, duration: t1 - t0, ...(t.title ? { insert: { 'S1 Title': ((bg?.depth ?? 0.1) + lead.depth) / 2 } } : {}) });
        if (t.title) { add('tpl_animate', { id: 'S1 Title', preset: 'fade_in', at: t0 + 0.2, duration: 0.9 }); add('tpl_text_fx', { id: 'S1 Title', effect: 'tracking_in', at: t0 + 0.2, duration: 1.6, amount: 90 }); }
      } }
      if (!deep) {
        const pfx = `P${i + 1} `;
        add('tpl_import_layers', { file, mode: 'flat', prefix: pfx, width: W, y: Hh / 2, start: t0, end: t1 });
        add('tpl_ken_burns', { id: `${pfx}Picture`, ...[{ from: 1.06, to: 1.18 }, { from: 1.15, to: 1.15, panX: -W * 0.047 }, { from: 1.14, to: 1.03 }][i % 3], at: t0, duration: t1 - t0 });
      }
      for (const [tool, args] of block(i + 1, n, place, region ?? '', t0, t1)) add(tool, args);
      if (i > 0) kitCuts.push(t0);
    }
    const e0 = n * per + 0.2;
    add('tpl_shape', { id: 'End BG', shape: 'rect', x: W / 2, y: Hh / 2, width: W, height: Hh, fill: '#0E0D0C', start: e0, end: duration });
    add('tpl_text', { id: 'End Title', text: t.subtitle ?? 'THE SERIES', x: W / 2, y: Hh * 0.46, size: Math.round(Hh * 0.2), font: FD, weight: WD, color: c.light, tracking: 40, start: e0, end: duration });
    add('tpl_fit_text', { id: 'End Title', maxWidth: W * 0.8, minSize: 60 });
    add('tpl_shape', { id: 'End Rule', shape: 'rect', x: W / 2, y: Hh * 0.556, width: 120, height: 3, fill: c.accent, start: e0, end: duration });
    if (t.cta) add('tpl_text', { id: 'End Line', text: t.cta, x: W / 2, y: Hh * 0.6, size: Math.round(Hh * 0.024), font: FT, weight: 600, color: '#BEB8AE', tracking: 8, start: e0, end: duration });
    add('tpl_transition', { id: 'To End', style: 'blur', at: e0 - 0.2, duration: 0.5 });
    add('tpl_animate', { id: 'End BG', preset: 'fade_in', at: e0, duration: 0.35 });
    add('tpl_text_fx', { id: 'End Title', effect: 'tracking_in', at: e0 + 0.1, duration: 0.7, amount: 140 }); add('tpl_animate', { id: 'End Title', preset: 'fade_in', at: e0 + 0.1, duration: 0.5 });
    add('tpl_animate', { id: 'End Rule', preset: 'grow_x', at: e0 + 0.4, duration: 0.5 }); if (t.cta) add('tpl_animate', { id: 'End Line', preset: 'fade_in', at: e0 + 0.55, duration: 0.5 });
    add('tpl_overlay', { id: 'Grain', kind: 'grain', amount: 12 }); add('tpl_overlay', { id: 'Vignette', kind: 'vignette', amount: 40 });
  }
  // ── the single-scene kits never stand still and never play silent: a camera that keeps breathing, the director's
  // beat hits, its transitions on the kit's scene changes (in the picture's colours), and the music on its strongest stretch
  if (['product_reveal', 'photo_opener', 'event_poster', 'destination_series'].includes(a.kind)) {
    const { D, plan, R } = await direct(a, duration, a.files.map((f) => path.basename(f)).join('|')), pal = await D.paletteOf(a.files[0]);
    add('tpl_cam', { id: 'Breath', move: R.pick(['float', 'push_in', 'float']), at: 0, duration, intensity: a.kind === 'destination_series' ? 0.3 : 0.45 });
    for (const [j, h] of D.cameraHits(plan, 0.6, duration, R).filter((x) => x.move !== 'float' && x.move !== 'handheld').entries()) add('tpl_cam', { id: `Beat ${j + 1}`, move: h.move, at: h.at, duration: h.duration, intensity: +(h.intensity * 0.7).toFixed(2) });
    if (kitCuts.length) applyTransitions(add, D.transitions(plan, kitCuts, R), pal, 'Scene');
    if (a.kind === 'product_reveal') add('tpl_loop', { id: 'Product', motion: 'sway', speed: 0.25, amount: 1.2 });
    if (a.kind === 'event_poster') { add('tpl_loop', { id: 'Star', motion: 'sway', speed: 0.3, amount: 0.8 }); add('tpl_loop', { id: 'Glow', motion: 'pulse', speed: +(plan.bpm / 120).toFixed(2), amount: 0.06 }); }
    if (a.music) add('tpl_music', { id: 'Music', media: path.basename(a.music), at: 0, in: plan.musicIn, duration, level: -4, fadeIn: 0.3, fadeOut: 1.2, analyse: false });
    note += ` Music in at ${plan.musicIn}s; ${kitCuts.length} director transitions.`;
  }
  const recipe = { template: { name: a.name, width: W, height: Hh, fps: a.fps ?? (['image_story', 'destination_series', 'photo_opener', 'event_poster', 'product_reveal'].includes(a.kind) ? 30 : 60), duration, background: a.kind === 'product_reveal' ? c.dark : '#0B0B0B' }, calls };
  const { failed } = await buildFromRecipe(recipe, { name: a.name });
  writeRecipe(await keyOf(a.name), recipe);
  await call('save_project').catch(() => {});
  return ok(`Photo kit "${a.kind}" built as "${a.name}" (${W}×${Hh}, ${duration}s, ${calls.length} steps from ${a.files.length} picture(s)${a.clips?.length ? ` and ${a.clips.length} clip(s)` : ''}).${note}${skipped(failed)}${await planCheckLine(recipe, { platform: a.platform, ad: a.kind === 'product_reveal' })}`);
};

// ── life: nothing stands still, everything leaves ───────────────────────────────────────────────────────────────
// A layer's life after its entrance: a HOLD (a low-amplitude move that never stops: expressions on top of whatever
// keys it has) and an OUT (an exit that ends at its `end`). `auto` picks by what the layer is and by a seed, so
// neighbours do not move in unison. Element tools take `hold` / `out` (LIFE_TOOLS); tpl_life applies it to any layers.
const HOLDS = ['auto', 'drift', 'breathe', 'float', 'sway', 'none'];
const OUTS = ['auto', 'fade', 'slide_left', 'slide_right', 'slide_up', 'slide_down', 'pop', 'shrink', 'none'];
const LIFE_PROPS = { hold: { type: 'string', enum: HOLDS, description: 'What it does after its entrance, to its end: drift (slow growth), breathe, float, sway — auto picks by kind.' },
  out: { type: 'string', enum: OUTS, description: 'How it leaves, ending at `end` (needs end): auto picks by kind.' } };
// tools whose parts must keep their arrangement (a bar on its baseline, a list in its column): the hold moves them as one group
const GROUP_LIFE = new Set(['tpl_bar_chart', 'tpl_donut_chart', 'tpl_line_chart', 'tpl_bullets', 'tpl_stat', 'tpl_chat', 'tpl_collage', 'tpl_hud', 'tpl_map_pin', 'tpl_callout', 'tpl_paragraph', 'tpl_glass_card', 'tpl_progress_bar']);
async function applyLife(ids, { hold, out, end, at = 0, seed = '', group } = {}) {
  if (!ids?.length || ((hold ?? 'none') === 'none' && (out ?? 'none') === 'none')) return 0;
  if (group && (hold ?? 'none') !== 'none') {
    // one slow move for the whole thing: a drift toward the viewer with a breath of float, on a null that carries the parts
    const gid = `${group} life`, kids = ids.filter(Boolean);
    try { await H.tpl_group({ id: gid, children: kids });
      const g = await layer(gid), set = (prop, expression) => call('set_expression', { nodeId: g.id, prop, expression }).catch(() => {});
      for (const p of ['scaleX', 'scaleY']) await set(p, `value * (1 + Math.max(0, time - ${at}) * 0.008)`);
      await set('y', `value + Math.sin(time * 0.18 * 6.283) * 4`);
    } catch { /* a part that cannot be parented keeps still */ }
    hold = 'none';
  }
  const { rng } = await import('./director.mjs'), R = rng(`${seed}|${ids.join()}`), comp = await activeComp(), all = await layers(), u = Math.min(comp.width, comp.height);
  let n = 0;
  for (const [i, id] of ids.entries()) {
    const l = all.find((x) => x.name === id);
    if (!l || ['audio', 'adjustment', 'camera'].includes(l.kind) || /^(Cam|Breath)$/.test(l.name)) continue;
    const big = l.kind === 'text' ? (l.fontSize ?? 0) >= u * 0.055 : Math.max(l.width ?? 0, l.height ?? 0) >= u * 0.5;
    const set = (prop, expression) => call('set_expression', { nodeId: l.id, prop, expression }).catch(() => {});
    // the hold: phase and pace differ per layer, amplitudes stay small (a hold is alive, not busy)
    let h = hold ?? 'none';
    if (h === 'auto') h = l.kind === 'text' ? (big ? 'drift' : 'float') : l.kind === 'image' || l.kind === 'video' ? 'drift' : big ? 'breathe' : R.pick(['float', 'sway', 'breathe']);
    const ph = (R.next() * 6.283).toFixed(2), sp = (0.14 + R.next() * 0.12).toFixed(3);
    if (h === 'drift') for (const p of ['scaleX', 'scaleY']) await set(p, `value * (1 + Math.max(0, time - ${at}) * ${big ? 0.01 : 0.014})`);
    if (h === 'breathe') for (const p of ['scaleX', 'scaleY']) await set(p, `value * (1 + Math.sin(time * ${sp} * 6.283 + ${ph}) * ${big ? 0.018 : 0.04})`);
    if (h === 'float') await set('y', `value + Math.sin(time * ${sp} * 6.283 + ${ph}) * ${(big ? u * 0.008 : u * 0.007).toFixed(1)}`);
    if (h === 'sway') await set('rotation', `value + Math.sin(time * ${sp} * 6.283 + ${ph}) * ${big ? 1.2 : 3}`);
    // the out: an exit over the last third of a second (longer for big things), then the layer ends
    let o = out ?? 'none';
    if (o !== 'none' && end !== undefined && end < comp.durationSeconds - 0.02) {
      if (o === 'auto') o = l.kind === 'text' ? R.pick(big ? ['slide_down', 'fade', 'slide_left'] : ['fade', 'slide_down']) : l.kind === 'image' || l.kind === 'video' ? 'fade' : R.pick(['pop', 'shrink', 'fade']);
      const d = big ? 0.42 : 0.3, t0 = +(end - d - i * 0.02).toFixed(3);
      if (o === 'fade') await H.tpl_animate({ id, preset: 'fade_out', at: t0, duration: d });
      else if (o.startsWith('slide_')) { await H.tpl_animate({ id, preset: 'slide_out', direction: o.slice(6), distance: Math.round(u * 0.06), at: t0, duration: d }); await H.tpl_animate({ id, preset: 'fade_out', at: t0, duration: d }); }
      else if (o === 'pop') await H.tpl_animate({ id, preset: 'pop_out', at: t0, duration: d });
      else if (o === 'shrink') await H.tpl_animate({ id, preset: l.width >= l.height ? 'shrink_x' : 'shrink_y', at: t0, duration: d });
      await call('set_layer_timing', { items: [{ nodeId: l.id, outSec: end }] }).catch(() => {});
    }
    n++;
  }
  return n;
}
tools.push({ name: 'tpl_life', description: 'Give layers a life after their entrance: a hold that never stops (drift, breathe, float, sway — low amplitude, each layer at its own pace) and an exit that ends at `end`. ids omitted = every layer that is not already looping. auto picks hold and exit by what each layer is. Element tools also take hold / out directly.',
  inputSchema: { type: 'object', properties: { ids: { type: 'array', items: STR }, skip: { type: 'array', items: STR }, hold: { type: 'string', enum: HOLDS, default: 'auto' }, out: { type: 'string', enum: OUTS, default: 'none' }, end: NUM, at: { type: 'number', default: 0, description: 'When the hold begins (drift grows from here).' }, together: { type: 'boolean', description: 'One shared float for all the layers (keeps lockups aligned) instead of a hold each.' } } } });
H.tpl_life = async (a = {}) => {
  const skip = new Set(a.skip ?? []), comp = await activeComp(), all = await layers();
  // without ids: everything except full-frame layers (backgrounds, overlays: scaling them would show their edges) and layers that already loop
  if (!a.ids) { const r = readRecipe(await keyOf()); for (const c of r?.calls ?? []) if (c.tool === 'tpl_loop' || (c.tool === 'tpl_life' && c.args.ids)) for (const id of [c.args.id, ...(c.args.ids ?? [])]) if (id) skip.add(id);
    for (const l of all) if ((l.width ?? 0) >= comp.width * 0.95 && (l.height ?? 0) >= comp.height * 0.95) skip.add(l.name);
    for (const l of all) if (l.parent) skip.add(l.name); }
  const ids = (a.ids ?? all.map((l) => l.name)).filter((id) => !skip.has(id));
  // together: one shared float (same phase, same amount) for all, so lockups (text on a bar, dots on a track) keep their alignment
  if (a.together) { const u = Math.min(comp.width, comp.height); let n = 0;
    for (const id of ids) { const l = all.find((x) => x.name === id); if (!l || ['audio', 'adjustment', 'camera'].includes(l.kind)) continue;
      await call('set_expression', { nodeId: l.id, prop: 'y', expression: `value + Math.sin(Math.max(0, time - ${a.at ?? 0}) * 0.32 * 6.283) * ${(u * 0.006).toFixed(1)}` }).catch(() => {}); n++; }
    return ok(`Life on ${n} layer(s): one shared float.`); }
  const n = await applyLife(ids, { hold: a.hold ?? 'auto', out: a.out ?? 'none', end: a.end, at: a.at ?? 0, seed: (await activeComp()).name });
  return ok(`Life on ${n} layer(s): hold ${a.hold ?? 'auto'}${a.out && a.out !== 'none' ? `, out ${a.out} by ${a.end}s` : ''}.`);
};
// every element tool takes hold / out: applied to the layers that call created (also in replayed recipes: the handlers themselves are wrapped)
const LIFE_TOOLS = ['tpl_shape', 'tpl_text', 'tpl_icon', 'tpl_media_slot', 'tpl_line', 'tpl_badge', 'tpl_counter', 'tpl_progress_bar', 'tpl_ticker', 'tpl_callout', 'tpl_stat', 'tpl_arrow', 'tpl_paragraph', 'tpl_title',
  'tpl_glass_card', 'tpl_scribble', 'tpl_hud', 'tpl_chat', 'tpl_map_pin', 'tpl_path', 'tpl_bar_chart', 'tpl_donut_chart', 'tpl_line_chart', 'tpl_bullets', 'tpl_burst', 'tpl_pip', 'tpl_collage', 'tpl_import_layers'];
for (const name of LIFE_TOOLS) {
  const orig = H[name], def = tools.find((t) => t.name === name);
  if (!orig || !def) continue;
  Object.assign(def.inputSchema.properties, LIFE_PROPS);
  def.inputSchema.properties.end ??= { type: 'number', description: 'When it leaves (s): the exit ends here.' };
  if (name === 'tpl_title') def.inputSchema.properties.length = { type: 'number', description: 'Seconds on screen: the title then holds (moving) and exits by at + length.' };
  H[name] = async (a0 = {}) => {
    let a = a0;
    // a title always lives: it holds in motion, and with a length it leaves by itself
    if (name === 'tpl_title') a = { ...a, hold: a.hold ?? 'auto', ...(a.length !== undefined && a.end === undefined ? { end: (a.at ?? 0) + a.length } : {}), ...(a.out === undefined && (a.length !== undefined || a.end !== undefined) ? { out: 'auto' } : {}) };
    if (a.hold === undefined && a.out === undefined) return orig(a);
    const before = new Set((await layers()).map((l) => l.name));
    const { hold, out, length: _len, ...rest } = a, res = await orig({ ...rest });
    if (res?.isError) return res;
    const made = (await layers()).map((l) => l.name).filter((n) => !before.has(n));
    await applyLife(made, { hold, out, end: a.end, at: (a.start ?? a.at ?? 0) + 0.6, seed: a.id ?? name, group: GROUP_LIFE.has(name) ? (a.id ?? name) : undefined });
    return res;
  };
}

/** Record a successful building call into the active template's recipe. */
async function record(tool, args) {
  if (NOT_RECORDED.has(tool) || recording.paused) return;
  const key = await keyOf();
  const r = readRecipe(key);
  if (!r) return; // a template not started with tpl_new has no recipe
  r.calls.push({ tool, args });
  writeRecipe(key, r);
}
const recording = { paused: false };

server.setRequestHandler(CallToolRequestSchema, async (req) => {
  const fn = H[req.params.name];
  if (!fn) return { content: [{ type: 'text', text: `Unknown tool ${req.params.name}` }], isError: true };
  try {
    const rawArgs = req.params.arguments ?? {};
    const args = req.params.name === 'tpl_palette' ? rawArgs : resolveColors(rawArgs, lib().palette);
    // Replays inside copy / load call the handlers directly, so they never record twice.
    const res = await fn(args);
    if (!res?.isError) {
      if (req.params.name === 'tpl_new') {
        writeRecipe(await keyOf(rawArgs.name), { template: { name: rawArgs.name, width: rawArgs.width ?? 1920, height: rawArgs.height ?? 1080, fps: rawArgs.fps ?? 60, duration: rawArgs.duration, background: rawArgs.background ?? '#14213D' }, calls: [] });
      } else if (req.params.name === 'tpl_copy_template' || req.params.name === 'tpl_load_recipe') {
        // The new template's recipe is the source's, at the new size it was built at.
        const src = req.params.name === 'tpl_copy_template' ? readRecipe(await keyOf(rawArgs.name)) : JSON.parse(fs.readFileSync(fs.existsSync(rawArgs.file) ? rawArgs.file : path.join(RECIPE_DIR, `${rawArgs.file.replace(/\.json$/i, '')}.json`), 'utf8'));
        const comp = await activeComp();
        if (src && !rawArgs.width && !rawArgs.height) writeRecipe(await keyOf(), { template: { ...src.template, name: comp.name, duration: comp.durationSeconds }, calls: src.calls });
      } else if (req.params.name === 'tpl_delete_template') {
        try { fs.unlinkSync(recipeFile(await keyOf(rawArgs.name))); } catch { /* none */ }
      } else {
        await record(req.params.name, rawArgs);
      }
    }
    return res;
  } catch (err) {
    return { content: [{ type: 'text', text: String(err?.message ?? err) }], isError: true };
  }
});
// Two functions with one name would silently replace each other: refuse to start instead.
{ const seen = new Set(); for (const t of tools) { if (seen.has(t.name)) throw new Error(`Duplicate function name ${t.name}`); seen.add(t.name); if (!H[t.name]) throw new Error(`No handler for ${t.name}`); } }
await server.connect(new StdioServerTransport());
