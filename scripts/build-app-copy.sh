#!/bin/zsh
# Builds a NEW copy of Dozer beside the running one, so a session working inside the app never has files pulled
# from under it. Every build gets its own folder: builds/<YYYYMMDD-HHMMSS>/<mac-arm64 or mac>/Dozer.app
#
#   scripts/build-app-copy.sh [--adhoc]
#
# Default: Developer ID signed (same identity as scripts/release.sh). --adhoc signs ad hoc (smoke tests, no keychain).
# Never writes into dist/ or dist-next/. Refuses when a copy runs from the target folder. Keeps only the newest build and
# moves older ones (and only folders under builds/) to the Trash through Finder; nothing is ever hard-deleted here.
#
# Other modes:
#   --prune-only              only trim old builds
#   --trash-build <folder>    move one build folder (a stamp folder under builds/) to the Trash
#   --check-only              only run the "no running copy" check for the target folder
#   --dry-run                 with the trash modes: print "would trash: <folder>" instead of trashing
#   --builds-dir <folder>     another builds/ folder (must be named builds; used by the tests)
# BUILD_COPY_STAMP overrides the timestamp (tests).
set -euo pipefail
ROOT=$(cd "$(dirname "$0")/.." && pwd)
BUILDS="$ROOT/builds"
ADHOC=0 PRUNE_ONLY=0 CHECK_ONLY=0 DRY_RUN=0 TRASH_ONE=""
KEEP=1 # decision 2746
STAMP=${BUILD_COPY_STAMP:-$(date +%Y%m%d-%H%M%S)}

while [ $# -gt 0 ]; do
  case "$1" in
    --adhoc) ADHOC=1 ;;
    --prune-only) PRUNE_ONLY=1 ;;
    --check-only) CHECK_ONLY=1 ;;
    --dry-run) DRY_RUN=1 ;;
    --trash-build) TRASH_ONE=${2:?--trash-build needs a folder}; shift ;;
    --builds-dir) BUILDS=${2:?--builds-dir needs a folder}; shift ;;
    *) echo "unknown argument: $1" >&2; exit 2 ;;
  esac
  shift
done

BUILDS=${BUILDS:a}
[ "${BUILDS:t}" = "builds" ] || { echo "refusing: the builds folder must be named 'builds' (got $BUILDS)" >&2; exit 2; }

# True when any process has the folder in its command line, i.e. a copy runs from it.
running_from() {
  local pattern
  pattern=$(printf '%s/' "${1%/}" | sed 's/[][\.*^$+?(){}|]/\\&/g')
  pgrep -f -- "$pattern" >/dev/null 2>&1
}

is_stamp() { [[ "$1" =~ '^[0-9]{8}-[0-9]{6}$' ]]; }

# Finder delete (moves to the Trash). Only a stamp folder directly under builds/, never a symlink, never one in use.
trash_build() {
  local folder=${${1%/}:a}
  [ "${folder:h}" = "$BUILDS" ] && is_stamp "${folder:t}" || { echo "refusing to trash $folder: not a build folder under $BUILDS" >&2; return 1; }
  [ -L "$folder" ] && { echo "refusing to trash $folder: it is a symlink" >&2; return 1; }
  [ -d "$folder" ] || { echo "no such build folder: $folder" >&2; return 1; }
  if running_from "$folder"; then echo "skipping $folder: a copy is running from it" >&2; return 0; fi
  if [ "$DRY_RUN" = "1" ]; then echo "would trash: $folder"; return 0; fi
  osascript -e "tell application \"Finder\" to delete POSIX file \"$folder\"" >/dev/null
  echo "moved to the Trash: $folder"
}

prune() {
  [ -d "$BUILDS" ] || return 0
  local -a stamps
  stamps=(${(f)"$(ls -1 "$BUILDS" | grep -E '^[0-9]{8}-[0-9]{6}$' | sort -r)"})
  local i
  for ((i = KEEP + 1; i <= ${#stamps[@]}; i++)); do
    [ "${stamps[i]}" = "$STAMP" ] && continue # the build just made: another one with a newer stamp may be under way
    trash_build "$BUILDS/${stamps[i]}"
  done
}

if [ -n "$TRASH_ONE" ]; then trash_build "$TRASH_ONE"; exit 0; fi
if [ "$PRUNE_ONLY" = "1" ]; then prune; exit 0; fi

OUT="$BUILDS/$STAMP"
case "$(node -p process.arch)" in
  arm64) BUNDLE_DIR=mac-arm64 ;;
  x64) BUNDLE_DIR=mac ;;
  *) echo "unsupported arch: $(node -p process.arch)" >&2; exit 1 ;;
esac
APP="$OUT/$BUNDLE_DIR/Dozer.app"

if running_from "$OUT"; then
  echo "refusing: a copy is running from $OUT; quit it or build again for a new folder" >&2
  exit 1
fi
[ "$CHECK_ONLY" = "1" ] && exit 0
[ ! -e "$OUT" ] || { echo "refusing: $OUT already exists" >&2; exit 1; }

cd "$ROOT"
npm run build
# Electron 45 downloads its binary on the first require; electron-builder needs node_modules/electron/dist (slice 137).
node scripts/ensure-electron.mjs

build_once() {
  if [ "$ADHOC" = "1" ]; then
    CSC_IDENTITY_AUTO_DISCOVERY=false npx electron-builder --mac dir --publish never -c.mac.identity=null -c.mac.hardenedRuntime=false "-c.directories.output=$OUT"
  else
    CSC_NAME="Dynex (92A2K3Q7NH)" npx electron-builder --mac dir --publish never "-c.directories.output=$OUT"
  fi
}

# GitHub sometimes answers 504 for the Electron download: try the electron-builder step up to 3 times.
attempt=1
until build_once; do
  if [ "$attempt" -ge 3 ]; then echo "electron-builder failed $attempt times" >&2; exit 1; fi
  attempt=$((attempt + 1))
  echo "electron-builder failed; retrying ($attempt/3) in 5 seconds" >&2
  sleep 5
done

# electron-builder skips signing for the ad-hoc build; seal it so the bundle verifies and launches the same everywhere.
[ "$ADHOC" = "1" ] && codesign --force --deep --sign - "$APP"
codesign --verify --deep --strict "$APP"
echo "built ($([ "$ADHOC" = "1" ] && echo ad-hoc || echo Developer ID)): $APP"

prune

echo
echo "Open the new copy (quit the running app first; your sessions resume):"
echo "  open \"$APP\""
echo "Open it from Terminal, Finder or Dock: from a Dozer terminal tab it refuses to start without a window (P7)."

# Slice 240 (decisions 2665-2667): two ready lines that start this bundle as a test copy on scratch data. Only printed, never run.
SCRATCH=$(mktemp -d -t dozer-test-copy)
echo
echo "Try it as a test copy first (scratch data, TEST COPY banner, your real app keeps running):"
echo "  from a session (hidden window, debugging port 9333):"
echo "    DOZER_HOME=\"$SCRATCH\" SMOKE_APP=\"$APP\" SMOKE_KEEP=1 scripts/smoke.sh 9333"
echo "  from Terminal (visible window):"
echo "    DOZER_HOME=\"$SCRATCH\" DOZER_TEST_COPY=1 \"$APP/Contents/MacOS/Dozer\" --user-data-dir=\"$SCRATCH/electron-user-data\""
