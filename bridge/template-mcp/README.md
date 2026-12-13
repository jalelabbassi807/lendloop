# premation-templates — make templates by calling functions

An MCP server for building After Effects-style templates (motion graphics with
editable fields, like Essential Graphics / MOGRT) in Premation. Claude calls
functions with parameters (coordinates, shapes, colours, timing, presets) and
never writes code.

```
Claude Code ──MCP──▶ bridge/template-mcp/server.mjs ──MCP──▶ bridge/mcp/index.js ──pipe──▶ Premation
```

Registered in `.mcp.json` as `premation-templates`. Premation must be running
(`bridge/start-premation.ps1` on Windows, `bridge/start-premation.sh` on Linux).

## Fastest start: kits

`tpl_kit(kind, name, texts?, colors?, width?, height?, duration?)` builds a complete animated
template with editable fields in one call: **lower_third, subscribe, title_card, chapter,
end_screen, stinger, social_handle, countdown**, and for gaming / streams **facecam_frame, kill_feed,
victory, starting_soon, brb, follower_alert, quote, notification, poll, score_bug**, and general
**timeline, comparison, testimonial, product_promo, event, sale, logo_intro, credits, checklist, agenda**, and motion-design templates **cinematic_opener,
glitch_opener, neon_sign, typographic_promo, instagram_story (1080×1920), youtube_intro, photo_slideshow,
text_reveal_opener, minimal_titles, transition_pack**, and real-3D **gold_title, chrome_title, logo_spin_3d,
shapes_3d_opener, product_turntable, parallax_photo**, and intro / broadcast **news_flash, documentary_opener,
podcast_intro, ai_chat, hud_title, carousel_gallery, map_intro, name_card, mad_zoom_opener**
(list kits take `items`, e.g. timeline `"2019|Founded"`, credits `"Role|Name"`; comparison `itemsLeft` / `itemsRight`). texts: title, subtitle (number / left / right where
they apply); colors: primary, secondary, dark, light. A kit is an ordinary template with a recipe,
so every function below refines it (`tpl_edit_step`, `tpl_retheme`, `tpl_copy_template` to 9:16…).

## Functions

| Function | What it does |
|---|---|
| `tpl_open_pack(name)` | Open (or create) a pack: one project holding many templates |
| `tpl_new(name, duration, width?, height?, fps?, background?)` | Start a template |
| `tpl_select(name)` / `tpl_delete_template(name)` / `tpl_list()` | Switch, remove, list |
| `tpl_background(id, colors[], kind?, angle?)` | Solid (1 colour) or gradient (2–4) backdrop |
| `tpl_shape(id, shape, x, y, width, height, fill, stroke?, cornerRadius?, rotation?, …)` | rect, ellipse, line, star, polygon. x/y = centre |
| `tpl_text(id, text, x, y, font?, size?, weight?, color?, align?, tracking?, shadow?)` | align left: x = left edge |
| `tpl_icon(id, icon, x, y, size?, color?)` | bell, play, star, check, heart, arrow, like, trophy, controller, subscribe |
| `tpl_set(id, …)` / `tpl_delete(ids)` / `tpl_effect(id, type, params)` | Change, remove, add an effect |
| `tpl_animate(id, preset, at, duration?, direction?, distance?, amount?, easing?)` | fade_in/out, slide_in/out, pop_in/out, zoom_in, grow_x/y, shrink_x/y, pulse, bounce, shake, wiggle_rotate, spin, letters_in, typewriter |
| `tpl_keys(id, prop, keys[])` | Raw keyframes when no preset fits |
| `tpl_expose(id, label, kind, prop?, alsoIds?)` | Make it editable: text, color, font, toggle, scale |
| `tpl_unexpose(fields)` | Remove editable fields |
| `tpl_preview(at)` / `tpl_filmstrip(cells)` | See a frame / the motion |
| `tpl_save()` / `tpl_export(format)` | Save; render mov (ProRes 4444 + alpha), mp4 or png to `E:\AI\template-pack` |

### Brand library (kept across sessions, in `template-library.json`)

