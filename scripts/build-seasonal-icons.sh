#!/usr/bin/env bash
# Slice 165c: renders every resources/seasonal/<id>.svg to a 1024 px <id>.png (the Dock icons). The PNGs are committed.
# Needs rsvg-convert (librsvg). default.svg is a copy of resources/icon.svg: change the mark there and copy it here.
set -euo pipefail

root="$(cd "$(dirname "$0")/.." && pwd)"
dir="$root/resources/seasonal"

command -v rsvg-convert >/dev/null || { echo "rsvg-convert not found (brew install librsvg)" >&2; exit 1; }

for svg in "$dir"/*.svg; do
  png="${svg%.svg}.png"
  rsvg-convert -w 1024 -h 1024 "$svg" -o "$png"
  echo "$png"
done
