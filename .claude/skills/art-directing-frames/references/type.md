# Type

## Faces shipped with Premation, by style

These are `STYLES` in `bridge/template-mcp/director.mjs`. Each tuple is face, weight, tracking (%). `tpl_type_style { style }` picks one display and one text face per template.

| Style | Display faces | Text faces | Case |
|---|---|---|---|
| modern (default) | Space Grotesk 700 −2, Unbounded 600 −2, Syne 700 −1, Bricolage Grotesque 700 −2, Archivo 800 −2 | Inter 500, JetBrains Mono 500, DM Sans 500 | as written |
| sport | Archivo 900 −2, Barlow Condensed 800, Big Shoulders Display 900, Anton 400 | Barlow Condensed 600, Inter 600 | caps |
| tech | Space Grotesk 700 −2, Unbounded 600 −2, Rajdhani 700 | Inter 500, JetBrains Mono 500 | as written |
| luxury | Instrument Serif 400 −1, Bodoni Moda 500, Cormorant 500 | Inter 400, DM Sans 400 | as written |
| editorial | Instrument Serif 400 −1, Fraunces 600 −1, Bricolage Grotesque 700 −2 | Inter 500, DM Sans 500 | as written |
| playful | Bricolage Grotesque 800 −2, Syne 800 −1, Unbounded 700 −2 | DM Sans 500, Inter 500 | as written |
| cinematic | Instrument Serif 400, Space Grotesk 500 +6, Cormorant 500 +4 | Inter 400, JetBrains Mono 400 | caps |
| minimal | Inter 700 −3, DM Sans 700 −2, Space Grotesk 600 −2 | Inter 400, DM Sans 400 | as written |
| retro | Syne 800 −1, Unbounded 800 −2, Fraunces 900 −1 | Space Grotesk 500, DM Sans 500 | as written |

Also shipped (from `scripts/fetchFonts.cjs`): Orbitron, Cinzel and Fredoka. Use them only when the brief asks for exactly that voice: sci-fi, classical or kids.

## Display blocklist

Do not use these as display faces: Montserrat, Poppins, Open Sans, Lato, Roboto, Arial, Helvetica, Impact, Comic Sans MS, Bebas Neue. Do not use the Montserrat + Open Sans pair anywhere. In data on designer-favoured sites, Poppins appears on 1.1 %, Montserrat on 0.5 % and Open Sans on 0.3 %, against about 6 % of all sites. That gap is why these faces read as template defaults.

## Sizes (1920×1080; scale by height for other frames)

| Role | Size | Notes |
|---|---|---|
| Hero line | 140–260 px | one line, two at most; a 3:1 or bigger ratio to the body |
| Headline | 90–140 px | |
| Body / subtitle | 40–56 px | cap height ≥ 7 % of frame height if it must be read (≈ 52 px+ in most grotesks) |
| Label (mono, caps) | 22–32 px | +5 to +12 % tracking; not the message |

At 9:16 (1080×1920), readable text needs a cap height of at least 3.9 % of the frame height, which is 75 px or more. Keep hero lines short: three or four words a line.

## Pairing rules

- Grotesk display + mono labels (modern, tech).
- Serif display + grotesk text (editorial, luxury).
- Condensed display + condensed text (sport).
- Never two display faces. Never a serif and a different serif.
- Weight contrast carries hierarchy as much as size: 700–900 display against 400–500 text.

## Motion-specific type rules

- Reveal by **line** (calm, premium), **word** (energetic) or **character** (short strings only, 12 characters or fewer).
- Motion blur on type only at peak velocity, and never while the type is being read.
- Hold every line at least max(0.83 s, characters ÷ 15, 0.5 + 0.3 × words). `tpl_check` flags shorter holds.
