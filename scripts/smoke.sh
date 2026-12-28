#!/bin/zsh
# Launches a TEST COPY of the app with a remote debugging port, hides its window, prints the window text, quits.
# Usage: DOZER_HOME=$(mktemp -d) scripts/smoke.sh [port]   (SMOKE_KEEP=1 leaves the app running for the debugging protocol)
#   SMOKE_APP="<path to a Dozer.app>"   launch that bundle (for example from scripts/build-app-copy.sh) instead of
#                                               building dist/ with `npm run app`.
# Restart a copy on the same home: DOZER_HOME=<same scratch> SMOKE_RESTART=<pid> SMOKE_APP=... scripts/smoke.sh <port>
#   SMOKE_RESTART=<pid> stops that pid first, only when its command line holds this home's --user-data-dir (slice 40).
# Always: own --user-data-dir in scratch and DOZER_TEST_COPY=1 (window title and sidebar banner say TEST COPY), the
# window is hidden, and only this script's own pid, or the one named in SMOKE_RESTART after its check, is ever killed.
# Ctrl-C (or SIGTERM) after the launch also stops the test copy, with SMOKE_KEEP=1 too.
set -euo pipefail
ROOT=$(cd "$(dirname "$0")/.." && pwd)
PORT=${1:-9333}
cd "$ROOT"
if [ -n "${SMOKE_APP:-}" ]; then
  BUNDLE=$SMOKE_APP
else
  case "$(node -p process.arch)" in
    arm64) BUNDLE_DIR=mac-arm64 ;;
    x64) BUNDLE_DIR=mac ;;
    *) echo "unsupported arch: $(node -p process.arch)" >&2; exit 1 ;;
  esac
  npm run app >/dev/null 2>&1
  BUNDLE="$ROOT/dist/$BUNDLE_DIR/Dozer.app"
fi
APP="$BUNDLE/Contents/MacOS/Dozer"
# Own Chromium data folder: never share it with a real copy of the app that may be running.
USER_DATA="${DOZER_HOME:?set DOZER_HOME to a scratch folder}/electron-user-data"
# Slice 190e: a copy that moves old test data (DOZER_TEST_OLD_HOME) needs a DOZER_HOME that does not exist yet, so its Chromium data folder
# sits beside it, as the old copy's does: <old>.user-data and <new>.user-data.
if [ -n "${DOZER_TEST_OLD_HOME:-}" ]; then USER_DATA="${DOZER_HOME}.user-data"; fi

