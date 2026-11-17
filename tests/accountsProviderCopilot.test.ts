import { existsSync, mkdtempSync, readdirSync, realpathSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createAccountsApi } from '../src/main/profiles/accountsApi'
import { deleteAccount } from '../src/main/profiles/delete'
import { ProfileStore } from '../src/main/profiles/store'
import { COPILOT_CHATS_NOT_YET, COPILOT_SESSIONS_NOT_YET, COPILOT_TAG, isCopilotAccount } from '../src/shared/provider'

// Slice 70a, B1, B2, B8: a Copilot account and a profile that moves to or from it. Temp CLAUNES_HOME only; nothing starts.
let home: string
let env: NodeJS.ProcessEnv
let file: string

beforeEach(() => {
  home = realpathSync(mkdtempSync(join(tmpdir(), 'claunes-copilot-provider-')))
  env = { CLAUNES_HOME: home }
  file = join(home, 'profiles.json')
})
afterEach(() => rmSync(home, { recursive: true, force: true }))

const store = () => new ProfileStore(file, { env, sourceDir: join(home, 'fake-dot-claude') })
const base = { color: '#336699', icon: 'A' }

describe('a Copilot account (B1)', () => {
  it('has the Copilot home as config dir, made empty', () => {
    const a = store().createAccount({ label: 'Test-Copilot', provider: 'copilot' })
    expect(a.provider).toBe('copilot')
    expect(a.configDir).toBe(join(home, 'accounts', a.id, 'copilot'))
    expect(existsSync(a.configDir)).toBe(true)
    expect(readdirSync(a.configDir)).toEqual([])
    expect(isCopilotAccount(a)).toBe(true)
  })

  it('has its tag and the two refusal texts', () => {
    expect(COPILOT_TAG).toBe('Copilot')
    expect(COPILOT_SESSIONS_NOT_YET).toBe('Copilot sessions are not available yet.')
    expect(COPILOT_CHATS_NOT_YET).toBe('Copilot chats are not available yet.')
    expect(isCopilotAccount({ provider: 'codex' })).toBe(false)
    expect(isCopilotAccount({})).toBe(false)
  })

  it('the account API creates one, refuses an unknown type, and never changes the provider', async () => {
    const s = store()
    const api = createAccountsApi({ store: s, auth: () => ({}) as never, isBusy: () => false, trash: async () => undefined, mcpServers: () => [], env })
    const created = await api.create({ label: 'Test-X', provider: 'copilot' })
    expect(created.provider).toBe('copilot')
    await expect(api.create({ label: 'Test-Z', provider: 'gh' } as never)).rejects.toThrow('Unknown account type.')
    const updated = await api.update(created.id, { label: 'Y', provider: 'claude' } as never)
    expect(updated.provider).toBe('copilot')
    expect(updated.label).toBe('Y')
  })
})

describe('a profile that moves to or from Copilot (B2)', () => {
  it('moving a Claude profile to Copilot resets model and mode (the Copilot mode starts at ask, slice 74b) and keeps everything else', () => {
    const s = store()
    const claude = s.createAccount({ label: 'Test-Claude' })
    const copilot = s.createAccount({ label: 'Test-Copilot', provider: 'copilot' })
    const p = s.create({ ...base, name: 'Test-P', accountId: claude.id, defaultModel: 'opus', defaultPermissionMode: 'plan', sharedItems: ['skills'], mcpServerNames: ['files'], telemetryEnabled: false, chromeEnabled: true })
    const moved = s.update(p.id, { accountId: copilot.id })
    expect(moved.defaultModel).toBeNull()
    expect(moved.defaultPermissionMode).toBe('default')
    expect(moved).toMatchObject({ name: 'Test-P', color: '#336699', icon: 'A', sharedItems: ['skills'], mcpServerNames: ['files'], telemetryEnabled: false, chromeEnabled: true })
  })

  it('a Codex profile moved to Copilot loses its Codex fields', () => {
    const s = store()
    const codex = s.createAccount({ label: 'Test-Codex', provider: 'codex' })
    const copilot = s.createAccount({ label: 'Test-Copilot', provider: 'copilot' })
    const p = s.create({ ...base, name: 'Test-P', accountId: codex.id, defaultModel: 'gpt-x', defaultCodexMode: 'plan', defaultEffort: 'high' })
    expect(p.defaultCodexMode).toBe('plan')
    const moved = s.update(p.id, { accountId: copilot.id })
    expect(moved.defaultModel).toBeNull()
    expect(moved.defaultCodexMode).toBeUndefined()
    expect(moved.defaultEffort).toBeNull() // slice 74b (B11.4): Copilot has an effort of its own, starting at the model's default
    expect(moved.defaultCopilotMode).toBe('ask')
    expect(moved.defaultPermissionMode).toBe('default')
  })

  it('on a Copilot account the Claude permission mode stays default; the model is stored (slice 74b, P9)', () => {
    const s = store()
    const copilot = s.createAccount({ label: 'Test-Copilot', provider: 'copilot' })
    const p = s.create({ ...base, name: 'Test-P', accountId: copilot.id, defaultModel: 'gpt-x', defaultPermissionMode: 'plan' })
    expect(p.defaultModel).toBe('gpt-x')
    expect(p.defaultPermissionMode).toBe('default')
    const same = s.update(p.id, { defaultModel: 'gpt-y', defaultPermissionMode: 'plan' })
    expect(same.defaultModel).toBe('gpt-y')
    expect(same.defaultPermissionMode).toBe('default')
  })

  it('moving from Copilot to Claude takes the values the update names, to Codex the Codex start', () => {
    const s = store()
    const claude = s.createAccount({ label: 'Test-Claude' })
    const codex = s.createAccount({ label: 'Test-Codex', provider: 'codex' })
    const copilot = s.createAccount({ label: 'Test-Copilot', provider: 'copilot' })
    const p = s.create({ ...base, name: 'Test-P', accountId: copilot.id })
    const toClaude = s.update(p.id, { accountId: claude.id, defaultModel: 'opus' })
    expect(toClaude.defaultModel).toBe('opus')
    expect(toClaude.defaultPermissionMode).toBe('default')
    const q = s.create({ ...base, name: 'Test-Q', accountId: copilot.id })
    const toCodex = s.update(q.id, { accountId: codex.id })
    expect(toCodex.defaultModel).toBeNull()
    expect(toCodex.defaultEffort).toBeNull()
    expect(toCodex.defaultCodexMode).toBe('workspace')
  })
})

describe('deleting a Copilot account (B8)', () => {
  it('moves the whole accounts/<id> folder to the Trash in one move', async () => {
    const s = store()
    const a = s.createAccount({ label: 'Test-Copilot', provider: 'copilot' })
    const trash = vi.fn(async () => undefined)
    await deleteAccount(a.id, { store: s, isBusy: () => false, trash, env })
    expect(trash).toHaveBeenCalledTimes(1)
    expect(trash).toHaveBeenCalledWith(join(home, 'accounts', a.id))
    expect(s.getAccount(a.id)).toBeUndefined()
  })
})
