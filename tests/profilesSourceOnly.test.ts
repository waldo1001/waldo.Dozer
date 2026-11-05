import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { ProfileStore } from '../src/main/profiles/store'
import { isSourceOnly } from '../src/shared/sourceOnly'

let home: string
let file: string
const fakeDefault = () => join(home, 'fake-dot-claude')
beforeEach(() => {
  home = mkdtempSync(join(tmpdir(), 'claunes-source-'))
  file = join(home, 'profiles.json')
})
afterEach(() => rmSync(home, { recursive: true, force: true }))
const store = () => new ProfileStore(file, { env: { CLAUNES_HOME: home } })

/** A profiles.json as written before decision 60: the default profile has an account name, logged in, without sessionsAllowed. */
function writeLegacy(name: string, extra: Record<string, unknown> = {}): string {
  const id = 'legacy-default-id'
  writeFileSync(
    file,
    JSON.stringify({
      version: 1,
      profiles: [
        {
          id, name, color: '#d97757', icon: 'D', configDir: fakeDefault(), isDefault: true, shareFromId: null, sharedItems: [], defaultModel: null,
          defaultPermissionMode: 'default', telemetryEnabled: false, lastAccountEmail: 'waldo@example.com', lastAuthState: 'needs_login',
          lastAuthCheckedAt: '2026-11-05T10:00:00.000Z', createdAt: '2026-11-05T00:00:00.000Z', deletedAt: null, ...extra
        }
      ]
    })
  )
  return id
}

describe('Source-only profile creation (decision 60)', () => {
  it('ensureDefault creates a source-only default profile that is persisted', () => {
    const p = store().ensureDefault(fakeDefault())
    expect(isSourceOnly(p)).toBe(true)
    expect(JSON.parse(readFileSync(file, 'utf8')).profiles[0].sessionsAllowed).toBe(false)
  })

  it('every other profile allows sessions', () => {
    const p = store().create({ name: 'Test-A', color: '#336699', icon: 'A' })
    expect(isSourceOnly(p)).toBe(false)
    expect(p.sessionsAllowed).toBe(true)
  })
})

describe('older default profiles at startup', () => {
  it('keeps the name, icon, color, id and config dir, but goes source-only', () => {
    const id = writeLegacy('Test-Default')
    const p = store().ensureDefault(fakeDefault())
    expect(p).toMatchObject({ id, name: 'Test-Default', icon: 'D', color: '#d97757', configDir: fakeDefault(), isDefault: true, sessionsAllowed: false })
    // persisted: a second store on the same file sees it without running the migration again
    expect(JSON.parse(readFileSync(file, 'utf8')).profiles[0]).toMatchObject({ id, name: 'Test-Default', sessionsAllowed: false })
    expect(store().list()).toHaveLength(1)
  })

  it('forgets the account state the old profile stored', () => {
    writeLegacy('Test-Default', { pendingAccountChange: { from: 'a', to: 'b', since: 'x' } })
    const p = store().ensureDefault(fakeDefault())
    expect(p).toMatchObject({ lastAuthState: 'unknown', lastAccountEmail: null, lastAuthCheckedAt: null, pendingAccountChange: null })
  })

  it('is source-only even before ensureDefault ran: a default profile read from disk never allows sessions', () => {
    writeLegacy('Test-Default')
    expect(isSourceOnly(store().list()[0]!)).toBe(true)
  })

  it('is idempotent', () => {
    writeLegacy('Test-Default')
    const first = store().ensureDefault(fakeDefault())
    const text = readFileSync(file, 'utf8')
    const second = store().ensureDefault(fakeDefault())
    expect(second).toEqual(first)
    expect(readFileSync(file, 'utf8')).toBe(text)
  })

  it('does not collide with another profile already called ~/.claude when it creates the default', () => {
    const s = store()
    s.create({ name: '~/.claude', color: '#336699', icon: 'X' })
    expect(s.ensureDefault(fakeDefault()).name).toBe('~/.claude (default)')
  })

  it('leaves non-default profiles alone', () => {
    writeLegacy('Test-Default')
    const s = store()
    const other = s.create({ name: 'Test-A', color: '#336699', icon: 'A' })
    s.ensureDefault(fakeDefault())
    expect(s.get(other.id)).toMatchObject({ name: 'Test-A', sessionsAllowed: true })
  })
})

describe('sessionsAllowed is not editable', () => {
  it('update ignores it, even when a caller passes it', () => {
    const s = store()
    const d = s.ensureDefault(fakeDefault())
    const after = s.update(d.id, { name: 'Renamed', sessionsAllowed: true } as never)
    expect(after.name).toBe('Renamed')
    expect(isSourceOnly(after)).toBe(true)
    expect(isSourceOnly(store().get(d.id)!)).toBe(true)
  })

  it('create ignores it', () => {
    const p = store().create({ name: 'Test-B', color: '#336699', icon: 'B', sessionsAllowed: false } as never)
    expect(isSourceOnly(p)).toBe(false)
  })
})
