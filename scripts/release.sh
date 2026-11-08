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
ARCH=$(node -p process.arch)
case "$ARCH" in
  arm64)
    APP="$ROOT/dist/mac-arm64/Claunes Agents.app"
    ZIP="$ROOT/dist/waldo.Claunes.Agents-$VERSION.zip" ;;
  x64)
    APP="$ROOT/dist/mac/Claunes Agents.app"
    ZIP="$ROOT/dist/waldo.Claunes.Agents-$VERSION-intel.zip" ;;
  *) echo "unsupported arch: $ARCH"; exit 1 ;;
esac
cd "$ROOT"

[ "$(node -p "require('./package.json').version")" = "$VERSION" ] || { echo "package.json version differs from VERSION"; exit 1; }

npm run build
CSC_NAME="${IDENTITY#Developer ID Application: }" npx electron-builder --mac dir --publish never

codesign --verify --deep --strict --verbose=2 "$APP"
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
