# Engine repros

Template scripts that show an engine bug. Run one with:

    node bridge/mcp-call.mjs --server templates script bridge/tests/template-mcp/repro/<file>.json --save-images <dir>

## depth-occlusion.json: 3D layers vanish in front of a far opaque layer

Found 2026-12-14 while building the parallax_photo kit, on the installed v1.2.8 engine.

Expected: the frame shows "LINE AT Z 300", "TITLE" and "LINE AT Z 150" over a grey card.
Seen: only "LINE AT Z 150" shows. The two layers at z 300 are hidden by the card at z 900, which is behind them.

What the experiments showed (the parallax_photo kit, cut down one piece at a time):

- The hidden layer comes back when the opaque far layer is deleted, or when there is no 3D camera.
- In the kit it also came back when the cinematic title (a track-matted layer, drawn by the special
  `predraw` path of `render_graph/threed.cpp`) was removed.
- The depth matters, not the position: in the kit, with the far layer at z 900, a text layer at z 120,
  150 or 200 shows, and at z 250, 299, 300 or 301 it is hidden. Moving it in x or y, or above the
  title in the stack, changes nothing.
- So this is a depth test that fails against a layer far behind, not a wrong draw order. One guess:
  both depths clamp to the same value past the camera's depth range, and the tie loses the reversed-z
  test.

Not fixed: this PC has no C++ toolchain, and Premation runs the release engine binary, not one built
from `native/`. The kits avoid it: parallax_photo keeps its kicker at z 150.
