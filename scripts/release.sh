#!/bin/zsh
# Signs Claunes Agents with a Developer ID, notarizes it and produces a zip.
#
#   scripts/release.sh "Developer ID Application: Name (TEAMID)" [notarytool-keychain-profile] [--prepackaged <app>]
#
# --prepackaged <app> (slice 53c): sign an already packaged, unsigned app (the x64 app built on another Mac) instead of
# building here; the arch comes from the app's executable. RELEASE_STOP_AFTER=stage (test switch, only with --prepackaged)
# stops after copying the app into dist/.
#
# Without a keychain profile, notarization credentials can come from the environment (used by CI):
#   NOTARY_KEY_PATH + NOTARY_KEY_ID + NOTARY_ISSUER        App Store Connect API key (.p8)
#   NOTARY_APPLE_ID + NOTARY_TEAM_ID + NOTARY_PASSWORD     Apple ID with an app-specific password
set -euo pipefail
IDENTITY=${1:?signing identity required}
shift
PROFILE=""
PREPACKAGED=""
while [ $# -gt 0 ]; do
  case "$1" in
    --prepackaged) PREPACKAGED=${2:?--prepackaged needs an app}; shift 2 ;;
    *) PROFILE=$1; shift ;;
  esac
done
ROOT=$(cd "$(dirname "$0")/.." && pwd)
VERSION=$(cat "$ROOT/VERSION")
cd "$ROOT"

[ "$(node -p "require('./package.json').version")" = "$VERSION" ] || { echo "package.json version differs from VERSION"; exit 1; }

if [ -n "$PREPACKAGED" ]; then
  case "$PREPACKAGED" in *.app) ;; *) echo "no app at $PREPACKAGED"; exit 2 ;; esac
  [ -d "$PREPACKAGED" ] || { echo "no app at $PREPACKAGED"; exit 2; }
  LIPO=$(lipo -archs "$PREPACKAGED/Contents/MacOS/Claunes Agents")
  case "$LIPO" in
    x86_64) ARCH=x64 ;;
    arm64) ARCH=arm64 ;;
    *) echo "unsupported arch: $LIPO"; exit 1 ;;
  esac
else
  ARCH=$(node -p process.arch)
fi
case "$ARCH" in
  arm64)
    APP="$ROOT/dist/mac-arm64/Claunes Agents.app"
    ZIP="$ROOT/dist/waldo.Claunes.Agents-$VERSION.zip" ;;
  x64)
    APP="$ROOT/dist/mac/Claunes Agents.app"
    ZIP="$ROOT/dist/waldo.Claunes.Agents-$VERSION-intel.zip" ;;
  *) echo "unsupported arch: $ARCH"; exit 1 ;;
esac

if [ -n "$PREPACKAGED" ]; then
  [ ! -e "$APP" ] || { echo "refusing: $APP exists"; exit 1; }
  mkdir -p "$(dirname "$APP")"
  ditto "$PREPACKAGED" "$APP"
  if [ "${RELEASE_STOP_AFTER:-}" = "stage" ]; then
    echo "staged: $APP zip: $(basename "$ZIP")"
    exit 0
  fi
  node scripts/sign-app.mjs "$APP" "$IDENTITY"
else
  npm run build
  CSC_NAME="${IDENTITY#Developer ID Application: }" npx electron-builder --mac dir --publish never
fi

codesign --verify --deep --strict --verbose=2 "$APP"
# The Codex and Copilot runtimes of the app's own arch (decision 1400). The wanted versions come from package.json and the SDK, not from
# node_modules: the signing Mac installs only its own arch's optional packages, and it also signs the x64 app (--prepackaged).
case "$ARCH" in
  arm64) CODEX_PKG=codex-darwin-arm64 CODEX_TARGET=aarch64-apple-darwin COPILOT_PKG=copilot-sdk-darwin-arm64 COPILOT_DIR=darwin-arm64 ;;
  x64) CODEX_PKG=codex-darwin-x64 CODEX_TARGET=x86_64-apple-darwin COPILOT_PKG=copilot-sdk-darwin-x64 COPILOT_DIR=darwin-x64 ;;
