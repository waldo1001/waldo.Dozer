import { existsSync, mkdirSync, readdirSync, renameSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { UpdateStatus } from '../src/shared/contracts'

const spawnWindowsHelper = vi.hoisted(() => vi.fn())
const spawnHelper = vi.hoisted(() => vi.fn())
vi.mock('../src/main/platform/log', () => ({ log: () => undefined }))
vi.mock('../src/main/updates/helperWindows', async (importOriginal) => ({ ...(await importOriginal<typeof import('../src/main/updates/helperWindows')>()), spawnWindowsHelper }))
vi.mock('../src/main/updates/helper', async (importOriginal) => ({ ...(await importOriginal<typeof import('../src/main/updates/helper')>()), spawnHelper }))

import { recycleInUpdatesCommand } from '../src/main/updates/helperWindows'
import { UpdateService, type UpdateDeps } from '../src/main/updates/service'
import { WINDOWS_APP_ENTRIES } from '../src/main/updates/windowsAppFolder'
import { namesFor } from '../src/main/updates/appNames'
import { useScratch } from './updatesHelpers'

const scratch = useScratch()

interface Rig {
  home: string
  service: UpdateService
  statuses: UpdateStatus[]
  trashed: string[]
  copies: string[][]
}

/** The service with `platform` as given; the copy and the Trash are fakes, the folders are real temp dirs. */
function rig(platform: NodeJS.Platform, tag = 'v0.7.3'): Rig {
  const home = scratch()
  const trashDir = join(home, '..', `trash-${Math.random().toString(36).slice(2)}`)
  mkdirSync(trashDir, { recursive: true })
  const statuses: UpdateStatus[] = []
  const trashed: string[] = []
  const copies: string[][] = []
  let n = 0
  const name = namesFor(tag.slice(1)).app
  const leaf = platform === 'win32' ? name : `${name}.app`
  const deps: UpdateDeps = {
    home,
    current: '0.7.2',
    allowed: true,
    arch: platform === 'win32' ? 'x64' : 'arm64',
    platform,
    target: platform === 'win32' ? 'C:\\Users\\a\\AppData\\Local\\Programs\\Claunes Agents' : '/tmp/scratch/Claunes Agents.app',
    seams: { skipGatekeeper: false, noOpen: false },
    autoUpdate: () => true,
    loginPath: async () => undefined,
    gh: async (args) => {
      if (args[0] === 'api') return { kind: 'ok', stdout: `${tag}\n` }
      const dir = args[args.indexOf('-D') + 1]!
      mkdirSync(join(dir, 'x', leaf), { recursive: true })
      return { kind: 'ok', stdout: '' }
    },
    verify: async (dir) => ({ ok: true, app: join(dir, 'x', leaf) }),
    trash: async (path) => {
      trashed.push(path)
      renameSync(path, join(trashDir, `${n++}-x`))
    },
    copyApp: async (from, to) => {
      copies.push([from, to])
      mkdirSync(to, { recursive: true })
      writeFileSync(join(to, 'marker'), 'copied')
    },
    emit: (status) => statuses.push(status),
    now: () => new Date('2026-11-28T10:00:00Z'),
    setTimer: () => ({ clear: () => undefined })
  }
  return { home, service: new UpdateService(deps), statuses, trashed, copies }
}

beforeEach(() => {
  spawnWindowsHelper.mockReset()
  spawnHelper.mockReset()
})

describe('stage on win32', () => {
  it('copies the verified folder to <home>/updates/<X>/Claunes Agents through deps.copyApp', async () => {
    const r = rig('win32')
    r.service.start()
    await r.service.check(true)
    expect(r.service.status()).toEqual({ kind: 'ready', current: '0.7.2', version: '0.7.3' })
    const staged = join(r.home, 'updates', '0.7.3', 'Claunes Agents')
    expect(r.copies).toHaveLength(1)
    expect(r.copies[0]![1]).toBe(staged)
    expect(r.copies[0]![0]).toMatch(/x[\\/]Claunes Agents$/)
    expect(existsSync(join(staged, 'marker'))).toBe(true)
  })

  it('sends an older <X> folder to the trash', async () => {
    const r = rig('win32')
    mkdirSync(join(r.home, 'updates', '0.7.2'), { recursive: true })
    r.service.start()
    await r.service.check(true)
    expect(r.trashed).toEqual([join(r.home, 'updates', '0.7.2')])
    expect(readdirSync(join(r.home, 'updates')).filter((n) => /^\d/.test(n))).toEqual(['0.7.3'])
  })

  it('onWillQuit starts the Windows helper with the folder (not .app) as staged, and never the zsh helper', async () => {
    const r = rig('win32')
    r.service.start()
    await r.service.check(true)
    r.service.requestRestart()
    r.service.onWillQuit(4242)
    expect(spawnHelper).not.toHaveBeenCalled()
    expect(spawnWindowsHelper).toHaveBeenCalledTimes(1)
    const input = spawnWindowsHelper.mock.calls[0]![0] as Record<string, unknown>
    expect(input).toMatchObject({
      home: r.home,
      pid: 4242,
      staged: join(r.home, 'updates', '0.7.3', 'Claunes Agents'),
      target: 'C:\\Users\\a\\AppData\\Local\\Programs\\Claunes Agents',
      version: '0.7.3',
      reopen: true
    })
    expect(input['appEntries']).toEqual([...WINDOWS_APP_ENTRIES])
    expect(String(input['staged'])).not.toContain('.app')
  })
})

describe('Dozer 1.0.0 (slice 190b)', () => {
  it('win32: the stage is the folder Dozer, the helper gets app Dozer and the target folder keeps its name', async () => {
    const r = rig('win32', 'v1.0.0')
    r.service.start()
    await r.service.check(true)
    expect(r.service.status()).toEqual({ kind: 'ready', current: '0.7.2', version: '1.0.0' })
    expect(r.copies[0]![1]).toBe(join(r.home, 'updates', '1.0.0', 'Dozer'))
    r.service.onWillQuit(4242)
    expect(spawnWindowsHelper.mock.calls[0]![0]).toMatchObject({
      staged: join(r.home, 'updates', '1.0.0', 'Dozer'),
      target: 'C:\\Users\\a\\AppData\\Local\\Programs\\Claunes Agents',
      app: 'Dozer',
      version: '1.0.0'
    })
  })

  it('win32: below 1.0.0 the helper gets app Claunes Agents', async () => {
    const r = rig('win32')
    r.service.start()
    await r.service.check(true)
    r.service.onWillQuit(4242)
    expect(spawnWindowsHelper.mock.calls[0]![0]).toMatchObject({ app: 'Claunes Agents' })
  })

  it('darwin: the stage is Dozer.app', async () => {
    const r = rig('darwin', 'v1.0.0')
    r.service.start()
    await r.service.check(true)
    expect(r.copies[0]![1]).toBe(join(r.home, 'updates', '1.0.0', 'Dozer.app'))
  })
})

describe('stage on darwin', () => {
  it('keeps the .app leaf through deps.copyApp and the zsh helper', async () => {
    const r = rig('darwin')
    r.service.start()
    await r.service.check(true)
    expect(r.copies[0]![1]).toBe(join(r.home, 'updates', '0.7.3', 'Claunes Agents.app'))
    r.service.onWillQuit(7)
    expect(spawnWindowsHelper).not.toHaveBeenCalled()
    expect(spawnHelper).toHaveBeenCalledTimes(1)
    expect(spawnHelper.mock.calls[0]![0]).toMatchObject({ staged: join(r.home, 'updates', '0.7.3', 'Claunes Agents.app') })
  })
})

describe('the Recycle Bin guard (B12)', () => {
  const updates = 'C:\\Users\\a\\.claunes\\updates'
  const root = 'C:\\Windows'
  it('builds the DeleteDirectory command for a version folder or a download folder directly inside the updates folder', () => {
    const c = recycleInUpdatesCommand(updates, `${updates}\\0.7.2`, root)
    expect(c.file).toBe('C:\\Windows\\System32\\WindowsPowerShell\\v1.0\\powershell.exe')
    expect(c.args.slice(0, 3)).toEqual(['-NoProfile', '-NonInteractive', '-Command'])
    expect(c.args[3]).toContain(`DeleteDirectory('${updates}\\0.7.2','OnlyErrorDialogs','SendToRecycleBin')`)
    expect(() => recycleInUpdatesCommand(updates, `${updates}\\.download-0a1b2c`, root)).not.toThrow()
  })
  it("doubles quotes in the updates folder's own path (also U+2019)", () => {
    const dir = "C:\\Users\\o'a\u2019b\\.claunes\\updates"
    expect(recycleInUpdatesCommand(dir, `${dir}\\1.0.0`, root).args[3]).toContain("DeleteDirectory('C:\\Users\\o''a\u2019\u2019b\\.claunes\\updates\\1.0.0'")
  })
  it('is case-insensitive about the updates folder', () => {
    expect(() => recycleInUpdatesCommand(updates, 'c:\\users\\A\\.CLAUNES\\Updates\\0.7.2', root)).not.toThrow()
  })
  it('refuses the folder itself, a sibling, another drive, a relative path, ".." and what Win32 would normalise to the folder or a lookalike', () => {
    const bad = [
      updates, `${updates}\\`, `${updates}2\\x`, 'C:\\Users\\a\\.claunes\\x', 'D:\\Users\\a\\.claunes\\updates\\0.7.2', 'updates\\0.7.2',
      `${updates}\\..\\x`, `${updates}\\0.7.2\\..\\..`,
      `${updates}\\...`, `${updates}\\ `, `${updates}\\x.`, `${updates}\\.`, `${updates}\\0.7.2\\sub`, `${updates}\\0.7.2\\`, `${updates}\\0.7`, `${updates}\\0.7.2.1`,
      `${updates}\\v0.7.2`, `${updates}\\state.json`, `${updates}\\.download-xyz123`, `${updates}\\.download-0a1b2`, `${updates}\\last-result.json`
    ]
    for (const path of bad) expect(() => recycleInUpdatesCommand(updates, path, root), path).toThrow('refusing to trash a path outside the updates folder')
  })
})
