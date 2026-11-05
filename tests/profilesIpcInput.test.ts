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

  it('accepts accountId (an id or null) and mcpServerNames (trimmed, unique) and refuses other types (decisions 62 and 63)', () => {
    expect(parseNewProfile({ ...ok, accountId: 'acc-1', mcpServerNames: ['a', ' a ', 'b'] }, false)).toEqual({ ...ok, accountId: 'acc-1', mcpServerNames: ['a', 'b'] })
    expect(parseNewProfile({ accountId: null }, true)).toEqual({ accountId: null })
    for (const bad of [5, '', 'x'.repeat(201), {}]) expect(() => parseNewProfile({ ...ok, accountId: bad }, false)).toThrow(ProfileError)
    for (const bad of ['a', [5], [''], ['  '], ['x'.repeat(201)], new Array(201).fill('n')]) expect(() => parseNewProfile({ ...ok, mcpServerNames: bad }, false)).toThrow(ProfileError)
  })

  it('reads a shareFromId from an older renderer and drops it: sharing always comes from ~/.claude', () => {
    expect(parseNewProfile({ ...ok, shareFromId: 'some-profile' }, false)).toEqual(ok)
    expect(() => parseNewProfile({ ...ok, shareFromId: 5 }, false)).toThrow(ProfileError)
  })
})

describe('API groups (decisions 62 and 63)', () => {
  it('the auth and mcp groups are gone from the IPC surface; accounts is there', async () => {
    const { API_GROUPS, isApiChannel } = await import('../src/shared/ipc')
    expect(API_GROUPS).toContain('accounts')
    expect(API_GROUPS).not.toContain('auth')
    expect(API_GROUPS).not.toContain('mcp')
    expect(isApiChannel('auth:login')).toBe(false)
    expect(isApiChannel('mcp:sync')).toBe(false)
    expect(isApiChannel('accounts:login')).toBe(true)
  })
})