| Function | What it does |
|---|---|
| `tpl_palette(colors)` | Named colours; afterwards every colour parameter accepts `"$name"` |
| `tpl_text_style(name, font, size, weight, tracking, color, …)` | Named text style for `tpl_text(style: …)` |
| `tpl_library()` | Show saved colours and styles |

### Layout

| Function | What it does |
|---|---|
| `tpl_place(id, anchor, margin?)` | Put a layer's visible box at top_left … bottom_right / center, `margin` px in |
| `tpl_align(ids, edge, to?, gap?)` | left / center / right / top / middle / bottom, or below / above / left_of / right_of another layer |
| `tpl_distribute(ids, axis, gap?)` | Even spacing along x or y |
| `tpl_order(id, front|back|above|below, relativeTo?)` | Stacking |
| `tpl_group(id, children)` | Invisible parent: animate it to move everything together |

Layout moves keyframed motion with the layer, so it works before or after animating.

### Motion and look

| Function | What it does |
|---|---|
| `tpl_stagger(ids, preset, at, step)` | One preset on many layers, offset in time |
| `tpl_loop(id, float|sway|spin|pulse|wiggle|blink, speed, amount)` | Continuous motion |
| `tpl_reveal(id, wipe_right|wipe_left|wipe_down|wipe_up|iris, at, duration, hide?)` | Animated mask reveal or hide |
| `tpl_line(id, x1, y1, x2, y2, color, width, drawAt?)` | A line that draws itself on |
| `tpl_style(id, shadow|glow|outline|bevel|…, color, size, …)` | Layer styles |
| `tpl_repeat(id, copies, offsetX, offsetY, rotation, …)` | Repeater: rows, grids, rings |
| `tpl_camera(move, at, duration)` | 3D camera moves (push_in, drift_parallax, whip_pan, …) |
| `tpl_motion_blur(on, ids?)` | Motion blur |

### Media slots (drop-in footage)

| Function | What it does |
|---|---|
| `tpl_media_slot(id, x, y, width, height, fit?, label?, placeholder?)` | A box where the template's user drops a clip or picture. fit cover / contain / native. `label` makes it an editable field; `placeholder` draws a frame behind it |
| `tpl_import(paths)` | Bring files into the pack. Premation asks the user to Allow once per call, so import everything in one call |
| `tpl_media(id, media)` | Put an imported file (name, path or asset id) into a slot, framed by its fit |

Media fields also work in `tpl_fill` and `tpl_batch` (value = an imported file name).

### Fitting, anchors, parts, editing

| Function | What it does |
|---|---|
| `tpl_fit_text(id, maxWidth, maxHeight?, minSize?)` | Shrink text to fit; kept as a rule and re-applied after every fill |
| `tpl_fit_box(box, text, padX?, padY?, axis?)` | Resize a shape around a text layer (a pill that grows with its label); re-applied after fills |
| `tpl_anchor(id, point)` | Move the anchor (scale / rotate point) without moving the layer |
| `tpl_progress_bar(id, x, y, width, height, track, fill, from, to, at, duration)` | Track + fill growing from the left |
| `tpl_particles(id, snow|rain|bubbles|sparkles|stars|confetti, …)` | Full-frame particles over the layers below |
| `tpl_burst(id, x, y, count?)` | Radial burst accent |
| `tpl_wipe(id, bars|slide|circle, at, duration, colors, direction)` | Full-frame transition from shapes |
| `tpl_sounds()` / `tpl_sfx(sound, at, level?)` | Built-in sound effects |
| `tpl_info(id)` | A layer's properties and keyframes |
| `tpl_shift_time(ids, by)` / `tpl_clear(id, props?)` | Retime / remove animation |
| `tpl_copy_style(from, to)` | Copy fill, stroke, radius, font |
| `tpl_duration(seconds)` | Template length |

`tpl_export` and `tpl_batch` also write webm and gif.

### Text effects, badges, bulk editing

