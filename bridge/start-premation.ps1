# Start the Premation local edition on Windows, on the real GPU (Vulkan through
# the NVIDIA driver, no SwiftShader), with the Claude bridge turned on.
# The Windows counterpart of bridge/start-premation.sh. Everything stays local:
#   - the MCP door is a named pipe; its address is in $UD\mcp\endpoint.json,
#   - in-app AI provider channels are not registered (PREMATION_AI_PROVIDERS=off),
#   - Chromium background networking / component updates are off.
# Usage:  powershell -ExecutionPolicy Bypass -File bridge\start-premation.ps1 [-Headless]
#   -Headless  answers the Save / "Unsaved changes?" prompts for you (as on Linux)
# The engine comes from the installed v1.2.8 Windows release:
#   Premation-Setup-Windows.exe /S /currentuser /D=<dir>   then set PREMATION_APP_DIR=<dir>
param([switch]$Headless)
$ErrorActionPreference = 'Stop'
$Repo = Split-Path -Parent $PSScriptRoot
$App = if ($env:PREMATION_APP_DIR) { $env:PREMATION_APP_DIR } else { 'E:\AI\premation-dl\app' }
$UD = if ($env:PREMATION_USER_DATA) { $env:PREMATION_USER_DATA } else { Join-Path $env:USERPROFILE '.premation-bridge\userData' }
New-Item -ItemType Directory -Force -Path (Join-Path $UD 'mcp') | Out-Null
# "Turn on for Claude Code" (electron/mcp/bridge.ts reads this at start).
Set-Content -Path (Join-Path $UD 'mcp\state.json') -Value '{"enabled":true}' -NoNewline -Encoding ascii

$env:MOTION_EDITION = 'local'
$env:PREMATION_AI_PROVIDERS = 'off'
if ($Headless) {
  if (-not $env:PREMATION_HEADLESS_SAVE_DIR) { $env:PREMATION_HEADLESS_SAVE_DIR = Join-Path $Repo 'bridge\projects' }
}
if (-not $env:PREMATION_ENGINE_PATH) { $env:PREMATION_ENGINE_PATH = Join-Path $App 'resources\engine\premation-engine.exe' }
# The release's own ffmpeg; without it export fails ("the executable was not found").
if (-not $env:FFMPEG_PATH) { $env:FFMPEG_PATH = Join-Path $App 'resources\ffmpeg\ffmpeg.exe' }
# Fonts: the repo's resources\fonts (the full set, with the style-pack families — node scripts\fetchFonts.cjs), else the
# release's bundled ones. The template server reads the same folder, so what it measures is what renders.
$Fonts = Join-Path $Repo 'resources\fonts\fonts.json'
if (-not (Test-Path $Fonts)) { $Fonts = Join-Path $App 'resources\fonts\fonts.json' }
if (-not $env:PREMATION_FONTS_MANIFEST -and (Test-Path $Fonts)) { $env:PREMATION_FONTS_MANIFEST = $Fonts }
# Real GPU: make sure no SwiftShader ICD override leaks in from the environment.
Remove-Item Env:VK_ICD_FILENAMES -ErrorAction SilentlyContinue

# Renderer console + main-process logs go to app.log / app.err.log.
$env:ELECTRON_ENABLE_LOGGING = '1'

$Electron = (& node -p "require('electron')" ) | Select-Object -First 1
# electron.exe is a GUI app: PowerShell would not wait for it or keep its output
# without Start-Process -Wait and explicit redirects.
$ArgList = @("`"$(Join-Path $Repo 'dist-electron\main.js')`"", "`"--user-data-dir=$UD`"",
  '--disable-background-networking', '--disable-component-update') + $args
Start-Process -FilePath $Electron -ArgumentList $ArgList -WorkingDirectory $Repo -Wait -NoNewWindow `
  -RedirectStandardOutput (Join-Path $UD 'app.log') -RedirectStandardError (Join-Path $UD 'app.err.log')
