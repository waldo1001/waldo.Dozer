import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { deleteAccount, deleteProfile } from '../src/main/profiles/delete'
import { ProfileError, ProfileStore } from '../src/main/profiles/store'

let home: string
let env: NodeJS.ProcessEnv
let store: ProfileStore
const trashed: string[] = []
const trash = async (p: string) => {
  trashed.push(p)
}

beforeEach(() => {
  home = realpathSync(mkdtempSync(join(tmpdir(), 'claunes-delete-')))
  env = { CLAUNES_HOME: home }
  store = new ProfileStore(join(home, 'profiles.json'), { env, sourceDir: join(home, 'fake-dot-claude') })
  trashed.length = 0
})
afterEach(() => rmSync(home, { recursive: true, force: true }))

const profileDeps = (busy = false) => ({ store, isBusy: () => busy, trash, env })
const accountDeps = (busy = false) => ({ store, isBusy: () => busy, trash, env })

describe('deleteAccount (decision 62)', () => {
  it('refuses while a live profile is attached and names it', async () => {
    const a = store.createAccount({ label: 'Test-Acc' })
    store.create({ name: 'Test-A', color: '#336699', icon: 'A', accountId: a.id })
    await expect(deleteAccount(a.id, accountDeps())).rejects.toThrow(/Test-A/)
    expect(trashed).toEqual([])
    expect(store.getAccount(a.id)).toBeDefined()
  })

  it('refuses while a session of the account runs', async () => {
    const a = store.createAccount({ label: 'Test-Acc' })
    await expect(deleteAccount(a.id, accountDeps(true))).rejects.toThrow(/session/i)
    expect(trashed).toEqual([])
    expect(store.getAccount(a.id)).toBeDefined()
  })

  it('refuses an unknown account', async () => {
    await expect(deleteAccount('nope', accountDeps())).rejects.toThrow(ProfileError)
  })

  it('moves the account folder (login and transcripts included) to the Trash and marks it deleted', async () => {
    const a = store.createAccount({ label: 'Test-Acc' })
    writeFileSync(join(a.configDir, '.claude.json'), '{}')
    await deleteAccount(a.id, accountDeps())
    expect(trashed).toEqual([join(home, 'accounts', a.id)])
    expect(store.getAccount(a.id)).toBeUndefined()
  })

  it('a profile that is already deleted no longer blocks it', async () => {
    const a = store.createAccount({ label: 'Test-Acc' })
    const p = store.create({ name: 'Test-A', color: '#336699', icon: 'A', accountId: a.id })
    store.markDeleted(p.id)
    await deleteAccount(a.id, accountDeps())
    expect(store.getAccount(a.id)).toBeUndefined()
  })

  it('keeps the account when the trash fails', async () => {
    const a = store.createAccount({ label: 'Test-Acc' })
    await expect(
      deleteAccount(a.id, {
        ...accountDeps(),
        trash: async () => {
          throw new Error('no trash')
        }
      })
    ).rejects.toThrow('no trash')
    expect(store.getAccount(a.id)).toBeDefined()
  })

  it('a migrated account (config dir under profiles/<id>/claude) moves only that config dir', async () => {
    const dir = join(home, 'profiles', 'old', 'claude')
    mkdirSync(dir, { recursive: true })
    writeFileSync(join(home, 'profiles.json'), JSON.stringify({ version: 1, profiles: [{ id: 'old', name: 'Test-Old', color: '#336699', icon: 'O', configDir: dir, isDefault: false, shareFromId: null, sharedItems: [], defaultModel: null, defaultPermissionMode: 'default', telemetryEnabled: true, lastAccountEmail: null, lastAuthState: 'unknown', lastAuthCheckedAt: null, createdAt: '2026-11-05T00:00:00.000Z', deletedAt: null }] }))
    const migrated = new ProfileStore(join(home, 'profiles.json'), { env })
    migrated.markDeleted('old')
    await deleteAccount('old', { store: migrated, isBusy: () => false, trash, env })
    expect(trashed).toEqual([dir])
  })

  it('a migrated account also moves accounts/<id> (the MCP servers file of slice 19b) when that folder exists', async () => {
    const dir = join(home, 'profiles', 'old', 'claude')
    mkdirSync(dir, { recursive: true })
    mkdirSync(join(home, 'accounts', 'old'), { recursive: true })
    writeFileSync(join(home, 'accounts', 'old', 'mcp-servers.json'), '{}')
    writeFileSync(join(home, 'profiles.json'), JSON.stringify({ version: 1, profiles: [{ id: 'old', name: 'Test-Old', color: '#336699', icon: 'O', configDir: dir, isDefault: false, shareFromId: null, sharedItems: [], defaultModel: null, defaultPermissionMode: 'default', telemetryEnabled: true, lastAccountEmail: null, lastAuthState: 'unknown', lastAuthCheckedAt: null, createdAt: '2026-11-05T00:00:00.000Z', deletedAt: null }] }))
    const migrated = new ProfileStore(join(home, 'profiles.json'), { env })
    migrated.markDeleted('old')
    await deleteAccount('old', { store: migrated, isBusy: () => false, trash, env })
    expect(trashed).toEqual([dir, join(home, 'accounts', 'old')])
    expect(migrated.getAccount('old')).toBeUndefined()
  })

  it('a normal account moves accounts/<id> once: the MCP servers file goes with it, secrets included', async () => {
    const a = store.createAccount({ label: 'Test-Acc' })
    writeFileSync(join(home, 'accounts', a.id, 'mcp-servers.json'), '{}')
    await deleteAccount(a.id, accountDeps())
    expect(trashed).toEqual([join(home, 'accounts', a.id)])
  })

  it('refuses a config dir outside the Claunes home', async () => {
    const a = store.createAccount({ label: 'Test-Acc' })
    ;(store as unknown as { data: { accounts: Array<{ configDir: string }> } }).data.accounts[0]!.configDir = join(tmpdir(), 'somewhere-real')
    await expect(deleteAccount(a.id, accountDeps())).rejects.toThrow(/outside/i)
    expect(trashed).toEqual([])
  })
})

