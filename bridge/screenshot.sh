#!/usr/bin/env bash
# Screenshot the headless editor (the Xvfb display bridge/start-premation.sh made).
# Usage: bridge/screenshot.sh [out.png]
set -euo pipefail
out="${1:-$(dirname "$0")/out/screen.png}"; mkdir -p "$(dirname "$out")"
line="$(pgrep -af Xvfb | head -1)"; [ -n "$line" ] || { echo "Xvfb not running" >&2; exit 1; }
disp="$(grep -o ' :[0-9]*' <<<"$line" | head -1 | tr -d ' ')"
auth="$(grep -o '\-auth [^ ]*' <<<"$line" | cut -d' ' -f2)"
XAUTHORITY="$auth" ffmpeg -loglevel error -y -f x11grab -video_size 1920x1080 -i "$disp" -frames:v 1 "$out"
echo "$out"
