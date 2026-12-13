# PLAN_NOTES: Premation + Claude Code bridge (cloud test)

Source plan: "Premation + Claude Code bridge: cloud test plan" (Dec 12, 2026).
Re-read this file instead of re-exploring. How to run it: `bridge/README.md`.

## Pinned versions

- Source: `isroil01/premation` @ `a9fe87c` (package `motion-editor` 1.1.1), copied
  over the old lendloop contents on branch `claude/elegant-carson-3xigtw` (the
  session's only push branch, used instead of the plan's `claude-bridge`).
  `main` still holds the old lendloop app.
- Prebuilt engine: release **v1.2.8** `Premation-Linux-x86_64.AppImage`
  (sha256 `82ee107783acc8022070eeb8f71abeebbbe4baa3a2706aa4ae2ee14f4839f778`),
  extracted to `/home/user/premation-dl/squashfs-root` (outside the repo).
  Electron 44.4.5, engine `0.2.0-c2`.

## Findings that changed the plan

1. **No WebGL path any more.** Since 2026-09 the engine is a C++ process
   (`premation-engine`, Dawn → Vulkan). The plan's ANGLE SwiftShader WebGL2 check
   became **SwiftShader Vulkan** (`VK_ICD_FILENAMES=<app>/vk_swiftshader_icd.json`).
   Engine log: `gpu_ready adapter="SwiftShader Device (Subzero) (software)" backend=Vulkan`.
   No GPU, and the fallback was never needed.
2. **The bridge already exists upstream** (docs/MCP_PLAN.md): a unix-socket door
   plus a 0600 token in Electron main, and a stdio MCP server bundle. It has
   **116 tools** in this source (the plan said 74; the v1.2.8 release has 168). So
   phase 3 became wiring it up and making it work headless, not writing a new server.
   The plan's extra tools map to existing ones: project_state → `describe_scene` /
   `list_compositions` / `get_app_state`; save/open → `save_project` /
   `open_project`; render_frames → `render_frame` / `render_filmstrip` (+ CLI);
   undo → `begin_edit` / `end_edit(commit:false)`.
3. The release AppImage is the **server edition** (Claude needs a sign-in), so the
   local edition is built from source, with `PREMATION_ENGINE_PATH` pointing at the AppImage engine.
4. Headless blockers fixed (all env-gated, see bridge/README.md): the Save dialog,
   the "Unsaved changes?" modal, `create_project` not naming the project, and the
   spellchecker contacting redirector.gvt1.com.
5. Upstream `package-lock.json` is out of sync (`npm ci` refuses), so `npm install`
   was used. The Electron download needed `NODE_USE_ENV_PROXY=1 node node_modules/electron/install.js`.

## Status: all gates pass

