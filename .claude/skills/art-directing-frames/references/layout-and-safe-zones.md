# Layout and safe zones

## Safe zones (`tpl_check { platform }`, from `SAFE` in checks.mjs)

These are the fractions of the frame that text must stay out of.

| Platform | Top | Bottom | Left | Right | At 1080×1920 |
|---|---|---|---|---|---|
| generic | 5 % | 5 % | 5 % | 5 % | 96/54 px inset at 1920×1080 (EBU R95 graphics-safe) |
| youtube | 5 % | 7 % | 5 % | 5 % | |
| reels | 14 % | 35 % | 6 % | 6 % | text inside y 269–1248 |
| tiktok | 12.5 % | 34.4 % | 11.1 % | 11.1 % | x 120–960, y 240–1260; right 300 px clear below y 840 |
| shorts | 15 % | 30 % | 6 % | 12 % | |

For a piece that goes to all three vertical platforms, use the union: x 120–960 and y 288–1248, with the right 300 px clear below y 840.

## Grids

- **16:9:** 12 columns, gutters of 24–32 px, outer margin of 5 % or more. Put a left-aligned editorial column on columns 1–7, with the image on 6–12.
- **9:16:** 4 columns inside x 120–960. Stack type in the upper half of the safe zone; the lower third belongs to the platform UI.
- Snap hero text to a baseline (`valign: 'caps'` puts the cap centre exactly on y).

## Composition budget per frame

- One hero, 2–3 supporting elements, and one line of type. More than that reads as a slide or a dashboard.
- In a bento grid, use 3–6 tiles, one large anchor tile, 12–24 px radii, and gaps equal to the gutter. No more than two tiles move at once.
- Keep at least 30 % of the frame empty around the hero.

## Several assets in one frame (`tpl_collage`, `tpl_pip`, `tpl_depth_stack`, `tpl_matte_reveal`)

- Treat the main plate as ground truth: match the other layers to its black level and light direction.
- Separate layers in depth: background further back (scaled down, blurred 4–10 px), hero at 0, foreground slightly larger and moving faster. Parallax comes from depth, so do not exaggerate it ("wild parallax" means the layers are too close or the move is too big).
- Use a cut-out (from `tpl_import_layers`) over footage for a "multiple assets in one scene" feel. Mask type behind the cut-out for depth: type goes between the plate and the subject.
- Finish with one grain and grade pass over everything.

## Slide-like vs motion-designed

| Slide-like | Motion-designed |
|---|---|
| Centred title and subtitle on a flat ground | Off-centre type, the image bleeding off the frame |
| Elements appear and then sit | A camera push or drift during every hold |
| Each scene starts from empty | The previous scene's motion carries into the next (match cut, continued vector) |
| Same layout each scene | The layout system holds, the composition changes |
