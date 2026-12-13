# Claude Code ↔ Premation bridge (headless, local only)

Claude Code is the brain and Premation is the hands. Claude drives Premation's
built-in AI tools over MCP, and Premation builds an editable project and
renders frames. No API keys, and nothing leaves the machine.

```
Claude Code ──stdio/MCP──▶ bridge/mcp/index.js (→ build/mcp/premation-mcp.cjs)
            ──unix socket + 0600 token──▶ Electron main (electron/mcp/bridge.ts)
            ──IPC──▶ editor page tool runtime (src/core/ai/mcp) ──▶ premation-engine (C++, Vulkan)
```

Upstream Premation already has the door and the MCP server (docs/MCP_PLAN.md).
This folder adds what a headless cloud container needs:

| Piece | What it does |
|---|---|
| `start-premation.sh` | Starts the local edition under Xvfb with software Vulkan (SwiftShader), the prebuilt engine, Claude turned on, provider calls off, and first saves going to `bridge/projects/` |
| `mcp/index.js` | The `.mcp.json` entry. It points the upstream server at the app's socket |
| `mcp-call.mjs` | Scripted MCP client (`list`, `call`, `script`). It saves result images as PNG files |
| `gen-tools-md.cjs` | Writes `TOOLS.md` (all tools, inputs, where each runs) from the server bundle |
| `batch-from-csv.mjs` | T5: one title-card project per CSV row |
| `net-audit.py` | Lists every socket held by the app tree from /proc. It passes only if none is TCP/UDP |
| `screenshot.sh` | Screenshot of the headless editor |
| `tests/*.json` | The tool-call scripts for T1–T5 |
| `results/` | Kept evidence: frame sheets and the test projects |

## App changes (small, env-gated)

- `PREMATION_AI_PROVIDERS=off` (`electron/edition.ts`): the OpenAI / Anthropic /
  Gemini / fal / ElevenLabs IPC channels are never registered.
- `PREMATION_HEADLESS_SAVE_DIR` (`electron/main.ts`): a first save goes to this
  folder as `<project name>.motion` instead of opening a Save dialog, and never
  overwrites a file (`Name (2).motion`, …).
- Headless "Unsaved changes?" prompt (`src/core/project/confirmDiscard.ts`,
  `bridge:headless` IPC): answered **Save**, never Don't Save.
- `create_project` names the project as well as its composition
  (`ProjectManager.nameUnsavedProject`), so each batch project saves under its own name.
- Spellchecker off in headless runs and in the CLI (`keepSpellcheckOffline`). It
  was the only thing contacting the internet (redirector.gvt1.com, for dictionaries).

## Run it

```bash
npm install                      # upstream lockfile is out of sync; `npm ci` refuses
npm run build:local && npm run electron:compile
# the engine: from the release AppImage (no GPU / no C++ toolchain needed)
curl -L -o /home/user/premation-dl/Premation.AppImage \
  https://github.com/isroil01/premation/releases/latest/download/Premation-Linux-x86_64.AppImage
(cd /home/user/premation-dl && chmod +x Premation.AppImage && ./Premation.AppImage --appimage-extract)

bridge/start-premation.sh &      # keep running
node bridge/mcp-call.mjs list    # 116 tools
node bridge/mcp-call.mjs script bridge/tests/t2.json --save-images bridge/out/t2
python3 -I bridge/net-audit.py   # PASS: no TCP/UDP sockets
```

In Claude Code, `.mcp.json` registers `premation`. Approve it once when Claude
Code asks, then ask for something like *"5-second title card: BuyDirect, white
on orange, fades in"*. To try it without approving the project config:

```bash
claude -p --mcp-config .mcp.json --strict-mcp-config --allowedTools mcp__premation "…"
```

Headless render of a saved project (the same engine, no window):

```bash
APP=/home/user/premation-dl/squashfs-root
MOTION_EDITION=local PREMATION_ENGINE_PATH=$APP/resources/engine/premation-engine \
VK_ICD_FILENAMES=$APP/vk_swiftshader_icd.json \
xvfb-run -a "$(node -p "require('electron')")" dist-electron/main.js --no-sandbox \
  render "bridge/results/projects/T3 Logo Reveal (fixed in T4).motion" --format png --range 39-39 --out f.png
```

## Windows (real GPU)

```powershell
npm install; node node_modules/electron/install.js
npm run build:local; npm run electron:compile
# engine + ffmpeg from the release, installed per-user into a folder of your choice
.\Premation-Setup-Windows.exe /S /currentuser /D=E:\AI\premation-dl\app
$env:PREMATION_APP_DIR = 'E:\AI\premation-dl\app'   # the default
powershell -ExecutionPolicy Bypass -File bridge\start-premation.ps1 -Headless
node bridge/mcp-call.mjs script bridge/tests/t1.json --save-images bridge/out/t1
```

Export straight to MP4 (works on Windows; it stalls only in the Linux container):
set `MOTION_EDITION=local`, `PREMATION_ENGINE_PATH=<app>\resources\engine\premation-engine.exe`,
`FFMPEG_PATH=<app>\resources\ffmpeg\ffmpeg.exe`, then
`electron dist-electron/main.js --user-data-dir=<other dir> render <project.motion> --out x.mp4`.

## Tips for driving it

- Call `save_project` before `create_project` / `open_project`. Unsaved work is
  saved for you in any case, never thrown away.
- `open_project` takes the `id` from `list_projects` (in the local edition, the path).
- `create_layer` x/y are comp px even with `parent`; keyframes and `update_layer` on a child are **local**.
- Children of a parent/null use **local** coordinates for `x`/`y` keyframes.
  Keys written in comp pixels put the layer off screen (that was T4).
- `begin_edit` … `end_edit(commit:false)` rolls back a group. That is the undo.
- Check motion with `render_filmstrip` and single frames with `render_frame`.
