---
name: directing-motion-pieces
description: Directs any Premation motion piece before it is built — template, promo, opener, title, logo sting, lower third, social video, kit or pack. Writes a short motion plan (hero moment, rhythm map, transition signature, motion personality, type and palette), checks it is not a copy of the pack's other templates, then builds through the other taste skills and gates the result with tpl_check, tpl_pack_check and tpl_audio_qc. Use it whenever a new template, video, animation, kit or pack is requested or an existing one must look more modern, less dated, less slide-like or less same-y — even when the request does not mention taste or style.
---

# Directing motion pieces

The owner rejects three things: **dated** (2000s effects and fonts), **slide-like** (text cards that sit still) and **same-y** (every template the same tempo, face and transition). Each comes from skipping the direction step and falling back on the tools' defaults. This skill is that step. It runs first, writes a plan, and hands off to:

| Skill | When |
|---|---|
| `art-directing-frames` | type, colour, layout, safe zones, what is dated |
| `timing-motion` | easing, durations, stagger, masked reveals, camera, holds |
| `cutting-to-music` | the edit: cuts on beats, transition budget and signature, compositing several assets |
| `scoring-motion-sound` | sound effects, music bed, ducking, loudness |
| `critiquing-motion-renders` | the review of a render before it goes to the owner |

## Process

1. **Read the brief and the pack.** Run `tpl_pack_check` on the pack the piece joins. Note what its templates already use (face, accent / ground, curve family, transition signature, hero layout).
2. **Write the motion plan** (template: [references/motion-plan.md](references/motion-plan.md)). Every field filled, in a few words each. Pick axes that differ from the pack on **at least 3 of the 5** fingerprint axes. Say which.
3. **Build** with the template tools, following the other skills. Use `tpl_kit { kind, style, platform, colors, texts }` when a kit fits (it runs the director: music plan, cut grid, transition signature, sound); hand-build with `tpl_*` calls when the piece needs more than a kit gives (examples: `bridge/tests/template-mcp/space-film.mjs`, `modern-brand.mjs`).
4. **Gate before rendering** — `tpl_check { platform, ad, strict: true }`. Fix every problem and every taste note, or write down why a note is a deliberate choice (e.g. "linear drift on the star field: constant-rate motion"). A gate failure is never shipped silently.
5. **Render once**, then `tpl_audio_qc { file }` on the render and the `critiquing-motion-renders` pass. Fix, re-render only if something changed.
6. **Re-run `tpl_pack_check`.** A same-y pair means the plan was not followed — change an axis, do not explain it away.

Calls go through the template MCP server: as tools when it is connected, or `node bridge/mcp-call.mjs --server templates script '<json>' --save-images <dir>` from `E:\AI\lendloop` (Premation running headless: `bridge/start-premation.ps1 -Headless`).

## Anti-defaults: never ship these

The model's defaults are what make work look generic. Each has a replacement.

| Default (dated / generic) | Instead |
|---|---|
| Text that fades in, sits, fades out | Masked line rise (`tpl_clip` + `rise_in`, expo), then an exit, with a camera push during the hold |
| Everything enters at once, same duration | One hero; supports follow 4–8 frames later, durations varied |
| A transition on every cut | Hard cuts; 2–4 designed transitions per 30 s, one family + one accent |
| Same whoosh on every join | 5–8 sound hits per 30 s, spaced 2–4 s, never the same file twice in a row |
| Montserrat / Poppins / Open Sans headline | A face with character from `STYLES.modern` (Space Grotesk, Unbounded, Syne, Bricolage Grotesque, Archivo) or the style the plan picked |
| Glows, drop shadows, bevels, gradients, starbursts, glossy pills, gold | Flat colour, one accent, grain, light, depth of field |
| pop_in, bounce, wiggle, spin, pulse | `rise_in` / `settle_in` with `curve: 'expo'` |
| Logo first | The hook is readable by 2–3 s; the logo lands at the end |
| A still frame for a second or more | Camera breath (`tpl_cam float`), slow push (`tpl_ken_burns` ≤ 15 %), ambient drift |

## Spend boldness in one place

Every piece gets **one** signature: a hero moment the rest builds to (a type smash on the drop, a match cut, a big masked reveal). Everything else is quieter so it reads. If two moments compete, cut one.

## Variety across a pack

`tpl_kit` already does this for kits: with no style named it takes the kind's own style (KIND_STYLE in director.mjs), then the first face × palette that is not same-y with the pack's other templates, and its result says if a kit is "still close to" one. For hand-built pieces it is your job.

The fingerprint has five axes: **display face, palette (accent / ground), curve family, transition signature, hero layout**. Before building, choose values the pack has not used. Rotate the motion personality as well:

- **Editorial / luxury:** expoOut, no overshoot, slow holds, serif display (Fraunces, Instrument Serif, Cormorant, Bodoni Moda), light ground.
- **Tech / product:** quartOut, mono labels (JetBrains Mono), grid layouts, digital or zoom family.
- **Sport / energy:** expoOut with short durations, condensed display (Barlow Condensed, Big Shoulders Display, Archivo), whip family, cuts every beat in the build.
- **Playful:** one 2–6 % single-settle overshoot per scene at most, rounded faces (Fredoka, Unbounded), shape family.

## Done means

- `tpl_check` strict passes (or every remaining note is written down as a choice).
- `tpl_pack_check`: no same-y pair involving the new template.
- `tpl_audio_qc`: level within 2 dB of target, no holes.
- The critique pass prefers this version to the previous one, pairwise.
- The render was looked at, frame by frame on a filmstrip, before it was sent.
