---
name: cutting-to-music
description: Cuts a Premation motion piece to its music and composes its scenes — cuts and reveals on beats and phrase boundaries, shot lengths per bar, how many designed transitions versus hard cuts, a consistent transition signature (one family plus one accent), whip and wipe durations, motion blur, match cuts, and layering several assets (footage, cut-outs, UI, type) in one frame. Use it when editing a promo, opener, reel or film with tpl_music, tpl_transition, tpl_cam, tpl_collage, tpl_pip, tpl_depth_stack or tpl_matte_reveal, or when the owner says every video has the same transition, the edit feels random, or there are too many effects.
---

# Cutting to music

Most of a current edit is **hard cuts on the beat**. Designed transitions are rare, they sit on section changes, and they all speak one language. "A transition on every cut" and "the same transition in every video" are the two faults the owner has called out by name.

Tables: [references/beats-and-transitions.md](references/beats-and-transitions.md).

## Rules that are checked (tpl_check, taste)

- **2–4 designed transitions per 30 s** (`tpl_transition`). The other 8–14 visual changes are cuts. Checked as a budget scaled to the piece's length.
- **One or two transition families per piece** (a signature, plus an accent at most). Families: whip, zoom, spin, light, shape, digital, impact, liquid. Three or more families is flagged.
- **No transition style twice in a row** (a plan check).
- **Whip 8–12 frames each side of its cut.**
- **Cuts land on a beat ± 1 frame.** `tpl_check` reads the beat grid of the template's music (the cached analysis from `tpl_music`) and tests every transition peak, plus any hard cuts you pass with `cuts: [...]`.

## Rules that need your eye

- **Shot length 1–2 bars by default.** At 120 bpm a bar is 2 s. Through a build, tighten to 2 beats, then 1 beat. Release on the drop.
- **The biggest moment goes on a phrase boundary**: a section change, or a bar index that is a multiple of 4 or 8. `tpl_music` returns `beats`; the cached analysis (`E:\AI\template-pack\cache\music-*.json`) also holds `downbeats`, `phrases` and `drop`.
- **Cut on downbeats and phrases, not every beat.** Cutting every beat for 30 s is frantic. Rhythm is only 10 % of Murch's rule of six; emotion is 51 %.
- **Kinetic words land 2–6 frames before the beat** (perception lags), and the hold rounds up to the next beat.
- **Velocity peak on the cut frame.** The seamless styles (zoom_in/out, spin_cw/ccw, whip_*) are built this way: they peak at `at + duration/2`, so set `at = beat − duration/2`.
- **Pick a signature per piece, and a different one per piece in a pack.** The kits' director does this (FAMILIES in director.mjs). By hand, write it in the motion plan and keep direction and duration fixed.
- **Prefer match cuts and cuts on action** to effects: the shape or motion of shot A continues in shot B.
- **Current vs dated:** whips, match cuts, mask and shape wipes, a single light leak, and restrained liquid read current. Glitch, flash-to-white, pixelate, spin and shake_zoom on every cut read low-effort; use them once, as a deliberate accent.

## Several assets in one frame

A frame with only one thing in it, scene after scene, reads as a slideshow. Layer instead:

- **Footage + cut-out + type:** a plate, a person or product cut-out (`tpl_import_layers`), and type between them (masked behind the subject).
- **Depth stack** (`tpl_depth_stack`): background, mid and foreground at different scales and speeds, with one camera move over all of them.
- **Picture-in-picture or collage** (`tpl_pip`, `tpl_collage`): a hero tile plus 2–3 supports, settling in on expo with 3–5 frames of stagger. At most two tiles move at once.
- **Matte reveal** (`tpl_matte_reveal`): the next shot shows through a shape or through the type. Time the matte with its layer (`start` / `end`), or the leftover matte renders.
- **One global grade and grain** over everything, so the assets look like one shoot.

## Workflow

1. `tpl_music { media, at, in }` returns bpm and beats. Write the rhythm map (bars → sections) into the motion plan.
2. Place shots on bars, and tighten them in the build.
3. Place the 2–4 designed transitions on section changes, using the signature family.
4. Run `tpl_check { strict: true, cuts: [hard cut times] }` and fix every off-beat cut and budget note.
5. `scoring-motion-sound` then places the hits on these same cuts.
