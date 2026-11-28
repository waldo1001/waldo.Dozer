import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'

const handlers = vi.hoisted(() => new Map<string, (...args: unknown[]) => unknown>())
const quit = vi.hoisted(() => vi.fn())
vi.mock('electron', () => ({
  app: { quit },
  ipcMain: { handle: (channel: string, fn: (event: unknown, ...args: unknown[]) => unknown) => handlers.set(channel, (...args) => fn({}, ...args)) },
  BrowserWindow: { getAllWindows: () => [] },
  nativeTheme: { shouldUseDarkColors: false }
}))
vi.mock('../src/main/usage/instance', () => ({ getUsageMeter: () => ({ setEnabled: () => undefined }) }))
vi.mock('../src/main/keepAwake/instance', () => ({ setKeepAwakeEnabled: () => undefined }))

import { registerSettings } from '../src/main/ipc/settings'
import { registerUpdates } from '../src/main/ipc/updates'
import { setUpdateService } from '../src/main/updates/instance'
import { UpdateService } from '../src/main/updates/service'
import { API_GROUPS } from '../src/shared/ipc'
import { useScratch } from './updatesHelpers'

const scratch = useScratch()

function service(allowed = true): UpdateService {
  return new UpdateService({
    home: scratch(),
    current: '0.7.2',
    allowed,
    arch: 'arm64',
    platform: 'darwin',
    target: '/tmp/scratch/Claunes Agents.app',
    seams: { skipGatekeeper: false, noOpen: false },
    autoUpdate: () => true,
    loginPath: async () => undefined,
    gh: async () => ({ kind: 'ok', stdout: 'v0.7.2\n' }),
    verify: async () => ({ ok: false, check: 'signature' }),
    trash: async () => undefined,
    copyApp: async () => undefined,
    emit: () => undefined,
    now: () => new Date('2026-11-07T13:32:00Z'),
    setTimer: () => ({ clear: () => undefined })
  })
}

beforeAll(() => {
  registerUpdates()
  registerSettings()
})

beforeEach(() => {
  quit.mockClear()
  setUpdateService(undefined)
})

const call = (channel: string, ...args: unknown[]) => Promise.resolve(handlers.get(channel)!(...args))

describe('updates IPC (slice 50a)', () => {
  it('updates is an API group and registers its three methods', () => {
    expect(API_GROUPS).toContain('updates')
    expect([...handlers.keys()].filter((c) => c.startsWith('updates:')).sort()).toEqual(['updates:check', 'updates:restart', 'updates:status'])
  })

  it('status is unsupported without a service', async () => {
    expect(await call('updates:status')).toEqual({ kind: 'unsupported' })
  })

  it('restart outside ready rejects with No update is ready. and does not quit', async () => {
    const s = service()
    s.start()
    setUpdateService(s)
    await expect(call('updates:restart')).rejects.toThrow('No update is ready.')
    expect(quit).not.toHaveBeenCalled()
    setUpdateService(undefined)
    await expect(call('updates:restart')).rejects.toThrow('No update is ready.')
  })

  it('check runs a manual check and never rejects', async () => {
    const s = service()
    s.start()
    setUpdateService(s)
    await expect(call('updates:check')).resolves.toBeUndefined()
    expect(s.status()).toMatchObject({ kind: 'idle', checkedAt: '2026-11-07T13:32:00.000Z' })
    setUpdateService(undefined)
    await expect(call('updates:check')).resolves.toBeUndefined()
  })

  it('settings.update({ autoUpdate: "x" }) rejects autoUpdate must be true or false', async () => {
    await expect(call('settings:update', { autoUpdate: 'x' })).rejects.toThrow('autoUpdate must be true or false')
  })

  it('settings.update({ autoUpdate: false }) calls setAuto(false)', async () => {
    const s = service()
    s.start()
    const spy = vi.spyOn(s, 'setAuto')
    setUpdateService(s)
    const next = (await call('settings:update', { autoUpdate: false })) as { autoUpdate: boolean }
    expect(next.autoUpdate).toBe(false)
    expect(spy).toHaveBeenCalledWith(false)
    await call('settings:update', { autoUpdate: true })
    expect(spy).toHaveBeenLastCalledWith(true)
  })
})