# Slice 40: refuse a real folder before anything is created. DOZER_HOME and the real folders are resolved (symbolic links
# included, also for a leaf that does not exist yet) and compared lowercased, whole path segments only.
REAL_LOGIN_HOME=$(eval "echo ~$(id -un)")
SMOKE_VALUE=${(L)DOZER_HOME:A}
for base in "${HOME:-}" "$REAL_LOGIN_HOME"; do
  [ -n "$base" ] || continue
  for name in .dozer .claunes .claude .clauth; do
    real="$base/$name"
    real=${(L)real:A}
    if [[ "$SMOKE_VALUE" == "$real" || "$SMOKE_VALUE" == "$real"/* || "$real" == "$SMOKE_VALUE"/* || "$SMOKE_VALUE" == "/" ]]; then
      echo "smoke: DOZER_HOME overlaps a real folder; nothing started" >&2
      exit 2
    fi
  done
done

# Restart mode (slice 40): stop an earlier copy on this same home, never anything else. The whole argument must match, not a
# substring, and the ps output is never printed: command lines of sessions can hold secrets.
if [ -n "${SMOKE_RESTART:-}" ]; then
  RPID=$SMOKE_RESTART
  cmd=""
  if [[ "$RPID" == <-> ]]; then cmd=$(ps -o command= -p "$RPID" 2>/dev/null || true); fi
  if [[ "$RPID" != <-> || " $cmd " != *" --user-data-dir=$USER_DATA "* ]]; then
    echo "smoke: pid $RPID is not a test copy on this DOZER_HOME; nothing stopped" >&2
    exit 2
  fi
  cmd=""
  kill "$RPID" 2>/dev/null || true
  for ((i = 0; i < 20; i++)); do
    kill -0 "$RPID" 2>/dev/null || break
    sleep 0.5
  done
  if kill -0 "$RPID" 2>/dev/null; then
    echo "smoke: pid $RPID did not stop" >&2
    exit 3
  fi
fi
# Ctrl-C or SIGTERM (decision 2718): zsh gives background processes no Ctrl-C, so the script stops the waiting `osascript` or window read,
# if there is one, and the test copy itself, each by its own pid. HIDE and READ are empty once theirs is done with, so an old id is never
# signalled.
PID=""
HIDE=""
READ=""
stop_own() {
  for own in "$HIDE" "$READ" "$PID"; do
    if [ -n "$own" ]; then kill "$own" 2>/dev/null || true; fi
  done
}
# zsh runs a trap only after the foreground command has ended: TRAPS_ASYNC runs it at once.
setopt TRAPS_ASYNC
trap 'stop_own; exit 130' INT
trap 'stop_own; exit 143' TERM
APP_ERR=$(mktemp -t dozer-smoke)
DOZER_TEST_COPY=1 "$APP" --remote-debugging-port="$PORT" --user-data-dir="$USER_DATA" >/dev/null 2>"$APP_ERR" &
PID=$!

# Hide the window (System Events, by this pid only). The window appears a moment after launch, so retry for up to 10 seconds.
# One call gets at most 10 s (decision 2711): a macOS permission dialog holds `osascript` open until someone answers it. After
# that the script stops that `osascript`, its own process, and tries no more.
hidden=0
answered=1
HIDE_OUT=$(mktemp -t dozer-smoke-hide)
for ((i = 0; i < 20; i++)); do
  kill -0 "$PID" 2>/dev/null || break
  osascript -e "tell application \"System Events\" to set visible of (first process whose unix id is $PID) to false" \
    -e "tell application \"System Events\" to get visible of (first process whose unix id is $PID)" >"$HIDE_OUT" 2>/dev/null &
  HIDE=$!
  for ((j = 0; j < 100; j++)); do
    kill -0 "$HIDE" 2>/dev/null || break
    sleep 0.1
  done
  if kill -0 "$HIDE" 2>/dev/null; then
    kill "$HIDE" 2>/dev/null || true
    HIDE=""
    answered=0
    echo "smoke: System Events did not answer within 10 s; a macOS permission dialog may be open on this Mac (docs/ci-runner.md). The window of pid $PID was not hidden." >&2
    break
  fi
  wait "$HIDE" 2>/dev/null || true
  HIDE=""
  if [ "$(cat "$HIDE_OUT")" = "false" ]; then
    hidden=1
    break
  fi
  sleep 0.5
done
# The app's stderr goes to a temp file (left in $TMPDIR), not to ours: a kept app would hold the reader of this script's stderr
# open until it dies. It is printed only when the app has already exited, so a refusal (exit code 78, slice 40) reaches the
# reader, with the code, and a non-zero code is passed on before anything is read from it.
if ! kill -0 "$PID" 2>/dev/null; then
  code=0
  wait "$PID" || code=$?
  cat "$APP_ERR" >&2
  echo "smoke: the app exited at once with code $code" >&2
  [ "$code" = "0" ] || exit "$code"
elif [ "$hidden" != "1" ] && [ "$answered" = "1" ]; then
  echo "warning: could not hide the window of pid $PID (System Events); it shows the TEST COPY banner" >&2
fi

sleep 3
# The Fake SDK badge is drawn after the first render, once the app has answered (src/renderer/src/overview/overviewLoad.ts), so on a slow
# Mac one read can come too early: wait for it, at most 20 s. The text is printed in any case; the caller judges it.
badge=()
if [ "${DOZER_FAKE_SDK:-}" = "1" ]; then badge=("Fake SDK" 20); fi
node scripts/read-window.mjs "$PORT" "${badge[@]}" &
READ=$!
wait "$READ"
READ=""
if [ "${SMOKE_KEEP:-0}" = "1" ]; then echo "app left running, pid $PID"; else kill "$PID"; fi
