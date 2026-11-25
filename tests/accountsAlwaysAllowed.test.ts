import { mkdtempSync, readFileSync, realpathSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createAccountsApi } from '../src/main/profiles/accountsApi'
import { ProfileStore } from '../src/main/profiles/store'

// Slice 111 (B10, B11): the always allowed connector tools of an account, stored in profiles.json only.
let home: string
let file: string
let store: ProfileStore
beforeEach(() => {
  home = realpathSync(mkdtempSync(join(tmpdir(), 'claunes-acc-always-')))
  file = join(home, 'profiles.json')
  store = new ProfileStore(file, { env: { CLAUNES_HOME: home } })
})
afterEach(() => rmSync(home, { recursive: true, force: true }))

const reload = (): ProfileStore => new ProfileStore(file, { env: { CLAUNES_HOME: home } })
const api = () =>
  createAccountsApi({
    store,
    auth: () => ({ status: vi.fn(), login: vi.fn(), logout: vi.fn(), cancelLogin: vi.fn(), submitLoginCode: vi.fn(), acknowledgeAccountChange: vi.fn() }) as never,
    isBusy: () => false,
    trash: async () => undefined,
    mcpServers: () => [],
    env: { CLAUNES_HOME: home }
  })

describe('ProfileStore always allowed tools (B10)', () => {
  it('T16: adds are sorted A-Z, idempotent, and persisted', () => {
    const account = store.createAccount({ label: 'Test-Always' })
    expect(account.alwaysAllowedTools).toBeUndefined()
    store.addAlwaysAllowedTool(account.id, 'mcp__b__x')
    store.addAlwaysAllowedTool(account.id, 'mcp__a__y')
    const after = store.addAlwaysAllowedTool(account.id, 'mcp__b__x')
    expect(after.alwaysAllowedTools).toEqual(['mcp__a__y', 'mcp__b__x'])
    expect(reload().getAccount(account.id)?.alwaysAllowedTools).toEqual(['mcp__a__y', 'mcp__b__x'])
  })

  it('T17: a name that is not a connector tool is refused and the file stays as it was', () => {
    const account = store.createAccount({ label: 'Test-Always' })
    const before = readFileSync(file, 'utf8')
    expect(() => store.addAlwaysAllowedTool(account.id, 'Bash')).toThrow('Only connector tools (mcp__...) can be always allowed.')
    expect(readFileSync(file, 'utf8')).toBe(before)
    expect(store.getAccount(account.id)?.alwaysAllowedTools).toBeUndefined()
  })

  it('T18: the 501st tool is refused', () => {
    const account = store.createAccount({ label: 'Test-Always' })
    for (let i = 0; i < 500; i++) store.addAlwaysAllowedTool(account.id, `mcp__s__t${String(i).padStart(3, '0')}`)
    expect(store.getAccount(account.id)?.alwaysAllowedTools).toHaveLength(500)
    expect(() => store.addAlwaysAllowedTool(account.id, 'mcp__s__one_more')).toThrow('An account can always allow at most 500 tools.')
    expect(store.getAccount(account.id)?.alwaysAllowedTools).toHaveLength(500)
  })

  it('T19: removing the only entry drops the field; removing an absent name changes nothing', () => {
    const account = store.createAccount({ label: 'Test-Always' })
    store.addAlwaysAllowedTool(account.id, 'mcp__a__b')
    const unchanged = store.removeAlwaysAllowedTool(account.id, 'mcp__not__there')
    expect(unchanged.alwaysAllowedTools).toEqual(['mcp__a__b'])
    const removed = store.removeAlwaysAllowedTool(account.id, 'mcp__a__b')
    expect(removed).not.toHaveProperty('alwaysAllowedTools')
    expect(reload().getAccount(account.id)).not.toHaveProperty('alwaysAllowedTools')
    expect(store.removeAlwaysAllowedTool(account.id, 'mcp__a__b')).not.toHaveProperty('alwaysAllowedTools')
  })

  it('an unknown account says it no longer exists', () => {
    expect(() => store.addAlwaysAllowedTool('nope', 'mcp__a__b')).toThrow('This account no longer exists.')
    expect(() => store.removeAlwaysAllowedTool('nope', 'mcp__a__b')).toThrow('This account no longer exists.')
  })
})

describe('accounts.removeAlwaysAllowedTool (B11)', () => {
  it('removes through the api and returns the account', async () => {
    const accounts = api()
    const created = await accounts.create({ label: 'Test-Always' })
    store.addAlwaysAllowedTool(created.id, 'mcp__a__b')
    store.addAlwaysAllowedTool(created.id, 'mcp__a__c')
    const next = await accounts.removeAlwaysAllowedTool(created.id, 'mcp__a__b')
    expect(next.alwaysAllowedTools).toEqual(['mcp__a__c'])
  })

  it('T20: a tool name that is not a string throws Invalid tool name', async () => {
    const accounts = api()
    const created = await accounts.create({ label: 'Test-Always' })
    await expect(accounts.removeAlwaysAllowedTool(created.id, 42 as never)).rejects.toThrow('Invalid tool name')
  })
})
