import { spawnSync } from 'node:child_process'
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'

const SCRIPT = resolve(__dirname, '../scripts/smoke.sh')
const dirs: string[] = []
const pids: number[] = []

afterEach(() => {
  for (const p of pids.splice(0)) if (alive(p)) process.kill(p, 'SIGKILL')
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true })
})

function alive(pid: number): boolean {
  try {
    process.kill(pid, 0)
    return true
  } catch {
    return false
  }
}

function scratch(): string {
  const d = mkdtempSync(join(tmpdir(), 'dozer-smoke-restart-'))
  dirs.push(d)
  return d
}

// A fake bundle whose executable exits at once: the script's launch part has nothing to drive.
function fakeBundle(root: string, script = '#!/bin/sh\nexit 0\n'): string {
  const bundle = join(root, 'Fake.app')
  mkdirSync(join(bundle, 'Contents', 'MacOS'), { recursive: true })
  const exe = join(bundle, 'Contents', 'MacOS', 'Dozer')
  writeFileSync(exe, script)
  chmodSync(exe, 0o755)
  return bundle
}

// A long-lived process of this test whose command line holds the given --user-data-dir argument. A shell starts it in the
// background, so it is not our child: spawnSync blocks this process and could not reap a stopped child (a zombie still answers kill -0).
function target(userDataDir: string): number {
  const r = spawnSync('/bin/sh', ['-c', `"$0" -e "setTimeout(()=>{},120000)" -- "$1" >/dev/null 2>&1 </dev/null & echo $!`, process.execPath, `--user-data-dir=${userDataDir}`], {
    encoding: 'utf8',
    env: { ...process.env, ELECTRON_RUN_AS_NODE: '1' }
  })
  const pid = Number(r.stdout.trim())
  if (!Number.isInteger(pid) || pid <= 0) throw new Error('the target did not start')
  pids.push(pid)
  return pid
}

function smoke(env: Record<string, string>) {
  return spawnSync('/bin/zsh', [SCRIPT, '9399'], {
    encoding: 'utf8',
    timeout: 100_000,
    env: { PATH: process.env['PATH'] ?? '', HOME: process.env['HOME'] ?? '', ...env }
  })
}