| Function | What it does |
|---|---|
| `tpl_text_fx(id, effect, at, duration, color?, amount?)` | words_in, lines_in, blur_in, scale_letters, rotate_letters, skew_in, tracking_in, scramble (decode), wave, color_sweep, outline_fill |
| `tpl_badge(id, kind, x, y, width, height, color, text?)` | ribbon, speech_bubble, starburst, tag, arrow, hexagon, chevron, shield, circle, pill; text auto-fits |
| `tpl_counter(id, from, to, x, y, at, duration, size?, decimals?, commas?)` | A counting number (score, views); monospace digits |
| `tpl_grid(ids, columns, x, y, gapX, gapY)` | Arrange layers in a grid |
| `tpl_duplicate(id, newId, dx, dy, dt)` | Copy a shape / text layer with its keyframes |
| `tpl_recolor(from, to)` | Swap a colour on every layer |
| `tpl_bulk_set(ids, props)` / `tpl_visibility(ids, visible)` | Many layers at once / show-hide |
| `tpl_timeline()` | When each layer animates |
| `tpl_easing(id, easing, prop?)` | Re-ease keys: linear, easeIn/Out/InOut, hold, overshoot, snappy, smooth, anticipate |

### Recipes: copy, resize, share

Every building call is recorded per template (in `template-pack\recipes\packs`). The recipe is the
template, as function calls — no code.

| Function | What it does |
|---|---|
| `tpl_recipe(name?)` | Show a template's recorded calls |
| `tpl_copy_template(name, newName, width?, height?, mode?)` | Copy, or rebuild at another size: `pin` keeps each element near its edge (a lower third stays at the bottom of a 9:16 frame), `fit` scales the whole design to fit |
| `tpl_save_recipe(name?, file)` / `tpl_load_recipe(file, name?, width?, height?)` | A template as a portable JSON file; load it into any pack |

### Editing through the recipe

These rebuild the template from its recipe, so nothing is lost or half-applied.

| Function | What it does |
|---|---|
| `tpl_undo(steps?)` / `tpl_rebuild()` | Undo the last calls / rebuild cleanly |
| `tpl_edit_step(step, args)` | Change one step's parameters (numbers from `tpl_recipe`) |
| `tpl_remove_step(steps)` | Remove steps, and every later step that uses the layers they made |
| `tpl_retheme(colors)` | Swap colours everywhere, icons and badges included |
| `tpl_retime(factor)` | Faster (0.5) or slower (2) — all times and the length |

### Annotations and screen effects

| Function | What it does |
|---|---|
| `tpl_callout(id, x, y, text, side?, distance?)` | Dot on a target, a line drawing out to a label pill |
| `tpl_highlight(id, x, y, width, height, shape?)` | A circle / box that draws itself around a spot |
| `tpl_spotlight(id, x, y, radius, darkness?)` | Darken everything but a round area |
| `tpl_split_screen(id, direction?, labels?)` | Two media slots with a divider |
| `tpl_cursor_click(id, x, y, fromX?, fromY?)` | A cursor glides in and clicks, with a ripple |
| `tpl_ticker(id, items, y, speed?)` | Looping scrolling text bar |
| `tpl_flash` / `tpl_glitch` / `tpl_screen_shake(id, at, duration, …)` | Hits and impacts over everything below |
| `tpl_grade(id, look, amount?)` | warm, cool, punchy, vintage, noir, dreamy, teal_orange, vhs, old_film, duotone |

### Charts, text tools, backgrounds, guides

| Function | What it does |
|---|---|
| `tpl_bar_chart(id, x, y, width, height, values, labels?, colors?, suffix?)` | Bars grow from the baseline in turn, values on top |
| `tpl_donut_chart(id, x, y, radius, values, colors?, centerText?)` | Segments draw around a ring |
| `tpl_line_chart(id, x, y, width, height, values, color?)` | The line draws point to point, with dots |
| `tpl_stat(id, value, label, x, y)` | A KPI: counting number + label |
| `tpl_arrow(id, x1, y1, x2, y2)` | An arrow that draws on |
| `tpl_dashed(id, dash?, gap?, dot?, speed?)` | Dashed / dotted outline, optionally marching |
| `tpl_paragraph(id, text, x, y, width)` | Wrapped body text |
| `tpl_marker(id, text)` | A highlighter swipe behind a text layer |
| `tpl_bullets(id, items, x, y, bullet?)` | dot / check / number / arrow / star bullets, items slide in |
| `tpl_pattern_bg(id, pattern, colors?, size?, drift?)` | grid, dots, stripes, checker, noise, cells |
| `tpl_animated_bg(id, blobs|hue_cycle, colors?)` | A living background |
| `tpl_safe_area(show?)` | Title / action safe guides (never exported) |

