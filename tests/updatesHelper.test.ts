import { spawn, spawnSync, type ChildProcess } from 'node:child_process'
import { existsSync, mkdirSync, readdirSync, readFileSync, symlinkSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { HELPER_SCRIPT, HELPER_WAIT_S } from '../src/main/updates/helper'
import { writeFakeApp } from './fakes/fakeAppBundle'
import { useScratch, writeFakeBundle, writeFakeOsascript, writeScript } from './updatesHelpers'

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
}

/** A scratch home with a staged 0.9.9 and an installed 0.0.1 target; the fake osascript only moves things under root. */
function setup(opts: { stagedVersion?: string; script?: string } = {}): Setup {
  const root = scratch()
  const home = join(root, 'home')
  const bin = join(root, 'bin')
  const trash = join(root, 'trash')
  mkdirSync(join(home, 'updates', '0.9.9'), { recursive: true })
  writeFakeOsascript(bin, root, trash)
  const staged = writeFakeApp(join(home, 'updates', '0.9.9'), opts.stagedVersion ?? '0.9.9')
  mkdirSync(join(root, 'target'))
  const target = writeFakeApp(join(root, 'target'), '0.0.1')
  const script = join(home, 'updates', 'install.zsh')
  writeFileSync(script, opts.script ?? HELPER_SCRIPT, { mode: 0o700 })
  return { root, home, bin, trash, script, staged, target }
}

function deadPid(): number {
  const r = spawnSync('/bin/sh', ['-c', 'echo $$'], { encoding: 'utf8' })
  return Number(r.stdout.trim())
}

function run(s: Setup, args: { pid?: number; staged?: string; target?: string; current?: string; version?: string; reopen?: 0 | 1 }, env: Record<string, string> = {}) {
  const target = args.target ?? s.target
  // Slice 190b: the sixth argument is the bundle that is replaced; for a Claunes Agents update it is the target.
  return spawnSync('/bin/zsh', [s.script, String(args.pid ?? deadPid()), args.staged ?? s.staged, target, args.version ?? '0.9.9', String(args.reopen ?? 0), args.current ?? target], {
    encoding: 'utf8',
    env: {
      PATH: `${s.bin}:/usr/bin:/bin:/usr/sbin:/sbin`,
      HOME: process.env['HOME'] ?? '',
      DOZER_UPDATE_TEAM: 'not set',
      DOZER_UPDATE_SKIP_GATEKEEPER: '1',
      DOZER_UPDATE_NO_OPEN: '1',
      ...env
    }
  })
}

const plist = (app: string) => spawnSync('plutil', ['-extract', 'CFBundleShortVersionString', 'raw', '-o', '-', join(app, 'Contents/Info.plist')], { encoding: 'utf8' }).stdout.trim()
const result = (s: Setup) => JSON.parse(readFileSync(join(s.home, 'updates', 'last-result.json'), 'utf8')) as { version: string; outcome: string; step: string; at: string }
const log = (s: Setup) => readFileSync(join(s.home, 'logs', 'update-helper.log'), 'utf8')