describe('deleteProfile (decision 19, after 62)', () => {
  it('refuses a busy profile and an unknown one', async () => {
    const p = store.create({ name: 'Test-A', color: '#336699', icon: 'A' })
    await expect(deleteProfile(p.id, profileDeps(true))).rejects.toThrow(/session/i)
    await expect(deleteProfile('nope', profileDeps())).rejects.toThrow(ProfileError)
    expect(trashed).toEqual([])
    expect(store.get(p.id)).toBeDefined()
  })

  it('moves profiles/<id> (the injected setup, slice 14b) to the Trash when it exists and marks the profile deleted', async () => {
    const a = store.createAccount({ label: 'Test-Acc' })
    const p = store.create({ name: 'Test-A', color: '#336699', icon: 'A', accountId: a.id })
    mkdirSync(join(home, 'profiles', p.id, 'setup'), { recursive: true })
    await deleteProfile(p.id, profileDeps())
    expect(trashed).toEqual([join(home, 'profiles', p.id)])
    expect(store.get(p.id)).toBeUndefined()
    // the account and its login stay
    expect(store.getAccount(a.id)).toBeDefined()
    expect(existsSync(a.configDir)).toBe(true)
  })

  it('a profile delete leaves accounts/<id> (and its MCP servers file) alone', async () => {
    const a = store.createAccount({ label: 'Test-Acc' })
    const p = store.create({ name: 'Test-A', color: '#336699', icon: 'A', accountId: a.id })
    writeFileSync(join(home, 'accounts', a.id, 'mcp-servers.json'), '{}')
    mkdirSync(join(home, 'profiles', p.id, 'setup'), { recursive: true })
    await deleteProfile(p.id, profileDeps())
    expect(trashed).toEqual([join(home, 'profiles', p.id)])
    expect(existsSync(join(home, 'accounts', a.id, 'mcp-servers.json'))).toBe(true)
  })

  it('with no setup folder yet, nothing is moved', async () => {
    const p = store.create({ name: 'Test-A', color: '#336699', icon: 'A' })
    await deleteProfile(p.id, profileDeps())
    expect(trashed).toEqual([])
    expect(store.get(p.id)).toBeUndefined()
  })

  it('a migrated profile folder still holds the account config dir: only the other entries move, the login stays', async () => {
    const dir = join(home, 'profiles', 'old', 'claude')
    mkdirSync(dir, { recursive: true })
    writeFileSync(join(dir, '.credentials.json'), 'LOGIN')
    mkdirSync(join(home, 'profiles', 'old', 'setup'), { recursive: true })
    writeFileSync(join(home, 'profiles.json'), JSON.stringify({ version: 1, profiles: [{ id: 'old', name: 'Test-Old', color: '#336699', icon: 'O', configDir: dir, isDefault: false, shareFromId: null, sharedItems: [], defaultModel: null, defaultPermissionMode: 'default', telemetryEnabled: true, lastAccountEmail: null, lastAuthState: 'unknown', lastAuthCheckedAt: null, createdAt: '2026-11-05T00:00:00.000Z', deletedAt: null }] }))
    const migrated = new ProfileStore(join(home, 'profiles.json'), { env })
    await deleteProfile('old', { store: migrated, isBusy: () => false, trash, env })
    expect(trashed).toEqual([join(home, 'profiles', 'old', 'setup')])
    expect(readFileSync(join(dir, '.credentials.json'), 'utf8')).toBe('LOGIN')
    expect(migrated.get('old')).toBeUndefined()
    expect(migrated.getAccount('old')).toBeDefined()
  })

  it('keeps the profile when the trash fails', async () => {
    const p = store.create({ name: 'Test-A', color: '#336699', icon: 'A' })
    mkdirSync(join(home, 'profiles', p.id), { recursive: true })
    await expect(deleteProfile(p.id, { ...profileDeps(), trash: async () => { throw new Error('no trash') } })).rejects.toThrow('no trash')
    expect(store.get(p.id)).toBeDefined()
  })
})
