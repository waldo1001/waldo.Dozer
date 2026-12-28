#!/bin/zsh
# Installs Dozer on this Mac from the signed, notarized GitHub release (decisions 81 and 82).
#
#   scripts/deploy.sh [--version X.Y.Z] [--zip <file>] [--local] [--dest <dir>] [--builds-dir <dir>]
#                     [--quit] [--no-launch] [--prune-only] [--dry-run]
#
#   source        default: the latest release of waldo1001/waldo.Dozer (through `gh`).
#                 --version X.Y.Z names a release (or a staged one under builds/release-X.Y.Z, then no download).
#                 --zip <file> uses a local release zip (and its sibling .sha256 when present), no network.
#                 --local builds with scripts/build-app-copy.sh (Developer ID, not notarized) and installs that.
#   verify        SHA-256, team id, codesign, Gatekeeper (release and --zip), the version when one was named.
#   stage         the verified bundle goes to <builds>/release-<version>/<mac-arm64 or mac>/Dozer.app first.
#   install       <dest>/Dozer.app (default /Applications). The previous install goes to the Trash (Finder).
#                 When a copy runs from the target: exit 3 with the quit-and-rerun instruction. --quit asks the app
#                 politely once (AppleScript) and waits up to 60 s; it is refused inside a Dozer session
#                 (DOZER_SESSION=1). This script never kills a process and never overwrites a running bundle.
#   launch        `open` the target, unless --no-launch, inside a session, or while any copy of the app runs (then the
#                 command is printed instead).
#   prune         release-* folders under builds/ other than the one just staged or installed are removed when nothing runs from them:
#                 deleted when one holds only our own signed Dozer.app (bundle id and team, decision 2749), else to the Trash.
#                 A previous install is never deleted, it goes to the Trash through Finder: a script run from Terminal may need the
#                 macOS permission to change apps for a rename in /Applications, and Finder does not.
#   --dry-run     downloads and verifies, then prints the plan (would trash / would delete / would quit / would install / would launch).
#
# Test switches: DEPLOY_NO_NETWORK=1 (every gh call fails at once), DEPLOY_SKIP_GATEKEEPER=1, DEPLOY_TEAM_ID=<id>, DEPLOY_ARCH=<arm64|x86_64>; the last three
# are refused (exit 2) when --dest is /Applications or ~/Applications.
set -euo pipefail
ROOT=$(cd "$(dirname "$0")/.." && pwd)
REPO=waldo1001/waldo.Dozer
APP_NAME="Dozer.app"
TEAM_ID=92A2K3Q7NH
ARCH=${DEPLOY_ARCH:-$(uname -m)}
case "$ARCH" in
  arm64) ZIP_SUFFIX="" BUNDLE_DIR=mac-arm64 ;;
  x86_64) ZIP_SUFFIX="-intel" BUNDLE_DIR=mac ;;
  *) echo "unsupported arch: $ARCH (want arm64 or x86_64)" >&2; exit 2 ;;
esac
DEST=/Applications BUILDS="$ROOT/builds"
VERSION="" ZIPFILE="" LOCAL=0 QUIT=0 LAUNCH=1 PRUNE_ONLY=0 DRY_RUN=0

while [ $# -gt 0 ]; do
  case "$1" in
    --version) VERSION=${${2:?--version needs X.Y.Z}#v}; shift ;;
    --zip) ZIPFILE=${2:?--zip needs a file}; shift ;;
    --local) LOCAL=1 ;;
    --dest) DEST=${2:?--dest needs a folder}; shift ;;
    --builds-dir) BUILDS=${2:?--builds-dir needs a folder}; shift ;;
    --quit) QUIT=1 ;;
    --no-launch) LAUNCH=0 ;;
    --prune-only) PRUNE_ONLY=1 ;;
    --dry-run) DRY_RUN=1 ;;
    *) echo "unknown argument: $1" >&2; exit 2 ;;
  esac
  shift
done

