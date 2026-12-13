---
name: timing-motion
description: Sets the timing of a Premation motion piece — easing curves (expo, quart, no linear transform keys), entrance and exit durations, stagger and cascades, masked line reveals, overshoot policy, camera pushes and drift, reading-time holds, how many things move at once, and motion continuity across cuts. Use it when animating text, logos, UI or footage with tpl_animate, tpl_keys, tpl_clip, tpl_life, tpl_cam or tpl_ken_burns, or when motion feels cheap, floaty, robotic, too busy, too slow, like a slideshow, or "the animation is shit".
---

# Timing motion

Premium motion is mostly **timing**, not curves: one thing moves decisively, the rest follows a few frames later, durations vary, and nothing sits dead still. Cheap motion is linear keys, symmetric default eases, everything moving at once with the same duration, and text that appears and disappears.

Number tables: [references/easing-and-durations.md](references/easing-and-durations.md).

## Rules that are checked (tpl_check, taste)

- **Entrances ease out** (expoOut, quartOut). No linear or ease-in entrances. `rise_in` and `settle_in` are always on expo; other presets take `curve: 'expo'`.
- **No short linear transform moves.** In `tpl_keys`, x / y / scale / rotation moves under 1.5 s get an easing (`expoOut` in, `expoIn` out, `expoInOut` across). Linear is for constant-rate motion only: drift, loops, tickers, counters.
- **Entrance duration 0.25–0.6 s, hero up to 1.0 s.** A fade alone can be 0.15 s.
- **Exits are shorter than entrances**, about 0.7×, and ease in.
- **Stagger ≥ 2 frames** between siblings, or start them on the same frame on purpose. 1 frame apart looks like a mistake.
- **Vary the tempo:** no more than 60 % of moves share one duration.
- **Holds long enough to read:** max(0.83 s, characters ÷ 15, 0.5 + 0.3 × words), counted from when the last word is readable.
- **Camera push ≤ 15 % per shot** (`tpl_ken_burns from/to`), typically 10–15 % over 4–5 s.
- **Dated presets are flagged:** pop_in, pop_out, bounce, wiggle_rotate, spin, pulse, shake.
- **Nothing stands still** for a second or more (the motion check on rendered frames).

## Rules that need your eye

- **One hero moves big; supports move ≤ 50 % of its amplitude.** At most about a third of the elements are in active motion at any moment.
- **Reading order:** stagger top to bottom and left to right. A subtitle follows its title by 4–8 frames, and an underline settles 2–6 frames after its word.
- **Cascade ≤ 0.8 s** in total, whatever the count. Use 2–4 frames per word and 3–5 per line.
- **Overshoot is a personality**, set once per piece: none for editorial, luxury or corporate work; at most one 2–6 % single settle per scene for playful work. Never mix bouncy and flat motion in one piece.
- **Every scene gets ≥ 0.5 s of only ambient motion** (a drift or a push) before or after its action, so it breathes.
- **Continuity:** the exit direction of scene N carries into the entry of scene N+1. Cut at peak velocity, so the cut hides in the motion.
- **If it still feels slow, cut 30 % off the duration**, not the ease.

## The premium masked line reveal (the default for any headline)

```json
[
  { "tool": "tpl_text", "args": { "id": "L1", "text": "Write it once.", "x": 160, "y": 520, "size": 150, "align": "left", "valign": "caps", "start": 0.4, "end": 4 } },
  { "tool": "tpl_clip", "args": { "id": "L1", "x": 960, "y": 520, "width": 1700, "height": 190, "start": 0.4, "end": 4 } },
  { "tool": "tpl_keys", "args": { "id": "L1", "prop": "y", "keys": [ { "t": 0.4, "value": 690, "easing": "expoOut" }, { "t": 1.0, "value": 520 } ] } },
  { "tool": "tpl_life", "args": { "ids": ["L1"], "hold": "drift", "at": 1.0, "out": "slide_up", "end": 4 } }
]
```

The line starts 100–110 % of its line height below its clip (here 170 px for 150 px type), and rises over 0.5–0.7 s on expoOut. A second line starts 3–5 frames later. The hold drifts, and the exit is shorter than the entrance.

## Camera keeps it from being a slide

- During every text hold, add a slow push (`tpl_ken_burns { from: 1, to: 1.08–1.12 }` over the hold) or `tpl_cam { move: 'float' }` (breath). Kits add this through `life`.
- Use `tpl_cam push_in` / `pull_out` for section changes. Do not use the same move three times in a row (checked).
- Do not use `mad_zoom`, `earthquake` or `bounce_zoom` outside a deliberate impact moment.

## Order of work

1. Block the hero's move first, at its beat. Then add the supports relative to it.
2. Then set the holds, checking them against the reading-time formula.
3. Then add exits, at 0.7× their entrances.
4. Then add the camera.
5. Run `tpl_check { strict: true }` and fix each timing note.
