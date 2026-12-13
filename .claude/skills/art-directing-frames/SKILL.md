---
name: art-directing-frames
description: Art-directs the still frame of a Premation motion piece — typography (face, pairing, scale contrast, tracking, case), colour (one accent on a neutral ground, grade, grain), layout and composition (grids, negative space, bento, depth stacks) and platform safe zones — and blocks what reads as dated (2000s effects, stock template fonts, gradients, glows, shadows, starbursts, glossy pills, gold). Use it when choosing type styles or palettes, laying out a scene, placing text for TikTok / Reels / Shorts / YouTube, or when the owner says a frame looks old, cheap, cluttered, generic or like a slide.
---

# Art-directing frames

A frame reads as current when it is **type-led and restrained**: one display face set big with tight tracking, one text face small, one accent on a near-black or off-white ground, a lot of empty space, and the image doing the work. A frame reads as dated when it is decorated: effects on type, many colours, centred everything, stock fonts.

References:
- [references/type.md](references/type.md) — faces per style, pairing, sizes, tracking, the display blocklist
- [references/colour-and-texture.md](references/colour-and-texture.md) — palettes, accent rules, grade, grain, the effect blocklist
- [references/layout-and-safe-zones.md](references/layout-and-safe-zones.md) — safe zones per platform, grids, bento, depth, element budget

## Rules that are checked (tpl_check, taste)

- **Two families at most, three weights at most.** One display face + one text face (a mono for labels counts as the text face).
- **No stock display faces:** Montserrat, Poppins, Open Sans, Lato, Roboto, Arial, Helvetica, Impact, Bebas Neue. They signal a free template. (Inter is fine as a text face; as a display face it is safe but anonymous.)
- **Scale contrast ≥ 2.5×** between the biggest and smallest text on screen together. A flat hierarchy reads as a slide.
- **Safe zones** per platform (`tpl_check { platform }`): 5 % per edge at 16:9. At 9:16, keep text in x 120–960, y 288–1248, and keep the right 300 px clear below y 840 (the button rail).
- **Readable size:** text the viewer must read has a cap height of at least 7 % of the frame height at 16:9 and 3.9 % at 9:16. Labels may be smaller if they are not the message.
- **No dated effects:** `drop-shadow`, `bevel`, `emboss`, `lens-flare`, `chrome`, `outer-glow`, `radial-shadow`. Use light, blur, grade, grain and depth.

## Rules that need your eye

- **One accent.** Ground + ink + one vivid accent, used on one thing per frame (the key word, the CTA, the progress line). A second accent needs a reason.
- **Contrast ≥ 4.5:1** for body text, 3:1 for large display, checked against the busiest frame behind it (footage changes under the text). Put a scrim (a dark rectangle at 40–60 % opacity, or a gradient-free flat band) under text over footage instead of a shadow.
- **Tracking:** display −1 to −2 % (tight), caps labels +5 to +12 % (open). Never track lower-case body text open.
- **Leading:** display 1.0–1.1, body 1.2–1.45.
- **Alignment:** left-aligned editorial columns read current; centred everything reads like a slide. Centre only a single short hero line.
- **Negative space** is part of the design: one hero, 2–3 supporting elements and one line of type per frame. Bento grids: 3–6 tiles, 12–24 px radii, one big anchor tile.
- **Real assets over clip art:** footage, photo cut-outs (`tpl_import_layers`, `tpl_depth_stack`), real UI captures, Lucide icons (`tpl_icon`) drawn on with a line. No emoji or starbursts as graphics.
- **One texture pass over everything** (grain, grade) so footage, UI and type look like one piece.

## How to apply in Premation

- `tpl_type_style { style }` sets the faces for the whole template. Use `modern` (the default) or the style the motion plan picked: sport, tech, luxury, editorial, playful, cinematic, minimal, retro. Two templates in one pack get different faces.
- `tpl_text { valign: 'caps' }` centres the capitals, not the font box, so text sits where you put it. Fit long lines with `tpl_fit_text`.
- Lower thirds and labels are flat rectangles with caps-centred text (the kits' modern pass does this). No pills, gloss or outlines.
- Set palettes with `colors: { primary (accent), secondary, dark (ground), light (ink) }` on kits, or the colours in `tpl_background` / `tpl_shape` / `tpl_text` calls.

## Before / after note

> **Before:** centred white Montserrat 900 title with a drop shadow over footage, a yellow starburst behind "NEW", three colours.
> **After:** Bricolage Grotesque 700 at −2 %, left-aligned at x 160 in the lower third, a #0E0D0C band at 55 % under it, the accent #FF5A1F only on "new" (as a word, not a burst), JetBrains Mono caps label above at +8 %.
