# premation-templates — make templates by calling functions

An MCP server for building After Effects-style templates (motion graphics with
editable fields, like Essential Graphics / MOGRT) in Premation. Claude calls
functions with parameters (coordinates, shapes, colours, timing, presets) and
never writes code.

```
Claude Code ──MCP──▶ bridge/template-mcp/server.mjs ──MCP──▶ bridge/mcp/index.js ──pipe──▶ Premation
```

Registered in `.mcp.json` as `premation-templates`. Premation must be running
(`bridge/start-premation.ps1` on Windows, `bridge/start-premation.sh` on Linux).

## Functions

| Function | What it does |
|---|---|
| `tpl_open_pack(name)` | Open (or create) a pack: one project holding many templates |
| `tpl_new(name, duration, width?, height?, fps?, background?)` | Start a template |
| `tpl_select(name)` / `tpl_delete_template(name)` / `tpl_list()` | Switch, remove, list |
| `tpl_background(id, colors[], kind?, angle?)` | Solid (1 colour) or gradient (2–4) backdrop |
| `tpl_shape(id, shape, x, y, width, height, fill, stroke?, cornerRadius?, rotation?, …)` | rect, ellipse, line, star, polygon. x/y = centre |
| `tpl_text(id, text, x, y, font?, size?, weight?, color?, align?, tracking?, shadow?)` | align left: x = left edge |
| `tpl_icon(id, icon, x, y, size?, color?)` | bell, play, star, check, heart, arrow, like, trophy, controller, subscribe |
| `tpl_set(id, …)` / `tpl_delete(ids)` / `tpl_effect(id, type, params)` | Change, remove, add an effect |
| `tpl_animate(id, preset, at, duration?, direction?, distance?, amount?, easing?)` | fade_in/out, slide_in/out, pop_in/out, zoom_in, grow_x/y, shrink_x/y, pulse, bounce, shake, wiggle_rotate, spin, letters_in, typewriter |
| `tpl_keys(id, prop, keys[])` | Raw keyframes when no preset fits |
| `tpl_expose(id, label, kind, prop?, alsoIds?)` | Make it editable: text, color, font, toggle, scale |
| `tpl_unexpose(fields)` | Remove editable fields |
| `tpl_preview(at)` / `tpl_filmstrip(cells)` | See a frame / the motion |
| `tpl_save()` / `tpl_export(format)` | Save; render mov (ProRes 4444 + alpha), mp4 or png to `E:\AI\template-pack` |

Layers are named by the `id` you give them, so every call reads like the
design: `tpl_animate {"id":"Name bar","preset":"slide_in","at":0.1,"direction":"left"}`.

## Example

`bridge/tests/template-mcp/lower-third.json` builds a complete lower third
(bars, name, subtitle, icon, in/out animation, six editable fields) from 30
function calls. Run it without Claude:

```bash
node bridge/mcp-call.mjs --server templates script bridge/tests/template-mcp/lower-third.json --save-images bridge/out/template-mcp
```

## Premation changes behind it

- New Premation tool `set_template_fields` (replace / merge / remove), so a
  composition's Essential Graphics fields can be set over MCP.
- Media slots (drop-in footage) are not available yet: they need a placeholder
  image layer, which the bridge cannot create.