BUILDS=${BUILDS:a}
DEST=${DEST:a}
[ "${BUILDS:t}" = "builds" ] || { echo "refusing: the builds folder must be named 'builds' (got $BUILDS)" >&2; exit 2; }
[ -z "$VERSION" ] || [[ "$VERSION" =~ '^[0-9]+\.[0-9]+\.[0-9]+$' ]] || { echo "bad version: $VERSION (want X.Y.Z)" >&2; exit 2; }
[ -z "$ZIPFILE" ] || [ -f "$ZIPFILE" ] || { echo "no such zip: $ZIPFILE" >&2; exit 2; }
[ "$LOCAL" = "0" ] || [ -z "$ZIPFILE" ] || { echo "--local and --zip exclude each other" >&2; exit 2; }
TARGET="$DEST/$APP_NAME"
IN_SESSION=0
[ "${DOZER_SESSION:-}" = "1" ] && IN_SESSION=1
# Decision 2197 (P22): until waldo has switched to Dozer (M5) his sessions run in Claunes Agents 0.31.0, which sets the old variable. Remove after M5.
[ "${CLAUNES_AGENTS_SESSION:-}" = "1" ] && IN_SESSION=1 # old name

# The test switches weaken the checks: never for a real install location.
if [ "$DEST" = "/Applications" ] || [ "$DEST" = "${HOME:a}/Applications" ]; then
  if [ -n "${DEPLOY_TEAM_ID:-}" ] || [ "${DEPLOY_SKIP_GATEKEEPER:-}" = "1" ] || [ -n "${DEPLOY_ARCH:-}" ]; then
    echo "test switches are not allowed for a real install (DEPLOY_TEAM_ID / DEPLOY_SKIP_GATEKEEPER / DEPLOY_ARCH with --dest $DEST)" >&2
    exit 2
  fi
fi

if [ -n "${DEPLOY_TEAM_ID:-}" ]; then
  TEAM_ID=$DEPLOY_TEAM_ID
  echo "warning: DEPLOY_TEAM_ID is set; checking the team against '$TEAM_ID' (tests only)" >&2
fi

gh() {
  if [ "${DEPLOY_NO_NETWORK:-}" = "1" ]; then echo "network disabled (DEPLOY_NO_NETWORK=1): gh $*" >&2; return 1; fi
  command gh "$@"
}

# True when any process has the path in its command line, i.e. a copy runs from it.
running_from() {
  local pattern
  pattern=$(printf '%s/' "${1%/}" | sed 's/[][\.*^$+?(){}|]/\\&/g')
  pgrep -f -- "$pattern" >/dev/null 2>&1
}

# True when any copy of the app runs, wherever it lives.
any_copy_running() { pgrep -f -- 'Dozer\.app/Contents/MacOS/Dozer' >/dev/null 2>&1; }

# Finder delete (moves to the Trash). The caller has already checked what may go.
finder_trash() {
  if [ "$DRY_RUN" = "1" ]; then echo "would trash: $1"; return 0; fi
  osascript -e "tell application \"Finder\" to delete POSIX file \"$1\"" >/dev/null || return 1 # set -e is off when a caller handles the failure
  echo "moved to the Trash: $1"
}