// These tests run a zsh script under scripts/ (needs zsh and macOS tools); not available on Windows.
// The script waits on osascript and read-window, so on a loaded or slow Mac (the Intel runner) one run takes 20 to 25 s: the group gets a 115 s test timeout.
describe.skipIf(process.platform === 'win32')('scripts/smoke.sh SMOKE_RESTART (slice 40)', { timeout: 115_000 }, () => {
  it('T12 a pid with another --user-data-dir is not stopped, and its command line is not printed', () => {
    const root = scratch()
    const home = join(root, 'home')
    const other = join(root, 'other-ud')
    const pid = target(other)
    const r = smoke({ DOZER_HOME: home, SMOKE_APP: fakeBundle(root), SMOKE_RESTART: String(pid) })
    expect(r.status).toBe(2)
    expect(r.stderr).toContain(`smoke: pid ${pid} is not a test copy on this DOZER_HOME; nothing stopped`)
    expect(alive(pid)).toBe(true)
    for (const out of [r.stdout, r.stderr]) {
      expect(out).not.toContain(other)
      expect(out).not.toContain('setTimeout')
    }
  })

  it('T12 a --user-data-dir that only starts like the right one is not stopped', () => {
    const root = scratch()
    const home = join(root, 'home')
    const pid = target(join(home, 'electron-user-data-old'))
    const r = smoke({ DOZER_HOME: home, SMOKE_APP: fakeBundle(root), SMOKE_RESTART: String(pid) })
    expect(r.status).toBe(2)
    expect(alive(pid)).toBe(true)
  })

  it('T13 a pid that is not whole digits is refused', () => {
    const root = scratch()
    const r = smoke({ DOZER_HOME: join(root, 'home'), SMOKE_APP: fakeBundle(root), SMOKE_RESTART: 'abc' })
    expect(r.status).toBe(2)
  })

  it('T14 the copy on this home is stopped before the new launch', () => {
    const root = scratch()
    const home = join(root, 'home')
    const pid = target(join(home, 'electron-user-data'))
    expect(alive(pid)).toBe(true)
    smoke({ DOZER_HOME: home, SMOKE_APP: fakeBundle(root), SMOKE_RESTART: String(pid) })
    expect(alive(pid)).toBe(false)
  })

  it('T15 without DOZER_HOME the script fails first and stops nothing', () => {
    const root = scratch()
    const pid = target(join(root, 'home', 'electron-user-data'))
    const r = smoke({ SMOKE_APP: fakeBundle(root), SMOKE_RESTART: String(pid) })
    expect(r.status).not.toBe(0)
    expect(alive(pid)).toBe(true)
  })

  it('T15a a real folder is refused before anything is created or stopped', () => {
    const root = scratch()
    const pid = target(join(root, '.dozer', 'electron-user-data'))
    const r = smoke({ HOME: root, DOZER_HOME: join(root, '.dozer'), SMOKE_APP: fakeBundle(root), SMOKE_RESTART: String(pid) })
    expect(r.status).toBe(2)
    expect(r.stderr).toContain('overlaps a real folder')
    expect(existsSync(join(root, '.dozer'))).toBe(false)
    expect(alive(pid)).toBe(true)

    mkdirSync(join(root, '.claude'))
    symlinkSync(join(root, '.claude'), join(root, 'l'))
    const link = smoke({ HOME: root, DOZER_HOME: join(root, 'l', 'new'), SMOKE_APP: fakeBundle(root) })
    expect(link.status).toBe(2)
    expect(link.stderr).toContain('overlaps a real folder')
    expect(existsSync(join(root, '.claude', 'new'))).toBe(false)
  })

  it('T15c both data folders are real folders: ~/.dozer and the old ~/.claunes (slice 190e)', () => {
    const root = scratch()
    for (const name of ['.dozer', '.claunes']) { // old name
      const r = smoke({ HOME: root, DOZER_HOME: join(root, name, 'x'), SMOKE_APP: fakeBundle(root) })
      expect(r.status, name).toBe(2)
      expect(r.stderr).toContain('overlaps a real folder')
      expect(existsSync(join(root, name))).toBe(false)
    }
  })

  it('T15b a refusal of the app reaches the reader and its exit code is passed on', () => {
    const root = scratch()
    const bundle = fakeBundle(root, '#!/bin/sh\necho "Refused: x" >&2\nexit 78\n')
    const r = smoke({ DOZER_HOME: join(root, 'home'), SMOKE_APP: bundle })
    expect(r.status).toBe(78)
    expect(r.stderr).toContain('Refused: x')
    expect(r.stderr).toContain('the app exited at once with code 78')
    expect(r.stderr).not.toContain('could not hide')
  })

  it('T15c a kept app does not hold the reader of the script open', () => {
    const root = scratch()
    const pidFile = join(root, 'app.pid')
    const bundle = fakeBundle(root, `#!/bin/sh\necho $$ > '${pidFile}'\nexec sleep 120\n`)
    const started = Date.now()
    // spawnSync reads both pipes to the end: an app that inherited the script's stderr would keep it open until it dies.
    const r = smoke({ DOZER_HOME: join(root, 'home'), SMOKE_APP: bundle, SMOKE_KEEP: '1' })
    const elapsed = Date.now() - started
    if (existsSync(pidFile)) pids.push(Number(readFileSync(pidFile, 'utf8').trim()))
    expect(r.status).not.toBeNull()
    // The script alone takes up to ~25 s on a slow Mac; a held reader would last the app's 120 s sleep (or hit the 100 s spawn timeout, status null).
    expect(elapsed).toBeLessThan(90_000)
  })
})
