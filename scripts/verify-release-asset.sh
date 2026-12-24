#!/bin/zsh
# Slice 229 (decisions 2609, 2617): verifies the published arm64 asset of one release before it is promoted to latest.
#
#   scripts/verify-release-asset.sh <tag>     exit 0 verified, 1 a step failed, 2 bad arguments
#
# Downloads waldo.Dozer-<v>.zip and .sha256 into scratch, checks the sha256, the staple, Gatekeeper and the arch, launches that app
# as a test copy (scripts/smoke.sh) and runs the mock turn of slice 225 on it. Nothing of the caller's session reaches the copy.
# GH_REPO names another repo; VERIFY_PORT (default 9333) is the debug port of the smoke launch, the mock turn takes the next one.
set -uo pipefail
ROOT=$(cd "$(dirname "$0")/.." && pwd)
TAG=${1:-}
if [ $# -ne 1 ] || [[ ! "$TAG" =~ '^v[0-9]+\.[0-9]+\.[0-9]+$' ]]; then
  echo "usage: scripts/verify-release-asset.sh <tag>   (vX.Y.Z)" >&2
  exit 2
fi
VERSION=${TAG#v}
REPO=${GH_REPO:-waldo1001/waldo.Dozer}
PORT=${VERIFY_PORT:-9333}
ZIP="waldo.Dozer-$VERSION.zip"
WORK=$(mktemp -d "${TMPDIR:-/tmp}/verify-release.XXXXXX") || exit 1

fail() {
  echo "verify-release-asset: $1 failed" >&2
  echo "scratch folder kept: $WORK" >&2
  exit 1
}
step() { echo "==> $1"; }

step download
gh release download "$TAG" -R "$REPO" -p "$ZIP" -p "$ZIP.sha256" -D "$WORK" || fail download

step sha256
# Hash the zip itself and compare with the first field of the .sha256; `shasum -c` would check whatever file the .sha256 names.
want=$(awk 'NR == 1 { print $1 }' "$WORK/$ZIP.sha256") || fail sha256
have=$(shasum -a 256 "$WORK/$ZIP" | cut -d' ' -f1) || fail sha256
[ -n "$want" ] && [ "$want" = "$have" ] || fail sha256

step unzip
APP="$WORK/x/Dozer.app"
ditto -x -k "$WORK/$ZIP" "$WORK/x" && [ -d "$APP" ] || fail unzip

step stapler
xcrun stapler validate "$APP" || fail stapler

step spctl
spctl -a -vv -t exec "$APP" || fail spctl

step arch
zsh "$ROOT/scripts/check-bundle-arch.sh" "$APP" arm64 || fail arch

step smoke
# A scratch HOME and a shell whose PATH starts with a stub `security`, as scripts/mock-turn.mjs does: never the real keychain (decision 114).
mkdir -p "$WORK/home" "$WORK/stubs" || fail smoke
printf '#!/bin/sh\nexit 44\n' > "$WORK/stubs/security"
printf '#!/bin/sh\nprintf %%s %s\n' "'$WORK/stubs:/usr/bin:/bin:/usr/sbin:/sbin'" > "$WORK/shell"
chmod 755 "$WORK/stubs/security" "$WORK/shell" || fail smoke
NODE=$(command -v node) || fail smoke
env -i PATH="${NODE:h}:/usr/bin:/bin:/usr/sbin:/sbin" HOME="$WORK/home" USER="$(id -un)" SHELL="$WORK/shell" \
  TMPDIR="${TMPDIR:-/tmp}" LANG=en_US.UTF-8 DOZER_HOME="$WORK/dozer" SMOKE_APP="$APP" \
  zsh "$ROOT/scripts/smoke.sh" "$PORT" > "$WORK/smoke.log"
code=$?
cat "$WORK/smoke.log"
[ "$code" -eq 0 ] && grep -qF 'Test copy — not your real app' "$WORK/smoke.log" || fail smoke

step mock-turn
node "$ROOT/scripts/mock-turn.mjs" --app "$APP" --port $((PORT + 1)) || fail mock-turn

rm -rf "$WORK"
echo "verify-release-asset: $TAG verified"
