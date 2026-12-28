import { spawnSync } from 'node:child_process'
import { existsSync, lstatSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { namesFor } from '../src/main/updates/appNames'
import { HELPER_SCRIPT } from '../src/main/updates/helper'
import { writeFakeApp } from './fakes/fakeAppBundle'
import { useScratch, writeFakeBundle, writeFakeMv, writeFakeOsascript, writeFakeRm, writeScript } from './updatesHelpers'

// Slice 252 B1-B3 (decisions 2747, 2748): the helper keeps the one version it replaced in <data>/updates/previous and deletes the stage,
// both only for a bundle that is provably ours; every doubt goes to the (fake) Trash. The script is zsh and drives macOS tools only.
const scratch = useScratch()
/** The app name and bundle id below 1.0.0, as `writeFakeApp` makes them by default. */
const OLD = namesFor('0.0.1')
const OLD_KEPT = `${OLD.app}.app.previous`

interface Setup {
  root: string
  home: string
  bin: string
  trash: string
  script: string
  target: string
  place: string
  keep: string
}

/** A scratch home with a fake osascript and an installed app in `target/`; stage one with `stageApp`. */
function setup(opts: { dozer?: string } = {}): Setup {
  const root = scratch()
  const home = join(root, 'home')
  const bin = join(root, 'bin')
  const trash = join(root, 'trash')
  const place = join(root, 'target')
  mkdirSync(join(home, 'updates'), { recursive: true })
  mkdirSync(place)
  writeFakeOsascript(bin, root, trash)
  const target = opts.dozer ? writeFakeBundle(place, opts.dozer) : writeFakeApp(place, '0.0.1')
  const script = join(home, 'updates', 'install.zsh')
  writeFileSync(script, HELPER_SCRIPT, { mode: 0o700 })
  return { root, home, bin, trash, script, target, place, keep: join(home, 'updates', 'previous') }
}

/** `<home>/updates/<version>/<App>.app` with the marker the service writes. */
function stageApp(s: Setup, version: string, kind: 'old' | 'dozer' = 'old'): string {
  const dir = join(s.home, 'updates', version)
  mkdirSync(dir, { recursive: true })
  const app = kind === 'dozer' ? writeFakeBundle(dir, version) : writeFakeApp(dir, version)
  writeFileSync(join(dir, 'staged.ok'), `${version}\n`)
  return app
}

/** An earlier kept version in `updates/previous/`. */
function keptApp(s: Setup, version: string, opts: { bundleId?: string } = {}): string {
  mkdirSync(s.keep, { recursive: true })
  const tmp = join(s.root, `tmp-${version}`)
  mkdirSync(tmp, { recursive: true })
  const app = writeFakeBundle(tmp, version, { app: OLD.app, bundleId: opts.bundleId ?? OLD.bundleId })
  const kept = join(s.keep, OLD_KEPT)
  renameSync(app, kept)
  return kept
}

function deadPid(): number {
  return Number(spawnSync('/bin/sh', ['-c', 'echo $$'], { encoding: 'utf8' }).stdout.trim())
}

function run(s: Setup, staged: string, version = '0.9.9') {
  return spawnSync('/bin/zsh', [s.script, String(deadPid()), staged, s.target, version, '0', s.target], {
    encoding: 'utf8',
    env: { PATH: `${s.bin}:/usr/bin:/bin:/usr/sbin:/sbin`, HOME: process.env['HOME'] ?? '', DOZER_UPDATE_TEAM: 'not set', DOZER_UPDATE_SKIP_GATEKEEPER: '1', DOZER_UPDATE_NO_OPEN: '1' }
  })
}

const plist = (app: string, key = 'CFBundleShortVersionString') => spawnSync('plutil', ['-extract', key, 'raw', '-o', '-', join(app, 'Contents/Info.plist')], { encoding: 'utf8' }).stdout.trim()
const result = (s: Setup) => JSON.parse(readFileSync(join(s.home, 'updates', 'last-result.json'), 'utf8')) as { outcome: string; step: string }
const log = (s: Setup) => readFileSync(join(s.home, 'logs', 'update-helper.log'), 'utf8')
const trashed = (s: Setup) => readdirSync(s.trash).sort()

describe.skipIf(process.platform === 'win32')('HELPER_SCRIPT keeps the previous version and deletes the stage (slice 252)', () => {
  it('1 a self-update keeps the old version in updates/previous and deletes the stage; nothing goes to the Trash', () => {
    const s = setup()
    const staged = stageApp(s, '0.9.9')
    writeFileSync(join(s.home, 'updates', '0.9.9', '.DS_Store'), '')
    expect(run(s, staged).status).toBe(0)
    expect(plist(s.target)).toBe('0.9.9')
    expect(readdirSync(s.keep)).toEqual([OLD_KEPT])
    expect(plist(join(s.keep, OLD_KEPT))).toBe('0.0.1')
    expect(existsSync(join(s.home, 'updates', '0.9.9'))).toBe(false)
    expect(trashed(s)).toEqual([])
    expect(result(s)).toMatchObject({ outcome: 'installed' })
    expect(log(s)).toContain(`kept the previous version: ${join(s.keep, OLD_KEPT)}`)
    expect(log(s)).toContain(`deleted: ${join(s.home, 'updates', '0.9.9')}`)
    expect(log(s)).not.toContain('moved to the Trash')
  })

  it('2 two updates in a row: previous holds only the last replaced version, both stages are gone, the Trash is empty', () => {
    const s = setup({ dozer: '1.0.0' })
    expect(run(s, stageApp(s, '1.0.1', 'dozer'), '1.0.1').status).toBe(0)
    writeFileSync(join(s.keep, '.DS_Store'), '')
    expect(run(s, stageApp(s, '1.0.2', 'dozer'), '1.0.2').status).toBe(0)
    expect(plist(s.target)).toBe('1.0.2')
    expect(readdirSync(s.keep)).toEqual(['Dozer.app.previous'])
    expect(plist(join(s.keep, 'Dozer.app.previous'))).toBe('1.0.1')
    expect(existsSync(join(s.home, 'updates', '1.0.1'))).toBe(false)
    expect(existsSync(join(s.home, 'updates', '1.0.2'))).toBe(false)
    expect(trashed(s)).toEqual([])
    expect(log(s)).toContain(`deleted: ${s.keep}`)
  })

  it('3 a previous folder with one more file goes to the Trash with the file in it; the new previous version is kept', () => {
    const s = setup()
    keptApp(s, '0.0.0')
    writeFileSync(join(s.keep, 'notes.txt'), 'mine')
    expect(run(s, stageApp(s, '0.9.9')).status).toBe(0)
    expect(readFileSync(join(s.trash, 'previous', 'notes.txt'), 'utf8')).toBe('mine')
    expect(plist(join(s.trash, 'previous', OLD_KEPT))).toBe('0.0.0')
    expect(readdirSync(s.keep)).toEqual([OLD_KEPT])
    expect(plist(join(s.keep, OLD_KEPT))).toBe('0.0.1')
  })

  it('4 a kept bundle with another bundle id: the folder goes to the Trash, nothing is deleted', () => {
    const s = setup()
    keptApp(s, '0.0.0', { bundleId: 'com.other.app' })
    expect(run(s, stageApp(s, '0.9.9')).status).toBe(0)
    expect(trashed(s)).toEqual(['previous'])
    expect(plist(join(s.trash, 'previous', OLD_KEPT), 'CFBundleIdentifier')).toBe('com.other.app')
    expect(plist(join(s.keep, OLD_KEPT))).toBe('0.0.1')
    expect(log(s)).not.toContain(`deleted: ${s.keep}`)
  })

  it('5 previous as a symbolic link: the link and its file are unchanged, the old bundle goes to the Trash, installed', () => {
    const s = setup()
    const elsewhere = join(s.root, 'elsewhere')
    mkdirSync(elsewhere)
    writeFileSync(join(elsewhere, 'file.txt'), 'data')
    symlinkSync(elsewhere, s.keep)
    expect(run(s, stageApp(s, '0.9.9')).status).toBe(0)
    expect(lstatSync(s.keep).isSymbolicLink()).toBe(true)
    expect(readdirSync(elsewhere)).toEqual(['file.txt'])
    expect(readFileSync(join(elsewhere, 'file.txt'), 'utf8')).toBe('data')
    expect(plist(join(s.trash, OLD_KEPT))).toBe('0.0.1')
    expect(result(s)).toMatchObject({ outcome: 'installed' })
    expect(log(s)).toContain(`warning: not a folder of ours: ${s.keep}`)
  })

  it('5b a file named previous is not a folder of ours: it goes to the Trash and is not deleted', () => {
    const s = setup()
    writeFileSync(s.keep, 'not a folder')
    expect(run(s, stageApp(s, '0.9.9')).status).toBe(0)
    expect(readFileSync(join(s.trash, 'previous'), 'utf8')).toBe('not a folder')
    expect(plist(join(s.keep, OLD_KEPT))).toBe('0.0.1')
  })

  it('6 a stage with an extra file goes to the Trash', () => {
    const s = setup()
    const staged = stageApp(s, '0.9.9')
    writeFileSync(join(s.home, 'updates', '0.9.9', 'extra.txt'), 'mine')
    expect(run(s, staged).status).toBe(0)
    expect(readFileSync(join(s.trash, '0.9.9', 'extra.txt'), 'utf8')).toBe('mine')
    expect(existsSync(join(s.home, 'updates', '0.9.9'))).toBe(false)
    expect(log(s)).toContain(`moved to the Trash: ${join(s.home, 'updates', '0.9.9')}`)
    expect(result(s)).toMatchObject({ outcome: 'installed' })
  })

  /** A folder or a link that carries the name of a file the guards allow: it may hold, or lead to, something of the user. */
  function impostor(path: string, kind: 'folder' | 'link' | 'link to a file', root: string): void {
    rmSync(path, { force: true })
    if (kind === 'link') return symlinkSync(root, path)
    if (kind === 'link to a file') {
      writeFileSync(join(root, 'mine.txt'), 'mine')
      return symlinkSync(join(root, 'mine.txt'), path)
    }
    mkdirSync(path)
    writeFileSync(join(path, 'mine.txt'), 'mine')
  }

  it.each(['folder', 'link'] as const)('3b a %s named .DS_Store in previous: the folder goes to the Trash, nothing is deleted', (kind) => {
    const s = setup()
    keptApp(s, '0.0.0')
    impostor(join(s.keep, '.DS_Store'), kind, s.root)
    expect(run(s, stageApp(s, '0.9.9')).status).toBe(0)
    expect(trashed(s)).toEqual(['previous'])
    expect(plist(join(s.trash, 'previous', OLD_KEPT))).toBe('0.0.0')
    expect(lstatSync(join(s.trash, 'previous', '.DS_Store')).isSymbolicLink()).toBe(kind === 'link')
    expect(log(s)).not.toContain(`deleted: ${s.keep}`)
  })

  it.each([['.DS_Store', 'folder'], ['.DS_Store', 'link'], ['staged.ok', 'folder'], ['staged.ok', 'link'], ['staged.ok', 'link to a file']] as const)(
    '6b a stage whose %s is a %s goes to the Trash',
    (name, kind) => {
      const s = setup()
      const staged = stageApp(s, '0.9.9')
      impostor(join(s.home, 'updates', '0.9.9', name), kind, s.root)
      expect(run(s, staged).status).toBe(0)
      expect(lstatSync(join(s.trash, '0.9.9', name)).isSymbolicLink()).toBe(kind !== 'folder')
      expect(log(s)).not.toContain(`deleted: ${join(s.home, 'updates', '0.9.9')}`)
    }
  )

  it('6c a stage whose app is not ours at cleanup goes to the Trash', () => {
    const s = setup()
    // Below 1.0.0 the install checks do not look at the bundle id, so only the cleanup guard stands between this stage and a delete.
    const dir = join(s.home, 'updates', '0.9.9')
    mkdirSync(dir)
    const staged = writeFakeBundle(dir, '0.9.9', { app: OLD.app, bundleId: 'com.other.app' })
    expect(run(s, staged).status).toBe(0)
    expect(result(s)).toMatchObject({ outcome: 'installed' })
    expect(trashed(s)).toEqual(['0.9.9'])
    expect(log(s)).not.toContain(`deleted: ${dir}`)
  })

  it('6d a replaced version on another volume goes to the Trash, previous is not made', () => {
    const s = setup()
    // The helper calls /usr/bin/stat by path, so the test puts a fake in its place: one device for the old bundle, another for the data folder.
    const stat = writeScript(join(s.bin, 'stat-volumes'), 'case "$3" in\n  *.app.previous) print 1 ;;\n  *) print 2 ;;\nesac')
    const script = HELPER_SCRIPT.split('/usr/bin/stat -f %d').join(`${stat} -f %d`)
    expect(script).not.toBe(HELPER_SCRIPT)
    writeFileSync(s.script, script, { mode: 0o700 })
    expect(run(s, stageApp(s, '0.9.9')).status).toBe(0)
    expect(result(s)).toMatchObject({ outcome: 'installed' })
    expect(plist(join(s.trash, OLD_KEPT))).toBe('0.0.1')
    expect(existsSync(s.keep)).toBe(false)
  })

  it('7 an rm that fails for previous: installed, exit 0, the old bundle goes to the Trash and no bundle is lost', () => {
    const s = setup()
    keptApp(s, '0.0.0')
    writeFakeRm(s.bin, 'updates/previous')
    const r = run(s, stageApp(s, '0.9.9'))
    expect(r.status).toBe(0)
    expect(result(s)).toMatchObject({ outcome: 'installed' })
    expect(plist(join(s.keep, OLD_KEPT))).toBe('0.0.0')
    expect(plist(join(s.trash, OLD_KEPT))).toBe('0.0.1')
    expect(plist(s.target)).toBe('0.9.9')
    expect(log(s)).toContain(`warning: could not clear ${s.keep}`)
  })

  it.each([['exits 1', 'fail'], ['exits 0 and moves nothing', 'noop']] as const)('8 an mv that sets the replaced version into previous and %s: installed, the old bundle goes to the Trash', (_label, mode) => {
    const s = setup()
    writeFakeMv(s.bin, '.app.previous', mode)
    expect(run(s, stageApp(s, '0.9.9')).status).toBe(0)
    expect(result(s)).toMatchObject({ outcome: 'installed' })
    expect(plist(join(s.trash, OLD_KEPT))).toBe('0.0.1')
    expect(readdirSync(s.place)).toEqual([`${OLD.app}.app`])
    expect(log(s)).toContain(`warning: could not keep ${s.target}.previous`)
  })

  it('9 a put in place that fails is rolled back and an existing previous is unchanged', () => {
    const s = setup()
    keptApp(s, '0.0.0')
    writeFakeMv(s.bin, '.app.new')
    const staged = stageApp(s, '0.9.9')
    expect(run(s, staged).status).toBe(5)
    expect(result(s)).toMatchObject({ outcome: 'failed', step: 'rename' })
    expect(plist(s.target)).toBe('0.0.1')
    expect(readdirSync(s.keep)).toEqual([OLD_KEPT])
    expect(plist(join(s.keep, OLD_KEPT))).toBe('0.0.0')
    expect(existsSync(staged)).toBe(true)
  })

  it('10 a replaced bundle signed by another team goes to the Trash and previous is not made', () => {
    const s = setup()
    writeScript(join(s.bin, 'codesign'), 'case "$*" in\n  "-dv "*.previous) print -u2 "TeamIdentifier=OTHERTEAM"; exit 0 ;;\nesac\nexec /usr/bin/codesign "$@"')
    expect(run(s, stageApp(s, '0.9.9')).status).toBe(0)
    expect(result(s)).toMatchObject({ outcome: 'installed' })
    expect(plist(join(s.trash, OLD_KEPT))).toBe('0.0.1')
    expect(existsSync(s.keep)).toBe(false)
  })
})
