#!/usr/bin/env bash
# Slice 190d: builds the Dozer logo (the D, P4 version A) into resources/dozer/ from resources/icon.svg and resources/seasonal/*.svg.
# The three C paths of the source are replaced by the three D paths; the tile, the gradient, stroke-width 104 and the decorations stay.
# Writes icon.svg, icon.png (512), icon.icns, seasonal/<id>.svg and seasonal/<id>.png (1024). 190e moves them to resources/ and removes this script.
# Needs rsvg-convert (librsvg) and iconutil (macOS). Run it again after a change to the sources; the output is committed.
set -euo pipefail

root="$(cd "$(dirname "$0")/.." && pwd)"
out="$root/resources/dozer"

command -v rsvg-convert >/dev/null || { echo "rsvg-convert not found (brew install librsvg)" >&2; exit 1; }
command -v iconutil >/dev/null || { echo "iconutil not found (macOS only)" >&2; exit 1; }

c1='<path stroke="#d97757" d="M656.7 333.3 A230 230 0 0 0 367.3 333.3"/>'
c2='<path stroke="#3f8f8b" d="M333.3 367.3 A230 230 0 0 0 333.3 656.7"/>'
c3='<path stroke="#4f7cac" d="M367.3 690.7 A230 230 0 0 0 656.7 690.7"/>'
d1='<path stroke="#d97757" d="M434 282 H512 A230 230 0 0 1 740.7 488"/>'
d2='<path stroke="#3f8f8b" d="M334 230 V794"/>'
d3='<path stroke="#4f7cac" d="M434 742 H512 A230 230 0 0 0 740.7 536"/>'

# swap <source svg> <target svg>: exactly one of each C path must be there, or the source changed and this script must be looked at.
swap() {
  local text
  text="$(cat "$1")"
  for c in "$c1" "$c2" "$c3"; do
    case "$text" in *"$c"*) ;; *) echo "$1: C path not found: $c" >&2; exit 1 ;; esac
  done
  text="${text//"$c1"/$d1}"
  text="${text//"$c2"/$d2}"
  text="${text//"$c3"/$d3}"
  printf '%s\n' "$text" > "$2"
}

mkdir -p "$out/seasonal"
swap "$root/resources/icon.svg" "$out/icon.svg"
for svg in "$root"/resources/seasonal/*.svg; do
  swap "$svg" "$out/seasonal/$(basename "$svg")"
done

tmp="$(mktemp -d)"
trap 'rm -rf "$tmp"' EXIT
set_dir="$tmp/icon.iconset"
mkdir "$set_dir"
for s in 16 32 128 256 512; do
  rsvg-convert -w "$s" -h "$s" "$out/icon.svg" -o "$set_dir/icon_${s}x${s}.png"
  rsvg-convert -w "$((s * 2))" -h "$((s * 2))" "$out/icon.svg" -o "$set_dir/icon_${s}x${s}@2x.png"
done
iconutil -c icns "$set_dir" -o "$out/icon.icns"
rsvg-convert -w 512 -h 512 "$out/icon.svg" -o "$out/icon.png"

for svg in "$out"/seasonal/*.svg; do
  rsvg-convert -w 1024 -h 1024 "$svg" -o "${svg%.svg}.png"
done
echo "$out"
