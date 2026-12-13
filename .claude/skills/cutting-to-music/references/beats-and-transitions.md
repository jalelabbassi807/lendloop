# Beats and transitions

## Contents
- Beat and bar lengths
- Shot-length plan for 30 s
- Transition families and durations
- Placing a transition on a beat

## Beat and bar lengths (4/4)

| BPM | Beat (s) | Bar (s) | Frames per beat @24 | @30 | @60 |
|---|---|---|---|---|---|
| 80 | 0.750 | 3.00 | 18.0 | 22.5 | 45.0 |
| 90 | 0.667 | 2.67 | 16.0 | 20.0 | 40.0 |
| 100 | 0.600 | 2.40 | 14.4 | 18.0 | 36.0 |
| 110 | 0.545 | 2.18 | 13.1 | 16.4 | 32.7 |
| 120 | 0.500 | 2.00 | 12.0 | 15.0 | 30.0 |
| 128 | 0.469 | 1.88 | 11.3 | 14.1 | 28.1 |
| 140 | 0.429 | 1.71 | 10.3 | 12.9 | 25.7 |
| 150 | 0.400 | 1.60 | 9.6 | 12.0 | 24.0 |
| 174 | 0.345 | 1.38 | 8.3 | 10.3 | 20.7 |

When frames per beat is not a whole number (128 bpm at 30 fps is 14.06), place cuts at the beat times `tpl_music` returns, in seconds. Do not add up rounded frames, or the cuts drift off the music.

## Shot-length plan for 30 s

Ads average about 18 shots of about 1.7 s each.

| Section | Bars (120 bpm) | Shot length | Designed transitions |
|---|---|---|---|
| Hook / intro | 2 (4 s) | 1 bar | 0 |
| Build | 4 (8 s) | 1 bar → 2 beats → 1 beat | 0–1 |
| Drop / hero | 2 (4 s) | the hero holds | 1 (the accent) |
| Body | 4 (8 s) | 1–2 bars | 1 |
| CTA / logo | 3 (6 s) | holds | 0–1 |
| **Total** | 15 | ~14–18 changes | **2–4** |

## Transition families and durations

Styles come from `tpl_transition`; families from `FAMILIES` in director.mjs.

| Family | Styles | Duration | Reads as | Use |
|---|---|---|---|---|
| whip | whip_left/right/up/down | 0.55–0.8 s (8–12 frames each side) | current, energetic | signature for sport, promo |
| zoom | zoom_in, zoom_out | 0.5–0.7 s (10–16 frames each side) | current | section change, drop |
| spin | spin_cw, spin_ccw | 0.5–0.7 s | playful, bold | once, as an accent |
| shape | circle, bars, split, slide | 0.4–0.6 s (12–18 frames) | clean, graphic | editorial, product |
| light | light_leak, blur, burn | 0.6–1.0 s | film, warm | luxury, cinematic, as an accent |
| liquid | liquid, blur | 0.6–0.9 s | soft | lifestyle |
| digital | glitch, pixelate | 0.3–0.5 s | dated if repeated | tech, once at most |
| impact | flash, shake_zoom | 0.2–0.4 s | trailer | one hit on the drop at most |

Avoid as defaults: `mad_zoom`, `camera_roll` and `zoom_blur` on every cut.

A dissolve is only a deliberate 10–20 frame beat (time passing). It is never the default join.

## Placing a transition on a beat

The seamless styles peak at `at + duration / 2`. For a whip on the beat at 8.0 s that lasts 0.6 s, use `at = 8.0 − 0.3 = 7.7`.

```json
{ "tool": "tpl_transition", "args": { "id": "T1", "style": "whip_left", "at": 7.7, "duration": 0.6 } }
```

Its whoosh peaks on the cut, so the sound starts 2–6 frames before it (see `scoring-motion-sound`).
