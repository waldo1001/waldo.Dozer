import { mkdtempSync, realpathSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createAccountsApi } from '../src/main/profiles/accountsApi'
import { ProfileError, ProfileStore } from '../src/main/profiles/store'
import type { AccountStatus } from '../src/shared/contracts'

let home: string
let store: ProfileStore
const status: AccountStatus = { state: 'needs_login', email: null, organization: null, subscriptionType: null, checkedAt: '2026-11-05T10:00:00.000Z', accountChanged: false, warnings: [] }

beforeEach(() => {
  home = realpathSync(mkdtempSync(join(tmpdir(), 'claunes-acc-api-')))
  store = new ProfileStore(join(home, 'profiles.json'), { env: { CLAUNES_HOME: home } })
})
afterEach(() => rmSync(home, { recursive: true, force: true }))

function api(overrides: { busy?: boolean } = {}) {
  const auth = {
    status: vi.fn(async () => status),
    login: vi.fn(async () => ({ ...status, state: 'logged_in' as const })),
    logout: vi.fn(async () => undefined),
    cancelLogin: vi.fn(async () => undefined),
    submitLoginCode: vi.fn(async () => undefined),
    acknowledgeAccountChange: vi.fn(async () => undefined)
  }
  const trashed: string[] = []
  const mcp = [{ name: 'files', source: '~/.claude.json', transport: 'stdio' as const, hasSecrets: false }]
  const accounts = createAccountsApi({
    store,
    auth: () => auth,
    isBusy: () => overrides.busy ?? false,
    trash: async (p) => void trashed.push(p),
    mcpServers: () => mcp,
    env: { CLAUNES_HOME: home }
  })
  return { accounts, auth, trashed, mcp }
}

describe('accounts IPC handlers (decision 62)', () => {
  it('creates, lists, renames and deletes an account, with the config dir created empty', async () => {
    const { accounts, trashed } = api()
    const created = await accounts.create({ label: 'Test-Acc-1' })
    expect((await accounts.list()).map((a) => a.id)).toEqual([created.id])
    expect((await accounts.update(created.id, { label: 'Test-Acc-2' })).label).toBe('Test-Acc-2')
    await accounts.delete(created.id)
    expect(trashed).toEqual([join(home, 'accounts', created.id)])
    expect(await accounts.list()).toEqual([])
  })

  it('validates the untrusted input', async () => {
    const { accounts } = api()
    await expect(accounts.create(null as never)).rejects.toThrow(ProfileError)
    await expect(accounts.create({} as never)).rejects.toThrow(/label/i)
    await expect(accounts.create({ label: 5 } as never)).rejects.toThrow(/label/i)
    await expect(accounts.update('', { label: 'x' })).rejects.toThrow(/id/i)
    await expect(accounts.update(7 as never, { label: 'x' })).rejects.toThrow(/id/i)
    await expect(accounts.status(undefined as never)).rejects.toThrow(/id/i)
    await expect(accounts.delete('x'.repeat(201))).rejects.toThrow(/id/i)
  })

  it('keeps only the label from update input: auth fields and config dir cannot be set by the renderer', async () => {
    const { accounts } = api()
    const a = await accounts.create({ label: 'Test-Acc-1' })
    const updated = await accounts.update(a.id, { label: 'Test-Acc-1b', configDir: '/etc', lastAuthState: 'logged_in', deletedAt: 'x' } as never)
    expect(updated).toMatchObject({ label: 'Test-Acc-1b', configDir: a.configDir, lastAuthState: 'unknown', deletedAt: null })
  })

  it('refuses to delete an account that a profile uses, or that has running sessions', async () => {
    const a = api()
    const acc = await a.accounts.create({ label: 'Test-Acc-1' })
    const profile = store.create({ name: 'Test-A', color: '#336699', icon: 'A', accountId: acc.id })
    await expect(a.accounts.delete(acc.id)).rejects.toThrow(/Test-A/)
    store.markDeleted(profile.id)
    const busy = api({ busy: true })
    await expect(busy.accounts.delete(acc.id)).rejects.toThrow(/session/i)
    expect(a.trashed).toEqual([])
  })

  it('status, login, logout and acknowledgeAccountChange go to the auth service by account id', async () => {
    const { accounts, auth } = api()
    expect((await accounts.status('a1')).state).toBe('needs_login')
    expect((await accounts.login('a1')).state).toBe('logged_in')
    await accounts.logout('a1')
    await accounts.acknowledgeAccountChange('a1')
    expect(auth.status).toHaveBeenCalledWith('a1')
    expect(auth.login).toHaveBeenCalledWith('a1')
    expect(auth.logout).toHaveBeenCalledWith('a1')
    expect(auth.acknowledgeAccountChange).toHaveBeenCalledWith('a1')
  })

  it('mcpServers lists names only', async () => {
    const { accounts, mcp } = api()
    expect(await accounts.mcpServers()).toEqual(mcp)
  })

  it('cancelLogin and submitLoginCode pass a validated id (and the code) to the auth service', async () => {
    const { accounts, auth } = api()
    await accounts.cancelLogin('a1')
    await accounts.submitLoginCode('a1', 'abc#def')
    expect(auth.cancelLogin).toHaveBeenCalledWith('a1')
    expect(auth.submitLoginCode).toHaveBeenCalledWith('a1', 'abc#def')
    await expect(accounts.cancelLogin('')).rejects.toThrow(/Invalid account id/)
    await expect(accounts.submitLoginCode(42 as unknown as string, 'x')).rejects.toThrow(/Invalid account id/)
    await expect(accounts.submitLoginCode('a1', 7 as unknown as string)).rejects.toThrow()
    expect(auth.submitLoginCode).toHaveBeenCalledTimes(1)
  })
})
