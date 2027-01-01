import { mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createAccountsApi } from '../src/main/profiles/accountsApi'
import { ProfileStore } from '../src/main/profiles/store'
import { classOf } from '../src/shared/remoteClasses'

// Slice 262a (B1, T1 to T4): the list of accounts whose sessions may start and message without a card, stored in profiles.json only.
let home: string
let file: string
let store: ProfileStore
beforeEach(() => {
  home = realpathSync(mkdtempSync(join(tmpdir(), 'dozer-acc-allow-')))
  file = join(home, 'profiles.json')
  store = new ProfileStore(file, { env: { DOZER_HOME: home } })
})
afterEach(() => rmSync(home, { recursive: true, force: true }))

const account = (label: string): string => store.createAccount({ label }).id
const reload = (): ProfileStore => new ProfileStore(file, { env: { DOZER_HOME: home } })
const GONE = 'This account no longer exists.'

describe('ProfileStore.setAllowedFrom (B1.2)', () => {
  it('T1: on adds the account once and a reload reads it back; off deletes the field', () => {
    const a = account('Test-A')
    const b = account('Test-B')
    expect(store.setAllowedFrom(a, b, true).allowedFromAccounts).toEqual([b])
    expect(store.setAllowedFrom(a, b, true).allowedFromAccounts).toEqual([b])
    expect(reload().getAccount(a)?.allowedFromAccounts).toEqual([b])
    const off = store.setAllowedFrom(a, b, false)
    expect(off.allowedFromAccounts).toBeUndefined()
    expect(JSON.parse(readFileSync(file, 'utf8')).accounts.find((x: { id: string }) => x.id === a)).not.toHaveProperty('allowedFromAccounts')
    expect(readdirSync(store.getAccount(a)!.configDir, { recursive: true })).toEqual([])
  })

  it('T2: refuses itself, an unknown or deleted account to allow, and an unknown or deleted account to change', () => {
    const a = account('Test-A')
    const b = account('Test-B')
    store.markAccountDeleted(b)
    expect(() => store.setAllowedFrom(a, a, true)).toThrow('An account cannot allow itself.')
    expect(() => store.setAllowedFrom(a, 'nope', true)).toThrow(GONE)
    expect(() => store.setAllowedFrom(a, b, true)).toThrow(GONE)
    expect(() => store.setAllowedFrom('nope', a, true)).toThrow(GONE)
    expect(() => store.setAllowedFrom(b, a, true)).toThrow(GONE)
    expect(store.getAccount(a)?.allowedFromAccounts).toBeUndefined()
  })

  it('T3: a deleted ticked account is dropped at the next save', () => {
    const a = account('Test-A')
    const b = account('Test-B')
    const c = account('Test-C')
    store.setAllowedFrom(a, b, true)
    expect(store.setAllowedFrom(a, c, true).allowedFromAccounts).toEqual([b, c])
    store.markAccountDeleted(c)
    expect(store.setAllowedFrom(a, b, true).allowedFromAccounts).toEqual([b])
    expect(reload().getAccount(a)?.allowedFromAccounts).toEqual([b])
  })
})

describe('accounts.setAllowedFrom (B1.3, B1.4)', () => {
  const api = () =>
    createAccountsApi({
      store,
      auth: () => ({ status: vi.fn(), login: vi.fn(), logout: vi.fn(), cancelLogin: vi.fn(), submitLoginCode: vi.fn(), acknowledgeAccountChange: vi.fn() }) as never,
      isBusy: () => false,
      trash: async () => undefined,
      mcpServers: () => [],
      env: { DOZER_HOME: home }
    })

  it('T4: stores through the handler, refuses a non-boolean and bad ids, and is a forwarded call', async () => {
    const a = account('Test-A')
    const b = account('Test-B')
    await expect(api().setAllowedFrom('a', 'b', 'yes' as never)).rejects.toThrow('Invalid value')
    await expect(api().setAllowedFrom('', b, true)).rejects.toThrow('Invalid account id.')
    await expect(api().setAllowedFrom(a, 7 as never, true)).rejects.toThrow('Invalid account id.')
    expect((await api().setAllowedFrom(a, b, true)).allowedFromAccounts).toEqual([b])
    expect(classOf('accounts:setAllowedFrom')).toBe('forwarded')
  })
})