esac
# Starting a binary needs a host that runs its arch: an arm64 Mac starts x64 binaries only with Rosetta.
RUN_BINARIES=1
if [ "$ARCH" = "x64" ] && [ "$(uname -m)" != "x86_64" ] && ! arch -x86_64 /usr/bin/true 2>/dev/null; then RUN_BINARIES=0; fi
# Slice 65: the Developer ID signed Codex binary must still start under the hardened runtime (CODEX_HOME on a fresh folder).
CODEX="$APP/Contents/Resources/app.asar.unpacked/node_modules/@openai/$CODEX_PKG/vendor/$CODEX_TARGET/bin/codex"
test -x "$CODEX"
COPILOT_RT="$APP/Contents/Resources/app.asar.unpacked/node_modules/@github/$COPILOT_PKG/prebuilds/$COPILOT_DIR/copilot-runtime"
test -x "$COPILOT_RT"
test -f "$APP/Contents/Resources/licenses/GitHub-Copilot-LICENSE.md"
if [ "$RUN_BINARIES" = "1" ]; then
  WANT_CODEX=$(node -p "require('./package.json').optionalDependencies['@openai/$CODEX_PKG'].split('@').pop().replace(/-darwin-.*/, '')")
  GOT_CODEX=$(CODEX_HOME=$(mktemp -d) "$CODEX" --version) || GOT_CODEX=""
  echo "bundled Codex: $GOT_CODEX (pinned $WANT_CODEX)"
  case "$GOT_CODEX" in *"$WANT_CODEX"*) ;; *) echo "signed Codex binary does not run or is not $WANT_CODEX"; exit 1 ;; esac
  WANT_COPILOT=$(node -p "require('./node_modules/@github/copilot-sdk/package.json').copilotCliVersion")
  GOT_COPILOT=$(node scripts/check-copilot-runtime.mjs "$COPILOT_RT") || GOT_COPILOT=""
  echo "bundled Copilot: $GOT_COPILOT (pinned $WANT_COPILOT)"
  case "$GOT_COPILOT" in *"copilot-runtime $WANT_COPILOT "*) ;; *) echo "signed Copilot runtime does not run or is not $WANT_COPILOT"; exit 1 ;; esac
else
  echo "skipped starting the bundled Codex and Copilot: this Mac cannot run $ARCH binaries (no Rosetta); ci-x64 starts them on the unsigned app"
fi
rm -f "$ZIP"
ditto -c -k --keepParent "$APP" "$ZIP"
echo "signed: $ZIP"

NOTARY_AUTH=()
if [ -n "$PROFILE" ]; then
  NOTARY_AUTH=(--keychain-profile "$PROFILE")
elif [ -n "${NOTARY_KEY_PATH:-}" ]; then
  NOTARY_AUTH=(--key "$NOTARY_KEY_PATH" --key-id "${NOTARY_KEY_ID:?}" --issuer "${NOTARY_ISSUER:?}")
elif [ -n "${NOTARY_APPLE_ID:-}" ]; then
  NOTARY_AUTH=(--apple-id "$NOTARY_APPLE_ID" --team-id "${NOTARY_TEAM_ID:?}" --password "${NOTARY_PASSWORD:?}")
fi

if [ ${#NOTARY_AUTH[@]} -gt 0 ]; then
  xcrun notarytool submit "$ZIP" "${NOTARY_AUTH[@]}" --wait
  xcrun stapler staple "$APP"
  rm -f "$ZIP"
  ditto -c -k --keepParent "$APP" "$ZIP"
  spctl -a -vv -t exec "$APP"
  echo "notarized and stapled: $ZIP"
fi
