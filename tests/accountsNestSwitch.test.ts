import { mkdtempSync, readdirSync, realpathSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createAccountsApi } from '../src/main/profiles/accountsApi'
import { ProfileStore } from '../src/main/profiles/store'

// Slice 100a (B2): accounts.setNestWithoutAsking, stored in profiles.json only.
let home: string
let file: string
let store: ProfileStore
beforeEach(() => {
  home = realpathSync(mkdtempSync(join(tmpdir(), 'claunes-acc-nest-')))
  file = join(home, 'profiles.json')
  store = new ProfileStore(file, { env: { CLAUNES_HOME: home } })
})
afterEach(() => rmSync(home, { recursive: true, force: true }))

const api = () =>
  createAccountsApi({
    store,
    auth: () => ({ status: vi.fn(), login: vi.fn(), logout: vi.fn(), cancelLogin: vi.fn(), submitLoginCode: vi.fn(), acknowledgeAccountChange: vi.fn() }) as never,
    isBusy: () => false,
    trash: async () => undefined,
    mcpServers: () => [],
    env: { CLAUNES_HOME: home }
  })

describe('accounts.setNestWithoutAsking (B2)', () => {
  it('true is returned and stored; a new ProfileStore on the same file reads it back; false stores false', async () => {
    const accounts = api()
    const created = await accounts.create({ label: 'Test-Nest' })
    expect(created.nestWithoutAsking).toBeUndefined()
    const on = await accounts.setNestWithoutAsking(created.id, true)
    expect(on.nestWithoutAsking).toBe(true)
    expect(new ProfileStore(file, { env: { CLAUNES_HOME: home } }).getAccount(created.id)?.nestWithoutAsking).toBe(true)
    const off = await accounts.setNestWithoutAsking(created.id, false)
    expect(off.nestWithoutAsking).toBe(false)
    expect(new ProfileStore(file, { env: { CLAUNES_HOME: home } }).getAccount(created.id)?.nestWithoutAsking).toBe(false)
  })

  it('a value that is not a boolean throws Invalid value; an unknown id throws that the account no longer exists', async () => {
    const accounts = api()
    const created = await accounts.create({ label: 'Test-Nest' })
    await expect(accounts.setNestWithoutAsking(created.id, 'yes' as never)).rejects.toThrow('Invalid value')
    await expect(accounts.setNestWithoutAsking('nope', true)).rejects.toThrow('This account no longer exists.')
  })

  it("the account's config dir holds no new file after the call", async () => {
    const accounts = api()
    const created = await accounts.create({ label: 'Test-Nest' })
    const dirOf = store.getAccount(created.id)!.configDir
    const before = readdirSync(dirOf, { recursive: true })
    await accounts.setNestWithoutAsking(created.id, true)
    expect(readdirSync(dirOf, { recursive: true })).toEqual(before)
  })
})
