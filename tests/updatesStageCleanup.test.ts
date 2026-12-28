import { existsSync, lstatSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { describe, expect, it, vi } from 'vitest'

vi.mock('../src/main/platform/log', () => ({ log: () => undefined }))

import { namesFor } from '../src/main/updates/appNames'
import { UpdateService, ditto, type UpdateDeps } from '../src/main/updates/service'
import { removeOwnStage } from '../src/main/updates/verify'
import { useScratch, writeFakeBundle } from './updatesHelpers'

// Slice 252 B4 (decision 2748): a stage that a newer download replaces is deleted only when it is provably ours, else it goes to the
// Trash. The bundles are ad-hoc signed (`TeamIdentifier=not set`) and read with codesign and plutil (macOS only); the Windows updater
// is slice 118 and keeps the Recycle Bin (decision 2751).
const scratch = useScratch()
const TEAM = 'not set'
/** The app name and bundle id below 1.0.0. */
const OLD = namesFor('0.7.3')
const OLD_APP = `${OLD.app}.app`

/** A real asar in the bundle: Electron's async `fs.rm` cannot remove a folder that holds one, the app's delete must. */
function addAsar(app: string): void {
  const resources = join(app, 'Contents', 'Resources')
  mkdirSync(resources, { recursive: true })
  const before = process.noAsar
  process.noAsar = true
  try {
    writeFileSync(join(resources, 'app.asar'), readFileSync(join(dirname(process.execPath), '..', 'Resources', 'default_app.asar')))
  } finally {
    process.noAsar = before
  }
}

function updates(): string {
  const dir = join(scratch(), 'updates')
  mkdirSync(dir)
  return dir
}

/** `<updates>/<name>/<App>.app` plus the marker, the bundle of the app name the version carries. */
function stage(dir: string, name: string, opts: { app?: string; bundleId?: string } = {}): { folder: string; app: string } {
  const folder = join(dir, name)
  mkdirSync(folder)
  const names = namesFor(name)
  const app = writeFakeBundle(folder, name, { app: opts.app ?? names.app, bundleId: opts.bundleId ?? names.bundleId })
  writeFileSync(join(folder, 'staged.ok'), `${name}\n`)
  return { folder, app }
}

describe.skipIf(process.platform === 'win32')('removeOwnStage', () => {
  it.each(['1.0.0', '0.7.3'])('deletes a good stage of %s, with its .DS_Store and the app.asar inside', async (version) => {
    const dir = updates()
    const s = stage(dir, version)
    addAsar(s.app)
    writeFileSync(join(s.folder, '.DS_Store'), '')
    expect(await removeOwnStage(dir, s.folder, TEAM)).toBe(true)
    expect(existsSync(s.folder)).toBe(false)
    expect(existsSync(dir)).toBe(true)
  })

  it('returns false and keeps a link to a stage', async () => {
    const dir = updates()
    const elsewhere = updates()
    const s = stage(elsewhere, '1.0.0')
    const link = join(dir, '1.0.0')
    symlinkSync(s.folder, link)
    expect(await removeOwnStage(dir, link, TEAM)).toBe(false)
    expect(lstatSync(link).isSymbolicLink()).toBe(true)
    expect(existsSync(s.app)).toBe(true)
  })

  it('returns false for an app that is a symbolic link', async () => {
    const dir = updates()
    const elsewhere = updates()
    const s = stage(elsewhere, '1.0.0')
    const folder = join(dir, '1.0.0')
    mkdirSync(folder)
    symlinkSync(s.app, join(folder, 'Dozer.app'))
    expect(await removeOwnStage(dir, folder, TEAM)).toBe(false)
    expect(existsSync(folder)).toBe(true)
    expect(existsSync(s.app)).toBe(true)
  })

  it.each(['previous', '1.0', '1.0.0.bak', '.download-0a1b2c'])('returns false for the name %s', async (name) => {
    const dir = updates()
    const folder = join(dir, name)
    mkdirSync(folder)
    writeFakeBundle(folder, '1.0.0')
    expect(await removeOwnStage(dir, folder, TEAM)).toBe(false)
    expect(existsSync(join(folder, 'Dozer.app'))).toBe(true)
  })

  it('returns false for a path outside the updates folder', async () => {
    const dir = updates()
    const other = updates()
    const s = stage(other, '1.0.0')
    expect(await removeOwnStage(dir, s.folder, TEAM)).toBe(false)
    expect(existsSync(s.app)).toBe(true)
  })

  it('returns false for a path with ..', async () => {
    const dir = updates()
    const s = stage(dir, '1.0.0')
    for (const path of [`${dir}/x/../1.0.0`, `${dir}/../updates/1.0.0`, `${s.folder}/..`]) {
      expect(await removeOwnStage(dir, path, TEAM)).toBe(false)
    }
    expect(existsSync(s.app)).toBe(true)
  })

  it('returns false for a stage that is not there and for one with no app, and never throws', async () => {
    const dir = updates()
    expect(await removeOwnStage(dir, join(dir, '1.0.0'), TEAM)).toBe(false)
    mkdirSync(join(dir, '1.0.1'))
    expect(await removeOwnStage(dir, join(dir, '1.0.1'), TEAM)).toBe(false)
    expect(existsSync(join(dir, '1.0.1'))).toBe(true)
  })

  it('returns false and keeps a stage with an extra entry', async () => {
    const dir = updates()
    const s = stage(dir, '1.0.0')
    writeFileSync(join(s.folder, 'notes.txt'), 'mine')
    expect(await removeOwnStage(dir, s.folder, TEAM)).toBe(false)
    expect(readdirSync(s.folder).sort()).toEqual(['Dozer.app', 'notes.txt', 'staged.ok'])
  })

  it.each([['.DS_Store', 'folder'], ['.DS_Store', 'link'], ['staged.ok', 'folder'], ['staged.ok', 'link']] as const)(
    'returns false and keeps a stage whose %s is a %s',
    async (name, kind) => {
      const dir = updates()
      const elsewhere = updates()
      const s = stage(dir, '1.0.0')
      const path = join(s.folder, name)
      rmSync(path, { force: true })
      if (kind === 'link') symlinkSync(elsewhere, path)
      else {
        mkdirSync(path)
        writeFileSync(join(path, 'mine.txt'), 'mine')
      }
      expect(await removeOwnStage(dir, s.folder, TEAM)).toBe(false)
      expect(existsSync(s.app)).toBe(true)
      expect(lstatSync(path).isSymbolicLink()).toBe(kind === 'link')
      if (kind === 'folder') expect(existsSync(join(path, 'mine.txt'))).toBe(true)
    }
  )

  it('returns false for a second app beside the one of the version', async () => {
    const dir = updates()
    const s = stage(dir, '1.0.0')
    writeFakeBundle(s.folder, '1.0.0', { app: OLD.app, bundleId: OLD.bundleId })
    expect(await removeOwnStage(dir, s.folder, TEAM)).toBe(false)
    expect(existsSync(s.app)).toBe(true)
  })

  it('returns false for another bundle id', async () => {
    const dir = updates()
    const s = stage(dir, '1.0.0', { bundleId: 'com.other.Dozer' })
    expect(await removeOwnStage(dir, s.folder, TEAM)).toBe(false)
    expect(existsSync(s.app)).toBe(true)
  })

  it('returns false for another team', async () => {
    const dir = updates()
    const s = stage(dir, '1.0.0')
    expect(await removeOwnStage(dir, s.folder, '92A2K3Q7NH')).toBe(false)
    expect(existsSync(s.app)).toBe(true)
  })
})

/** A service whose download is a fake bundle and whose Trash is a folder, so `stage()` runs for real. */
function rig(removeStage?: (path: string) => Promise<boolean>) {
  const home = scratch()
  const trashDir = join(home, 'trash')
  mkdirSync(trashDir)
  const calls: string[] = []
  let n = 0
  const deps: UpdateDeps = {
    home,
    current: '0.7.2',
    allowed: true,
    arch: 'arm64',
    platform: 'darwin',
    target: join(home, 'target', OLD_APP),
    seams: { skipGatekeeper: false, noOpen: false },
    autoUpdate: () => false,
    loginPath: async () => undefined,
    gh: async (args) => {
      if (args[0] === 'api') return { kind: 'ok', stdout: 'v0.7.3\n' }
      const dir = args[args.indexOf('-D') + 1]!
      mkdirSync(join(dir, 'x', OLD_APP, 'Contents'), { recursive: true })
      return { kind: 'ok', stdout: '' }
    },
    verify: async (dir) => ({ ok: true, app: join(dir, 'x', OLD_APP) }),
    trash: async (path) => {
      calls.push(`trash ${path}`)
      renameSync(path, join(trashDir, String(n++)))
    },
    ...(removeStage
      ? {
          removeStage: async (path: string) => {
            calls.push(`remove ${path}`)
            return removeStage(path)
          }
        }
      : {}),
    copyApp: ditto,
    emit: () => undefined,
    now: () => new Date('2026-12-28T12:00:00Z'),
    setTimer: () => ({ clear: () => undefined })
  }
  return { home, updates: join(home, 'updates'), calls, service: new UpdateService(deps) }
}

describe.skipIf(process.platform === 'win32')('UpdateService.stage', () => {
  function withOld(r: ReturnType<typeof rig>): string {
    const old = join(r.updates, '0.7.2')
    mkdirSync(old, { recursive: true })
    mkdirSync(join(r.updates, 'previous', `${OLD_APP}.previous`), { recursive: true })
    return old
  }

  it('calls trash only when removeStage gives false; previous is never touched', async () => {
    const r = rig(async () => false)
    const old = withOld(r)
    await r.service.check(true)
    expect(r.service.status()).toMatchObject({ kind: 'ready', version: '0.7.3' })
    expect(r.calls).toEqual([`remove ${old}`, `trash ${old}`])
    expect(existsSync(join(r.updates, 'previous', `${OLD_APP}.previous`))).toBe(true)
  })

  it('does not trash a stage that removeStage deleted', async () => {
    const r = rig(async (path) => {
      renameSync(path, `${path}-gone`)
      return true
    })
    const old = withOld(r)
    await r.service.check(true)
    expect(r.service.status()).toMatchObject({ kind: 'ready', version: '0.7.3' })
    expect(r.calls).toEqual([`remove ${old}`])
  })
})