// The helper is a zsh script driving osascript, plutil and ditto (macOS only); the Windows updater is slice 118.
describe.skipIf(process.platform === 'win32')('HELPER_SCRIPT', () => {
  it('waits up to 120 s and starts with a zsh shebang', () => {
    expect(HELPER_WAIT_S).toBe(120)
    expect(HELPER_SCRIPT.startsWith('#!/bin/zsh\n')).toBe(true)
    expect(HELPER_SCRIPT).toContain('WAIT_S=120')
  })

  it('with a dead pid: swaps the bundle, keeps the old target in updates/previous, deletes the stage (slice 252), outcome installed, would open only with reopen 1', () => {
    const s = setup()
    const r = run(s, { reopen: 1 })
    expect(r.status).toBe(0)
    expect(plist(s.target)).toBe('0.9.9')
    expect(plist(join(s.home, 'updates', 'previous', 'Claunes Agents.app.previous'))).toBe('0.0.1')
    expect(readdirSync(s.trash)).toEqual([])
    expect(existsSync(join(s.home, 'updates', '0.9.9'))).toBe(false)
    expect(result(s)).toMatchObject({ version: '0.9.9', outcome: 'installed' })
    expect(log(s)).toContain('would open')

    const t = setup()
    expect(run(t, { reopen: 0 }).status).toBe(0)
    expect(result(t).outcome).toBe('installed')
    expect(log(t)).not.toContain('would open')
  })

  it('installs into an empty place too (no old target)', () => {
    const s = setup()
    mkdirSync(join(s.root, 'fresh'))
    const fresh = join(s.root, 'fresh', 'Claunes Agents.app')
    expect(run(s, { target: fresh }).status).toBe(0)
    expect(plist(fresh)).toBe('0.9.9')
    expect(result(s).outcome).toBe('installed')
  })

  it('with a live pid and the wait cut to 1 s: waited, exit 3, target unchanged', () => {
    const cut = HELPER_SCRIPT.replace('WAIT_S=120', 'WAIT_S=1')
    expect(cut).not.toBe(HELPER_SCRIPT)
    const s = setup({ script: cut })
    const sleeper = spawn('sleep', ['300'], { stdio: 'ignore' })
    children.push(sleeper)
    const r = run(s, { pid: sleeper.pid! })
    expect(r.status).toBe(3)
    expect(result(s)).toMatchObject({ outcome: 'waited' })
    expect(plist(s.target)).toBe('0.0.1')
    expect(existsSync(join(s.home, 'updates', '0.9.9'))).toBe(true)
  })

  it('a staged bundle with the wrong version: unverified at version, target unchanged', () => {
    const s = setup({ stagedVersion: '0.9.8' })
    const r = run(s, {})
    expect(r.status).toBe(1)
    expect(result(s)).toMatchObject({ outcome: 'unverified', step: 'version' })
    expect(plist(s.target)).toBe('0.0.1')
    expect(readdirSync(s.trash)).toEqual([])
  })

  it('a wrong team: unverified at team', () => {
    const s = setup()
    const r = run(s, {}, { DOZER_UPDATE_TEAM: '92A2K3Q7NH' })
    expect(r.status).toBe(1)
    expect(result(s)).toMatchObject({ outcome: 'unverified', step: 'team' })
    expect(plist(s.target)).toBe('0.0.1')
  })

  it('a target that is a symlink is refused, target unchanged', () => {
    const s = setup()
    const link = join(s.root, 'target', 'link', 'Claunes Agents.app')
    mkdirSync(join(s.root, 'target', 'link'))
    symlinkSync(s.target, link)
    const r = run(s, { target: link })
    expect(r.status).not.toBe(0)
    expect(result(s).outcome).toBe('refused')
    expect(plist(s.target)).toBe('0.0.1')
    expect(readdirSync(s.trash)).toEqual([])
  })

  it('a target not named Claunes Agents.app is refused, target unchanged', () => {
    const s = setup()
    const other = join(s.root, 'target', 'Other.app')
    spawnSync('ditto', [s.target, other])
    const r = run(s, { target: other })
    expect(r.status).not.toBe(0)
    expect(result(s).outcome).toBe('refused')
    expect(plist(other)).toBe('0.0.1')
  })

  it('the test seams with the target in /Applications: exit 2 before any step, nothing moved', () => {
    // The staged version is wrong on purpose: even if the guard failed, the verify step would stop before the real /Applications is touched.
    const s = setup({ stagedVersion: '0.9.8' })
    const r = run(s, { target: '/Applications/Claunes Agents.app' })
    expect(r.status).toBe(2)
    expect(existsSync(join(s.home, 'updates', 'last-result.json'))).toBe(false)
    expect(readdirSync(s.trash)).toEqual([])
    expect(existsSync(s.staged)).toBe(true)
    const home = run(s, { target: join(process.env['HOME'] ?? '', 'Applications/Claunes Agents.app') })
    expect(home.status).toBe(2)
    for (const seam of ['DOZER_UPDATE_TEAM', 'DOZER_UPDATE_SKIP_GATEKEEPER', 'DOZER_UPDATE_NO_OPEN']) {
      const env = { DOZER_UPDATE_TEAM: '', DOZER_UPDATE_SKIP_GATEKEEPER: '', DOZER_UPDATE_NO_OPEN: '', [seam]: seam === 'DOZER_UPDATE_TEAM' ? 'not set' : '1' }
      expect(run(s, { target: '/Applications/Claunes Agents.app' }, env).status).toBe(2)
    }
  })

  it('the test seams with a folder that is /Applications under another name: exit 2 before any step', () => {
    // Wrong stage version again: should the guard fail, verify stops before anything real is touched. Nothing here writes outside the scratch folder.
    const s = setup({ stagedVersion: '0.9.8' })
    for (const target of ['/applications/Claunes Agents.app', '/System/Volumes/Data/Applications/Claunes Agents.app']) {
      expect(run(s, { target }).status).toBe(2)
    }
    expect(existsSync(join(s.home, 'updates', 'last-result.json'))).toBe(false)
    expect(readdirSync(s.trash)).toEqual([])
  })

  it('the test seams with a target folder that is missing or spelled with "..": exit 2 (only stats; a wrong stage version guards the rest)', () => {
    const s = setup({ stagedVersion: '0.9.8' })
    // <root>/missing/../../..(to the top)/Applications resolves to the real /Applications, but its parent folder does not exist yet.
    const depth = s.root.split('/').filter(Boolean).length
    const sneaky = `${s.root}/missing/${'../'.repeat(depth + 1)}Applications/Claunes Agents.app`
    expect(run(s, { target: sneaky }).status).toBe(2)
    expect(run(s, { target: join(s.root, 'missing', 'Claunes Agents.app') }).status).toBe(2)
    mkdirSync(join(s.root, 'real'))
    expect(run(s, { target: `${s.root}/real/../real/Claunes Agents.app` }).status).toBe(2)
    expect(existsSync(join(s.home, 'updates', 'last-result.json'))).toBe(false)
    expect(readdirSync(s.trash)).toEqual([])
    expect(existsSync(s.staged)).toBe(true)
  })

  it('the test seams with the folder a scratch ~/Applications points to: exit 2, through the link and by its own name', () => {
    const s = setup({ stagedVersion: '0.9.8' })
    const stand = join(s.root, 'stand-in')
    const fakeHome = join(s.root, 'fake-home')
    mkdirSync(stand)
    mkdirSync(fakeHome)
    symlinkSync(stand, join(fakeHome, 'Applications'))
    expect(run(s, { target: join(fakeHome, 'Applications', 'Claunes Agents.app') }, { HOME: fakeHome }).status).toBe(2)
    expect(run(s, { target: join(stand, 'Claunes Agents.app') }, { HOME: fakeHome }).status).toBe(2)
    expect(existsSync(join(s.home, 'updates', 'last-result.json'))).toBe(false)
    // Another folder is fine (the stage then fails its version check, which proves the guard let it pass).
    expect(run(s, { target: s.target }, { HOME: fakeHome }).status).toBe(1)
  })

  it.each(['"', '\\'])('an argument holding %s is refused with exit 2 (it would break out of the Finder script)', (bad) => {
    const s = setup()
    const odd = join(s.root, `odd${bad}dir`, 'Claunes Agents.app')
    mkdirSync(join(s.root, `odd${bad}dir`))
    spawnSync('ditto', [s.target, odd])
    expect(run(s, { target: odd }).status).toBe(2)
    const stagedOdd = join(s.home, 'updates', '0.9.9', 'Claunes Agents.app')
    expect(existsSync(stagedOdd)).toBe(true)
    expect(plist(odd)).toBe('0.0.1')
    expect(existsSync(join(s.home, 'updates', 'last-result.json'))).toBe(false)
    expect(readdirSync(s.trash)).toEqual([])
  })

  it('bad arguments exit 2', () => {
    const s = setup()
    expect(run(s, { version: 'nine' }).status).toBe(2)
    expect(plist(s.target)).toBe('0.0.1')
  })

  it('without a sixth argument CURRENT is the target (the order of before the bridge)', () => {
    const s = setup()
    const r = spawnSync('/bin/zsh', [s.script, String(deadPid()), s.staged, s.target, '0.9.9', '0'], {
      encoding: 'utf8',
      env: { PATH: `${s.bin}:/usr/bin:/bin:/usr/sbin:/sbin`, HOME: process.env['HOME'] ?? '', DOZER_UPDATE_TEAM: 'not set', DOZER_UPDATE_SKIP_GATEKEEPER: '1', DOZER_UPDATE_NO_OPEN: '1' }
    })
    expect(r.status).toBe(0)
    expect(plist(s.target)).toBe('0.9.9')
  })
})

