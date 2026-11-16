import { mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ProfileStore } from '../src/main/profiles/store'

vi.mock('../src/main/ipc/registry', () => ({ registerGroup: () => undefined }))
vi.mock('../src/main/platform/log', () => ({ log: () => undefined }))
const { parseNewProfile } = await import('../src/main/ipc/profiles')
const { ProfileError } = await import('../src/main/profiles/store')

// Slice 63a, B6 (P1): `chromeEnabled` on the stored and the hydrated profile, off by default, also for a file written before this slice.
let home: string
let file: string
beforeEach(() => {
  home = realpathSync(mkdtempSync(join(tmpdir(), 'claunes-chrome-profile-')))
  file = join(home, 'profiles.json')
})
afterEach(() => rmSync(home, { recursive: true, force: true }))

const store = () => new ProfileStore(file, { env: { CLAUNES_HOME: home } })
const base = { name: 'Test-Chrome', color: '#336699', icon: 'C' }

describe('chromeEnabled on the profile (B6)', () => {
  it('create without the field gives false', () => {
    expect(store().create(base).chromeEnabled).toBe(false)
  })

  it('create with the field keeps it', () => {
    expect(store().create({ ...base, chromeEnabled: true }).chromeEnabled).toBe(true)
  })

  it('a profiles.json written before this slice reads as false', () => {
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
    expect(store().get('old-1')?.chromeEnabled).toBe(false)
  })

  it('update(id, { chromeEnabled: true }) persists and reloads true; an update without it leaves it', () => {
    const s = store()
    const p = s.create(base)
    expect(s.update(p.id, { chromeEnabled: true }).chromeEnabled).toBe(true)
    expect(store().get(p.id)?.chromeEnabled).toBe(true)
    s.update(p.id, { name: 'Test-Renamed' })
    expect(store().get(p.id)?.chromeEnabled).toBe(true)
    s.update(p.id, { chromeEnabled: false })
    expect(store().get(p.id)?.chromeEnabled).toBe(false)
  })
})

describe('parseNewProfile and chromeEnabled (B6)', () => {
  it('refuses a non-boolean', () => {
    expect(() => parseNewProfile({ chromeEnabled: 'yes' }, true)).toThrow(new ProfileError('"chromeEnabled" must be true or false.'))
  })
  it('keeps a boolean', () => {
    expect(parseNewProfile({ chromeEnabled: true }, true)).toEqual({ chromeEnabled: true })
    expect(parseNewProfile({ chromeEnabled: false }, true)).toEqual({ chromeEnabled: false })
  })
})