| Gate | Result | Evidence |
|---|---|---|
| 0 Environment | PASS: Node 22.23, npm 10.9, ffmpeg, xvfb, software Vulkan | engine log |
| 1 Headless render | PASS: `render fixture.json --format png` → 320×180 #2266ff, 0.5 s | results/frames/gate1-cli-fixture.png |
| 2 Tools + format | PASS: bridge/TOOLS.md (116 tools). Bundle reopened and re-saved byte-identical, also after edit + rollback | — |
| 3 Bridge call changes project | PASS: `create_project` / `create_layer` through socket → visible in `describe_scene` | — |
| 4 Claude Code lists tools | PASS: `claude -p --mcp-config .mcp.json` sees **116** `mcp__premation__*` and calls them. In this session `.mcp.json` shows "pending approval" until the user approves it | — |
| 5 T1–T5 | PASS (below) | results/frames/* |

| Test | Result |
|---|---|
| T1 single tool | PASS: comp "Test" 1920×1080, 5 s, 30 fps in `list_compositions`; frame rendered |
| T2 title card | PASS: 4 frames (0 / 0.5 / 1 / 2.5 s) fade "BuyDirect" in, white on #FF6A00; one editable text layer, opacity + y keys, easeOut |
| T3 logo reveal | PASS after fix: null "Zoom" 1→1.08 linear (slow zoom), circle scale 0→1 bezier overshoot, NOVA slide-up + fade easeOut |
| T4 self-fix | PASS: happened for real, not staged. First T3 build wrote comp-px y keys on a parented layer, so NOVA was off screen in every filmstrip cell. Spotted in the frames, keys rewritten in local space, re-rendered: fixed |
| T5 batch | PASS: CSV of 3 products → `AeroPress Go.motion`, `Nimbus Headphones.motion`, `Terra Water Bottle.motion`, each with its own text and colour |
| One plain command | PASS: a fresh `claude -p` given only "5-second title card: BuyDirect, white on orange, fades in" built and saved "BuyDirect Card" (4 editable layers) in 37 s; 4 frames checked |
| CLI render of a Claude-made project | PASS: T3 frames via `render --format png --range`, identical to in-app renders |
| Local only | PASS: `bridge/net-audit.py`: 10 processes, 60 sockets, all unix, zero TCP/UDP; no proxy egress after the spellchecker fix. In-app provider IPC not registered (`aiKeys:status` → "No handler") |

Unit tests: `tsc -b` clean. jest on edition, mcp, confirmDiscard, ProjectManager,
frontDesk, mcpHost and ipcRegistration: 12 suites pass, plus new tests for the
three behaviour changes.

## BuyDirect 10-second logo reveal (follow-up request)

- Project: `bridge/results/projects/BuyDirect Logo Reveal.motion`, 7 editable layers
  under a "Camera push" null (1→1.07 over 10 s): orange circle mark (bezier pop),
  pulse ring, "B", "BuyDirect" wordmark (slide up + fade), underline (draws on),
  tagline. Scripts: `bridge/tests/buydirect-reveal*.json`.
- First build put the children in the top-left: `create_layer` x/y are COMP px even
  with `parent`, but `set_keyframes` / `update_layer` on a child are LOCAL. Fixed
  with `update_layer` and seen in the filmstrip.
- Video: `bridge/results/BuyDirect-logo-reveal-10s.mp4` (1920×1080, 30 fps, 300
  frames, H.264). Made from 300 `render_frame` calls (286 s) + ffmpeg.
- **Engine streaming export stalls here:** `render --out x.mp4` and
  `--format png-sequence` reach 100% of frames, then never finish (system or
  bundled ffmpeg, draft or high; no ffmpeg child alive). Single PNG stills are fine.
  Suspect the finishing/audio step with no audio device (`ma_device_init: No
  backend`). Check on the 1060 PC; if it works there, it is container-only.

## Known quirks (upstream, not fixed)

- On a restart the app restores the last session's unsaved doc as "Untitled";
  the headless prompt saves it as `Untitled.motion` (kept, not discarded).
- New projects carry an empty "Composition 1" next to the requested comp at times.
- `save_project` when no project is open returns an error (harmless).

## GTX 1060 PC (Windows 11) — done 2026-12-13

Checkout: `E:\AI\lendloop`. Engine + ffmpeg from the v1.2.8 Windows release,
installed per-user with `Premation-Setup-Windows.exe /S /currentuser /D=E:\AI\premation-dl\app`.
Node 26.13, npm 11.20. `npm install`, `build:local`, `electron:compile` clean.
`npm install` skipped the Electron download: run `node node_modules/electron/install.js`.

- Start: `powershell -ExecutionPolicy Bypass -File bridge\start-premation.ps1 -Headless`
  (a real window; `-Headless` only answers the Save prompts). The door is a named
  pipe, address in `%USERPROFILE%\.premation-bridge\userData\mcp\endpoint.json`;
  `bridge/mcp/index.js` and `.mcp.json` now find it on both platforms.
- GPU: `gpu_ready adapter="NVIDIA GeForce GTX 1060 6GB" backend=D3D12` (Dawn picks
  D3D12 on Windows, not Vulkan).
- T1: PASS through the bridge, `render_frame` in 22 ms.
- **MP4 export works here.** `render "BuyDirect Logo Reveal.motion" --out x.mp4`:
  300 frames, 1920×1080, 30 fps, H.264 yuv420p, **6.7 s** (vs 286 s of
  `render_frame` + ffmpeg in the container, where export stalled). So the stall is
  container-only. Needs `FFMPEG_PATH` = the release's `resources\ffmpeg\ffmpeg.exe`
  (the launcher sets it); without it: "starting the encoder: the executable was not found".
- Output matches the container MP4 frame for frame in timing; the wordmark font
  renders slightly wider (different system font fallback), PSNR 25 dB average.
  File: `bridge/results/BuyDirect-logo-reveal-10s-win-gpu.mp4`.
- First launch once showed a window titled "Error" with no engine started; a
  restart fixed it and it has not come back. Logs now go to `app.log` / `app.err.log`.

## Template MCP (2026-12-13)

`bridge/template-mcp/` (`premation-templates` in `.mcp.json`): 132 functions (incl. tpl_kit: 53 one-call templates, 6 of them real 3D; tpl_technique: 28 named looks) to build
After Effects-style templates by calling functions with parameters, no code:
shapes, text, icons, backgrounds, animation presets, editable (Essential Graphics)
fields, preview, export (ProRes 4444 + alpha / mp4 / png). Backed by a new Premation
tool, `set_template_fields` (replace / merge / remove). Proven by
`bridge/tests/template-mcp/lower-third.json` (30 calls → animated lower third with
6 fields, exported 300 frames in 18 s). Media slots: create_media_slot / fill_media_slot in Premation, tpl_media_slot / tpl_import / tpl_media in the MCP (filling needs the user to Allow the import).

## Upstream bugs found while building the template MCP

- `packages/technique-library` camera moves (drift_parallax, orbit_reveal and others that
  `track(camId, 'x' | 'y', …)`) key the camera position as offsets around 0, but camera x / y
  are absolute, so the camera jumps to the frame's corner. The template MCP rebases them; the real
  fix is to add the comp centre in the techniques.
- `add_camera_move` turns every shape / text layer 3D, so a full-frame background ends up at z 0
  slicing through the 3D scene. The template MCP turns backgrounds back to 2D.
- `inspect_layers` reports left / right-aligned text as if centred on its x.
- `add_effect` rejects params the effect catalogue lists: radial-blur `blurType`, motion-tile `scale`
  ("effect parameter write the engine does not take").

## Next step

On the 1060: render with the real-3D features that time out under SwiftShader
(lighting, extrusion, motion blur) and see if they are usable now.