/** Slice 190b: the bridge installs `Dozer.app` next to the `Claunes Agents.app` it replaces. */
interface DozerSetup extends Setup {
  current: string
  dozer: string
  /** The folder the bundles live in (the target folder). */
  place: string
}

function dozerSetup(opts: { stagedBundleId?: string } = {}): DozerSetup {
  const root = scratch()
  const home = join(root, 'home')
  const bin = join(root, 'bin')
  const trash = join(root, 'trash')
  const place = join(root, 'target')
  mkdirSync(join(home, 'updates', '1.0.0'), { recursive: true })
  mkdirSync(place)
  writeFakeOsascript(bin, root, trash)
  const staged = writeFakeBundle(join(home, 'updates', '1.0.0'), '1.0.0', opts.stagedBundleId ? { bundleId: opts.stagedBundleId } : {})
  const current = writeFakeApp(place, '0.0.1')
  const script = join(home, 'updates', 'install.zsh')
  writeFileSync(script, HELPER_SCRIPT, { mode: 0o700 })
  return { root, home, bin, trash, script, staged, target: current, current, dozer: join(place, 'Dozer.app'), place }
}

const bundleId = (app: string) => spawnSync('plutil', ['-extract', 'CFBundleIdentifier', 'raw', '-o', '-', join(app, 'Contents/Info.plist')], { encoding: 'utf8' }).stdout.trim()

