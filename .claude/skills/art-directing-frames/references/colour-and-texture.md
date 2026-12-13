# Colour and texture

## Palette structure

Every palette has four roles. On kits they map to `colors: { primary, secondary, dark, light }`.

| Role | Use | Rule |
|---|---|---|
| ground (`dark`) | background | near-black (#08–#10 per channel) or off-white (#EE–#F7), never pure #000 / #FFF |
| ink (`light`) | text | the opposite end of the ground |
| accent (`primary`) | ONE thing per frame | vivid, saturated; at most about 10 % of the frame |
| support (`secondary`) | rules, labels, tiles | a near-neutral tint of the ground or ink |

## Palettes that read 2026

These come from `STYLES` in `director.mjs`. Pick one the pack has not used (check with `tpl_pack_check`).

| Accent | Ground | Feel |
|---|---|---|
| #D4FF3A lime | #0B0B0C | tech, sport, loud |
| #FF5A1F signal orange | #0E0D0C / #F4F1EA | editorial, product |
| #3D5AFE electric blue | #0A0B10 / #F5F5F4 | product, minimal |
| #8B5CF6 violet | #0C0A12 | creator, AI |
| #3DFFB0 mint | #08100D | fintech, health |
| #22E1FF cyan | #05070D | tech, HUD |
| #E4572E vermilion | #F7F3EA paper | editorial |
| #FF5D8F pink | #1B1A2E | playful |
| #E0A458 amber | #050505 | cinematic |

## Blocklist: dated colour and effects

- Rainbow or multi-stop gradients, gradient text, and neon on neon.
- Gold, chrome or metallic fills, and "luxury" gold-on-black done with gradients.
- Glossy pills, bevel, emboss, inner and outer glow, and lens flares.
- Big soft drop shadows (blur over about 8 px at an offset over about 8 px). If a shadow is truly needed, make it tight and hard, close to the object.
- Smoke reveals, fake floor reflections, and starbursts or badges behind words.
- Effects that `tpl_check` flags: `drop-shadow`, `bevel`, `bevel-alpha`, `emboss`, `lens-flare`, `chrome`, `outer-glow`, `radial-shadow`, `cc-light-rays`, `rainbow`.

## What to use instead

- **Light:** `light-sweep` over a hero word once, or a `light_leak` transition as the accent move.
- **Depth:** `gaussian-blur` on the back plate (depth of field), plus scale and parallax in a `tpl_depth_stack`.
- **Grade:** one look over everything. Lift the blacks slightly for film, or crush them for tech. The kits' grade pass (`gradeFor`) does this.
- **Grain:** a light film-grain overlay over every layer (one pass), so footage, UI and type share one noise. Grain is a current texture: "film grain" motion graphics were up 31 % in late-2025 marketplace search data.
- **Scrim under text over footage:** a flat band in the ground colour at 40–60 % opacity.

## Contrast

- Body text needs 4.5:1 and large display text 3:1 (WCAG). Check against the busiest frame behind the text, not the first one.
- Accent on ground: lime on near-black, about 17:1, is fine for text. Orange on off-white, about 3.1:1, is fine only for large display text and not for body.
