---
name: critiquing-motion-renders
description: Reviews a rendered Premation motion piece before it goes to the owner — runs every gate (tpl_check strict, tpl_pack_check, tpl_audio_qc), reads a filmstrip contact sheet frame by frame, compares the new render against the previous one pairwise, writes notes as what / where / why / numeric fix, proposes at least one move to remove, and decides ship or fix. Use it after every render, before SendUserFile, when asked to review, critique or judge a template or video, or when the owner says it looks dated, like a slide, same-y or bad.
---

# Critiquing motion renders

Two research findings shape this pass:
- **Models judge well pairwise and badly in absolute scores.** Never rate a piece 1–10. Compare it against the previous version, or against the reference, and say which one is better and why.
- **Models judge motion poorly from frames.** Let the numbers judge timing (the gates measure it). Use your eyes for hierarchy, composition, type, colour and the overall read.

If a subagent is available, run this pass in a fresh one: give it the render path, the motion plan and the gate output, not your opinion of the render. An independent read catches what the builder stopped seeing.

## 1. Gate report (all scripted, run first)

| Gate | Call | Pass |
|---|---|---|
| Plan + taste | `tpl_check { name, platform, ad, strict: true }` | 0 problems |
| Motion | (part of tpl_check) | no still stretch ≥ 1 s |
| Pack variety | `tpl_pack_check { pack }` | no same-y pair with this template |
| Mix | `tpl_audio_qc { file: <render> }` | level within 2 dB of target, no holes, accents ≤ 12 dB over the bed |

Put the results in one table in the review. A failed gate is fixed before any taste discussion.

## 2. Contact sheet read

Run `tpl_filmstrip { cells: 12–16 }` (or `tpl_preview { time }` at the key moments: the hook at 1–2 s, the hero, each transition peak, the CTA). Then read it as a designer would:

1. **Muted hierarchy pass.** With the sound off, can you tell what matters in each frame within half a second? One hero per frame?
2. **Dated pass.** Look for any glow, shadow, gradient, gloss, starburst, gold, stock font, or centred-everything slide.
3. **Slide pass.** Do consecutive cells look like the same layout with new words? Does anything carry motion from one scene into the next?
4. **Same-y pass.** Set the filmstrip next to the pack's other templates. Would the owner say "same as the last one"?
5. **Craft pass.** Check safe zones, text over busy footage (is there a scrim?), tracking, and alignment to the grid.

## 3. Notes format

Every note has four parts. Sort the notes into message / hierarchy / craft / preference.

> **What:** the subtitle enters with the title. **Where:** 2.1–2.6 s, the lower-left block. **Why:** two things move at once, so neither leads. **Fix:** start the subtitle 6 frames (0.2 s) later and shorten its rise to 0.4 s.

Bad note: "the timing feels off". It has no place, no reason and no number.

## 4. Remove one move

Every review proposes **at least one subtraction**: a transition that could be a cut, a sound that could go, a second accent colour, a decorative shape, a camera move that fights the hero. Premium work is what is left after the removals.

## 5. Decide

- **Ship** when every gate passes and the pairwise read prefers this render to the previous one (or to the reference), with no open message or hierarchy notes.
- **Fix** otherwise: list the fixes in order (message → hierarchy → craft) and change the recipe, not a one-off patch on the render.
- **Report honestly:** say what was measured and what was only looked at, for example: "audio measured, not listened to".

## Crit vocabulary

- **Timing / spacing / easing:** how long, how the distance is spread over the frames, the curve. Many "timing" problems are spacing problems; equal distance per frame feels robotic.
- **Anticipation / follow-through:** a small counter-move before the action, and a settle after it.
- **Staging / hierarchy:** what the eye goes to first.
- **Hold / read:** whether the text stays on screen long enough to be read.
- **Rhythm:** cuts and moves against the music, and the variation in shot length.
- **Signature:** the one move the piece is remembered by.
- **Breathing room:** ambient-only moments between actions.