# 0: a process runs the app of this release folder; 1: none does; 2: cannot tell (no executable to look at, or lsof gave no clean
# answer). lsof matches device and inode, so a copy started through a link or in another letter case is seen, which the path text of
# running_from misses. On 2 nothing is hard-deleted.
runs_by_identity() {
  local exe out rc answer=1
  local -a exes
  exes=("$1"/(mac-arm64|mac)/"$APP_NAME"/Contents/MacOS/Dozer(N))
  [ ${#exes} -gt 0 ] || return 2
  for exe in "${exes[@]}"; do
    out=$(/usr/sbin/lsof -w -t -- "$exe" 2>&1) && rc=0 || rc=$?
    if grep -qxE '[0-9]+' <<<"$out"; then return 0; fi
    # Nobody has it open: exit 1 and not a word. Anything else is a failed check.
    [ "$rc" = 1 ] && [ -z "$out" ] || answer=2
  done
  return $answer
}

# The entries of a folder, leaving out .DS_Store only when it is a plain file: a folder or a link of that name counts.
entries_of() {
  local e
  reply=()
  for e in "$1"/*(DN); do
    if [ "${e:t}" = ".DS_Store" ] && [ -f "$e" ] && [ ! -L "$e" ]; then continue; fi
    reply+=("$e")
  done
}

# Decision 2749: true only when the folder holds only mac-arm64 or mac, that holds only Dozer.app (a .DS_Store file allowed in both),
# no symlink among them, and the bundle id and the signing team are ours. Anything else, also an unreadable bundle, is false.
our_release() {
  local arch app id sig
  local -a entries
  entries_of "$1"
  entries=("${reply[@]}")
  [ ${#entries} -eq 1 ] || return 1
  arch=${entries[1]}
  [ "${arch:t}" = "mac-arm64" ] || [ "${arch:t}" = "mac" ] || return 1
  [ -d "$arch" ] && [ ! -L "$arch" ] || return 1
  entries_of "$arch"
  entries=("${reply[@]}")
  [ ${#entries} -eq 1 ] || return 1
  app=${entries[1]}
  [ "${app:t}" = "$APP_NAME" ] && [ -d "$app" ] && [ ! -L "$app" ] || return 1
  id=$(plutil -extract CFBundleIdentifier raw -o - "$app/Contents/Info.plist" 2>/dev/null) || return 1
  [ "$id" = "be.waldo.dozer" ] || return 1
  sig=$(codesign -dv "$app" 2>&1) || return 1
  grep -qx "TeamIdentifier=$TEAM_ID" <<<"$sig"
}

# Only a release-X.Y.Z folder directly under builds/, never a symlink, never one a copy runs from. Ours is deleted, else the Trash.
trash_release() {
  local folder=${${1%/}:a}
  [ "${folder:h}" = "$BUILDS" ] && [[ "${folder:t}" =~ '^release-[0-9]+\.[0-9]+\.[0-9]+$' ]] || { echo "refusing to trash $folder: not a release folder under $BUILDS" >&2; return 1; }
  [ -L "$folder" ] && { echo "refusing to trash $folder: it is a symlink" >&2; return 1; }
  [ -d "$folder" ] || return 0
  local used=1
  if running_from "$folder"; then used=0; else runs_by_identity "$folder" && used=0 || used=$?; fi
  if [ "$used" = 0 ]; then echo "skipping $folder: a copy is running from it" >&2; return 0; fi
  if [ "$used" = 1 ] && our_release "$folder"; then
    if [ "$DRY_RUN" = "1" ]; then echo "would delete: $folder"; return 0; fi
    rm -rf -- "$folder" || true # set -e: what could not be removed goes to the Trash below
    if [ ! -e "$folder" ]; then echo "deleted: $folder"; return 0; fi
  fi
  finder_trash "$folder"
}

# Only <dest>/Dozer.app, never a symlink; the caller has checked that nothing runs from it.
trash_install() {
  [ "${1:t}" = "$APP_NAME" ] || { echo "refusing to trash $1: not a $APP_NAME" >&2; return 1; }
  [ -L "$1" ] && { echo "refusing to trash $1: it is a symlink" >&2; return 1; }
  finder_trash "$1"
}

prune() {
  [ -d "$BUILDS" ] || return 0
  local d name keep=${1:-} failed=0
  for d in "$BUILDS"/release-*(N/); do
    name=${d:t}
    [[ "$name" =~ '^release-[0-9]+\.[0-9]+\.[0-9]+$' ]] || continue
    [ "$name" = "$keep" ] && continue
    trash_release "$d" || failed=1
  done
  return $failed
}

if [ "$PRUNE_ONLY" = "1" ]; then prune; exit 0; fi

WORK=$(mktemp -d "${TMPDIR:-/tmp}/dozer-deploy.XXXXXX")
# Our own mktemp folder (a download and an extraction) and nothing else. The other hard delete here is a proven release stage (trash_release).
cleanup() { case "$WORK" in */dozer-deploy.??????) rm -rf -- "$WORK" ;; esac; }
trap cleanup EXIT

plist_version() { plutil -extract CFBundleShortVersionString raw -o - "$1/Contents/Info.plist" 2>/dev/null; }

# codesign, team and (unless told otherwise) Gatekeeper; the version when one was named.
verify_app() {
  local app=$1 gatekeeper=$2 sig found
  codesign --verify --deep --strict "$app" 2>/dev/null || { echo "codesign verification failed for $app"; exit 1; }
  # Capture first: `codesign | grep -q` under pipefail fails at random (grep exits early, codesign gets SIGPIPE).
  sig=$(codesign -dv "$app" 2>&1)
  grep -qx "TeamIdentifier=$TEAM_ID" <<<"$sig" || { echo "not signed by team $TEAM_ID"; exit 1; }
  if [ "$gatekeeper" = "1" ]; then
    if [ "${DEPLOY_SKIP_GATEKEEPER:-}" = "1" ]; then
      echo "warning: DEPLOY_SKIP_GATEKEEPER=1, Gatekeeper not checked (tests only)" >&2
    else
      spctl -a -t exec "$app" 2>/dev/null || { echo "Gatekeeper rejects the bundle (not notarized?)"; exit 1; }
    fi
  fi
  found=$(plist_version "$app") || { echo "no readable Info.plist in $app"; exit 1; }
  if [ -n "$VERSION" ] && [ "$found" != "$VERSION" ]; then echo "version mismatch: asked for $VERSION, the bundle says $found"; exit 1; fi
}

STAGE_NAME="" APP="" STAGED_ALREADY=0
if [ "$LOCAL" = "1" ]; then
  if [ "$DRY_RUN" = "1" ]; then
    echo "would build: scripts/build-app-copy.sh --builds-dir $BUILDS"
    VERSION=${VERSION:-local}
  else
    echo "==> build from source (Developer ID, not notarized)"
    zsh "$ROOT/scripts/build-app-copy.sh" --builds-dir "$BUILDS" | tee "$WORK/build.log"
    APP=$(sed -n 's/^built ([^)]*): //p' "$WORK/build.log" | tail -1)
    [ -d "$APP" ] || { echo "the local build produced no bundle"; exit 1; }
    echo "==> verify signature"
    verify_app "$APP" 0
    VERSION=$(plist_version "$APP")
    echo "    $VERSION, local build, not notarized"
  fi
else
  if [ -z "$ZIPFILE" ]; then
    if [ -z "$VERSION" ]; then
      echo "==> look up the latest release of $REPO"
      tag=$(gh api "repos/$REPO/releases/latest" --jq .tag_name) || { echo "could not look up the latest release of $REPO"; exit 1; }
      VERSION=${tag#v}
      [[ "$VERSION" =~ '^[0-9]+\.[0-9]+\.[0-9]+$' ]] || { echo "the latest release of $REPO has an unusable tag: '$tag' (want vX.Y.Z)"; exit 1; }
    fi
    STAGED="$BUILDS/release-$VERSION/$BUNDLE_DIR/$APP_NAME"
    if [ -d "$STAGED" ]; then
      echo "==> using the staged bundle $STAGED"
      echo "==> verify signature"
      verify_app "$STAGED" 1
      APP=$STAGED STAGED_ALREADY=1
    else
      ZIPNAME="waldo.Dozer-$VERSION$ZIP_SUFFIX.zip"
      echo "==> download $ZIPNAME from $REPO"
      gh release download "v$VERSION" -R "$REPO" -p "$ZIPNAME" -p "$ZIPNAME.sha256" -D "$WORK" \
        || { echo "could not download $ZIPNAME (and its .sha256) for v$VERSION from $REPO"; exit 1; }
      ZIPFILE="$WORK/$ZIPNAME"
    fi
  fi
  if [ "$STAGED_ALREADY" = "0" ]; then
    echo "==> verify $ZIPFILE"
    if [ -f "$ZIPFILE.sha256" ]; then
      # Hash the zip itself and compare with the first field of the .sha256; `shasum -c` would verify whatever file the .sha256 names.
      want=$(awk 'NR == 1 { print $1 }' "$ZIPFILE.sha256")
      have=$(shasum -a 256 "$ZIPFILE" | cut -d' ' -f1)
      [ -n "$want" ] && [ "$want" = "$have" ] || { echo "SHA-256 mismatch for ${ZIPFILE:t}"; exit 1; }
    else
      echo "warning: no ${ZIPFILE:t}.sha256 beside the zip; SHA-256 not checked" >&2
    fi
    ditto -x -k "$ZIPFILE" "$WORK/x" || { echo "could not unpack $ZIPFILE"; exit 1; }
    APP="$WORK/x/$APP_NAME"
    [ -d "$APP" ] || { echo "the zip holds no $APP_NAME"; exit 1; }
    verify_app "$APP" 1
    VERSION=$(plist_version "$APP")
    echo "    $VERSION, team $TEAM_ID"
  fi
  STAGE_NAME="release-$VERSION"
  STAGED="$BUILDS/$STAGE_NAME/$BUNDLE_DIR/$APP_NAME"
  if [ "$STAGED_ALREADY" = "0" ] && [ "$DRY_RUN" = "0" ]; then
    echo "==> stage $STAGED"
    [ ! -d "$BUILDS/$STAGE_NAME" ] || trash_release "$BUILDS/$STAGE_NAME"
    [ ! -d "$BUILDS/$STAGE_NAME" ] || { echo "the staged folder $BUILDS/$STAGE_NAME is in use; quit that copy first"; exit 1; }
    mkdir -p "$BUILDS/$STAGE_NAME/$BUNDLE_DIR"
    ditto "$APP" "$STAGED"
    APP=$STAGED
    # Decision 2746: here too, because a running app stops the script before the prune at the end.
    prune "$STAGE_NAME" || echo "warning: older stages not cleaned up" >&2
  fi
fi

# A copy runs from the target: ask once (--quit, outside a session) or stop with the instruction. Never kill.
not_free() {
  echo "Dozer is running from $TARGET. Quit it (Cmd+Q; it asks about working sessions), then run: scripts/deploy.sh --version $VERSION"
  exit 3
}
if running_from "$TARGET"; then
  if [ "$QUIT" = "1" ] && [ "$IN_SESSION" = "1" ]; then
    echo "--quit is refused inside a Dozer session: it would end this session."
    not_free
  elif [ "$QUIT" = "1" ]; then
    if [ "$DRY_RUN" = "1" ]; then
      echo "would quit"
    else
      echo "==> asking Dozer to quit (up to 60 s; it may show its quit guard)"
      # By path, never by bundle id: a test copy shares the id (decision 84).
      osascript -e "tell application \"$TARGET\" to quit" >/dev/null 2>&1 || true
      for ((i = 0; i < 120; i++)); do running_from "$TARGET" || break; sleep 0.5; done
      running_from "$TARGET" && not_free
    fi
  else
    not_free
  fi
fi

if [ "$DRY_RUN" = "1" ]; then
  [ ! -e "$TARGET" ] || trash_install "$TARGET"
  echo "would install: $TARGET"
  if [ "$LAUNCH" = "1" ] && [ "$IN_SESSION" = "0" ] && ! any_copy_running; then echo "would launch"; fi
  prune "$STAGE_NAME"
  exit 0
fi

if [ -e "$TARGET" ]; then
  echo "==> previous install -> Trash"
  trash_install "$TARGET"
fi
echo "==> install to $TARGET"
mkdir -p "$DEST"
ditto "$APP" "$TARGET"
# Register with LaunchServices only for real install locations; a scratch --dest must not take over the bundle id.
case "$DEST" in
  /Applications|"$HOME/Applications")
    /System/Library/Frameworks/CoreServices.framework/Frameworks/LaunchServices.framework/Support/lsregister -f "$TARGET" >/dev/null 2>&1 || true ;;
esac
echo "installed $(plist_version "$TARGET") to $TARGET"

if [ "$LAUNCH" = "1" ]; then
  if [ "$IN_SESSION" = "1" ] || any_copy_running; then
    echo
    echo "A copy of Dozer is running (or this is a Dozer session), so nothing was launched."
    echo "Quit the running app, then open the new copy (your sessions resume):"
    echo "  open \"$TARGET\""
  else
    echo "==> launch"
    open "$TARGET"
  fi
fi

prune "$STAGE_NAME"