`tpl_media_slot` also takes `shape: "circle"` (avatars). A "$" in text is plain text; "$name"
means a palette colour only in colour parameters.

### Motion-design building blocks

| Function | What it does |
|---|---|
| `tpl_title(id, text, style, subtitle?, …)` | cinematic, glitch, slam, split_reveal, rise, neon, flip, stomp, typewriter, outline, glow, liquid, gold, pop, burn |
| `tpl_transition(id, style, at, duration?)` | zoom_blur, spin, pixelate, light_leak, blur, glitch, flash, slide, circle, bars, mad_zoom, split, camera_roll, shake_zoom, burn, liquid — over everything below |
| `tpl_slideshow(id, count, each?, transition?)` | Full-frame media slots ("Photo n") with Ken Burns moves and transitions |
| `tpl_ken_burns(id, from?, to?, panX?, panY?)` | Slow zoom and pan |
| `tpl_text_media(id, text, size?)` | Video / picture seen through the letters (track matte) |
| `tpl_kinetic(id, lines, each?, styles?)` | Kinetic typography: punch, slide, rotate, rise |
| `tpl_overlay(id, kind, amount?)` | grain, light_leaks, dust, scanlines, vignette, halation, vhs, grunge, paper (an opaque paper texture: for backgrounds), film_burn, dreamy, chrome |

### Camera moves, elements and custom shapes

| Function | What it does |
|---|---|
| `tpl_cam(id, move, at?, duration?, intensity?)` | A 2D virtual camera over everything below (no 3D setup): push_in, pull_out, punch_zoom, mad_zoom, bounce_zoom, pan_left/right, tilt_up/down, roll, dutch, handheld, float, whip_left/right, earthquake, dolly_zoom |
| `tpl_carousel(id, count, radius?, cardWidth?, cardHeight?, speed?)` | A turning 3D ring of media slots ("Card n") |
| `tpl_glass_card(id, title, subtitle?, x?, y?)` | Glassmorphism name card that slides in and floats |
| `tpl_scribble(id, kind, x, y, width?, height?)` | Hand-drawn circle, underline, arrow, cross, check, box that draws itself on |
| `tpl_hud(id, x, y, size?, label?)` | Sci-fi HUD: spinning dashed rings, ticks, crosshair, scrambled label |
| `tpl_chat(id, messages, …)` | Chat bubbles popping in, with typing dots; text colour follows the bubble |
| `tpl_map_pin(id, x, y, label?)` | Pin drop with bounce, pulsing rings and a label |
| `tpl_path(id, paths, box, x?, y?, scale?)` | Custom vector parts from SVG path data (fill, gradient, stroke, opacity) — mascots and characters built as separately animatable parts that share one design space |

### Reading a picture as layers

| Function | What it does |
|---|---|
| `tpl_read_layers(file, trace?, minArea?, full?)` | Any picture → layers JSON (name, z, bounds, centre, area, colour, fill, opacity, blend, visibility) + one SVG / PNG per layer + a contact sheet, in `template-pack/layers/<file>/` |
| `tpl_import_layers(file, prefix?, x?, y?, width?, only?, rename?, details?)` | The same layers as separate template layers, each where it sits in the picture, ready to animate by name |

| `tpl_split_layer(file, layer, polygon, name)` | Cut a read layer in two along a polygon (picture px) — for parts no model can see apart (a black brim on a black head); After Effects' duplicate + mask |

One model for every source, on established tools and the models Premation itself ships or pins
(electron/models.json):

