#!/usr/bin/env bash
# Start the Premation local edition headless (Xvfb, software Vulkan) with the
# Claude bridge turned on. Everything stays on this machine:
#   - the MCP door is a unix socket in $PREMATION_USER_DATA/mcp (no TCP port),
#   - in-app AI provider channels are not registered (PREMATION_AI_PROVIDERS=off),
#   - Chromium background networking / component updates are off.
# Usage: bridge/start-premation.sh   (logs to $PREMATION_USER_DATA/app.log)
set -euo pipefail
REPO="$(cd "$(dirname "$0")/.." && pwd)"
APP="${PREMATION_APPIMAGE_DIR:-/home/user/premation-dl/squashfs-root}"
UD="${PREMATION_USER_DATA:-/home/user/.premation-bridge/userData}"
mkdir -p "$UD/mcp"
# "Turn on for Claude Code" (electron/mcp/bridge.ts reads this at start).
echo '{"enabled":true}' > "$UD/mcp/state.json"

export MOTION_EDITION=local
export PREMATION_AI_PROVIDERS=off
# First saves go here instead of a Save dialog nobody can answer.
export PREMATION_HEADLESS_SAVE_DIR="${PREMATION_HEADLESS_SAVE_DIR:-$REPO/bridge/projects}"
export PREMATION_ENGINE_PATH="${PREMATION_ENGINE_PATH:-$APP/resources/engine/premation-engine}"
# No GPU in the container: Electron's SwiftShader Vulkan driver.
export VK_ICD_FILENAMES="${VK_ICD_FILENAMES:-$APP/vk_swiftshader_icd.json}"

ELECTRON="$(cd "$REPO" && node -p "require('electron')")"
exec xvfb-run -a -s "-screen 0 1920x1080x24" "$ELECTRON" "$REPO/dist-electron/main.js" \
  --no-sandbox --user-data-dir="$UD" \
  --disable-background-networking --disable-component-update \
  "$@" >>"$UD/app.log" 2>&1
