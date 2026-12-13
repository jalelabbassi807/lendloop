# Sound palette

## Built-in sounds (`tpl_sfx { sound }`, from src/core/library/sfxLibrary.ts)

| Class | Ids | Use |
|---|---|---|
| Whoosh | sfx-whoosh, sfx-whoosh-h, sfx-whoosh-air, sfx-whoosh-low, sfx-whoosh-up, sfx-whoosh-down, sfx-swipe, sfx-reverse | under a transition or a big move; peak on the cut |
| Whip | sfx-whip | whip transitions |
| Impact | sfx-impact-soft, sfx-impact, sfx-impact-hard, sfx-thud, sfx-boom, sfx-subdrop | the hero hit, the drop, a logo landing |
| Riser | sfx-riser-short (0.8 s), sfx-riser (1.6 s), sfx-riser-long (3.2 s) | into the hero; ends on the hit |
| Downlifter | sfx-downlifter | out of the hero into a calm section |
| UI | sfx-click, sfx-pop, sfx-toggle, sfx-tick, sfx-bleep, sfx-bleep-ok, sfx-data, sfx-shutter, sfx-glass | landings of UI, counters, cards; keep them quiet |
| Air / tone | sfx-shimmer, sfx-chime, sfx-drone, sfx-room, sfx-rain | glints, a CTA, beds under a quiet intro |
| Trailer | sfx-braam, sfx-glitch | a cinematic opener only, never in a promo; a glitch at most once |

Imported sound files work too: `tpl_sfx { media: "<file>", at }`.

## Levels (`level`, dB relative to the file)

| Sound | Level |
|---|---|
| Hero impact | 0 to −2 |
| Whoosh / whip | −3 to −6 |
| Riser | −4 to −8 (it grows into the hit) |
| UI ticks / bleeps | −10 to −14 |
| Shimmer / chime | −6 to −10 |
| Music bed under VO | −6 to −10 under the voice |
| SFX under VO | ≥ 6 dB under the voice |

## Loudness targets for the render (`tpl_audio_qc { file, target }`)

| Destination | Integrated | True peak |
|---|---|---|
| YouTube | −14 LUFS (turned down above, never up) | ≤ −1 dBTP |
| TikTok / Reels / Shorts | −14 LUFS (third-party consensus) | −1 to −2 dBTP |
| Calm piece, site hero | −16 to −18 | ≤ −1.5 dBTP |

`tpl_audio_qc` reports an RMS level over the windows that have sound. Read it as LUFS ± 2 dB. It has no true-peak meter, so keep the hero impact at 0 dB or below and do not stack two full-level impacts on one frame.

## Budget per length

| Length | Hits | Designed transitions |
|---|---|---|
| 5–10 s sting | 2–3 (whoosh, hit, tail) | 0–2 |
| 15 s | 3–4 | 1–2 |
| 30 s | 5–8 | 2–4 |
| 60 s | 10–16 | 4–8 |
