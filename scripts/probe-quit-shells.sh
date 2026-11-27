#!/bin/bash
# Slice 106, probe B1: runs scripts/probe-quit-shells.mjs <runs> times (default 20) per mode and counts how each run ended.
# Prints one line per mode: `Q1 mode=<m> runs=<n> sigabrt=<n> other=<n> clean=<n>` (clean = exit 0; sigabrt = killed by signal 6 / exit 134;
# other includes a run that did not end within 30 s, which is killed), then the Q2 line of the last `wait` run.
# Only scratch folders from mktemp -d; never touches ~/.claude, an account or the running app. It starts the Electron binary directly
# (not through the node wrapper, which hides the signal) and passes -ApplePersistenceIgnoreState YES so that macOS never asks
# "reopen windows?" after an earlier abort (that modal dialog would hold the run forever).
set -u
cd "$(dirname "$0")/.."
RUNS="${1:-20}"
ELECTRON="$(node -p "require('electron')")"
Q2=""
for mode in nowait wait; do
  clean=0 sigabrt=0 other=0
  for ((i = 1; i <= RUNS; i++)); do
    scratch="$(mktemp -d)"
    "$ELECTRON" scripts/probe-quit-shells.mjs --user-data-dir="$scratch" --mode="$mode" -ApplePersistenceIgnoreState YES >"$scratch/out.txt" 2>/dev/null &
    pid=$!
    for ((t = 0; t < 300; t++)); do
      kill -0 "$pid" 2>/dev/null || break
      sleep 0.1
    done
    if kill -0 "$pid" 2>/dev/null; then
      kill "$pid" 2>/dev/null
      sleep 1
      kill -0 "$pid" 2>/dev/null && kill -9 "$pid" 2>/dev/null
      wait "$pid" 2>/dev/null
      code=hang
    else
      wait "$pid"
      code=$?
    fi
    case "$code" in
      0) clean=$((clean + 1)) ;;
      134) sigabrt=$((sigabrt + 1)) ;;
      *) other=$((other + 1)) ;;
    esac
    [ "$mode" = wait ] && Q2="$(grep '^Q2 ' "$scratch/out.txt" | tail -n 1)"
    rm -rf "$scratch"
  done
  echo "Q1 mode=$mode runs=$RUNS sigabrt=$sigabrt other=$other clean=$clean"
done
[ -n "$Q2" ] && echo "$Q2"
exit 0