describe.skipIf(process.platform === 'win32')('HELPER_SCRIPT, the Dozer install (slice 190b)', () => {
  it('Claunes Agents.app as CURRENT and a staged Dozer.app: Dozer.app is there, the old bundle went through the fake osascript', () => {
    const s = dozerSetup()
    const r = run(s, { target: s.dozer, current: s.current, version: '1.0.0', reopen: 1 })
    expect(r.status).toBe(0)
    expect(plist(s.dozer)).toBe('1.0.0')
    expect(bundleId(s.dozer)).toBe('be.waldo.dozer')
    expect(existsSync(s.current)).toBe(false)
    expect(plist(join(s.trash, 'Claunes Agents.app'))).toBe('0.0.1')
    // Slice 252: the stage is deleted, not trashed; the replaced bridge bundle still goes to the Trash.
    expect(readdirSync(s.trash)).toEqual(['Claunes Agents.app'])
    expect(existsSync(join(s.home, 'updates', '1.0.0'))).toBe(false)
    expect(result(s)).toMatchObject({ version: '1.0.0', outcome: 'installed' })
    expect(log(s)).toContain(`would open ${s.dozer}`)
  })

  it('with a ditto that fails: Claunes Agents.app is still there, result failed install', () => {
    const s = dozerSetup()
    writeScript(join(s.bin, 'ditto'), 'exit 1')
    const r = run(s, { target: s.dozer, current: s.current, version: '1.0.0' })
    expect(r.status).toBe(5)
    expect(result(s)).toMatchObject({ outcome: 'failed', step: 'install' })
    expect(plist(s.current)).toBe('0.0.1')
    expect(readdirSync(s.trash)).toEqual([])
    expect(existsSync(s.dozer)).toBe(false)
  })

  it('a ditto that copies part of the bundle and then fails: the partial Dozer.app goes to the Trash, Claunes Agents.app is intact, result failed install', () => {
    const s = dozerSetup()
    // Copies Contents/MacOS but not Info.plist, then fails: the bundle id of the leftover cannot be read.
    writeScript(join(s.bin, 'ditto'), 'mkdir -p "$2/Contents"\n/bin/cp -R "$1/Contents/MacOS" "$2/Contents/MacOS"\nexit 1')
    const r = run(s, { target: s.dozer, current: s.current, version: '1.0.0' })
    expect(r.status).toBe(5)
    expect(result(s)).toMatchObject({ outcome: 'failed', step: 'install' })
    expect(existsSync(s.dozer)).toBe(false)
    expect(readdirSync(s.trash)).toEqual(['Dozer.app.new'])
    expect(existsSync(join(s.trash, 'Dozer.app.new', 'Contents', 'Info.plist'))).toBe(false)
    expect(plist(s.current)).toBe('0.0.1')
  })

  it('an installed bundle that does not verify: unverified signature, CURRENT untouched, the bad copy goes to the Trash', () => {
    const s = dozerSetup()
    // Copies the stage and then changes a sealed file, as a damaged disk would.
    writeScript(join(s.bin, 'ditto'), `/usr/bin/ditto "$@"
print -r '<!-- changed -->' >> "$2/Contents/Info.plist"`)
    const r = run(s, { target: s.dozer, current: s.current, version: '1.0.0' })
    expect(r.status).toBe(1)
    expect(result(s)).toMatchObject({ outcome: 'unverified', step: 'signature' })
    expect(plist(s.current)).toBe('0.0.1')
    expect(existsSync(s.dozer)).toBe(false)
    expect(readdirSync(s.trash)).toEqual(['Dozer.app.new'])
  })

  it('a foreign Dozer.app in the target folder: exit 4, refused name, both apps unchanged', () => {
    const s = dozerSetup()
    writeFakeBundle(s.place, '3.2.1', { bundleId: 'com.other.Dozer' })
    const r = run(s, { target: s.dozer, current: s.current, version: '1.0.0' })
    expect(r.status).toBe(4)
    expect(result(s)).toMatchObject({ outcome: 'refused', step: 'name' })
    expect(plist(s.dozer)).toBe('3.2.1')
    expect(bundleId(s.dozer)).toBe('com.other.Dozer')
    expect(plist(s.current)).toBe('0.0.1')
    expect(readdirSync(s.trash)).toEqual([])
    expect(existsSync(s.staged)).toBe(true)
  })

  it('a Dozer.app of ours that is already there is replaced and kept in updates/previous (slice 252)', () => {
    const s = dozerSetup()
    writeFakeBundle(s.place, '0.5.0')
    expect(run(s, { target: s.dozer, current: s.current, version: '1.0.0' }).status).toBe(0)
    expect(plist(s.dozer)).toBe('1.0.0')
    expect(existsSync(s.current)).toBe(false)
    expect(plist(join(s.home, 'updates', 'previous', 'Dozer.app.previous'))).toBe('0.5.0')
  })

  it('a staged Dozer.app with another bundle id: unverified bundle id, nothing changed', () => {
    const s = dozerSetup({ stagedBundleId: 'com.other.Dozer' })
    const r = run(s, { target: s.dozer, current: s.current, version: '1.0.0' })
    expect(r.status).toBe(1)
    expect(result(s)).toMatchObject({ outcome: 'unverified', step: 'bundle id' })
    expect(plist(s.current)).toBe('0.0.1')
    expect(existsSync(s.dozer)).toBe(false)
  })

  it('a Dozer target outside the folder of CURRENT, or not named Dozer.app: refused target, exit 4', () => {
    const s = dozerSetup()
    mkdirSync(join(s.root, 'elsewhere'))
    expect(run(s, { target: join(s.root, 'elsewhere', 'Dozer.app'), current: s.current, version: '1.0.0' }).status).toBe(4)
    expect(result(s)).toMatchObject({ outcome: 'refused', step: 'target' })
    expect(run(s, { target: join(s.place, 'Other.app'), current: s.current, version: '1.0.0' }).status).toBe(4)
    expect(plist(s.current)).toBe('0.0.1')
    expect(readdirSync(s.trash)).toEqual([])
  })

  it('a Dozer stage not named Dozer.app is refused, a symbolic link as CURRENT too', () => {
    const s = dozerSetup()
    const odd = join(s.home, 'updates', '1.0.0', 'Claunes Agents.app')
    spawnSync('mv', [s.staged, odd])
    expect(run(s, { staged: odd, target: s.dozer, current: s.current, version: '1.0.0' }).status).toBe(4)
    expect(result(s)).toMatchObject({ outcome: 'refused', step: 'stage' })
    spawnSync('mv', [odd, s.staged])
    const link = join(s.place, 'Link.app')
    symlinkSync(s.current, link)
    expect(run(s, { target: s.dozer, current: link, version: '1.0.0' }).status).toBe(4)
    expect(plist(s.current)).toBe('0.0.1')
    expect(existsSync(s.dozer)).toBe(false)
  })
})
