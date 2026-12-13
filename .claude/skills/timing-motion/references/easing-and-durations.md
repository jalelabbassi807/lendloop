# Easing and durations

## Contents
- Curves available in Premation
- Which curve for which move
- Durations
- Stagger
- Frames at 24 / 30 / 60 fps
- Camera
- Holds

## Curves available in Premation

These are `BEZ` in server.mjs. Use them as the `easing` of a key in `tpl_keys`, or set `curve: 'expo'` on `tpl_animate`.

| Name | cubic-bezier | Character |
|---|---|---|
| expoOut | 0.16, 1, 0.3, 1 | fast start, long settle — the current default for entrances |
| expoIn | 0.7, 0, 0.84, 0 | slow start, fast end — exits |
| expoInOut | 0.87, 0, 0.13, 1 | moves across the frame, camera moves between holds |
| quartOut | 0.25, 1, 0.5, 1 | softer entrance — tech, product |
| quartInOut | 0.76, 0, 0.24, 1 | softer across move |
| smooth | 0.4, 0, 0.2, 1 | UI-like, productive |
| overshoot | (back) | playful only, once per scene |
| linear | — | constant-rate motion only: drift, ticker, counter, loop |
| hold | — | a step (cuts in a value) |

Not in `BEZ` (for reference only): Material 3 emphasized decelerate 0.05, 0.7, 0.1, 1.0, and IBM Carbon expressive entrance 0, 0, 0.3, 1.

## Which curve for which move

| Move | Curve |
|---|---|
| Entrance (rise, slide, scale settle) | expoOut / quartOut |
| Exit | expoIn, shorter |
| On-screen move A→B | expoInOut (asymmetric beats symmetric) |
| Camera push during a hold | linear or smooth, slow |
| Whip transition | expoIn into the cut, expoOut after it (the seamless styles do this) |
| Counter / progress bar | linear (`tpl_counter { ease: 'linear' }`) or expoOut for a "lands on the number" feel |

## Durations

| Element | Entrance | Exit |
|---|---|---|
| Label, icon, small UI | 0.25–0.4 s | 0.18–0.3 s |
| Body line, lower third | 0.4–0.6 s | 0.3–0.4 s |
| Hero title | 0.5–1.0 s | 0.35–0.6 s |
| Full-frame wipe / mask transition | 0.4–0.6 s | — |
| Whip | 8–12 frames each side of the cut | — |
| Fade only | 0.15–0.3 s | 0.12–0.2 s |

NN/g finds that 500 ms or more "feels like a drag" for supporting UI. Hero type in a promo is the content and can take longer.

## Stagger (30 fps)

| Split | Offset | Use |
|---|---|---|
| Character | 1–2 frames | ≤ 12 characters only |
| Word | 2–4 frames | energetic |
| Line | 3–6 frames | calm, premium (default) |
| Title → subtitle | 4–8 frames | |
| Word → its underline | 2–6 frames after | |
| Whole cascade | ≤ 0.8 s | cap; shorten offsets if it overruns |

## Frames at 24 / 30 / 60 fps

| Seconds | 24 fps | 30 fps | 60 fps |
|---|---|---|---|
| 0.067 | 1.6 | 2 | 4 |
| 0.133 | 3.2 | 4 | 8 |
| 0.25 | 6 | 7.5 | 15 |
| 0.4 | 9.6 | 12 | 24 |
| 0.5 | 12 | 15 | 30 |
| 0.6 | 14.4 | 18 | 36 |
| 0.8 | 19.2 | 24 | 48 |
| 1.0 | 24 | 30 | 60 |

## Camera

- Push-in: 10–15 % over 4–5 s (`tpl_ken_burns { from: 1, to: 1.12 }`). Never more than 15 % in one shot.
- Drift: about 100 px/s at 1080p, linear, during holds.
- Parallax depth: background +400–800 (scaled 0.8–0.9, blurred), hero 0, foreground −120 to −250 (scaled 1.05–1.15).
- Shutter: 180° is neutral; up to 270° at whip peaks; no blur on type while it is read.

## Holds

The minimum hold is max(0.83 s, characters ÷ 15, 0.5 + 0.3 × words). Netflix's subtitle maximum is 20 characters a second; motion competes for attention, so use 15.

| Words | Characters (approx.) | Minimum hold |
|---|---|---|
| 1–2 | ≤ 12 | 0.83–1.1 s |
| 3–4 | 20–28 | 1.4–1.9 s |
| 6 | 36 | 2.4 s |
| 8 | 48 | 3.2 s |
| 12 | 70 | 4.7 s |

Round holds up to the next beat or bar when the piece is cut to music.
