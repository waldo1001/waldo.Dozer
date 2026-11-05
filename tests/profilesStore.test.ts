import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { ProfileError, ProfileStore } from '../src/main/profiles/store'

let home: string
let file: string
let env: NodeJS.ProcessEnv
const fakeDefault = () => join(home, 'fake-dot-claude')

beforeEach(() => {
  home = mkdtempSync(join(tmpdir(), 'claunes-profiles-'))
  file = join(home, 'profiles.json')
  env = { CLAUNES_HOME: home }
})
afterEach(() => rmSync(home, { recursive: true, force: true }))

const store = (options = {}) => new ProfileStore(file, { env, ...options })
const base = { name: 'Test-A', color: '#336699', icon: 'A' }

describe('ProfileStore round trip', () => {
  it('creates a profile with generated id, config dir under CLAUNES_HOME and defaults', () => {
    const p = store().create(base)
    expect(p.id).toMatch(/^[0-9a-f-]{36}$/)
    expect(p.configDir).toBe(join(home, 'profiles', p.id, 'claude'))
    expect(p).toMatchObject({ isDefault: false, shareFromId: null, sharedItems: [], defaultModel: null, defaultPermissionMode: 'default', deletedAt: null })
    expect(p.lastAuthState).toBe('unknown')
    expect(Number.isNaN(Date.parse(p.createdAt))).toBe(false)
  })

  it('persists create, update and markDeleted; a second store on the same file sees the same data', () => {
    const a = store()
    const p = a.create(base)
    a.update(p.id, { name: 'Test-B', defaultModel: 'opus' })
    expect(JSON.parse(readFileSync(file, 'utf8'))).toMatchObject({ version: 1 })
    const b = store()
    expect(b.list().map((x) => x.name)).toEqual(['Test-B'])
    expect(b.get(p.id)?.defaultModel).toBe('opus')
    b.markDeleted(p.id)
    expect(store().list()).toEqual([])
    expect(store().get(p.id)).toBeUndefined()
    expect(JSON.parse(readFileSync(file, 'utf8')).profiles[0].deletedAt).not.toBeNull()
  })

  it('writes atomically: a crash while writing the temp file leaves the old file intact', () => {
    const a = store()
    a.create(base)
    const before = readFileSync(file, 'utf8')
    const crashing = store({
      writeTemp: (path: string, data: string) => {
        writeFileSync(path, data.slice(0, 10))
        throw new Error('simulated crash')
      }
    })
    expect(() => crashing.create({ ...base, name: 'Test-C' })).toThrow('simulated crash')
    expect(readFileSync(file, 'utf8')).toBe(before)
    expect(store().list().map((x) => x.name)).toEqual(['Test-A'])
  })

  it('leaves no temp file behind after a successful save and ignores a stale one', () => {
    writeFileSync(file + '.tmp', '{ garbage')
    const a = store()
    a.create(base)
    expect(readdirSync(home).filter((f) => f.endsWith('.tmp'))).toEqual([])
    expect(existsSync(file)).toBe(true)
  })

  it('refuses to start over a corrupt file instead of overwriting it', () => {
    writeFileSync(file, '{ not json')
    expect(() => store()).toThrow(ProfileError)
    expect(readFileSync(file, 'utf8')).toBe('{ not json')
  })

  it('defaults to all shared items when a share-from profile is given and none are listed', () => {
    const s = store()
    const src = s.create(base)
    const p = s.create({ ...base, name: 'Test-B', shareFromId: src.id })
    expect(p.sharedItems).toEqual(['skills', 'agents', 'commands', 'CLAUDE.md', 'plugins', 'settings.json'])
  })
})

describe('ProfileStore auth fields (slice 03)', () => {
  it('stores the three auth fields through update and keeps them across a reload', () => {
    const s = store()
    const p = s.create(base)
    s.update(p.id, { lastAccountEmail: 'a@example.com', lastAuthState: 'logged_in', lastAuthCheckedAt: '2026-11-05T10:00:00.000Z' })
    expect(store().get(p.id)).toMatchObject({ lastAccountEmail: 'a@example.com', lastAuthState: 'logged_in', lastAuthCheckedAt: '2026-11-05T10:00:00.000Z' })
  })

  it('accepts a null email to forget the account', () => {
    const s = store()
    const p = s.create(base)
    s.update(p.id, { lastAccountEmail: 'a@example.com' })
    s.update(p.id, { lastAccountEmail: null })
    expect(s.get(p.id)?.lastAccountEmail).toBeNull()
  })

  it('works for the adopted default profile too, without touching its name', () => {
    const s = store()
    const d = s.ensureDefault(fakeDefault())
    s.update(d.id, { lastAuthState: 'needs_login' })
    expect(s.get(d.id)).toMatchObject({ name: '~/.claude', lastAuthState: 'needs_login' })
  })
})