- **PSD/PSB**: the real layers (**ag-psd**). **SVG**: the real top-level groups and shapes (**svgson**).
- **PNG/JPG**: **Segment Anything** — SlimSAM-77 (Premation's bundled Object Matte model) proposes objects
  and parts the way the engine's Find Objects does (grid clicks, SAM's three masks, score + stability,
  duplicates out); thin parts (a brim, an arm) are prompted with points on them and a "not" point on the
  body; **SAM 2.1 tiny** (Premation's tracking model) redraws every proposal with its 1024² masks;
  texture (no colour step to the surround) is not a layer; a whole its pieces cover goes. Each layer's
  hidden part is filled (push-pull) from its own colour, the background becomes a fitted gradient, and
  every layer is traced to vector (**VTracer**).
- **Depth**: **Depth Anything V2 Small** (Premation's Make 3D model): each layer's median depth (1 = near)
  orders the stack, a piece always above the shape that holds it.
- **Names by meaning**: **Florence-2 base** (transformers.js, local) captions the picture and detects objects; a
  layer matching a detected box is named after it ("Hat", "Cat", "Sandal"), a piece inside one at the same depth
  becomes "Penguin · yellow (bottom left)"; boxes covering the whole frame host nothing. CLIP on bare cut-outs
  proved wrong more often than right in the gallery and is off by default.
- Transparent pictures keep their transparency; a **Line art and details** layer holds what the stacked layers
  do not explain (outlines, eyes, stars); photographic layers are traced in detail.
- Speed: SAM point pruning (a click on a spot two stable masks already cover is skipped) and model sessions
  loaded once per process — 16–38 s per picture with naming, from 40–60 s without.
- Bounds, areas and colours are measured on what **resvg** draws.

**Structure** (read): every layer has a **holder** (the smallest layer containing it, or the larger one it attaches to — an arm
beside a body) and a **pivot** (where it touches its holder, else its centre); a transparent picture's leftover opaque layer
is its **Base** (Tux's body) and holds parts. **Text**: Florence-2 OCR with regions (`texts` in layers.json).
`fold: true` folds outlines / details into the layer they sit on; `maxLayers` caps busy photos.

**Control**:
- `tpl_import_layers(..., rig: true)` — anchors on pivots, parts parented to holders (folded details): move the body,
  everything follows; rotate a foot, it turns on its joint.
- `tpl_import_layers(..., editableText: true)` — the text's ink is cut out of the details layer and replaced by real
  text layers (template fields "Text 1…") in the ink colour.
- `tpl_layer_info(id?)` — an imported layer in template coordinates: box, centre, pivot, depth, holder, label.
- `tpl_parallax(strength?, move?)` — 2.5D parallax from the measured depth: layers into 3D, scale compensated by
  measuring what the engine draws, then a camera move.
- `tpl_import_layers(..., pixels: 'auto'|'vector'|'raster')` — photographic pictures (area-weighted interior texture,
  measured) and raster PSD layers come in as their **real pixels** (embedded PNG, drawn by Premation as is); flat art as
  vector. `fold: true` keeps outlines inside their layers (parallax, motion).
- `tpl_text_arc(id, text, x, y, radius, bend?, fitWidth?, font?, weight?)` — text along an arc, letter by letter, spaced
  with the font file's real glyph advances (Premation has no text-on-path).
- **Text re-set** (`editableText`): per text, `text-match.mjs` finds the ink (the colour split that gives one blob per
  letter), the angle (OCR quad), the curve (parabola fitted to the ink's centre line; arch / smile + radius), the **font**
  (each family Premation ships rendered with resvg and compared with the ink: tolerant overlap × natural width / height),
  size and tracking from the ink's tight box. Straight lines become fields fitted to the original width; curved lines
  become `tpl_text_arc` sized to the original arc length; the old glyph layers are left out.
- **Stable small pieces**: solid compact blobs left in the details layer (one colour, not line art) become layers.
- `tpl_import_layers(..., mode: 'subject')` — the photo-parallax construction: one **background plate** (the photo with its
  detected subjects removed, holes painted by LaMa) + the **subjects** cut out (Florence-2 boxes → SAM 2.1, ViTMatte edges).
  Nothing continuous is torn when layers move. `mode: 'layers'` keeps every object / part / depth plane.
- `tpl_parallax(style: 'slide')` (default) — flat layers slide at depth-set speeds with a gentle push: framing stays as designed
  and stack order keeps working (`insert: { Title: 0.38 }` puts a title between the background and the subject).
  `style: 'camera'` = real 3D + a camera move, measured as before.
- `tpl_parallax` measures the result: near / far layers must drift apart by `minShift` (4 % of the frame) or depth is
  raised; frame-filling layers get `overscan` (×1.25) so the move never shows their edges.
- Recipes survive renaming: layers are found by name or by the colour/position description they had; `exclude`
  ignores names that do not exist; `tpl_group` skips missing children.

**Photo kits** — `tpl_photo_kit(kind, name, files, texts?, items?, colors?)` builds a whole designed template
from your photos, laid out from what the reader finds in them (every step stays an editable recipe step):
- `product_reveal` — the product cut out (subject mode) and fitted right on a studio backdrop, light sweep,
  callouts on the product with their labels in a row above it, title / specs / price / CTA left.
- `photo_opener` — slide parallax with the title BEHIND the lead subject, placed where the subject covers least
  of it; when the subject fills the frame the title goes in front, lower third, with a soft shadow.
- `destination_series` — one scene per photo with chapter captions, light-leak transitions and an end card; the
  first in depth only when it has one clean compact subject (`depth: false` turns it off), the rest Ken Burns.
- `event_poster` — any aspect ratio. The headliner (file 1) is cut out in front of a stacked full-width headline
  with a colour glow. File 2 is optional: a soft duotone texture plate. Also date / venue, a price sticker and a
  lineup ticker (`items`). The performer is as large as it can be while every headline line stays readable,
  measured on its real cut-out: a line is at most ¼ hidden and no two neighbouring letters are lost; otherwise the
  headline comes in front. A side the photo crops sits on the frame edge. Wide frames split into a headline column
  and a performer half.
- `action_reel` — a FOOTAGE edit on a beat grid (`bpm`, 32 beats), 16:9 or 9:16 (`clips`: video files or
  `{file, in}`; `files[0]`: an athlete photo):
  - cold-open hook, then whip / flash / glitch quick cuts with captions (`items`);
  - the title as a window onto a clip (stacked words on vertical frames), which the camera flies through into the
    same clip;
  - split screen sliding in from opposite sides;
  - the athlete cut out over blurred footage, with a stat counter in Anton;
  - a one-beat burst, then an end card over darkened footage;
  - built-in sound effects on every hit.

  Each shot starts on its clip's busiest unused moment (motion energy). The clips are imported in ONE call, which
  Premation asks the user to Allow; if it's refused, the slots stay as labelled fields "Clip n".
Example: `bridge/tests/template-mcp/photo-kits.json`, `bridge/tests/template-mcp/action-reels.json`.

- `image_story` — ONE picture → a film. Sections sit on the music's phrases, with the depth reveal on its drop. Shot length follows the music's energy. Each detail shot's camera move is chosen from its subject's shape (a track along a wide subject, a tilt up a tall one, a push into detail, a drift when calm, an orbit when hot). Shots are found from the named things, the cut-out subjects and the textured regions (edge energy). The grade, the accent and the text colours (contrast-checked) come from the picture. `music` (+ `musicIn`, else chosen from the track), `look`, `font` / `font2`.
- Every kit takes `music`. The single-scene kits (product, opener, poster, series) keep moving: a breathing camera, beat hits, living elements, and the director's transitions between scenes.

**The director** (`director.mjs`, tested in `bridge/tests/template-mcp/director.test.mjs`). Every kit asks it before laying anything out:
- the music plan: in-point on the track's strongest stretch, downbeats, phrases, drop, energy;
- sections and the cut grid;
- a transition per cut, chosen by the music's energy, phrase and drop, never one of the last three, with its sound at a level relative to the music;
- a camera move per shot, never one of the last two, falling back to a push when the picture's edge would cancel it;
- tpl_cam hits (punch on hot downbeats, handheld when hot, float when calm);
- the picture's palette (k-means), a measured grade, WCAG-checked text colour;
- checks on the plan before any render.

Choices are seeded by the content, so the same picture and music always give the same film, and different pictures give different films.

**Several assets in one frame:**
- `tpl_pip`: a rounded inset with a shadow, a border and a float.
- `tpl_collage`: rounded cells popping in on a step; one cell can be promoted to full frame.
- `tpl_matte_reveal`: a layer revealed through a growing circle, rect or word.
- `tpl_depth_stack`: cut-outs from different pictures layered by depth in parallax.

**Style packs.** `style` on `tpl_kit` and `tpl_photo_kit` (sport, tech, luxury, editorial, playful, cinematic, minimal, retro) picks the headline face, the text face and, for `tpl_kit`, the palette. The pick is seeded per template, so two templates in one style differ and one template never changes. `tpl_kit` picks a style itself when none is given, and its hard-coded shades now derive from the palette. `tpl_type_style` records the faces in the recipe: any text whose call names no font follows it, in every tool that draws text. 15 more open-licence families ship in `resources/fonts` (`node scripts/fetchFonts.cjs`); the bridge, the export and the metrics all read that one folder.

**Transitions.** The seamless family is one continuous move through the cut, with the frame always covered: `zoom_in`, `zoom_out`, `spin_cw`, `spin_ccw`, `whip_left` / `right` / `up` / `down` (`strength`, `blur`). A whip is scaled by exactly twice its travel and a spin by the cover scale of its angle. Blur centres are offsets from the frame centre (0,0), and zoom blur is `radial-fast-blur`. The director gives each film a **signature**: one primary family, one accent family and plain cuts, never the same style twice running, with whips able to follow the camera's direction.

**Sound.** Premation's synthesiser has 17 more effects (whip, air / low / rising / falling whooshes, short and long risers, downlifter, shimmer, soft and hard hits, braam, glitch, data blips, bleeps, shutter). Each transition family draws from a pool of them, never one of the last two, and `riserFor` fits a riser to the time before a hit. `tpl_music(duck: [times])` dips the music under the big hits.

**Checks before a render** (`checks.mjs`, tested in `bridge/tests/template-mcp/checks.test.mjs`). `tpl_check(name?, platform?, ad?, motion?)` reads the template's recipe and measures its text with real font metrics:
- text inside the platform's safe zone (`generic`, `youtube`, `reels`, `tiktok`, `shorts`), not too small to read on a phone, and not on top of other text;
- no transition style twice in a row, no camera move three times in a row;
- sound present, media slots filled;
- with `ad`: a hook by 1.5 s and a call to action that stays to the end.

It then samples small frames from Premation and lists any stretch that stands still for a second or more (about 2 s for a 30 s film). Every kit runs the plan checks when it builds and reports them in its answer. Kits take `platform`; the vertical product layout sits inside that platform's safe band.

**Font metrics** (`fonts.mjs`, tested against Premation's own renders in `fonts.test.mjs`). `measure`, `capBox`, `fitSize` and `yForCapCentre` read the shipped font files (fontkit), so the kits size and place text from real widths, not guesses. Left-aligned text sits on its baseline at `y`; centred text has its baseline at `y + size × (asc − desc) / (2 × (asc + desc))`; tracking is px per letter.

**Licences:** `node bridge/template-mcp/asset-manifest.mjs --write` regenerates `ASSETS.json`: each font file's embedded licence, each library's declared licence, the model folders (to confirm at source) and the test-asset records (never shipped). It exits non-zero if a font or library has no licence.

**Music:** `tpl_music(media, at, in, duration, level, fades)` places a track and returns Premation's beat analysis on the template's clock. The analysis is cached per track, and `analyse: false` places the track only. `tpl_sfx(media)` places imported sound files. `tpl_profile` times every Premation round trip.

**Reading video** — `tpl_read_video(file)` reads a clip in code (ffmpeg filters, no model): duration, brightness,
its own cuts, its busiest moments (1 s windows by mean frame difference) and a motion curve per half second
(`video-read.mjs`, cached beside the layer reads). `tpl_media_slot` takes `media` (fill now) and `in` (the clip
time that plays when the slot starts: a trim), and so does `tpl_text_media` (plus start / end).
`tpl_counter(font)` counts in a real font: one text layer per shown value, grouped under its id.

Gallery test (`bridge/tests/template-mcp/layers-gallery.mjs`): reads every picture of
`template-pack/tests/web` (Wikimedia Commons, licences in sources.json) + the brand and PSD / SVG samples,
rebuilds each from its layers alone and reports the rebuild error. Current: 0.8–7.9 % for all 12. `method: "trace"` = Image Trace only.

Models are found in `~/.premation-bridge/userData/models/<id>/` (or the app's userData); without SAM 2.1
or depth the reader still works with SlimSAM and stacking order.

Example: `bridge/tests/template-mcp/og-mascot.json` draws a mascot as parts (body, face, mouth / smile, hat, sunglasses) and animates hat off → smile → sunglasses on.

### Real 3D and finishing (needs the GPU)

| Function | What it does |
|---|---|
| `tpl_3d_setup(rig, floor?, camera?)` | studio, sunset, neon, product, dramatic lighting (key, fill, rim, environment) |
| `tpl_3d_text(id, text, depth?, bevel?, material?)` | Extruded, bevelled text: gold, silver, chrome, copper, plastic, clay, matte, glass, toon |
| `tpl_3d_shape(id, shape, x, y, z?, size?, height?, material?)` | sphere, cube, box, cylinder, cone, torus, capsule, plane |
| `tpl_depth(ids, z)` | Layers in depth for real parallax |
| `tpl_loop` spin_y / spin_x / turntable | 3D spins |
| `tpl_shine`, `tpl_gradient_text`, `tpl_long_shadow`, `tpl_morph`, `tpl_lens_flare` | Sheen, gradient fill, flat long shadow, shape morph, travelling lens flare |

`tpl_camera` keeps backgrounds flat (2D) behind the scene (`keep2d` for more), removes the rig's
still camera when a move brings its own, and rebases camera x / y keys that Premation's
technique library writes as offsets around 0 (an upstream bug, see PLAN_NOTES).

### Named visual techniques (after the Eyecandy technique library)

| Function | What it does |
|---|---|
| `tpl_techniques(search?)` | The vocabulary: each technique, what it looks like, when to use it |
| `tpl_technique(id, technique, target?, at?, duration?, amount?)` | echo_print, step_print, stutter, datamosh, kaleidoscope, tilt_shift, thermal, x_ray, night_vision, pixel_art, dither, ascii, halftone, color_shift, wigglegram, feedback, fisheye, distortions, motion_blur, strobe, vintage, vhs, halation, duplication, mirror, whip_pan, crash_cut, freeze_frame — over everything below, or on one layer |

### Using a template

| Function | What it does |
|---|---|
| `tpl_fields()` | The editable fields |
| `tpl_fill(values)` / `tpl_reset()` | Fill fields by id or label / back to defaults |
| `tpl_batch(rows, format)` | One render per row of values (data-driven templates) |

Layers are named by the `id` you give them, so every call reads like the
design: `tpl_animate {"id":"Name bar","preset":"slide_in","at":0.1,"direction":"left"}`.

## Example

`bridge/tests/template-mcp/lower-third.json` builds a complete lower third
(bars, name, subtitle, icon, in/out animation, six editable fields) from 30
function calls; `subscribe.json`, `gameplay-frame.json`, `level-up.json`, `stats-card.json`, `recipes.json`, `recipe-edits.json`, `highlights.json`, `kits.json`, `kits-gaming.json`, `explainer.json`, `kits-general.json`, `motion.json`, `kits-motion.json`, `three-d.json`, `kits-3d.json` and `techniques.json` exercise the other functions (palette, styles,
layout, group, stagger, loops, reveal, line, repeater, fill and a two-row batch).
Run one without Claude:

```bash
node bridge/mcp-call.mjs --server templates script bridge/tests/template-mcp/lower-third.json --save-images bridge/out/template-mcp
```

## Premation changes behind it

- New Premation tool `set_template_fields` (replace / merge / remove), so a
  composition's Essential Graphics fields can be set over MCP.
- New Premation tools `create_media_slot` and `fill_media_slot` (an empty image
  layer carrying the slot rect and fit; filling swaps its source and fits it), and
  `get_template_fields`.
