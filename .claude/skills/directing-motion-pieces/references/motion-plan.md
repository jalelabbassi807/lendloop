# Motion plan template

Fill every line before the first build call. Keep each to a few words. Paste the finished plan into your notes or the reply to the owner.

```
PIECE        name · length (s) · aspect (16:9 / 9:16 / 1:1) · platform (generic / youtube / reels / tiktok / shorts)
AUDIENCE     who watches, where (feed, stream overlay, site hero)
MESSAGE      one line the viewer must leave with
HOOK         what is readable by 2–3 s (never the logo)
HERO MOMENT  the one signature beat — what, at which second / bar
MEDIUM       footage / photo cut-outs / type only / UI / 3D-ish depth stack — and the texture (grain, clean, analog)
MUSIC        track · bpm · where the drop / section change is (tpl_music returns beats)
RHYTHM MAP   section → bars → what happens (intro 2 bars: hook; build 4 bars: cuts tighten; drop: hero; outro: CTA / logo)
EDIT         ~N visual changes, of which K designed transitions (2–4 per 30 s)
SIGNATURE    one transition family + at most one accent family, fixed direction and duration
PERSONALITY  curve family (expo / quart / smooth) · overshoot policy (none / one 2–6 % settle per scene)
TYPE         display face + weight · text face · case · tracking
PALETTE      ground · ink · ONE accent (hex)
LAYOUT       hero position system (left-aligned editorial / centred / grid / bento 3–6 tiles)
SOUND        3–8 hits: which moments get a whoosh / impact / riser; duck depth
FINGERPRINT  axes that differ from the pack (need 3 of 5): face · palette · curve · transitions · layout
```

## Example (30 s product promo, 9:16, reels)

```
PIECE        "Field Notes" · 30 s · 9:16 · reels
AUDIENCE     makers scrolling Reels, sound often off
MESSAGE      notes that sync before you put the pen down
HOOK         "Write it once." masked rise at 0.4 s, readable by 1.2 s
HERO MOMENT  bar 9 (14.9 s): UI capture slams to full frame on the drop, type smash "Everywhere."
MEDIUM       phone UI captures in a depth stack, paper-grain overlay, real hands footage
MUSIC        ramp-it-up · 128 bpm · drop at 14.9 s
RHYTHM MAP   intro 2 bars hook · build 4 bars cuts every bar then every 2 beats · drop hero · 4 bars features · 2 bars CTA
EDIT         ~16 changes, 3 designed transitions (whip ×2, one zoom accent on the drop)
SIGNATURE    whip, left→right, 10 frames each side; accent zoom_in on the drop only
PERSONALITY  quartOut, no overshoot
TYPE         Bricolage Grotesque 700, −2 % tracking · JetBrains Mono 500 labels, caps +8 %
PALETTE      #F4F1EA ground · #0E0D0C ink · #FF5A1F accent
LAYOUT       left-aligned editorial column inside x 120–960
SOUND        riser into the drop, impact on it, whip ×2, UI ticks under the counter, chime on CTA — 6 hits, duck −8 dB
FINGERPRINT  differs from pack on face (pack: Space Grotesk), palette (pack: lime on black), layout (pack: centred) → 3/5
```
