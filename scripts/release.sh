#!/bin/zsh
# Signs Claunes Agents with a Developer ID, notarizes it and produces a zip.
#
#   scripts/release.sh "Developer ID Application: Name (TEAMID)" [notarytool-keychain-profile]
#
# Without a keychain profile, notarization credentials can come from the environment (used by CI):
#   NOTARY_KEY_PATH + NOTARY_KEY_ID + NOTARY_ISSUER        App Store Connect API key (.p8)
#   NOTARY_APPLE_ID + NOTARY_TEAM_ID + NOTARY_PASSWORD     Apple ID with an app-specific password
set -euo pipefail
IDENTITY=${1:?signing identity required}
PROFILE=${2:-}
ROOT=$(cd "$(dirname "$0")/.." && pwd)
VERSION=$(cat "$ROOT/VERSION")
APP="$ROOT/dist/mac-arm64/Claunes Agents.app"
ZIP="$ROOT/dist/waldo.Claunes.Agents-$VERSION.zip"
cd "$ROOT"

[ "$(node -p "require('./package.json').version")" = "$VERSION" ] || { echo "package.json version differs from VERSION"; exit 1; }

npm run build
CSC_NAME="${IDENTITY#Developer ID Application: }" npx electron-builder --mac dir --publish never

codesign --verify --deep --strict --verbose=2 "$APP"
# Slice 65: the Developer ID signed Codex binary must still start under the hardened runtime (CODEX_HOME on a fresh folder).
CODEX="$APP/Contents/Resources/app.asar.unpacked/node_modules/@openai/codex-darwin-arm64/vendor/aarch64-apple-darwin/bin/codex"
test -x "$CODEX"
WANT_CODEX=$(node -p "require('./node_modules/@openai/codex-darwin-arm64/vendor/aarch64-apple-darwin/codex-package.json').version")
GOT_CODEX=$(CODEX_HOME=$(mktemp -d) "$CODEX" --version) || GOT_CODEX=""
echo "bundled Codex: $GOT_CODEX (pinned $WANT_CODEX)"
case "$GOT_CODEX" in *"$WANT_CODEX"*) ;; *) echo "signed Codex binary does not run or is not $WANT_CODEX"; exit 1 ;; esac
COPILOT_RT="$APP/Contents/Resources/app.asar.unpacked/node_modules/@github/copilot-sdk-darwin-arm64/prebuilds/darwin-arm64/copilot-runtime"
test -x "$COPILOT_RT"
test -f "$APP/Contents/Resources/licenses/GitHub-Copilot-LICENSE.md"
WANT_COPILOT=$(node -p "require('./node_modules/@github/copilot-sdk/package.json').copilotCliVersion")
GOT_COPILOT=$(node scripts/check-copilot-runtime.mjs "$COPILOT_RT") || GOT_COPILOT=""
echo "bundled Copilot: $GOT_COPILOT (pinned $WANT_COPILOT)"
case "$GOT_COPILOT" in *"copilot-runtime $WANT_COPILOT "*) ;; *) echo "signed Copilot runtime does not run or is not $WANT_COPILOT"; exit 1 ;; esac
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
