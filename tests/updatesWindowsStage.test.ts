import { existsSync, mkdirSync, readdirSync, renameSync, writeFileSync } from 'node:fs'
import { cp } from 'node:fs/promises'
import { join } from 'node:path'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { UpdateStatus } from '../src/shared/contracts'

const spawnWindowsHelper = vi.hoisted(() => vi.fn())
const spawnHelper = vi.hoisted(() => vi.fn())
vi.mock('../src/main/platform/log', () => ({ log: () => undefined }))
vi.mock('../src/main/updates/helperWindows', async (importOriginal) => ({ ...(await importOriginal<typeof import('../src/main/updates/helperWindows')>()), spawnWindowsHelper }))
vi.mock('../src/main/updates/helper', async (importOriginal) => ({ ...(await importOriginal<typeof import('../src/main/updates/helper')>()), spawnHelper }))

import { copyTree, originalFs } from '../src/main/platform/originalFs'
import { recycleInUpdatesCommand } from '../src/main/updates/helperWindows'
import { UpdateService, type UpdateDeps } from '../src/main/updates/service'
import { WINDOWS_APP_ENTRIES } from '../src/main/updates/windowsAppFolder'
import { allowLockedScratch, useScratch } from './updatesHelpers'

const scratch = useScratch()

interface Rig {
  home: string
  service: UpdateService
  statuses: UpdateStatus[]
  trashed: string[]
  copies: string[][]
}

/** The service with `platform` as given; the copy and the Trash are fakes, the folders are real temp dirs. */
function rig(platform: NodeJS.Platform): Rig {
  const home = scratch()
  const trashDir = join(home, '..', `trash-${Math.random().toString(36).slice(2)}`)
  mkdirSync(trashDir, { recursive: true })
  const statuses: UpdateStatus[] = []
  const trashed: string[] = []
  const copies: string[][] = []
  let n = 0
  const leaf = platform === 'win32' ? 'Claunes Agents' : 'Claunes Agents.app'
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
      if (args[0] === 'api') return { kind: 'ok', stdout: 'v0.7.3\n' }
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

/** A minimal valid asar archive (Chromium Pickle header + one file), so Electron's patched `fs` treats it as an archive. */
function writeAsar(file: string): void {
  const json = Buffer.from(JSON.stringify({ files: { 'a.txt': { size: 2, offset: '0' } } }))
  const padded = Math.ceil(json.length / 4) * 4
  const header = Buffer.alloc(8 + padded)
  header.writeUInt32LE(4 + padded, 0)
  header.writeUInt32LE(json.length, 4)
  json.copy(header, 8)
  const size = Buffer.alloc(8)
  size.writeUInt32LE(4, 0)
  size.writeUInt32LE(header.length, 4)
  originalFs.writeFileSync(file, Buffer.concat([size, header, Buffer.from('hi')]))
}

describe('a download that holds resources/app.asar (Electron fs treats it as a folder)', () => {
  function asarRig(): Rig {
    const r = rig('win32')
    const deps = (r.service as unknown as { deps: UpdateDeps }).deps
    deps.gh = async (args) => {
      if (args[0] === 'api') return { kind: 'ok', stdout: 'v0.7.3\n' }
      const dir = args[args.indexOf('-D') + 1]!
      mkdirSync(join(dir, 'x', 'Claunes Agents', 'resources'), { recursive: true })
      writeAsar(join(dir, 'x', 'Claunes Agents', 'resources', 'app.asar'))
      return { kind: 'ok', stdout: '' }
    }
    // The production copy of instance.ts, not a stand-in: reverting copyTree to node:fs cp must fail this suite.
    deps.copyApp = copyTree
    return r
  }

  it('stages the asar as a file, ends ready and leaves no download folder', async () => {
    const r = asarRig()
    r.service.start()
    await r.service.check(true)
    expect(r.service.status()).toEqual({ kind: 'ready', current: '0.7.2', version: '0.7.3' })
    expect(originalFs.statSync(join(r.home, 'updates', '0.7.3', 'Claunes Agents', 'resources', 'app.asar')).isFile()).toBe(true)
    expect(readdirSync(join(r.home, 'updates')).filter((n) => n.startsWith('.download-'))).toEqual([])
  })

  // The patched cp keeps app.asar open in this process, so the folder stays until the next start sweeps it; the point is the reason.
  it('a copy that fails on the asar reports its own error, not the EPERM of the cleanup', async () => {
    const r = asarRig()
    const deps = (r.service as unknown as { deps: UpdateDeps }).deps
    // The pre-fix copy: Electron's patched fs.cp opens app.asar as an archive and fails; that open handle made the old rmSync fail with EPERM.
    deps.copyApp = (from, to) => cp(from, to, { recursive: true })
    allowLockedScratch(r.home)
    r.service.start()
    await r.service.check(true)
    const status = r.service.status()
    expect(status.kind).toBe('failed')
    expect((status as { reason: string }).reason).toContain('Invalid package')
    expect((status as { reason: string }).reason).not.toContain('EPERM')
  })

  it('start() sends download folders an earlier run left to the Recycle Bin, and only those', async () => {
    const r = asarRig()
    const left = join(r.home, 'updates', '.download-0a1b2c')
    mkdirSync(join(left, 'x', 'resources'), { recursive: true })
    writeAsar(join(left, 'x', 'resources', 'app.asar'))
    for (const other of ['.download-keep', '.download-xyz123', '0.7.2']) mkdirSync(join(r.home, 'updates', other), { recursive: true })
    r.service.start()
    await (r.service as unknown as { sweep: Promise<void> }).sweep
    expect(r.trashed).toEqual([left])
    expect(readdirSync(join(r.home, 'updates')).sort()).toEqual(['.download-keep', '.download-xyz123', '0.7.2'])
  })

  it('the sweep runs in the background: start() returns while the Recycle Bin is still busy, and a refusal is only logged', async () => {
    const r = asarRig()
    mkdirSync(join(r.home, 'updates', '.download-0a1b2c'), { recursive: true })
    mkdirSync(join(r.home, 'updates', '.download-3d4e5f'), { recursive: true })
    const deps = (r.service as unknown as { deps: UpdateDeps }).deps
    const calls: string[] = []
    let refuse!: (error: Error) => void
    deps.trash = (path) => {
      calls.push(path)
      return calls.length === 1 ? new Promise<void>((_, reject) => (refuse = reject)) : Promise.resolve()
    }
    r.service.start()
    expect(calls).toHaveLength(1)
    refuse(new Error('Recycle Bin refused'))
    await expect((r.service as unknown as { sweep: Promise<void> }).sweep).resolves.toBeUndefined()
    expect(calls).toHaveLength(2)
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
