import { mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ProfileStore } from '../src/main/profiles/store'

vi.mock('../src/main/ipc/registry', () => ({ registerGroup: () => undefined }))
vi.mock('../src/main/platform/log', () => ({ log: () => undefined }))
const { parseNewProfile, afterProfileUpdate } = await import('../src/main/ipc/profiles')
const { ProfileError } = await import('../src/main/profiles/store')

// Slice 155 (was 112a, T36): `browserMode` on the stored and the hydrated profile; the old `browserEnabled` is only read, once, when the file is loaded.
let home: string
let file: string
beforeEach(() => {
  home = realpathSync(mkdtempSync(join(tmpdir(), 'claunes-browser-profile-')))
  file = join(home, 'profiles.json')
})
afterEach(() => rmSync(home, { recursive: true, force: true }))

const store = () => new ProfileStore(file, { env: { CLAUNES_HOME: home } })
const base = { name: 'Test-Browser', color: '#336699', icon: 'B' }
const stored = (over: Record<string, unknown>) => ({
  color: '#336699',
  icon: 'O',
  accountId: null,
  sharedItems: [],
  mcpServerNames: [],
  defaultModel: null,
  defaultPermissionMode: 'default',
  telemetryEnabled: true,
  createdAt: '2026-11-01T00:00:00.000Z',
  deletedAt: null,
  ...over
})
const onDisk = () => JSON.parse(readFileSync(file, 'utf8')) as { profiles: Array<Record<string, unknown>> }

describe('browserMode on the profile (T3, T4, T5)', () => {
  it('T3: a created profile is standard, and a given mode is kept', () => {
    const s = store()
    expect(s.create(base).browserMode).toBe('standard')
    expect(s.list().find((p) => p.name === 'Test-Browser')?.browserMode).toBe('standard')
    expect(store().create({ ...base, name: 'Test-Dark', browserMode: 'dark' }).browserMode).toBe('dark')
    expect(Object.keys(onDisk().profiles[0]!)).not.toContain('browserEnabled')
  })

  it('T4: a file with browserEnabled reads as a mode, stays as it is until a save, and a save writes browserMode only', () => {
    const text = JSON.stringify({
      version: 2,
      accounts: [],
      profiles: [
        stored({ id: 'off', name: 'Test-Off', browserEnabled: false }),
        stored({ id: 'on', name: 'Test-On', browserEnabled: true }),
        stored({ id: 'none', name: 'Test-None' }),
        stored({ id: 'dark', name: 'Test-Dark', browserMode: 'dark', browserEnabled: true })
      ]
    })
    writeFileSync(file, text)
    const s = store()
    expect(s.get('off')?.browserMode).toBe('no')
    expect(s.list()[0]?.browserMode).toBe('no')
    expect(readFileSync(file, 'utf8')).toBe(text)
    s.update('off', { name: 'x' })
    const profiles = onDisk().profiles
    expect(profiles.find((p) => p.id === 'off')?.browserMode).toBe('no')
    expect(profiles.find((p) => p.id === 'on')?.browserMode).toBe('standard')
    expect(profiles.find((p) => p.id === 'none')?.browserMode).toBe('standard')
    expect(profiles.find((p) => p.id === 'dark')?.browserMode).toBe('dark')
    for (const p of profiles) expect(Object.keys(p)).not.toContain('browserEnabled')
  })

  it('T5: update walks through the modes and a fresh store agrees each time', () => {
    const s = store()
    const p = s.create(base)
    for (const mode of ['standard', 'dark', 'no', 'standard'] as const) {
      expect(s.update(p.id, { browserMode: mode }).browserMode).toBe(mode)
      expect(store().get(p.id)?.browserMode).toBe(mode)
    }
    s.update(p.id, { browserMode: 'dark' })
    s.update(p.id, { name: 'Test-Renamed' })
    expect(store().get(p.id)?.browserMode).toBe('dark')
  })
})

describe('the IPC input and the live change (T6, T7)', () => {
  it('T6: the parser takes the three modes and rejects anything else; the old key is dropped', () => {
    for (const mode of ['no', 'standard', 'dark'] as const) expect(parseNewProfile({ ...base, browserMode: mode }, false)).toMatchObject({ browserMode: mode })
    for (const bad of ['yes', 1, true, null]) {
      expect(() => parseNewProfile({ ...base, browserMode: bad }, false)).toThrow('"browserMode" must be "no", "standard" or "dark".')
      expect(() => parseNewProfile({ ...base, browserMode: bad }, false)).toThrow(ProfileError)
    }
    expect(parseNewProfile({ browserEnabled: false }, true)).toEqual({})
  })

  it('T7: afterProfileUpdate refreshes once for a mode change, never otherwise, and a failing refresh stays quiet', async () => {
    const refresh = vi.fn(async () => undefined)
    afterProfileUpdate({ browserMode: 'dark' }, refresh)
    expect(refresh).toHaveBeenCalledTimes(1)
    afterProfileUpdate({ name: 'x' }, refresh)
    expect(refresh).toHaveBeenCalledTimes(1)
    const failing = vi.fn(async () => {
      throw new Error('boom')
    })
    expect(() => afterProfileUpdate({ browserMode: 'no' }, failing)).not.toThrow()
    await new Promise((resolve) => setTimeout(resolve, 5))
    expect(failing).toHaveBeenCalledTimes(1)
  })
})
