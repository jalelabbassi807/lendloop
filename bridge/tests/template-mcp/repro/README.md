# Template repros

Template scripts that once showed a bug. Run one with:

    node bridge/mcp-call.mjs --server templates script bridge/tests/template-mcp/repro/<file>.json --save-images <dir>

## depth-occlusion.json: layers vanished in front of a far opaque layer (fixed 2026-12-14)

Expected: "LINE AT Z 300", "TITLE" and "LINE AT Z 150" over a grey card at z 900.
Seen before the fix: only "LINE AT Z 150"; the two z 300 layers were hidden by the card.

Not an engine bug. `tpl_camera` → `add_camera_move` (technique `camera.drift_parallax`,
packages/technique-library) keys a `z` hold on every layer it targets, by stack order. That moved the
card from z 900 to about z 106, in front of the layers left at z 300, so the engine hid them correctly.

Fix (bridge/template-mcp/server.mjs): `tpl_depth` remembers the depths it sets, per template, and
`tpl_camera` puts them back after the move (its result says "Kept depth: …"). `tpl_depth` also clears
any z keys first, so it works after a camera move too. `tpl_new` forgets the lists of a template
rebuilt under an old name.
