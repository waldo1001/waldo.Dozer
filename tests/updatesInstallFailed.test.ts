import { existsSync, mkdirSync, renameSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { UpdateStatus } from '../src/shared/contracts'

const spawnWindowsHelper = vi.hoisted(() => vi.fn())
const spawnHelper = vi.hoisted(() => vi.fn())
vi.mock('../src/main/platform/log', () => ({ log: () => undefined }))
vi.mock('../src/main/updates/helperWindows', async (importOriginal) => ({ ...(await importOriginal<typeof import('../src/main/updates/helperWindows')>()), spawnWindowsHelper }))
vi.mock('../src/main/updates/helper', async (importOriginal) => ({ ...(await importOriginal<typeof import('../src/main/updates/helper')>()), spawnHelper }))

import { UpdateService, type UpdateDeps } from '../src/main/updates/service'
import { useScratch } from './updatesHelpers'

// Slice 193 B5 (P6): a failed install shows at the next start as `install-failed`.
const scratch = useScratch()
let auto = true

interface Rig {
  home: string
  service: UpdateService
  statuses: UpdateStatus[]
}

function rig(platform: NodeJS.Platform, tag = 'v0.9.9'): Rig {
  const home = scratch()
  const trashDir = join(home, '..', `trash-${Math.random().toString(36).slice(2)}`)
  mkdirSync(trashDir, { recursive: true })
  const statuses: UpdateStatus[] = []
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
    autoUpdate: () => auto,
    loginPath: async () => undefined,
    gh: async (args) => {
      if (args[0] === 'api') return { kind: 'ok', stdout: `${tag}\n` }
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
  return { home, service: new UpdateService(deps), statuses }
}

function lastResult(home: string, version: string, outcome: string, step = 'rename'): string {
  mkdirSync(join(home, 'updates'), { recursive: true })
  const file = join(home, 'updates', 'last-result.json')
  writeFileSync(file, JSON.stringify({ version, outcome, step, at: '2026-12-18T10:00:00Z' }))
  return file
}

function stageWin(home: string, version: string): void {
  const folder = join(home, 'updates', version)
  mkdirSync(join(folder, 'Claunes Agents'), { recursive: true })
  writeFileSync(join(folder, 'Claunes Agents', 'Claunes Agents.exe'), 'x')
  writeFileSync(join(folder, 'staged.ok'), `${version}\n`)
}

beforeEach(() => {
  spawnWindowsHelper.mockReset()
  spawnHelper.mockReset()
  auto = true
})

describe('install-failed at start (slice 193 B5)', () => {
  it('17 outcome failed gives install-failed with the version and the step, and the file is gone', () => {
    const r = rig('darwin')
    const file = lastResult(r.home, '0.9.9', 'failed', 'rename')
    r.service.start()
    expect(r.service.status()).toEqual({ kind: 'install-failed', current: '0.7.2', version: '0.9.9', step: 'rename' })
    expect(existsSync(file)).toBe(false)
    expect(existsSync(join(r.home, 'updates', 'state.json'))).toBe(false)
  })

  it('18 with automatic checks off it is still install-failed, not off', () => {
    auto = false
    const r = rig('darwin')
    lastResult(r.home, '0.9.9', 'failed', 'rename')
    r.service.start()
    expect(r.service.status()).toEqual({ kind: 'install-failed', current: '0.7.2', version: '0.9.9', step: 'rename' })
  })

  it.each(['refused', 'waited'])('19 outcome %s stays log-only', (outcome) => {
    const r = rig('darwin')
    lastResult(r.home, '0.9.9', outcome, 'target')
    r.service.start()
    expect(r.service.status().kind).not.toBe('install-failed')
  })

  it('20 a later check that finds the version again replaces the status with ready', async () => {
    const r = rig('darwin', 'v0.7.3')
    lastResult(r.home, '0.7.3', 'failed', 'rename')
    r.service.start()
    expect(r.service.status().kind).toBe('install-failed')
    await r.service.check(true)
    expect(r.service.status()).toEqual({ kind: 'ready', current: '0.7.2', version: '0.7.3' })
  })

  it('21 on Windows a staged folder does not turn it into ready, and nothing installs at start', () => {
    const r = rig('win32')
    stageWin(r.home, '0.9.9')
    lastResult(r.home, '0.9.9', 'failed', 'rename')
    r.service.start()
    expect(r.service.status()).toEqual({ kind: 'install-failed', current: '0.7.2', version: '0.9.9', step: 'rename' })
    expect(r.service.installAtStart(1)).toBe(false)
    expect(spawnWindowsHelper).not.toHaveBeenCalled()
  })
})
