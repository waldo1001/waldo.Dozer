#!/bin/zsh
# Checks that a built Claunes Agents.app holds the wanted CPU arch (slice 53, decision P12).
#
#   scripts/check-bundle-arch.sh <app> <arm64|x86_64>      exit 0 ok, 1 wrong or missing, 2 usage
#
# Exactly the wanted arch: the main executable and the bundled claude CLI of the matching SDK package.
# better-sqlite3: exactly the prebuild the app loads, prebuilds/darwin-<arm64|x64>.node.
# Includes the wanted arch: every *.node of node-pty under build/Release (at least one).
set -euo pipefail
USAGE="usage: scripts/check-bundle-arch.sh <app> <arm64|x86_64>"
[ $# -eq 2 ] || { echo "$USAGE" >&2; exit 2; }
APP=$1 WANT=$2
case "$WANT" in
  arm64) PKG=claude-agent-sdk-darwin-arm64 PREBUILD=darwin-arm64.node ;;
  x86_64) PKG=claude-agent-sdk-darwin-x64 PREBUILD=darwin-x64.node ;;
  *) echo "$USAGE" >&2; exit 2 ;;
esac

UNPACKED="$APP/Contents/Resources/app.asar.unpacked/node_modules"
FAILS=0 COUNT=0

check_exact() {
  local f=$1 got
  [ -f "$f" ] || { echo "missing: $f"; FAILS=$((FAILS + 1)); return; }
  COUNT=$((COUNT + 1))
  got=$(lipo -archs "$f" 2>&1 || true)
  [ "$got" = "$WANT" ] || { echo "wrong arch: $f has '$got', want $WANT"; FAILS=$((FAILS + 1)); }
}

check_includes() {
  local f=$1 got
  COUNT=$((COUNT + 1))
  got=$(lipo -archs "$f" 2>&1 || true)
  [[ " $got " == *" $WANT "* ]] || { echo "wrong arch: $f has '$got', want $WANT"; FAILS=$((FAILS + 1)); }
}

check_exact "$APP/Contents/MacOS/Claunes Agents"
check_exact "$UNPACKED/@anthropic-ai/$PKG/claude"
# better-sqlite3 13 loads prebuilds/darwin-<arch>.node (lib/darwin-<arch>.js:2); it has no build/Release.
check_exact "$UNPACKED/better-sqlite3/prebuilds/$PREBUILD"

for mod in node-pty; do
  dir="$UNPACKED/$mod/build/Release"
  files=("$dir"/*.node(N))
  if [ ${#files[@]} -eq 0 ]; then
    echo "missing: $dir/*.node"
    FAILS=$((FAILS + 1))
    continue
  fi
  for f in "${files[@]}"; do check_includes "$f"; done
done

[ "$FAILS" -eq 0 ] || exit 1
echo "arch ok: $WANT ($COUNT files)"
