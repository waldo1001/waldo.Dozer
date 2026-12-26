import { spawnSync } from 'node:child_process'
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { basename, join, resolve } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'

const ROOT = resolve(__dirname, '..')
const SCRIPT = join(ROOT, 'scripts/build-app-copy.sh')
const HEADING = 'Try it as a test copy first (scratch data, TEST COPY banner, your real app keeps running):'
const dirs: string[] = []

afterEach(() => {
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true })
})

function scratch(): string {
  const d = mkdtempSync(join(tmpdir(), 'dozer-ball-'))
  dirs.push(d)
  return d
}

const lines = () => readFileSync(SCRIPT, 'utf8').split('\n')

// What an `echo "..."` line of the script prints, variables still unexpanded.
const printed = (line: string) => line.trim().replace(/^echo "(.*)"$/, '$1').replaceAll('\\"', '"')

function theLine(part: string): string {
  const found = lines().filter((l) => !l.trim().startsWith('#') && l.includes(part))
  expect(found, `one line with ${part}`).toHaveLength(1)
  return printed(found[0]!)
}

// Runs the real script to its end with every tool that builds or signs replaced by a stub, so only the tail is real.
// The PATH holds the stubs and the system folders alone: no real npm, npx or node can be reached.
function stubbedBuild(npm: 'ok' | 'fails') {
  const root = scratch()
  const bin = join(root, 'bin')
  const home = join(root, 'home')
  mkdirSync(bin)
  mkdirSync(home)
  const stubs = {
    npm: npm === 'ok' ? 'exit 0' : 'exit 1',
    node: '[ "$1" = "-p" ] && echo arm64\nexit 0',
    npx: 'exit 0',
    codesign: 'exit 0',
    osascript: 'exit 1'
  }
  for (const [name, body] of Object.entries(stubs)) {
    writeFileSync(join(bin, name), `#!/bin/sh\n${body}\n`)
    chmodSync(join(bin, name), 0o755)
  }
  const builds = join(root, 'builds')
  const stamp = '20261105-101502'
  const r = spawnSync('zsh', [SCRIPT, '--adhoc', '--builds-dir', builds], {
    encoding: 'utf8',
    env: { PATH: `${bin}:/usr/bin:/bin`, HOME: home, ZDOTDIR: home, TMPDIR: tmpdir(), BUILD_COPY_STAMP: stamp }
  })
  return { r, app: join(builds, stamp, 'mac-arm64', 'Dozer.app') }
}

// These tests run a zsh script under scripts/ (needs zsh and macOS tools); not available on Windows.
describe.skipIf(process.platform === 'win32')('scripts/build-app-copy.sh: the test copy launch lines (slice 240)', () => {
  it('makes a scratch folder with mktemp and names the test copy block', () => {
    const text = readFileSync(SCRIPT, 'utf8')
    expect(text).toContain('mktemp -d -t dozer-test-copy')
    expect(text).toContain(HEADING)
  })

  it('prints a smoke.sh line for a session and a direct TEST COPY launch for Terminal', () => {
    const session = theLine('SMOKE_APP=')
    expect(session).toContain('SMOKE_KEEP=1 scripts/smoke.sh 9333')
    expect(session).toContain('DOZER_HOME=')
    const terminal = theLine('Contents/MacOS/Dozer')
    expect(terminal).toContain('DOZER_TEST_COPY=1')
    expect(terminal).toContain('/Contents/MacOS/Dozer"')
    expect(terminal).toContain('--user-data-dir="$SCRATCH/electron-user-data"')
  })

  it('makes the folder after the final prune and the open line, and only echoes the two launches', () => {
    const all = lines()
    const prune = all.lastIndexOf('prune')
    const open = all.findIndex((l) => l.includes('open \\"$APP\\"'))
    const mktemp = all.findIndex((l) => l.includes('mktemp -d -t dozer-test-copy'))
    expect(prune).toBeGreaterThan(-1)
    expect(open).toBeGreaterThan(-1)
    expect(mktemp).toBeGreaterThan(prune)
    expect(mktemp).toBeGreaterThan(open)
    const naming = all.filter((l) => !l.trim().startsWith('#') && /smoke\.sh|Contents\/MacOS\/Dozer/.test(l))
    expect(naming).toHaveLength(2)
    for (const line of naming) {
      // one double-quoted argument of echo and nothing after it, with no command substitution inside
      expect(line).toMatch(/^echo "(?:\\.|[^"\\])*"$/)
      expect(line).not.toMatch(/\$\(|`/)
    }
  })

  it('prints nothing of it in --check-only, --prune-only and --trash-build', () => {
    const builds = join(scratch(), 'builds')
    mkdirSync(join(builds, '20261101-090000'), { recursive: true })
    for (const args of [['--check-only'], ['--prune-only', '--dry-run'], ['--trash-build', join(builds, '20261101-090000'), '--dry-run']]) {
      const r = spawnSync('zsh', [SCRIPT, ...args, '--builds-dir', builds], {
        encoding: 'utf8',
        env: { PATH: process.env['PATH'] ?? '', HOME: process.env['HOME'] ?? '', BUILD_COPY_STAMP: '20261105-101503' }
      })
      expect(r.status, args[0]).toBe(0)
      expect(r.stdout).not.toContain('Try it as a test copy')
    }
  })

  it('ends a build with the open lines, then both launch lines with absolute paths and a new scratch folder', () => {
    const { r, app } = stubbedBuild('ok')
    const folder = /DOZER_HOME="([^"]+)" SMOKE_APP=/.exec(r.stdout)?.[1] ?? ''
    if (basename(folder).startsWith('dozer-test-copy')) dirs.push(folder)
    expect(r.status, r.stderr).toBe(0)
    expect(basename(folder)).toMatch(/^dozer-test-copy\./)
    expect(statSync(folder).isDirectory()).toBe(true)
    expect(folder.startsWith(`${ROOT}/`)).toBe(false)
    expect(r.stdout).toBe(
      [
        `built (ad-hoc): ${app}`,
        '',
        'Open the new copy (quit the running app first; your sessions resume):',
        `  open "${app}"`,
        'Open it from Terminal, Finder or Dock: from a Dozer terminal tab it refuses to start without a window (P7).',
        '',
        HEADING,
        '  from a session (hidden window, debugging port 9333):',
        `    DOZER_HOME="${folder}" SMOKE_APP="${app}" SMOKE_KEEP=1 scripts/smoke.sh 9333`,
        '  from Terminal (visible window):',
        `    DOZER_HOME="${folder}" DOZER_TEST_COPY=1 "${app}/Contents/MacOS/Dozer" --user-data-dir="${folder}/electron-user-data"`,
        ''
      ].join('\n')
    )
  })

  it('prints nothing of it when the build fails', () => {
    const { r } = stubbedBuild('fails')
    expect(r.status).not.toBe(0)
    expect(r.stdout).not.toContain('Try it as a test copy')
  })
})
