import { spawn } from 'node:child_process'
import { chmodSync, mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { log } from '../platform/log'

export const HELPER_WAIT_S = 120

/**
 * B11-B12: runs after the app has exited, as a detached child (docs/SDK-FACTS.md: it outlives the app). Arguments:
 * <app pid> <staged app> <target> <version> <reopen 0|1> [<current>]. Slice 190b: `current` is the bundle that is replaced; for a
 * Claunes Agents update it is the target (and without the argument it is), for Dozer 1.0.0 the target is `Dozer.app` in the
 * folder of `current` and the old bundle goes to the Trash only after the new one is installed and verified again. The data folder is the grandparent of the script itself
 * (<home>/updates/install.zsh). Each step appends a line to <home>/logs/update-helper.log and writes
 * <home>/updates/last-result.json. Exit codes: 0 installed, 1 unverified, 2 refused (arguments, test seams), 3 waited,
 * 4 refused (target, stage or a foreign Dozer.app: `refused name`), 5 failed. Mirrors scripts/deploy.sh: verify_app, trash_install, ditto, lsregister.
 */
export const HELPER_SCRIPT = `#!/bin/zsh
PATH="$PATH:/usr/bin:/bin:/usr/sbin:/sbin"
APP_PID=$1 STAGED=$2 TARGET=$3 VERSION=$4 REOPEN=$5 CURRENT=\${6:-$3}
WAIT_S=${HELPER_WAIT_S}
DATA=\${0:A:h:h}
TEAM=\${CLAUNES_UPDATE_TEAM:-92A2K3Q7NH}
mkdir -p "$DATA/logs" "$DATA/updates"
exec >>"$DATA/logs/update-helper.log" 2>&1

stamp() { date -u +%Y-%m-%dT%H:%M:%SZ; }
say() { print -r -- "$(stamp) $*"; }
# result <outcome> <step>: the log line and last-result.json.
result() {
  say "$1 ($2)"
  printf '{ "version": "%s", "outcome": "%s", "step": "%s", "at": "%s" }\\n' "$VERSION" "$1" "$2" "$(stamp)" > "$DATA/updates/last-result.json"
}

say "update helper: pid $APP_PID, version $VERSION"
[[ "$APP_PID" == <-> && "$VERSION" == <->.<->.<-> && ( "$REOPEN" == 0 || "$REOPEN" == 1 ) && -n "$STAGED" && -n "$TARGET" && -n "$CURRENT" ]] || { say "refused: bad arguments"; exit 2; }

# Slice 190b: the names of this version (appNames.ts): a major version of 1 or higher is Dozer.
if (( 10#\${VERSION%%.*} >= 1 )); then APP_NAME=Dozer; BUNDLE_ID=be.waldo.dozer; else APP_NAME="Claunes Agents"; BUNDLE_ID=be.waldo.claunes.agents; fi

# No quote and no backslash: the paths go into a Finder script string (steps 3 and 5).
case "$STAGED$TARGET$CURRENT" in
  *\\"*|*\\\\*) say "refused: an argument holds a quote or a backslash"; exit 2 ;;
esac

# The same folder by device and inode, whatever its name: on APFS /applications and /System/Volumes/Data/Applications are /Applications.
same_folder() { [[ -d "$1" && -d "$2" ]] && [[ "$(/usr/bin/stat -L -f %d:%i "$1")" == "$(/usr/bin/stat -L -f %d:%i "$2")" ]]; }
real_place() {
  case "\${TARGET:h}" in /Applications|"\${HOME:a}/Applications") return 0 ;; esac
  same_folder "\${TARGET:h}" /Applications || same_folder "\${TARGET:h}" "$HOME/Applications"
}

# The test switches weaken the checks: never for a real install location (scripts/deploy.sh does the same).
if [[ -n "\${CLAUNES_UPDATE_TEAM:-}" || "\${CLAUNES_UPDATE_SKIP_GATEKEEPER:-}" == 1 || "\${CLAUNES_UPDATE_NO_OPEN:-}" == 1 ]]; then
  if real_place; then
    say "refused: test switches are not allowed for a real install ($TARGET)"
    exit 2
  fi
  # The same rule as isScratchFolder in version.ts: the folder exists and is spelled as it resolves (no "..", no symbolic link),
  # so a path through a folder that is not there yet cannot lead back to a real place.
  if [[ ! -d "\${TARGET:h}" || "\${TARGET:h}" != "\${TARGET:h:A}" ]]; then
    say "refused: with test switches the target folder must exist and be spelled as it resolves ($TARGET)"
    exit 2
  fi
fi

# 1. Wait for the app to exit (signal 0 only tests that the process exists).
tries=0
while kill -0 "$APP_PID" 2>/dev/null; do
  if (( tries >= WAIT_S * 2 )); then result waited wait; exit 3; fi
  sleep 0.5
  tries=$(( tries + 1 ))
done
say "the app has exited"

# The stage must be <data>/updates/<version>/<app name>.app, never a symlink.
if [[ "\${STAGED:t}" != "$APP_NAME.app" || "\${STAGED:h:A}" != "$DATA/updates/$VERSION" || -L "$STAGED" || ! -d "$STAGED" ]]; then result refused stage; exit 4; fi

# 2. The bundle checks of deploy.sh verify_app (3-6 of the app's own verification), again on the staged bundle.
codesign --verify --deep --strict "$STAGED" 2>/dev/null || { result unverified signature; exit 1; }
sig=$(codesign -dv "$STAGED" 2>&1)
grep -qx "TeamIdentifier=$TEAM" <<<"$sig" || { result unverified team; exit 1; }
if [[ "\${CLAUNES_UPDATE_SKIP_GATEKEEPER:-}" == 1 ]]; then
  say "warning: Gatekeeper not checked (tests only)"
else
  spctl -a -t exec "$STAGED" 2>/dev/null || { result unverified Gatekeeper; exit 1; }
fi
found=$(plutil -extract CFBundleShortVersionString raw -o - "$STAGED/Contents/Info.plist" 2>/dev/null)
[[ "$found" == "$VERSION" ]] || { result unverified version; exit 1; }
bundle_id() { plutil -extract CFBundleIdentifier raw -o - "$1/Contents/Info.plist" 2>/dev/null; }
[[ "$APP_NAME" != Dozer || "$(bundle_id "$STAGED")" == "$BUNDLE_ID" ]] || { result unverified "bundle id"; exit 1; }

# 3. Only <place>/<app name>.app, never a symlink, is a target. CURRENT (the bundle that is replaced) is Claunes Agents.app or
# Dozer.app and no symlink; for Dozer the target is Dozer.app in the folder of CURRENT (slice 190b).
if [[ "\${TARGET:t}" != "$APP_NAME.app" || -L "$TARGET" || -L "$CURRENT" ]]; then result refused target; exit 4; fi
if [[ "\${CURRENT:t}" != "Claunes Agents.app" && "\${CURRENT:t}" != "Dozer.app" ]]; then result refused target; exit 4; fi
if [[ "$CURRENT" != "$TARGET" && "\${TARGET:h}" != "\${CURRENT:h}" ]]; then result refused target; exit 4; fi
# P8: another app named Dozer is never touched. A Dozer.app that is not ours stops the install before anything changes.
if [[ "$APP_NAME" == Dozer && "$CURRENT" != "$TARGET" && -e "$TARGET" && "$(bundle_id "$TARGET")" != "$BUNDLE_ID" ]]; then result refused name; exit 4; fi

# 4. Install; register with LaunchServices for /Applications only (deploy.sh). The target of today (the bundle itself) goes to the
# Trash first (through Finder), then ditto. Another current bundle (Claunes Agents.app becoming Dozer.app) is trashed only after the
# new one is installed and checked again, so a failed install leaves it untouched; a Dozer.app of ours in the way goes first.
if [[ -e "$TARGET" ]]; then
  osascript -e "tell application \\"Finder\\" to delete POSIX file \\"$TARGET\\"" >/dev/null || { result failed trash; exit 5; }
  say "moved to the Trash: $TARGET"
fi
mkdir -p "\${TARGET:h}"
if ! ditto "$STAGED" "$TARGET"; then
  # Another current bundle (the bridge): a partial new bundle must not stay beside the working one, or the next check would call it a foreign app.
  if [[ "$CURRENT" != "$TARGET" && -e "$TARGET" ]]; then
    osascript -e "tell application \\"Finder\\" to delete POSIX file \\"$TARGET\\"" >/dev/null && say "moved to the Trash: $TARGET"
  fi
  result failed install
  exit 5
fi
if [[ "$CURRENT" != "$TARGET" ]]; then
  if ! codesign --verify --deep --strict "$TARGET" 2>/dev/null; then
    osascript -e "tell application \\"Finder\\" to delete POSIX file \\"$TARGET\\"" >/dev/null && say "moved to the Trash: $TARGET"
    result unverified signature
    exit 1
  fi
  if [[ -e "$CURRENT" ]]; then
    if osascript -e "tell application \\"Finder\\" to delete POSIX file \\"$CURRENT\\"" >/dev/null; then say "moved to the Trash: $CURRENT"; else say "warning: could not trash $CURRENT"; fi
  fi
fi
if real_place; then
  /System/Library/Frameworks/CoreServices.framework/Frameworks/LaunchServices.framework/Support/lsregister -f "$TARGET" >/dev/null 2>&1 || true
fi

# 5. The stage goes to the Trash.
if osascript -e "tell application \\"Finder\\" to delete POSIX file \\"\${STAGED:h}\\"" >/dev/null; then say "moved to the Trash: \${STAGED:h}"; else say "warning: could not trash \${STAGED:h}"; fi
result installed done

# 6. Reopen only after Restart now.
if [[ "$REOPEN" == 1 ]]; then
  if [[ "\${CLAUNES_UPDATE_NO_OPEN:-}" == 1 ]]; then say "would open $TARGET"; else say "opening $TARGET"; open "$TARGET"; fi
fi
exit 0
`

/**
 * B11: writes HELPER_SCRIPT to <home>/updates/install.zsh (0700) and starts it detached, with its own small environment.
 * Never waits for it and never lets it hold the app open (stdio ignored, unref).
 */
export function spawnHelper(input: { home: string; pid: number; staged: string; target: string; current: string; version: string; reopen: boolean; env: Record<string, string> }): void {
  const dir = join(input.home, 'updates')
  mkdirSync(dir, { recursive: true })
  const script = join(dir, 'install.zsh')
  writeFileSync(script, HELPER_SCRIPT, { mode: 0o700 })
  chmodSync(script, 0o700)
  const child = spawn('/bin/zsh', [script, String(input.pid), input.staged, input.target, input.version, input.reopen ? '1' : '0', input.current], {
    detached: true,
    stdio: 'ignore',
    env: input.env
  })
  child.on('error', (error) => log('error', 'updates', 'the update helper did not start', { error: error.message }))
  child.unref()
  log('info', 'updates', 'update helper started', { version: input.version, reopen: input.reopen })
}
