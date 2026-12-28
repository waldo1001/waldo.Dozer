import { spawn, spawnSync, type ChildProcess } from 'node:child_process'
import { existsSync, lstatSync, mkdirSync, readdirSync, readFileSync, symlinkSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { HELPER_SCRIPT } from '../src/main/updates/helper'
import { writeFakeApp } from './fakes/fakeAppBundle'
import { useScratch, writeFakeBundle, writeFakeMv, writeFakeOsascript, writeScript } from './updatesHelpers'

// Slice 193 B1-B3: the Mac helper copies beside the target, verifies, swaps by two renames and reopens the old app after a failure.
// The helper is a zsh script driving osascript, plutil, codesign, ditto and mv (macOS only).
const scratch = useScratch()
const children: ChildProcess[] = []

afterEach(() => {
  for (const c of children.splice(0)) c.kill()
})

interface Setup {
  root: string
  home: string
  bin: string
  trash: string
  script: string
  staged: string
  target: string
  place: string
}

function setup(opts: { stagedVersion?: string; script?: string } = {}): Setup {
  const root = scratch()
  const home = join(root, 'home')
  const bin = join(root, 'bin')
  const trash = join(root, 'trash')
  const place = join(root, 'target')
  mkdirSync(join(home, 'updates', '0.9.9'), { recursive: true })
  writeFakeOsascript(bin, root, trash)
  const staged = writeFakeApp(join(home, 'updates', '0.9.9'), opts.stagedVersion ?? '0.9.9')
  mkdirSync(place)
  const target = writeFakeApp(place, '0.0.1')
  const script = join(home, 'updates', 'install.zsh')
  writeFileSync(script, opts.script ?? HELPER_SCRIPT, { mode: 0o700 })
  return { root, home, bin, trash, script, staged, target, place }
}

function deadPid(): number {
  return Number(spawnSync('/bin/sh', ['-c', 'echo $$'], { encoding: 'utf8' }).stdout.trim())
}

function run(s: Setup, args: { pid?: number; staged?: string; target?: string; current?: string; version?: string; reopen?: 0 | 1 } = {}) {
  const target = args.target ?? s.target
  return spawnSync('/bin/zsh', [s.script, String(args.pid ?? deadPid()), args.staged ?? s.staged, target, args.version ?? '0.9.9', String(args.reopen ?? 1), args.current ?? target], {
    encoding: 'utf8',
    env: { PATH: `${s.bin}:/usr/bin:/bin:/usr/sbin:/sbin`, HOME: process.env['HOME'] ?? '', DOZER_UPDATE_TEAM: 'not set', DOZER_UPDATE_SKIP_GATEKEEPER: '1', DOZER_UPDATE_NO_OPEN: '1' }
  })
}

const plist = (app: string) => spawnSync('plutil', ['-extract', 'CFBundleShortVersionString', 'raw', '-o', '-', join(app, 'Contents/Info.plist')], { encoding: 'utf8' }).stdout.trim()
const result = (s: Setup) => JSON.parse(readFileSync(join(s.home, 'updates', 'last-result.json'), 'utf8')) as { version: string; outcome: string; step: string }
const log = (s: Setup) => readFileSync(join(s.home, 'logs', 'update-helper.log'), 'utf8')
const beside = (s: Setup) => readdirSync(s.place).sort()

describe.skipIf(process.platform === 'win32')('HELPER_SCRIPT copy beside, verify, swap (slice 193)', () => {
  it('1 a self-update sets the old bundle aside, puts the new one in place, keeps the old as .previous (slice 252), in that order', () => {
    const s = setup()
    const r = run(s)
    expect(r.status).toBe(0)
    expect(plist(s.target)).toBe('0.9.9')
    expect(plist(join(s.home, 'updates', 'previous', 'Claunes Agents.app.previous'))).toBe('0.0.1')
    expect(beside(s)).toEqual(['Claunes Agents.app'])
    expect(result(s)).toMatchObject({ outcome: 'installed' })
    const text = log(s)
    const set = text.indexOf('set aside:')
    const place = text.indexOf('in place:')
    const open = text.indexOf(`would open ${s.target}`)
    expect(set).toBeGreaterThan(-1)
    expect(place).toBeGreaterThan(set)
    expect(open).toBeGreaterThan(place)
  })

  it('2 a ditto that fails: the target is untouched, no .new beside it, failed install, exit 5, the old app reopens', () => {
    const s = setup()
    writeScript(join(s.bin, 'ditto'), 'exit 1')
    const r = run(s)
    expect(r.status).toBe(5)
    expect(result(s)).toMatchObject({ outcome: 'failed', step: 'install' })
    expect(plist(s.target)).toBe('0.0.1')
    expect(beside(s)).toEqual(['Claunes Agents.app'])
    expect(log(s)).toContain(`would open ${s.target}`)
  })

  it('3 a ditto that copies part of the bundle and fails: the target is unchanged, the partial .new is in the Trash', () => {
    const s = setup()
    writeScript(join(s.bin, 'ditto'), 'mkdir -p "$2/Contents"\n/bin/cp -R "$1/Contents/MacOS" "$2/Contents/MacOS"\nexit 1')
    expect(run(s).status).toBe(5)
    expect(plist(s.target)).toBe('0.0.1')
    expect(beside(s)).toEqual(['Claunes Agents.app'])
    expect(readdirSync(s.trash)).toEqual(['Claunes Agents.app.new'])
    expect(result(s)).toMatchObject({ outcome: 'failed', step: 'install' })
  })

  it('4 a new copy that does not verify: .new goes to the Trash, unverified signature, exit 1, the old app reopens', () => {
    const s = setup()
    writeScript(join(s.bin, 'codesign'), 'case "$*" in\n  *.app.new) exit 1 ;;\nesac\nexec /usr/bin/codesign "$@"')
    const r = run(s)
    expect(r.status).toBe(1)
    expect(result(s)).toMatchObject({ outcome: 'unverified', step: 'signature' })
    expect(plist(s.target)).toBe('0.0.1')
    expect(readdirSync(s.trash)).toEqual(['Claunes Agents.app.new'])
    expect(log(s)).toContain(`would open ${s.target}`)
  })

  it.each([['exits 1', 'fail'], ['exits 0 and moves nothing', 'noop']] as const)('5 an mv that sets the old bundle aside and %s: target unchanged, .new in the Trash, failed rename, exit 5, reopen', (_label, mode) => {
    const s = setup()
    writeFakeMv(s.bin, 'Claunes Agents.app', mode)
    const r = run(s)
    expect(r.status).toBe(5)
    expect(result(s)).toMatchObject({ outcome: 'failed', step: 'rename' })
    expect(plist(s.target)).toBe('0.0.1')
    expect(beside(s)).toEqual(['Claunes Agents.app'])
    expect(readdirSync(s.trash)).toEqual(['Claunes Agents.app.new'])
    expect(log(s)).toContain(`would open ${s.target}`)
  })

  it('6 an mv that puts the new bundle in place and fails: rolled back, failed rename, exit 5, reopen', () => {
    const s = setup()
    writeFakeMv(s.bin, '.app.new')
    const r = run(s)
    expect(r.status).toBe(5)
    expect(plist(s.target)).toBe('0.0.1')
    expect(beside(s)).toEqual(['Claunes Agents.app'])
    expect(log(s)).toContain('rolled back:')
    expect(result(s)).toMatchObject({ outcome: 'failed', step: 'rename' })
    expect(log(s)).toContain(`would open ${s.target}`)
  })

  it('7 put in place and roll back both fail: the old version stays in .previous, failed rollback, no reopen', () => {
    const s = setup()
    writeFakeMv(s.bin, ['.app.new', '.app.previous'])
    const r = run(s)
    expect(r.status).toBe(5)
    expect(existsSync(s.target)).toBe(false)
    expect(plist(join(s.place, 'Claunes Agents.app.previous'))).toBe('0.0.1')
    expect(result(s)).toMatchObject({ outcome: 'failed', step: 'rollback' })
    expect(log(s)).toContain('rename it back to')
    expect(log(s)).not.toContain('would open')
  })

  it('8 a .new and a .previous of an earlier run go to the Trash first', () => {
    const s = setup()
    mkdirSync(join(s.place, 'Claunes Agents.app.new'))
    mkdirSync(join(s.place, 'Claunes Agents.app.previous'))
    const r = run(s)
    expect(r.status).toBe(0)
    expect(result(s)).toMatchObject({ outcome: 'installed' })
    expect(readdirSync(s.trash)).toEqual(expect.arrayContaining(['Claunes Agents.app.new', 'Claunes Agents.app.previous']))
    expect(beside(s)).toEqual(['Claunes Agents.app'])
    expect(plist(s.target)).toBe('0.9.9')
  })

  it('9 a leftover .new that is a symbolic link: refused target, exit 4, link and target unchanged, reopen', () => {
    const s = setup()
    const link = join(s.place, 'Claunes Agents.app.new')
    symlinkSync(s.root, link)
    const r = run(s)
    expect(r.status).toBe(4)
    expect(result(s)).toMatchObject({ outcome: 'refused', step: 'target' })
    expect(lstatSync(link).isSymbolicLink()).toBe(true)
    expect(plist(s.target)).toBe('0.0.1')
    expect(readdirSync(s.trash)).toEqual([])
    expect(log(s)).toContain(`would open ${s.target}`)
  })

  it('10 a wrong stage version reopens with reopen 1 and not with reopen 0', () => {
    const s = setup({ stagedVersion: '0.9.8' })
    expect(run(s, { reopen: 1 }).status).toBe(1)
    expect(result(s)).toMatchObject({ outcome: 'unverified', step: 'version' })
    expect(log(s)).toContain(`would open ${s.target}`)
    const t = setup({ stagedVersion: '0.9.8' })
    expect(run(t, { reopen: 0 }).status).toBe(1)
    expect(log(t)).not.toContain('would open')
  })

  it('11 bad arguments (exit 2) and waited (exit 3) never reopen', () => {
    const s = setup()
    expect(run(s, { version: 'nine', reopen: 1 }).status).toBe(2)
    expect(log(s)).not.toContain('would open')
    const cut = HELPER_SCRIPT.replace('WAIT_S=120', 'WAIT_S=1')
    expect(cut).not.toBe(HELPER_SCRIPT)
    const w = setup({ script: cut })
    const sleeper = spawn('sleep', ['300'], { stdio: 'ignore' })
    children.push(sleeper)
    expect(run(w, { pid: sleeper.pid!, reopen: 1 }).status).toBe(3)
    expect(result(w)).toMatchObject({ outcome: 'waited' })
    expect(log(w)).not.toContain('would open')
  })
})

interface DozerSetup extends Setup {
  current: string
  dozer: string
}

function dozerSetup(): DozerSetup {
  const s = setup()
  const staged = writeFakeBundle(join(s.home, 'updates', '1.0.0'), '1.0.0')
  return { ...s, staged, current: s.target, dozer: join(s.place, 'Dozer.app') }
}

describe.skipIf(process.platform === 'win32')('HELPER_SCRIPT the bridge uses the same swap (slice 193 P2)', () => {
  it('12 a Dozer.app of ours in the way is set aside and kept as .previous (slice 252), Claunes Agents.app goes to the Trash', () => {
    const s = dozerSetup()
    writeFakeBundle(s.place, '0.5.0')
    const r = run(s, { staged: s.staged, target: s.dozer, current: s.current, version: '1.0.0' })
    expect(r.status).toBe(0)
    expect(plist(s.dozer)).toBe('1.0.0')
    expect(plist(join(s.home, 'updates', 'previous', 'Dozer.app.previous'))).toBe('0.5.0')
    expect(plist(join(s.trash, 'Claunes Agents.app'))).toBe('0.0.1')
    expect(existsSync(s.current)).toBe(false)
    expect(result(s)).toMatchObject({ version: '1.0.0', outcome: 'installed' })
  })

  it('13 an mv that puts Dozer.app.new in place and fails: the old Dozer.app is back, Claunes Agents.app untouched, failed rename, Claunes Agents reopens', () => {
    const s = dozerSetup()
    writeFakeBundle(s.place, '0.5.0')
    writeFakeMv(s.bin, 'Dozer.app.new')
    const r = run(s, { staged: s.staged, target: s.dozer, current: s.current, version: '1.0.0' })
    expect(r.status).toBe(5)
    expect(plist(s.dozer)).toBe('0.5.0')
    expect(plist(s.current)).toBe('0.0.1')
    expect(result(s)).toMatchObject({ outcome: 'failed', step: 'rename' })
    expect(log(s)).toContain(`would open ${s.current}`)
  })
})