describe('ProfileStore validation', () => {
  it('rejects bad names', () => {
    const s = store()
    expect(() => s.create({ ...base, name: '' })).toThrow(ProfileError)
    expect(() => s.create({ ...base, name: '   ' })).toThrow(ProfileError)
    expect(() => s.create({ ...base, name: 'x'.repeat(41) })).toThrow(ProfileError)
    expect(() => s.create({ ...base, name: 'x'.repeat(40) })).not.toThrow()
  })

  it('rejects a duplicate name among live profiles but allows reuse after deletion', () => {
    const s = store()
    const a = s.create(base)
    expect(() => s.create({ ...base, name: 'test-a' })).toThrow(/already/)
    s.markDeleted(a.id)
    expect(() => s.create(base)).not.toThrow()
  })

  it('allows keeping the own name on update', () => {
    const s = store()
    const a = s.create(base)
    expect(() => s.update(a.id, { name: 'Test-A', color: '#000000' })).not.toThrow()
  })

  it('rejects bad colors', () => {
    const s = store()
    for (const color of ['red', '#fff', '#12345g', '336699', '#3366991']) {
      expect(() => s.create({ ...base, color })).toThrow(ProfileError)
    }
  })

  it('accepts exactly one grapheme as icon', () => {
    const s = store()
    expect(() => s.create({ ...base, icon: '' })).toThrow(ProfileError)
    expect(() => s.create({ ...base, icon: 'AB' })).toThrow(ProfileError)
    expect(() => s.create({ ...base, name: 'E1', icon: '👩‍💻' })).not.toThrow()
    expect(() => s.create({ ...base, name: 'E2', icon: 'Z' })).not.toThrow()
  })

  it('rejects an unknown, a self and a deleted share-from profile', () => {
    const s = store()
    const a = s.create(base)
    expect(() => s.create({ ...base, name: 'B', shareFromId: 'nope' })).toThrow(ProfileError)
    expect(() => s.update(a.id, { shareFromId: a.id })).toThrow(/itself/)
    const gone = s.create({ ...base, name: 'Gone' })
    s.markDeleted(gone.id)
    expect(() => s.create({ ...base, name: 'C', shareFromId: gone.id })).toThrow(ProfileError)
  })

  it('rejects share chains in both directions', () => {
    const s = store()
    const a = s.create(base)
    const b = s.create({ ...base, name: 'B', shareFromId: a.id, sharedItems: ['skills'] })
    // c would share from b, which itself shares from a
    expect(() => s.create({ ...base, name: 'C', shareFromId: b.id })).toThrow(/chain/i)
    // a would share from d while b shares from a
    const d = s.create({ ...base, name: 'D' })
    expect(() => s.update(a.id, { shareFromId: d.id })).toThrow(/chain/i)
  })

  it('rejects unknown shared items and bad permission modes', () => {
    const s = store()
    const a = s.create(base)
    expect(() => s.create({ ...base, name: 'B', shareFromId: a.id, sharedItems: ['skills', '.credentials.json' as never] })).toThrow(ProfileError)
    expect(() => s.create({ ...base, name: 'C', defaultPermissionMode: 'yolo' as never })).toThrow(ProfileError)
  })
})

describe('ensureDefault (decisions 10 and 60)', () => {
  it('adopts the given default dir once as the source-only ~/.claude profile, with telemetry off', () => {
    const s = store()
    const p = s.ensureDefault(fakeDefault())
    expect(p).toMatchObject({ name: '~/.claude', icon: '~', color: '#8a8a8a', isDefault: true, sessionsAllowed: false, configDir: fakeDefault(), telemetryEnabled: false, shareFromId: null })
    const again = store().ensureDefault(fakeDefault())
    expect(again.id).toBe(p.id)
    expect(store().list()).toHaveLength(1)
  })

  it('does not create a directory for the adopted dir', () => {
    store().ensureDefault(fakeDefault())
    expect(existsSync(fakeDefault())).toBe(false)
  })

  it('does not collide with a user profile already called ~/.claude', () => {
    const s = store()
    s.create({ ...base, name: '~/.claude' })
    const d = s.ensureDefault(fakeDefault())
    expect(d.isDefault).toBe(true)
    expect(d.name).toBe('~/.claude (default)')
  })
})
