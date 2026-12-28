import { spawn, spawnSync, type ChildProcess } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'

const SCRIPT = resolve(__dirname, '../scripts/build-app-copy.sh')
const dirs: string[] = []
const children: ChildProcess[] = []

afterEach(() => {
  for (const c of children.splice(0)) c.kill()
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true })
})

function scratch(): string {
  const d = mkdtempSync(join(tmpdir(), 'dozer-bac-'))
  dirs.push(d)
  return d
}

function run(args: string[], env: Record<string, string> = {}) {
  return spawnSync('zsh', [SCRIPT, ...args], { encoding: 'utf8', env: { PATH: process.env['PATH'] ?? '', HOME: process.env['HOME'] ?? '', ...env } })
}

// These tests run a zsh script under scripts/ (needs zsh and macOS tools); not available on Windows.
describe.skipIf(process.platform === 'win32')('scripts/build-app-copy.sh', () => {
  it('prune keeps only the newest build (decision 2746) and lists only older stamped folders under the builds dir (dry run)', () => {
    const builds = join(scratch(), 'builds')
    for (const stamp of ['20261101-090000', '20261102-090000', '20261103-090000', '20261104-090000', '20261105-090000']) mkdirSync(join(builds, stamp, 'mac-arm64'), { recursive: true })
    mkdirSync(join(builds, 'notes'))
    const r = run(['--prune-only', '--dry-run', '--builds-dir', builds])
    expect(r.status).toBe(0)
    const trashed = r.stdout.split('\n').filter((l) => l.startsWith('would trash: ')).map((l) => l.slice('would trash: '.length))
    expect(trashed.sort()).toEqual(['20261101-090000', '20261102-090000', '20261103-090000', '20261104-090000'].map((d) => join(builds, d)))
    expect(r.stdout).not.toContain('notes')
  })

  it('never trashes the build it just made, also when another build with a newer stamp is under way', () => {
    const builds = join(scratch(), 'builds')
    for (const stamp of ['20261101-090000', '20261102-090000', '20261102-090200']) mkdirSync(join(builds, stamp), { recursive: true })
    const r = run(['--prune-only', '--dry-run', '--builds-dir', builds], { BUILD_COPY_STAMP: '20261102-090000' })
    expect(r.status).toBe(0)
    expect(r.stdout.trim()).toBe(`would trash: ${join(builds, '20261101-090000')}`)
  })

  it('prune with one build trashes nothing', () => {
    const builds = join(scratch(), 'builds')
    for (const stamp of ['20261104-090000']) mkdirSync(join(builds, stamp), { recursive: true })
    const r = run(['--prune-only', '--dry-run', '--builds-dir', builds])
    expect(r.status).toBe(0)
    expect(r.stdout).not.toContain('would trash')
  })

  it('never trashes a folder outside builds/, nor one that is not a stamp folder', () => {
    const builds = join(scratch(), 'builds')
    mkdirSync(join(builds, 'notes'), { recursive: true })
    const outside = scratch()
    expect(run(['--trash-build', outside, '--dry-run', '--builds-dir', builds]).status).not.toBe(0)
    expect(run(['--trash-build', join(builds, 'notes'), '--dry-run', '--builds-dir', builds]).status).not.toBe(0)
    expect(run(['--trash-build', builds, '--dry-run', '--builds-dir', builds]).status).not.toBe(0)
  })

  it('skips an old build that a copy still runs from', async () => {
    const builds = join(scratch(), 'builds')
    const stamps = ['20261101-090000', '20261104-090000']
    for (const stamp of stamps) mkdirSync(join(builds, stamp, 'mac-arm64'), { recursive: true })
    children.push(spawn('zsh', ['-c', 'sleep 30; true', join(builds, '20261101-090000', 'mac-arm64/Dozer.app/Contents/MacOS/Dozer')], { stdio: 'ignore' }))
    await new Promise((r) => setTimeout(r, 300))
    const r = run(['--prune-only', '--dry-run', '--builds-dir', builds])
    expect(r.status).toBe(0)
    expect(r.stdout).not.toContain('would trash')
    expect(r.stderr).toMatch(/running/)
  })

  it('refuses to prune a folder that is not called builds', () => {
    const r = run(['--prune-only', '--dry-run', '--builds-dir', scratch()])
    expect(r.status).not.toBe(0)
    expect(r.stderr + r.stdout).toMatch(/builds/)
  })

  it('refuses to write into a folder with a running copy', async () => {
    const root = scratch()
    const builds = join(root, 'builds')
    const target = join(builds, '20261105-101500', 'mac-arm64', 'Dozer.app')
    mkdirSync(target, { recursive: true })
    // A harmless process whose command line contains the target path stands in for a running copy.
    const fake = spawn('zsh', ['-c', 'sleep 30; true', join(target, 'Contents/MacOS/Dozer')], { stdio: 'ignore' })
    children.push(fake)
    await new Promise((r) => setTimeout(r, 300))
    const r = run(['--check-only', '--builds-dir', builds], { BUILD_COPY_STAMP: '20261105-101500' })
    expect(r.status).not.toBe(0)
    expect(r.stderr + r.stdout).toMatch(/running/i)
  })

  it('passes the check when nothing runs from the target', () => {
    const builds = join(scratch(), 'builds')
    const r = run(['--check-only', '--builds-dir', builds], { BUILD_COPY_STAMP: '20261105-101501' })
    expect(r.status).toBe(0)
  })

  it('B1: runs node scripts/ensure-electron.mjs after npm run build and before the first build_once call (slice 137)', () => {
    const text = readFileSync(SCRIPT, 'utf8')
    const ensure = text.indexOf('node scripts/ensure-electron.mjs')
    expect(ensure).toBeGreaterThan(-1)
    expect(ensure).toBeGreaterThan(text.indexOf('npm run build'))
    expect(ensure).toBeLessThan(text.indexOf('until build_once'))
  })

  it('contains no rm, signs with the Dynex identity and ignores builds/', () => {
    const text = readFileSync(SCRIPT, 'utf8')
    expect(text).not.toMatch(/(^|[\s;&|(])rm\s/m)
    expect(text).toContain('CSC_NAME="Dynex (92A2K3Q7NH)"')
    expect(text).toContain('-c.directories.output=')
    expect(readFileSync(resolve(__dirname, '../.gitignore'), 'utf8')).toMatch(/^builds\/$/m)
  })
})
