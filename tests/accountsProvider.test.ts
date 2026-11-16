import { existsSync, mkdtempSync, readdirSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createAccountsApi } from '../src/main/profiles/accountsApi'
import { deleteAccount } from '../src/main/profiles/delete'
import { ProfileStore } from '../src/main/profiles/store'
import { isCodexAccount, providerOf } from '../src/shared/provider'

// Slice 66a, B1, B2, B8: the provider of an account. Temp CLAUNES_HOME only; nothing starts.
let home: string
let env: NodeJS.ProcessEnv
let file: string

beforeEach(() => {
  home = realpathSync(mkdtempSync(join(tmpdir(), 'claunes-provider-')))
  env = { CLAUNES_HOME: home }
  file = join(home, 'profiles.json')
})
afterEach(() => rmSync(home, { recursive: true, force: true }))

const store = () => new ProfileStore(file, { env, sourceDir: join(home, 'fake-dot-claude') })
const base = { color: '#336699', icon: 'A' }

describe('the provider of an account (B1)', () => {
  it('a Codex account has its Codex home as config dir, made empty', () => {
    const a = store().createAccount({ label: 'Test-Codex', provider: 'codex' })
    expect(a.provider).toBe('codex')
    expect(a.configDir).toBe(join(home, 'accounts', a.id, 'codex'))
    expect(existsSync(a.configDir)).toBe(true)
    expect(readdirSync(a.configDir)).toEqual([])
  })

  it('a Claude account is stored with provider claude and its claude config dir', () => {
    const a = store().createAccount({ label: 'Test-Claude' })
    expect(a.provider).toBe('claude')
    expect(a.configDir).toBe(join(home, 'accounts', a.id, 'claude'))
  })

  it('an account stored without a provider is a Claude account', () => {
    const id = '11111111-1111-4111-8111-111111111111'
    writeFileSync(
      file,
      JSON.stringify({
        version: 2,
        accounts: [{ id, label: 'Test-Old', configDir: join(home, 'accounts', id, 'claude'), lastAccountEmail: null, lastAuthState: 'unknown', lastAuthCheckedAt: null, createdAt: '2026-11-05T10:00:00.000Z', deletedAt: null }],
        profiles: []
      })
    )
    const account = store().getAccount(id)!
    expect(account.provider).toBeUndefined()
    expect(providerOf(account)).toBe('claude')
    expect(isCodexAccount(account)).toBe(false)
  })

  it('the account API refuses an unknown type, and never changes the provider of an account', async () => {
    const s = store()
    const api = createAccountsApi({ store: s, auth: () => ({}) as never, isBusy: () => false, trash: async () => undefined, mcpServers: () => [], env })
    await expect(api.create({ label: 'Test-X', provider: 'gpt' } as never)).rejects.toThrow('Unknown account type.')
    const claude = await api.create({ label: 'Test-Y0' })
    const updated = await api.update(claude.id, { label: 'Test-Y', provider: 'codex' } as never)
    expect(updated.provider).toBe('claude')
    expect(updated.label).toBe('Test-Y')
    const codex = await api.create({ label: 'Test-C', provider: 'codex' })
    expect(codex.provider).toBe('codex')
  })
})

describe('a profile that moves between providers (B2)', () => {
  it('moving to a Codex account resets the model and the mode and keeps everything else', () => {
    const s = store()
    const claude = s.createAccount({ label: 'Test-Claude' })
    const codex = s.createAccount({ label: 'Test-Codex', provider: 'codex' })
    const p = s.create({ ...base, name: 'Test-P', accountId: claude.id, defaultModel: 'opus', defaultPermissionMode: 'plan', sharedItems: ['skills'], mcpServerNames: ['files'], telemetryEnabled: false, chromeEnabled: true })
    const moved = s.update(p.id, { accountId: codex.id })
    expect(moved.defaultModel).toBeNull()
    expect(moved.defaultPermissionMode).toBe('default')
    expect(moved).toMatchObject({ name: 'Test-P', color: '#336699', icon: 'A', sharedItems: ['skills'], mcpServerNames: ['files'], telemetryEnabled: false, chromeEnabled: true })
  })

  it('on a Codex account the Claude mode stays default and the model is kept (slice 68b, B13); moving back to Claude takes the model the update names', () => {
    const s = store()
    const claude = s.createAccount({ label: 'Test-Claude' })
    const codex = s.createAccount({ label: 'Test-Codex', provider: 'codex' })
    const p = s.create({ ...base, name: 'Test-P', accountId: codex.id, defaultModel: 'opus', defaultPermissionMode: 'plan' })
    expect(p.defaultModel).toBe('opus')
    expect(p.defaultPermissionMode).toBe('default')
    const same = s.update(p.id, { defaultModel: 'gpt-x', defaultPermissionMode: 'plan' })
    expect(same.defaultModel).toBe('gpt-x')
    expect(same.defaultPermissionMode).toBe('default')
    const back = s.update(p.id, { accountId: claude.id, defaultModel: 'opus' })
    expect(back.defaultModel).toBe('opus')
    expect(back.defaultPermissionMode).toBe('default')
  })

  it('moving from Codex to Claude with no model named resets both', () => {
    const s = store()
    const claude = s.createAccount({ label: 'Test-Claude' })
    const codex = s.createAccount({ label: 'Test-Codex', provider: 'codex' })
    const p = s.create({ ...base, name: 'Test-P', accountId: codex.id })
    const back = s.update(p.id, { accountId: claude.id })
    expect(back.defaultModel).toBeNull()
    expect(back.defaultPermissionMode).toBe('default')
  })
})

describe('deleting a Codex account (B8)', () => {
  it('moves the whole accounts/<id> folder to the Trash in one move', async () => {
    const s = store()
    const a = s.createAccount({ label: 'Test-Codex', provider: 'codex' })
    const trash = vi.fn(async () => undefined)
    await deleteAccount(a.id, { store: s, isBusy: () => false, trash, env })
    expect(trash).toHaveBeenCalledTimes(1)
    expect(trash).toHaveBeenCalledWith(join(home, 'accounts', a.id))
    expect(s.getAccount(a.id)).toBeUndefined()
  })
})
