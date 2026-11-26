import { existsSync, mkdtempSync, readFileSync, readdirSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { ProfileError, ProfileStore } from '../src/main/profiles/store'
import { SHARED_ITEMS } from '../src/shared/contracts'

let home: string
let file: string
let env: NodeJS.ProcessEnv

beforeEach(() => {
  home = realpathSync(mkdtempSync(join(tmpdir(), 'claunes-accounts-')))
  file = join(home, 'profiles.json')
  env = { CLAUNES_HOME: home }
})
afterEach(() => rmSync(home, { recursive: true, force: true }))

const store = (options = {}) => new ProfileStore(file, { env, ...options })
const base = { name: 'Test-A', color: '#336699', icon: 'A' }

describe('accounts (decision 62)', () => {
  it('creates an account with a uuid, an empty config dir under CLAUNES_HOME and unknown auth state', () => {
    const a = store().createAccount({ label: 'Test-Acc-1' })
    expect(a.id).toMatch(/^[0-9a-f-]{36}$/)
    expect(a).toMatchObject({ label: 'Test-Acc-1', configDir: join(home, 'accounts', a.id, 'claude'), lastAuthState: 'unknown', lastAccountEmail: null, deletedAt: null })
    expect(existsSync(a.configDir)).toBe(true)
    expect(readdirSync(a.configDir)).toEqual([])
  })

  it('persists as version 2 and a second store on the file sees the accounts', () => {
    const s = store()
    const a = s.createAccount({ label: 'Test-Acc-1' })
    s.updateAccount(a.id, { label: 'Test-Acc-2', lastAuthState: 'logged_in', lastAccountEmail: 'a@example.com', lastAuthCheckedAt: '2026-11-05T10:00:00.000Z' })
    const doc = JSON.parse(readFileSync(file, 'utf8'))
    expect(doc.version).toBe(2)
    expect(doc.accounts).toHaveLength(1)
    expect(store().getAccount(a.id)).toMatchObject({ label: 'Test-Acc-2', lastAuthState: 'logged_in', lastAccountEmail: 'a@example.com' })
    expect(store().listAccounts().map((x) => x.id)).toEqual([a.id])
  })

  it('rejects empty, too long and duplicate labels (case-insensitive) among live accounts; reuse after delete is fine', () => {
    const s = store()
    const a = s.createAccount({ label: 'Test-Acc-1' })
    expect(() => s.createAccount({ label: '   ' })).toThrow(ProfileError)
    expect(() => s.createAccount({ label: 'x'.repeat(41) })).toThrow(ProfileError)
    expect(() => s.createAccount({ label: 'test-acc-1' })).toThrow(/already/)
    s.markAccountDeleted(a.id)
    expect(() => s.createAccount({ label: 'Test-Acc-1' })).not.toThrow()
    expect(s.listAccounts()).toHaveLength(1)
    expect(s.getAccount(a.id)).toBeUndefined()
  })

  it('keeps the pending account change across a reload; null clears it, undefined leaves it', () => {
    const s = store()
    const a = s.createAccount({ label: 'Test-Acc-1' })
    s.updateAccount(a.id, { pendingAccountChange: { from: 'old@example.com', to: 'new@example.com', since: '2026-11-05T10:00:00.000Z' } })
    s.updateAccount(a.id, { lastAuthState: 'logged_in' })
    expect(store().getAccount(a.id)?.pendingAccountChange).toEqual({ from: 'old@example.com', to: 'new@example.com', since: '2026-11-05T10:00:00.000Z' })
    s.updateAccount(a.id, { pendingAccountChange: null })
    expect(store().getAccount(a.id)?.pendingAccountChange).toBeNull()
  })

  it('refuses to mark an account deleted while a live profile is attached', () => {
    const s = store()
    const a = s.createAccount({ label: 'Test-Acc-1' })
    const p = s.create({ ...base, accountId: a.id })
    expect(() => s.markAccountDeleted(a.id)).toThrow(/Test-A/)
    s.markDeleted(p.id)
    expect(() => s.markAccountDeleted(a.id)).not.toThrow()
  })

  it('writes atomically: a crash while writing leaves the old file intact and rolls memory back', () => {
    const s = store()
    s.createAccount({ label: 'Test-Acc-1' })
    const before = readFileSync(file, 'utf8')
    const crashing = store({
      writeTemp: (path: string, data: string) => {
        writeFileSync(path, data.slice(0, 10))
        throw new Error('simulated crash')
      }
    })
    expect(() => crashing.createAccount({ label: 'Test-Acc-2' })).toThrow('simulated crash')
    expect(readFileSync(file, 'utf8')).toBe(before)
    expect(crashing.listAccounts().map((x) => x.label)).toEqual(['Test-Acc-1'])
  })
})

describe('profiles on accounts (decisions 62 and 63)', () => {
  it('creates an unattached profile with everything shared from ~/.claude by default and no source-only or share-from remnants', () => {
    const p = store().create(base)
    expect(p).toMatchObject({ accountId: null, configDir: '', isDefault: false, shareFromId: null, sessionsAllowed: true, defaultModel: null, defaultPermissionMode: 'default', telemetryEnabled: true, mcpServerNames: [], lastAuthState: 'unknown' })
    expect(p.sharedItems).toEqual([...SHARED_ITEMS])
  })

  it('attaches to a live account; configDir on read is the account config dir and auth fields mirror the account', () => {
    const s = store()
    const a = s.createAccount({ label: 'Test-Acc-1' })
    s.updateAccount(a.id, { lastAuthState: 'logged_in', lastAccountEmail: 'a@example.com' })
    const p = s.create({ ...base, accountId: a.id })
    expect(p.accountId).toBe(a.id)
    expect(p.configDir).toBe(a.configDir)
    expect(p).toMatchObject({ lastAuthState: 'logged_in', lastAccountEmail: 'a@example.com' })
  })

  it('several profiles may share one account', () => {
    const s = store()
    const a = s.createAccount({ label: 'Test-Acc-1' })
    const p1 = s.create({ ...base, accountId: a.id })
    const p2 = s.create({ ...base, name: 'Test-B', accountId: a.id })
    expect(p1.configDir).toBe(p2.configDir)
    expect(s.list().filter((p) => p.accountId === a.id)).toHaveLength(2)
  })

  it('rejects an unknown or deleted account, accepts null to detach', () => {
    const s = store()
    const a = s.createAccount({ label: 'Test-Acc-1' })
    expect(() => s.create({ ...base, accountId: 'nope' })).toThrow(/account/i)
    const p = s.create({ ...base, accountId: a.id })
    expect(s.update(p.id, { accountId: null }).accountId).toBeNull()
    const gone = s.createAccount({ label: 'Gone' })
    s.markAccountDeleted(gone.id)
    expect(() => s.update(p.id, { accountId: gone.id })).toThrow(/account/i)
  })

  it('stores MCP server names as trimmed unique strings and refuses anything else', () => {
    const s = store()
    const p = s.create({ ...base, mcpServerNames: ['alpha', ' beta ', 'alpha'] })
    expect(p.mcpServerNames).toEqual(['alpha', 'beta'])
    expect(() => s.update(p.id, { mcpServerNames: [5 as never] })).toThrow(ProfileError)
    expect(() => s.update(p.id, { mcpServerNames: [''] })).toThrow(ProfileError)
    expect(() => s.update(p.id, { mcpServerNames: ['x'.repeat(201)] })).toThrow(ProfileError)
    expect(s.update(p.id, { mcpServerNames: [] }).mcpServerNames).toEqual([])
  })

  it('ignores shareFromId: sharing always comes from ~/.claude and nothing is stored', () => {
    const s = store()
    const p = s.create({ ...base, shareFromId: 'whatever' })
    expect(p.shareFromId).toBeNull()
    expect(s.update(p.id, { shareFromId: 'other' }).shareFromId).toBeNull()
  })

  it('sourceDir() is the read-only ~/.claude (overridable for tests)', () => {
    expect(store({ sourceDir: join(home, 'fake-dot-claude') }).sourceDir()).toBe(join(home, 'fake-dot-claude'))
    expect(store().sourceDir()).toMatch(/[\\/]\.claude$/)
  })

  it('persists create, update and markDeleted and keeps the old validation rules', () => {
    const s = store()
    const p = s.create(base)
    s.update(p.id, { name: 'Test-B', defaultModel: 'opus' })
    expect(store().get(p.id)).toMatchObject({ name: 'Test-B', defaultModel: 'opus' })
    s.markDeleted(p.id)
    expect(store().list()).toEqual([])
    expect(() => s.create({ ...base, name: '' })).toThrow(ProfileError)
    expect(() => s.create({ ...base, color: 'red' })).toThrow(ProfileError)
    expect(() => s.create({ ...base, icon: 'AB' })).toThrow(ProfileError)
    expect(() => s.create({ ...base, name: 'C', sharedItems: ['.credentials.json' as never] })).toThrow(ProfileError)
    expect(() => s.create({ ...base, name: 'D', defaultPermissionMode: 'yolo' as never })).toThrow(ProfileError)
    s.create({ ...base, name: 'E' })
    expect(() => s.create({ ...base, name: 'e' })).toThrow(/already/)
  })

  it('refuses to start over a corrupt or unknown file instead of overwriting it', () => {
    writeFileSync(file, '{ not json')
    expect(() => store()).toThrow(ProfileError)
    expect(readFileSync(file, 'utf8')).toBe('{ not json')
    writeFileSync(file, JSON.stringify({ version: 9, profiles: [] }))
    expect(() => store()).toThrow(ProfileError)
  })
})
