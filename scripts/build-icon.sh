#!/usr/bin/env bash
# Regenerates resources/icon.icns from resources/icon.svg. Needs rsvg-convert (librsvg) and iconutil (macOS).
set -euo pipefail

root="$(cd "$(dirname "$0")/.." && pwd)"
src="$root/resources/icon.svg"
out="$root/resources/icon.icns"

command -v rsvg-convert >/dev/null || { echo "rsvg-convert not found (brew install librsvg)" >&2; exit 1; }

tmp="$(mktemp -d)"
trap 'rm -rf "$tmp"' EXIT
set_dir="$tmp/icon.iconset"
mkdir "$set_dir"

for s in 16 32 128 256 512; do
  rsvg-convert -w "$s" -h "$s" "$src" -o "$set_dir/icon_${s}x${s}.png"
  rsvg-convert -w "$((s * 2))" -h "$((s * 2))" "$src" -o "$set_dir/icon_${s}x${s}@2x.png"
done

iconutil -c icns "$set_dir" -o "$out"
rsvg-convert -w 512 -h 512 "$src" -o "$root/resources/icon.png"
echo "$out"
