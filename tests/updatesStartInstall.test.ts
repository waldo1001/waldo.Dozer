import { existsSync, mkdirSync, readFileSync, readdirSync, renameSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { UpdateStatus } from '../src/shared/contracts'

const spawnWindowsHelper = vi.hoisted(() => vi.fn())
const spawnHelper = vi.hoisted(() => vi.fn())
vi.mock('../src/main/platform/log', () => ({ log: () => undefined }))
vi.mock('../src/main/updates/helperWindows', async (importOriginal) => ({ ...(await importOriginal<typeof import('../src/main/updates/helperWindows')>()), spawnWindowsHelper }))
vi.mock('../src/main/updates/helper', async (importOriginal) => ({ ...(await importOriginal<typeof import('../src/main/updates/helper')>()), spawnHelper }))

import { UpdateService, type UpdateDeps } from '../src/main/updates/service'
import { WINDOWS_APP_ENTRIES } from '../src/main/updates/windowsAppFolder'
import { useScratch } from './updatesHelpers'

const scratch = useScratch()
let auto = true
let ghCalls: string[][] = []

interface Rig {
  home: string
  service: UpdateService
  statuses: UpdateStatus[]
  make(): UpdateService
}

function rig(platform: NodeJS.Platform, homeIn?: string): Rig {
  const home = homeIn ?? scratch()
  const trashDir = join(home, '..', `trash-${Math.random().toString(36).slice(2)}`)
  mkdirSync(trashDir, { recursive: true })
  const statuses: UpdateStatus[] = []
  let n = 0
  const leaf = platform === 'win32' ? 'Claunes Agents' : 'Claunes Agents.app'
  const make = (): UpdateService => {
    const deps: UpdateDeps = {
      home,
      current: '0.7.2',
      allowed: true,
      arch: platform === 'win32' ? 'x64' : 'arm64',
      platform,
      target: platform === 'win32' ? 'C:\\Users\\a\\AppData\\Local\\Programs\\Claunes Agents' : '/tmp/scratch/Claunes Agents.app',
      seams: { skipGatekeeper: false, noOpen: false },
      autoUpdate: () => auto,
      loginPath: async () => undefined,
      gh: async (args) => {
        ghCalls.push(args)
        if (args[0] === 'api') return { kind: 'ok', stdout: 'v0.7.3\n' }
        const dir = args[args.indexOf('-D') + 1]!
        mkdirSync(join(dir, 'x', leaf), { recursive: true })
        return { kind: 'ok', stdout: '' }
      },
      verify: async (dir) => ({ ok: true, app: join(dir, 'x', leaf) }),
      trash: async (path) => {
        renameSync(path, join(trashDir, `${n++}-x`))
      },
      copyApp: async (_from, to) => {
        mkdirSync(to, { recursive: true })
        writeFileSync(join(to, 'marker'), 'copied')
      },
      emit: (status) => statuses.push(status),
      now: () => new Date('2026-11-28T10:00:00Z'),
      setTimer: () => ({ clear: () => undefined })
    }
    return new UpdateService(deps)
  }
  return { home, service: make(), statuses, make }
}

/** A complete staged Windows copy of `version`; `marker` and `exe` can be left out to make it partial. */
function stageWin(home: string, version: string, opts: { marker?: boolean; exe?: boolean } = {}): void {
  const folder = join(home, 'updates', version)
  mkdirSync(join(folder, 'Claunes Agents'), { recursive: true })
  if (opts.exe !== false) writeFileSync(join(folder, 'Claunes Agents', 'Claunes Agents.exe'), 'x')
  if (opts.marker !== false) writeFileSync(join(folder, 'staged.ok'), `${version}\n`)
}

const stateFile = (home: string): string => join(home, 'updates', 'state.json')

beforeEach(() => {
  spawnWindowsHelper.mockReset().mockReturnValue(true)
  spawnHelper.mockReset()
  auto = true
  ghCalls = []
})

describe('staged marker (B1)', () => {
  it('T1 win32 stage writes staged.ok with the version', async () => {
    const r = rig('win32')
    r.service.start()
    await r.service.check(true)
    expect(readFileSync(join(r.home, 'updates', '0.7.3', 'staged.ok'), 'utf8')).toBe('0.7.3\n')
  })
  it('T2 the Mac stage writes it too', async () => {
    const r = rig('darwin')
    r.service.start()
    await r.service.check(true)
    expect(readFileSync(join(r.home, 'updates', '0.7.3', 'staged.ok'), 'utf8')).toBe('0.7.3\n')
  })
})

describe('staged folder at start (B2)', () => {
  it('T3 a complete staged folder makes the status ready', () => {
    const r = rig('win32')
    stageWin(r.home, '0.7.3')
    r.service.start()
    expect(r.service.status()).toEqual({ kind: 'ready', current: '0.7.2', version: '0.7.3' })
  })
  it('T4 without staged.ok it is ignored', () => {
    const r = rig('win32')
    stageWin(r.home, '0.7.3', { marker: false })
    r.service.start()
    expect(r.service.status().kind).toBe('idle')
    expect(r.service.installAtStart(9)).toBe(false)
    expect(spawnWindowsHelper).not.toHaveBeenCalled()
  })
  it('T5 without the exe it is ignored', () => {
    const r = rig('win32')
    stageWin(r.home, '0.7.3', { exe: false })
    r.service.start()
    expect(r.service.status().kind).toBe('idle')
  })
  it('T6 the newest staged version wins, not-newer ones are ignored', () => {
    const r = rig('win32')
    stageWin(r.home, '0.7.3')
    stageWin(r.home, '0.7.10')
    stageWin(r.home, '0.7.2')
    stageWin(r.home, '0.7.1')
    r.service.start()
    expect(r.service.status()).toMatchObject({ kind: 'ready', version: '0.7.10' })
    const r2 = rig('win32')
    stageWin(r2.home, '0.7.2')
    stageWin(r2.home, '0.7.1')
    r2.service.start()
    expect(r2.service.status().kind).toBe('idle')
  })
  it('T16 a staged version is not downloaded again', async () => {
    const r = rig('win32')
    stageWin(r.home, '0.7.3')
    r.service.start()
    await r.service.check(true)
    expect(ghCalls.some((a) => a[0] === 'release')).toBe(false)
  })
})

describe('install at start (B3)', () => {
  it('T7 spawns the helper once and records autoTried', () => {
    const r = rig('win32')
    stageWin(r.home, '0.7.3')
    r.service.start()
    expect(r.service.installAtStart(4242)).toBe(true)
    expect(spawnWindowsHelper).toHaveBeenCalledTimes(1)
    const input = spawnWindowsHelper.mock.calls[0]![0] as Record<string, unknown>
    expect(input).toMatchObject({ pid: 4242, staged: join(r.home, 'updates', '0.7.3', 'Claunes Agents'), version: '0.7.3', reopen: true })
    expect(input['appEntries']).toEqual([...WINDOWS_APP_ENTRIES])
    expect(JSON.parse(readFileSync(stateFile(r.home), 'utf8'))).toMatchObject({ autoTried: '0.7.3' })
  })
  it('T8 a second start does not try again', () => {
    const r = rig('win32')
    stageWin(r.home, '0.7.3')
    r.service.start()
    r.service.installAtStart(4242)
    const s2 = r.make()
    s2.start()
    expect(s2.status().kind).toBe('ready')
    expect(s2.installAtStart(5)).toBe(false)
    expect(spawnWindowsHelper).toHaveBeenCalledTimes(1)
  })
  it('T9 a quit-time install ignores autoTried', () => {
    const r = rig('win32')
    stageWin(r.home, '0.7.3')
    r.service.start()
    r.service.installAtStart(4242)
    const s2 = r.make()
    s2.start()
    s2.requestRestart()
    s2.onWillQuit(6)
    expect(spawnWindowsHelper).toHaveBeenCalledTimes(2)
  })
  it('T10 a different version in autoTried is tried', () => {
    const r = rig('win32')
    stageWin(r.home, '0.7.3')
    mkdirSync(join(r.home, 'updates'), { recursive: true })
    writeFileSync(stateFile(r.home), JSON.stringify({ autoTried: '0.7.2' }))
    r.service.start()
    expect(r.service.installAtStart(1)).toBe(true)
  })
  it('T11 with auto update off nothing installs', () => {
    auto = false
    const r = rig('win32')
    stageWin(r.home, '0.7.3')
    r.service.start()
    expect(r.service.status()).toEqual({ kind: 'off', current: '0.7.2' })
    expect(r.service.installAtStart(1)).toBe(false)
    expect(r.service.installOnRelaunch()).toBe(false)
  })
  it('T12 an unverified last result wins', () => {
    const r = rig('win32')
    stageWin(r.home, '0.7.3')
    writeFileSync(join(r.home, 'updates', 'last-result.json'), JSON.stringify({ version: '0.7.3', outcome: 'unverified', step: 'version' }))
    r.service.start()
    expect(r.service.status().kind).toBe('unverified')
    expect(r.service.installAtStart(1)).toBe(false)
  })
  it('T13 the Mac never installs at start', () => {
    const r = rig('darwin')
    mkdirSync(join(r.home, 'updates', '0.7.3', 'Claunes Agents.app'), { recursive: true })
    writeFileSync(join(r.home, 'updates', '0.7.3', 'staged.ok'), '0.7.3\n')
    r.service.start()
    expect(r.service.status().kind).toBe('idle')
    expect(r.service.installAtStart(1)).toBe(false)
    expect(r.service.installOnRelaunch()).toBe(false)
    expect(spawnWindowsHelper).not.toHaveBeenCalled()
    expect(spawnHelper).not.toHaveBeenCalled()
  })
  it('T14 a failing spawn returns false, keeps autoTried and resets reopen', () => {
    const r = rig('win32')
    stageWin(r.home, '0.7.3')
    r.service.start()
    spawnWindowsHelper.mockImplementationOnce(() => {
      throw new Error('boom')
    })
    expect(r.service.installAtStart(1)).toBe(false)
    expect(JSON.parse(readFileSync(stateFile(r.home), 'utf8'))).toMatchObject({ autoTried: '0.7.3' })
    r.service.onWillQuit(2)
    expect(spawnWindowsHelper).toHaveBeenCalledTimes(2)
    expect((spawnWindowsHelper.mock.calls[1]![0] as Record<string, unknown>)['reopen']).toBe(false)
  })
  it('T14b a launcher that failed (spawnWindowsHelper returned false) keeps Dozer open: installAtStart returns false and the quit goes on (slice 199, P11)', () => {
    const r = rig('win32')
    stageWin(r.home, '0.7.3')
    r.service.start()
    spawnWindowsHelper.mockReturnValueOnce(false)
    expect(r.service.installAtStart(4242)).toBe(false)
    spawnWindowsHelper.mockReturnValueOnce(false)
    expect(() => r.service.onWillQuit(7)).not.toThrow()
    expect(spawnWindowsHelper).toHaveBeenCalledTimes(2)
  })
  it('T15 a state.json that cannot be written stops it', () => {
    const r = rig('win32')
    stageWin(r.home, '0.7.3')
    mkdirSync(stateFile(r.home), { recursive: true })
    r.service.start()
    expect(r.service.installAtStart(1)).toBe(false)
    expect(spawnWindowsHelper).not.toHaveBeenCalled()
  })
})

describe('install on relaunch (B4)', () => {
  it('T17 sets reopen only, writes nothing, then the quit starts the helper', () => {
    const r = rig('win32')
    stageWin(r.home, '0.7.3')
    r.service.start()
    expect(r.service.installOnRelaunch()).toBe(true)
    expect(readdirSync(join(r.home, 'updates'))).not.toContain('state.json')
    r.service.onWillQuit(7)
    expect(spawnWindowsHelper).toHaveBeenCalledTimes(1)
    expect(spawnWindowsHelper.mock.calls[0]![0]).toMatchObject({ pid: 7, reopen: true })

    const r2 = rig('win32')
    stageWin(r2.home, '0.7.3')
    writeFileSync(stateFile(r2.home), JSON.stringify({ autoTried: '0.7.3' }))
    r2.service.start()
    expect(r2.service.installOnRelaunch()).toBe(false)

    const r3 = rig('win32')
    r3.service.start()
    expect(r3.service.installOnRelaunch()).toBe(false)
  })
})

describe('main process wiring (B6)', () => {
  it('T18 index.ts order and the second-instance line', () => {
    const src = readFileSync('src/main/index.ts', 'utf8')
    const body = src.slice(src.indexOf('function main()'))
    const a = body.indexOf('startUpdates()')
    const b = body.indexOf('installAtStart(process.pid)')
    const c = body.indexOf('getDb()')
    expect(a).toBeGreaterThan(-1)
    expect(b).toBeGreaterThan(a)
    expect(c).toBeGreaterThan(b)
    const line = src.split('\n').find((l) => l.includes("'second-instance'")) ?? ''
    expect(line).toContain('installOnRelaunch()')
    expect(line).toContain('mainWindow() === undefined')
  })
})
