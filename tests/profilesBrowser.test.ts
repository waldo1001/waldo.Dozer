import { mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ProfileStore } from '../src/main/profiles/store'

vi.mock('../src/main/ipc/registry', () => ({ registerGroup: () => undefined }))
vi.mock('../src/main/platform/log', () => ({ log: () => undefined }))
const { parseNewProfile } = await import('../src/main/ipc/profiles')
const { ProfileError } = await import('../src/main/profiles/store')

// Slice 112a, B5.6 (P3): `browserEnabled` on the stored and the hydrated profile, on by default, also for a file written before this slice.
let home: string
let file: string
beforeEach(() => {
  home = realpathSync(mkdtempSync(join(tmpdir(), 'claunes-browser-profile-')))
  file = join(home, 'profiles.json')
})
afterEach(() => rmSync(home, { recursive: true, force: true }))

const store = () => new ProfileStore(file, { env: { CLAUNES_HOME: home } })
const base = { name: 'Test-Browser', color: '#336699', icon: 'B' }

describe('browserEnabled on the profile (T36)', () => {
  it('a created profile lists true', () => {
    const s = store()
    expect(s.create(base).browserEnabled).toBe(true)
    expect(s.list().find((p) => p.name === 'Test-Browser')?.browserEnabled).toBe(true)
  })

  it('create with the field keeps it', () => {
    expect(store().create({ ...base, browserEnabled: false }).browserEnabled).toBe(false)
  })

  it('a profiles.json written without the field lists true', () => {
    writeFileSync(
      file,
      JSON.stringify({
        version: 2,
        accounts: [],
        profiles: [
          {
            id: 'old-1',
            name: 'Test-Old',
            color: '#336699',
            icon: 'O',
            accountId: null,
            sharedItems: [],
            mcpServerNames: [],
            defaultModel: null,
            defaultPermissionMode: 'default',
            telemetryEnabled: true,
            createdAt: '2026-11-01T00:00:00.000Z',
            deletedAt: null
          }
        ]
      })
    )
    expect(store().get('old-1')?.browserEnabled).toBe(true)
    expect(store().list()[0]?.browserEnabled).toBe(true)
  })

  it('update persists false and reloads it; an update without the field leaves it', () => {
    const s = store()
    const p = s.create(base)
    expect(s.update(p.id, { browserEnabled: false }).browserEnabled).toBe(false)
    expect(store().get(p.id)?.browserEnabled).toBe(false)
    s.update(p.id, { name: 'Test-Renamed' })
    expect(store().get(p.id)?.browserEnabled).toBe(false)
    s.update(p.id, { browserEnabled: true })
    expect(store().get(p.id)?.browserEnabled).toBe(true)
  })

  it('the IPC parser takes booleans and rejects anything else', () => {
    expect(parseNewProfile({ ...base, browserEnabled: false }, false)).toMatchObject({ browserEnabled: false })
    expect(parseNewProfile({ browserEnabled: true }, true)).toEqual({ browserEnabled: true })
    expect(() => parseNewProfile({ ...base, browserEnabled: 'yes' }, false)).toThrow('"browserEnabled" must be true or false.')
    expect(() => parseNewProfile({ ...base, browserEnabled: 1 }, false)).toThrow(ProfileError)
  })
})
