import { spawn } from 'node:child_process'
import { chmodSync, mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { log } from '../platform/log'

export const HELPER_WAIT_S = 120

/**
 * B11-B12: runs after the app has exited, as a detached child (docs/SDK-FACTS.md: it outlives the app). Arguments:
 * <app pid> <staged app> <target> <version> <reopen 0|1> [<current>]. Slice 190b: `current` is the bundle that is replaced; for a
 * Claunes Agents update it is the target (and without the argument it is), for Dozer 1.0.0 the target is `Dozer.app` in the
 * folder of `current`. Slice 193: one install path for both cases. The new bundle is copied beside the target (`<target>.new`), verified
 * there, the old bundle (or a Dozer.app of ours) is renamed to `<target>.previous`, `.new` is renamed into place; a failed swap is rolled
 * back, and after any failure the old app opens again when the user pressed Restart now. Slice 252 (decisions 2747, 2748): only after the new
 * one is in place, the replaced bundle is kept, one only, as `<home>/updates/previous/<App>.app.previous` and the stage is deleted, both
 * only when bundle id and team prove them ours; every doubt goes to the Trash.
 * The data folder is the grandparent of the script itself
 * (<home>/updates/install.zsh). Each step appends a line to <home>/logs/update-helper.log and writes
 * <home>/updates/last-result.json (steps: recycle, install, signature, rename, rollback, ...). Exit codes: 0 installed, 1 unverified, 2 refused (arguments, test seams), 3 waited,
 * 4 refused (target, stage or a foreign Dozer.app: `refused name`), 5 failed. Mirrors scripts/deploy.sh: verify_app, trash_install, ditto, lsregister.
 */
export const HELPER_SCRIPT = `#!/bin/zsh
PATH="$PATH:/usr/bin:/bin:/usr/sbin:/sbin"
APP_PID=$1 STAGED=$2 TARGET=$3 VERSION=$4 REOPEN=$5 CURRENT=\${6:-$3}
WAIT_S=${HELPER_WAIT_S}
DATA=\${0:A:h:h}
TEAM=\${DOZER_UPDATE_TEAM:-92A2K3Q7NH}
mkdir -p "$DATA/logs" "$DATA/updates"
exec >>"$DATA/logs/update-helper.log" 2>&1

stamp() { date -u +%Y-%m-%dT%H:%M:%SZ; }
say() { print -r -- "$(stamp) $*"; }
# result <outcome> <step>: the log line and last-result.json.
result() {
  say "$1 ($2)"
  printf '{ "version": "%s", "outcome": "%s", "step": "%s", "at": "%s" }\\n' "$VERSION" "$1" "$2" "$(stamp)" > "$DATA/updates/last-result.json"
}

# Slice 193 B3: after a failure that leaves the old app in place, open it again (only after Restart now, never for the arguments or when the app did not exit).
reopen_old() {
  [[ "$REOPEN" == 1 ]] || return 0
  if [[ -L "$CURRENT" || ! -d "$CURRENT" ]]; then say "nothing to reopen: $CURRENT"; return 0; fi
  if [[ "\${DOZER_UPDATE_NO_OPEN:-}" == 1 ]]; then say "would open $CURRENT"; else say "opening $CURRENT"; open "$CURRENT"; fi
}
# The Trash through Finder, never a delete. The only hard deletes are those of slice 252, further down.
trash_path() {
  osascript -e "tell application \\"Finder\\" to delete POSIX file \\"$1\\"" >/dev/null && say "moved to the Trash: $1"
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
if [[ -n "\${DOZER_UPDATE_TEAM:-}" || "\${DOZER_UPDATE_SKIP_GATEKEEPER:-}" == 1 || "\${DOZER_UPDATE_NO_OPEN:-}" == 1 ]]; then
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
if [[ "\${STAGED:t}" != "$APP_NAME.app" || "\${STAGED:h:A}" != "$DATA/updates/$VERSION" || -L "$STAGED" || ! -d "$STAGED" ]]; then result refused stage; reopen_old; exit 4; fi

# 2. The bundle checks of deploy.sh verify_app (3-6 of the app's own verification), again on the staged bundle.
codesign --verify --deep --strict "$STAGED" 2>/dev/null || { result unverified signature; reopen_old; exit 1; }
sig=$(codesign -dv "$STAGED" 2>&1)
grep -qx "TeamIdentifier=$TEAM" <<<"$sig" || { result unverified team; reopen_old; exit 1; }
if [[ "\${DOZER_UPDATE_SKIP_GATEKEEPER:-}" == 1 ]]; then
  say "warning: Gatekeeper not checked (tests only)"
else
  spctl -a -t exec "$STAGED" 2>/dev/null || { result unverified Gatekeeper; reopen_old; exit 1; }
fi
found=$(plutil -extract CFBundleShortVersionString raw -o - "$STAGED/Contents/Info.plist" 2>/dev/null)
[[ "$found" == "$VERSION" ]] || { result unverified version; reopen_old; exit 1; }
bundle_id() { plutil -extract CFBundleIdentifier raw -o - "$1/Contents/Info.plist" 2>/dev/null; }
[[ "$APP_NAME" != Dozer || "$(bundle_id "$STAGED")" == "$BUNDLE_ID" ]] || { result unverified "bundle id"; reopen_old; exit 1; }
# Slice 252 B1: a bundle of ours is a folder (not a link) with our bundle id and our team. A name never decides; anything unreadable is not ours.
plain_file() { [[ -f "$1" && ! -L "$1" ]]; }
ours() {
  [[ -d "$1" && ! -L "$1" ]] || return 1
  local id sig
  id=$(bundle_id "$1") || return 1
  [[ "$id" == be.waldo.dozer || "$id" == be.waldo.claunes.agents ]] || return 1
  sig=$(codesign -dv "$1" 2>&1) || return 1
  grep -qx "TeamIdentifier=$TEAM" <<<"$sig"
}

# 3. Only <place>/<app name>.app, never a symlink, is a target. CURRENT (the bundle that is replaced) is Claunes Agents.app or
# Dozer.app and no symlink; for Dozer the target is Dozer.app in the folder of CURRENT (slice 190b).
if [[ "\${TARGET:t}" != "$APP_NAME.app" || -L "$TARGET" || -L "$CURRENT" ]]; then result refused target; reopen_old; exit 4; fi
if [[ "\${CURRENT:t}" != "Claunes Agents.app" && "\${CURRENT:t}" != "Dozer.app" ]]; then result refused target; reopen_old; exit 4; fi
if [[ "$CURRENT" != "$TARGET" && "\${TARGET:h}" != "\${CURRENT:h}" ]]; then result refused target; reopen_old; exit 4; fi
# P8: another app named Dozer is never touched. A Dozer.app that is not ours stops the install before anything changes.
if [[ "$APP_NAME" == Dozer && "$CURRENT" != "$TARGET" && -e "$TARGET" && "$(bundle_id "$TARGET")" != "$BUNDLE_ID" ]]; then result refused name; reopen_old; exit 4; fi

# 4. Install (slice 193): copy beside the target, verify the copy, set the old bundle aside, rename the copy into place. The old bundle
# (or a Dozer.app of ours in the bridge case) is kept or trashed only after the new one is in place, and comes back when the swap fails.
NEW="$TARGET.new"
PREV="$TARGET.previous"
# Leftovers of an earlier run go to the Trash first; a symbolic link is refused.
for p in "$NEW" "$PREV"; do
  if [[ -L "$p" ]]; then result refused target; reopen_old; exit 4; fi
  if [[ -e "$p" ]]; then trash_path "$p" || { result failed recycle; reopen_old; exit 5; }; fi
done
mkdir -p "\${TARGET:h}"
if ! ditto "$STAGED" "$NEW"; then
  if [[ -e "$NEW" ]]; then trash_path "$NEW"; fi
  result failed install
  reopen_old
  exit 5
fi
if ! codesign --verify --deep --strict "$NEW" 2>/dev/null; then
  trash_path "$NEW"
  result unverified signature
  reopen_old
  exit 1
fi
if [[ -e "$TARGET" ]]; then
  mv -- "$TARGET" "$PREV"
  mv_status=$?
  if (( mv_status != 0 )) || [[ -e "$TARGET" || ! -e "$PREV" ]]; then
    say "rename failed: $TARGET"
    trash_path "$NEW"
    result failed rename
    reopen_old
    exit 5
  fi
  say "set aside: $TARGET"
fi
# Never mv onto an existing folder: mv would move the copy into it.
put_status=1
if [[ ! -e "$TARGET" ]]; then
  mv -- "$NEW" "$TARGET"
  put_status=$?
fi
if (( put_status != 0 )) || [[ ! -e "$TARGET" || -e "$NEW" ]]; then
  say "put in place failed: $TARGET"
  if [[ -e "$PREV" ]]; then
    # Only onto an empty place: mv onto an existing folder would move the old bundle into it (slice 194).
    back_status=1
    if [[ ! -e "$TARGET" ]]; then
      mv -- "$PREV" "$TARGET"
      back_status=$?
    fi
    if (( back_status != 0 )) || [[ ! -e "$TARGET" ]]; then
      say "rollback failed: the old version is in $PREV, rename it back to $TARGET"
      result failed rollback
      exit 5
    fi
    say "rolled back: $TARGET"
  fi
  if [[ -e "$NEW" ]]; then trash_path "$NEW"; fi
  result failed rename
  reopen_old
  exit 5
fi
say "in place: $TARGET"

# Slice 252 B2: the replaced version is kept, one only, in <data>/updates/previous. No step here changes the outcome or the exit code.
KEEP="$DATA/updates/previous"
trash_previous() {
  if [[ -e "$PREV" ]]; then trash_path "$PREV" || say "warning: could not trash $PREV"; fi
}
# Only a real folder that holds nothing but our own kept version may be deleted.
only_our_previous() {
  [[ -d "$1" && -r "$1" ]] || return 1
  local entry
  for entry in "$1"/*(DN); do
    case "\${entry:t}" in
      .DS_Store) plain_file "$entry" || return 1 ;;
      Dozer.app.previous|"Claunes Agents.app.previous") ours "$entry" || return 1 ;;
      *) return 1 ;;
    esac
  done
  return 0
}
keep_previous() {
  local volume
  if ! ours "$PREV"; then trash_previous; return; fi
  # A move to another volume would be a copy: the Trash instead.
  volume=$(/usr/bin/stat -f %d "$PREV" 2>/dev/null)
  if [[ -z "$volume" || "$volume" != "$(/usr/bin/stat -f %d "$DATA/updates" 2>/dev/null)" ]]; then trash_previous; return; fi
  if [[ -L "$KEEP" ]]; then say "warning: not a folder of ours: $KEEP"; trash_previous; return; fi
  if [[ -e "$KEEP" ]]; then
    if only_our_previous "$KEEP"; then
      rm -rf -- "$KEEP"
      [[ -e "$KEEP" ]] || say "deleted: $KEEP"
    else
      trash_path "$KEEP" || say "warning: could not trash $KEEP"
    fi
  fi
  if [[ -e "$KEEP" ]]; then say "warning: could not clear $KEEP"; trash_previous; return; fi
  # The name ends in .previous and not in .app, so macOS does not see a second Dozer.
  if mkdir "$KEEP" && mv -- "$PREV" "$KEEP/\${PREV:t}" && [[ ! -e "$PREV" ]]; then
    say "kept the previous version: $KEEP/\${PREV:t}"
  else
    say "warning: could not keep $PREV"
    trash_previous
  fi
}
if [[ -e "$PREV" ]]; then keep_previous; fi
if [[ "$CURRENT" != "$TARGET" && -e "$CURRENT" ]]; then
  trash_path "$CURRENT" || say "warning: could not trash $CURRENT"
fi
if real_place; then
  /System/Library/Frameworks/CoreServices.framework/Frameworks/LaunchServices.framework/Support/lsregister -f "$TARGET" >/dev/null 2>&1 || true
fi

# 5. The stage is a copy of what was just installed (slice 252 B3): deleted when it is provably ours, else to the Trash. The stage check
# above proved that it is <data>/updates/<version>.
STAGE=\${STAGED:h}
delete_stage() {
  [[ ! -L "$STAGE" ]] || return 1
  local entry
  for entry in "$STAGE"/*(DN); do
    case "\${entry:t}" in
      "$APP_NAME.app") ;;
      staged.ok|.DS_Store) plain_file "$entry" || return 1 ;;
      *) return 1 ;;
    esac
  done
  ours "$STAGED" || return 1
  rm -rf -- "$STAGE"
  [[ ! -e "$STAGE" ]]
}
if delete_stage; then say "deleted: $STAGE"; else trash_path "$STAGE" || say "warning: could not trash $STAGE"; fi
result installed done

# 6. Reopen only after Restart now.
if [[ "$REOPEN" == 1 ]]; then
  if [[ "\${DOZER_UPDATE_NO_OPEN:-}" == 1 ]]; then say "would open $TARGET"; else say "opening $TARGET"; open "$TARGET"; fi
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
