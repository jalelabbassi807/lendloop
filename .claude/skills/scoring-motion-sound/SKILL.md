---
name: scoring-motion-sound
description: Designs the sound of a Premation motion piece — which moments get a sound effect (whoosh, whip, impact, riser, UI tick, shimmer), where exactly each one sits against the cut, how many per 30 s, variation so no file repeats, the music bed and its trim, ducking under hits, loudness targets for social and YouTube, and the check of the rendered mix with tpl_audio_qc. Use it when adding tpl_sfx or tpl_music, when a piece is silent, too busy, too loud or too quiet, when "the same audio" is in every video, or before sending any render with sound.
---

# Scoring motion sound

Sound makes the motion feel physical, but **restraint is the craft**: a hit on every join "turns the mix into a percussion track", and the same whoosh is noticed by the third repeat. Start with three sounds (an impact on the strongest cut, a whoosh under the biggest transition, a riser into the key claim) and add only what the picture asks for.

Tables: [references/sound-palette.md](references/sound-palette.md).

## Rules that are checked

`tpl_check` (taste) reads the recipe:
- **5–8 sound hits per 30 s.** Sounds stacked on one moment (within 0.15 s) count as one hit, and so does a run of one UI sound (a counter's ticks) as a texture.
- **Hits at least 1 s apart, ideally 2–4 s.** Logo-sting clusters are the exception.
- **Never the same file twice in a row.**
- **No braam in a promo** (`ad: true`). Braams belong to film trailers; no motion-design pieces in a 39-video study used one.
- **Music ducked under the big hits** (`tpl_music { duck: [times], duckDb }`), by 6–10 dB.

`tpl_audio_qc { file }` reads the render (Premation's own audio analysis):
- **Level about −14 dB** (an RMS proxy for LUFS) for social and YouTube; −16 to −18 for a calm piece. Platforms turn loud mixes down and never turn quiet ones up.
- **Accents 6–12 dB over the bed**, not more.
- **No silent holes** of a second or more mid-piece.

## Placement (the part no gate fully checks)

| Sound | Where |
|---|---|
| Whoosh / whip | its **peak** on the cut, so the onset is 2–6 frames before the cut |
| Impact | on the exact cut frame (50 ms early is already wrong at 30 fps) |
| Riser | **ends** on the hit (0–20 ms); pick the length to fit (`riserFor`: short 0.8 s, standard 1.6 s, long 3.2 s) |
| Downlifter | starts on the hit and decays into the next section |
| UI tick / bleep / data | on each element's landing frame, quiet (−10 to −14 dB) |
| Shimmer | under a light leak or a logo glint |
| Tail | gated before the end card; nothing rings past the last frame |

## Variety

- Use 3–5 variants per class and rotate them: the director's FAMILY_SFX pools do this per transition family.
- Vary the level of repeated classes by ±1.5 dB.
- One sound palette per piece (all airy, or all punchy). Mixing styles reads like a sound-effects demo.

## Music bed

- `tpl_music { media, at, in, fadeIn, fadeOut, level }`. Trim `in` so the drop lands on the hero moment, and fade out over the last 0.5–1.5 s.
- Under a voice-over, duck 6–10 dB (attack ~20 ms, release ~400 ms). Under impacts, a 3–6 dB dip is enough. `duckDb: -5` is the default; −6 to −10 for big hits.
- Do not use the same track for every piece in a pack: the analysis cache holds several, and `tpl_music` takes any imported file.

## Workflow

1. Mark the hit moments from the rhythm map: hero, section changes, CTA. This gives 3–8 candidates.
2. Assign one sound class to each moment, with no file repeating consecutively.
3. Offset each by the placement table.
4. Set the music's `duck` times to the impacts.
5. Run `tpl_check { strict: true }`, then render, then `tpl_audio_qc { file: <render path> }`.
6. Listen if you can. If you cannot, say in the report that the mix was measured, not heard.
