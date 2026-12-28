import { spawnSync } from 'node:child_process'
import { chmodSync, mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach } from 'vitest'

const dirs: string[] = []

/** Registers its own cleanup: call at the top level of a test file. */
export function useScratch(): () => string {
  afterEach(() => {
    for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true })
  })
  return () => {
    // Resolved: /var/folders is a symbolic link on macOS, and the updater refuses a target below a symbolic link.
    const dir = realpathSync(mkdtempSync(join(tmpdir(), 'dozer-updates-')))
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
    /bin/mv "$p" "$dest"
    ;;
  *) echo "fake osascript: unsupported" >&2; exit 1 ;;
esac`
  )
}

/**
 * Slice 193: a fake `mv` that fails when the source path (the first argument after an optional `--`) ends in one of
 * `failWhenSourceEndsWith`, and runs `/bin/mv` otherwise. `mode` 'fail' exits 1; 'noop' exits 0 and moves nothing (a rename that lies); 'partial' (slice 194) creates the destination folder (the argument after the source) and exits 1, a rename that failed halfway.
 */
export function writeFakeMv(bin: string, failWhenSourceEndsWith: string | string[], mode: 'fail' | 'noop' | 'partial' = 'fail'): string {
  const suffixes = Array.isArray(failWhenSourceEndsWith) ? failWhenSourceEndsWith : [failWhenSourceEndsWith]
  const action = mode === 'fail' ? 'echo "fake mv: failing for $1" >&2; exit 1' : mode === 'partial' ? '/bin/mkdir -p "$2"; exit 1' : 'exit 0'
  const arms = suffixes.map((x) => `  *'${x}') ${action} ;;`).join('\n')
  return writeScript(
    join(bin, 'mv'),
    `[[ "$1" == -- ]] && shift
case "$1" in
${arms}
esac
exec /bin/mv "$@"`
  )
}

/** Slice 252: a fake `rm` that fails when one of its arguments ends in `failWhenPathEndsWith`, and runs `/bin/rm` otherwise. */
export function writeFakeRm(bin: string, failWhenPathEndsWith: string): string {
  return writeScript(
    join(bin, 'rm'),
    `for a in "$@"; do
  case "$a" in
    *'${failWhenPathEndsWith}') echo "fake rm: failing for $a" >&2; exit 1 ;;
  esac
done
exec /bin/rm "$@"`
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

/**
 * Slice 190b: a minimal ad-hoc signed bundle under `dir` with the app name and bundle id of your choice (the default is the
 * Dozer of the bridge's target: `Dozer.app`, `be.waldo.dozer`). `tests/fakes/fakeAppBundle.ts` stays the Claunes Agents one.
 */
export function writeFakeBundle(dir: string, version: string, opts: { app?: string; bundleId?: string } = {}): string {
  const name = opts.app ?? 'Dozer'
  const bundle = join(dir, `${name}.app`)
  mkdirSync(join(bundle, 'Contents/MacOS'), { recursive: true })
  writeFileSync(
    join(bundle, 'Contents/Info.plist'),
    `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
<key>CFBundleExecutable</key><string>${name}</string>
<key>CFBundleIdentifier</key><string>${opts.bundleId ?? 'be.waldo.dozer'}</string>
<key>CFBundleName</key><string>${name}</string>
<key>CFBundlePackageType</key><string>APPL</string>
<key>CFBundleShortVersionString</key><string>${version}</string>
<key>CFBundleVersion</key><string>${version}</string>
</dict></plist>
`
  )
  const exe = join(bundle, 'Contents/MacOS', name)
  writeFileSync(exe, '#!/bin/zsh\nsleep 30\n')
  chmodSync(exe, 0o755)
  const signed = spawnSync('codesign', ['--force', '--deep', '--sign', '-', bundle], { encoding: 'utf8' })
  if (signed.status !== 0) throw new Error(`codesign failed: ${signed.stderr}`)
  return bundle
}

/** `waldo.Dozer-<version>.zip` (`ditto --keepParent`) with its `.sha256`, as `writeFakeRelease` does for Claunes Agents. */
export function writeFakeDozerRelease(dir: string, version: string, opts: { bundleId?: string } = {}): { app: string; zip: string; sha: string } {
  const src = join(dir, 'src')
  mkdirSync(src, { recursive: true })
  const app = writeFakeBundle(src, version, opts)
  const zip = join(dir, `waldo.Dozer-${version}.zip`)
  const made = spawnSync('ditto', ['-c', '-k', '--keepParent', app, zip], { encoding: 'utf8' })
  if (made.status !== 0) throw new Error(`ditto failed: ${made.stderr}`)
  const sum = spawnSync('shasum', ['-a', '256', zip], { encoding: 'utf8' }).stdout.split(/\s+/)[0]
  const sha = `${zip}.sha256`
  writeFileSync(sha, `${sum}  waldo.Dozer-${version}.zip\n`)
  return { app, zip, sha }
}
