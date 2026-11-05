import { describe, expect, it, vi } from 'vitest'

vi.mock('../src/main/ipc/registry', () => ({ registerGroup: () => undefined }))
vi.mock('../src/main/platform/log', () => ({ log: () => undefined }))

const { parseNewProfile } = await import('../src/main/ipc/profiles')
const { ProfileError } = await import('../src/main/profiles/store')

describe('parseNewProfile (renderer input is untrusted)', () => {
  const ok = { name: 'Test-A', color: '#336699', icon: 'A' }

  it('keeps only the known fields', () => {
    const parsed = parseNewProfile({ ...ok, isDefault: true, configDir: '/Users/x/.claude', deletedAt: 'x' }, false)
    expect(parsed).toEqual(ok)
  })

  it('requires name, color and icon on create but not on update', () => {
    expect(() => parseNewProfile({ name: 'x' }, false)).toThrow(ProfileError)
    expect(parseNewProfile({ name: 'x' }, true)).toEqual({ name: 'x' })
  })

  it('rejects wrong types, unknown items and modes', () => {
    expect(() => parseNewProfile(null, false)).toThrow(ProfileError)
    expect(() => parseNewProfile({ ...ok, name: 5 }, false)).toThrow(ProfileError)
    expect(() => parseNewProfile({ ...ok, sharedItems: ['.credentials.json'] }, false)).toThrow(ProfileError)
    expect(() => parseNewProfile({ ...ok, defaultPermissionMode: 'root' }, false)).toThrow(ProfileError)
    expect(() => parseNewProfile({ ...ok, telemetryEnabled: 'no' }, false)).toThrow(ProfileError)
  })

  it('dedupes shared items', () => {
    expect(parseNewProfile({ ...ok, sharedItems: ['skills', 'skills'] }, false)).toMatchObject({ sharedItems: ['skills'] })
  })
})
