import { chmodSync, mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach } from 'vitest'

const dirs: string[] = []
const locked = new Set<string>()

/**
 * Opt-in for one scratch dir: on Windows its cleanup may fail with EPERM, and the OS temp folder keeps it. Only for a test that
 * knowingly lets Electron's patched fs open an app.asar, which stays locked until the test process ends. Every other scratch
 * dir must delete cleanly, so a leaked handle elsewhere still fails the suite.
 */
export function allowLockedScratch(dir: string): void {
  locked.add(dir)
}

/** Registers its own cleanup: call at the top level of a test file. */
export function useScratch(): () => string {
  afterEach(() => {
    for (const d of dirs.splice(0)) {
      const tolerate = locked.delete(d)
      try {
        rmSync(d, { recursive: true, force: true })
      } catch (error) {
        if (!(tolerate && process.platform === 'win32' && (error as NodeJS.ErrnoException).code === 'EPERM')) throw error
      }
    }
  })
  return () => {
    // Resolved: /var/folders is a symbolic link on macOS, and the updater refuses a target below a symbolic link.
    const dir = realpathSync(mkdtempSync(join(tmpdir(), 'claunes-updates-')))
    dirs.push(dir)
    return dir
  }
}

export function writeScript(path: string, body: string): string {
  mkdirSync(join(path, '..'), { recursive: true })
  writeFileSync(path, `#!/bin/zsh\n${body}\n`)
  chmodSync(path, 0o755)
  return path
}

/**
 * A fake `osascript` for the helper tests: `tell application "Finder" to delete POSIX file "<path>"` moves the path into
 * `trash`, but only a path under `root` (so a mistake can never move something real); any other call fails.
 */
export function writeFakeOsascript(bin: string, root: string, trash: string): string {
  mkdirSync(trash, { recursive: true })
  return writeScript(
    join(bin, 'osascript'),
    `arg=$2
case "$arg" in
  *'to delete POSIX file "'*)
    p=\${arg#*'POSIX file "'}
    p=\${p%'"'*}
    case "$p" in
      '${root}/'*) ;;
      *) echo "fake osascript: refusing $p" >&2; exit 1 ;;
    esac
    dest='${trash}'/\${p:t}
    n=1
    while [ -e "$dest" ]; do dest='${trash}'/\${p:t}.$n; n=$((n+1)); done
    mv "$p" "$dest"
    ;;
  *) echo "fake osascript: unsupported" >&2; exit 1 ;;
esac`
  )
}

/**
 * A fake `gh` driven by files beside it: `gh.log` gets every call; `tag` answers `api ...`; `release/` is copied into the `-D`
 * folder by `release download ...`; a file `fail` makes the call exit 1 with its content as stderr.
 */
export function writeFakeGh(bin: string): string {
  return writeScript(
    join(bin, 'gh'),
    `D=\${0:A:h}
print -r -- "$*" >> "$D/gh.log"
if [ -f "$D/fail" ]; then cat "$D/fail" >&2; exit 1; fi
case "$1" in
  api) cat "$D/tag" ;;
  release)
    shift
    while [ $# -gt 0 ]; do if [ "$1" = "-D" ]; then dir=$2; fi; shift; done
    mkdir -p "$dir" && cp "$D"/release/* "$dir"/ ;;
  *) exit 2 ;;
esac`
  )
}
