import { spawnSync } from 'node:child_process'
import { chmodSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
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
  const d = mkdtempSync(join(tmpdir(), 'claunes-smoke-restart-'))
  dirs.push(d)
  return d
}

// A fake bundle whose executable exits at once: the script's launch part has nothing to drive.
function fakeBundle(root: string): string {
  const bundle = join(root, 'Fake.app')
  mkdirSync(join(bundle, 'Contents', 'MacOS'), { recursive: true })
  const exe = join(bundle, 'Contents', 'MacOS', 'Claunes Agents')
  writeFileSync(exe, '#!/bin/sh\nexit 0\n')
  chmodSync(exe, 0o755)
  return bundle
}

// A long-lived process of this test whose command line holds the given --user-data-dir argument. A shell starts it in the
// background, so it is not our child: spawnSync blocks this process and could not reap a stopped child (a zombie still answers kill -0).
function target(userDataDir: string): number {
  const r = spawnSync('/bin/sh', ['-c', `"$0" -e "setTimeout(()=>{},60000)" -- "$1" >/dev/null 2>&1 </dev/null & echo $!`, process.execPath, `--user-data-dir=${userDataDir}`], {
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
    timeout: 30_000,
    env: { PATH: process.env['PATH'] ?? '', HOME: process.env['HOME'] ?? '', ...env }
  })
}

describe('scripts/smoke.sh SMOKE_RESTART (slice 40)', () => {
  it('T12 a pid with another --user-data-dir is not stopped, and its command line is not printed', () => {
    const root = scratch()
    const home = join(root, 'home')
    const other = join(root, 'other-ud')
    const pid = target(other)
    const r = smoke({ CLAUNES_HOME: home, SMOKE_APP: fakeBundle(root), SMOKE_RESTART: String(pid) })
    expect(r.status).toBe(2)
    expect(r.stderr).toContain(`smoke: pid ${pid} is not a test copy on this CLAUNES_HOME; nothing stopped`)
    expect(alive(pid)).toBe(true)
    for (const out of [r.stdout, r.stderr]) {
      expect(out).not.toContain(other)
      expect(out).not.toContain('setTimeout')
    }
  })

  it('T13 a pid that is not whole digits is refused', () => {
    const root = scratch()
    const r = smoke({ CLAUNES_HOME: join(root, 'home'), SMOKE_APP: fakeBundle(root), SMOKE_RESTART: 'abc' })
    expect(r.status).toBe(2)
  })

  it('T14 the copy on this home is stopped before the new launch', () => {
    const root = scratch()
    const home = join(root, 'home')
    const pid = target(join(home, 'electron-user-data'))
    smoke({ CLAUNES_HOME: home, SMOKE_APP: fakeBundle(root), SMOKE_RESTART: String(pid) })
    expect(alive(pid)).toBe(false)
  })

  it('T15 without CLAUNES_HOME the script fails first and stops nothing', () => {
    const root = scratch()
    const pid = target(join(root, 'home', 'electron-user-data'))
    const r = smoke({ SMOKE_APP: fakeBundle(root), SMOKE_RESTART: String(pid) })
    expect(r.status).not.toBe(0)
    expect(alive(pid)).toBe(true)
  })
})
