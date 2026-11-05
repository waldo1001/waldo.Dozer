#!/bin/zsh
# Builds the unsigned app, launches it with a remote debugging port, prints the window text, quits.
# Usage: scripts/smoke.sh [port]   (set SMOKE_KEEP=1 to leave the app running for manual clicking)
set -euo pipefail
ROOT=$(cd "$(dirname "$0")/.." && pwd)
PORT=${1:-9333}
cd "$ROOT"
npm run app >/dev/null 2>&1
APP="$ROOT/dist/mac-arm64/Claunes Agents.app/Contents/MacOS/Claunes Agents"
# Own Chromium data folder: never share it with a real copy of the app that may be running.
USER_DATA="${CLAUNES_HOME:?set CLAUNES_HOME to a scratch folder}/electron-user-data"
"$APP" --remote-debugging-port="$PORT" --user-data-dir="$USER_DATA" >/dev/null 2>&1 &
PID=$!
sleep 6
node scripts/read-window.mjs "$PORT"
if [ "${SMOKE_KEEP:-0}" = "1" ]; then echo "app left running, pid $PID"; else kill $PID; fi
