import { mkdtempSync, readFileSync, realpathSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ProfileStore } from '../src/main/profiles/store'
import { SHARED_ITEMS, type LocalEndpoint } from '../src/shared/contracts'

// Slice 186b, B6.1 and B6.2: the defaults of a profile on a local model account. Temp CLAUNES_HOME only.
vi.mock('../src/main/platform/log', () => ({ log: vi.fn() }))
vi.mock('../src/main/ipc/registry', () => ({ registerGroup: () => undefined }))
const { parseNewProfile } = await import('../src/main/ipc/profiles')
let home: string
let env: NodeJS.ProcessEnv
let file: string
beforeEach(() => {
  home = realpathSync(mkdtempSync(join(tmpdir(), 'claunes-local-defaults-')))
  env = { CLAUNES_HOME: home }
  file = join(home, 'profiles.json')
})
afterEach(() => rmSync(home, { recursive: true, force: true }))

const store = () => new ProfileStore(file, { env, sourceDir: join(home, 'fake-dot-claude') })
const local: LocalEndpoint = { baseUrl: 'http://127.0.0.1:11500', model: 'test-tools:1b', token: 'ollama', contextWindow: 65536 }
const base = { name: 'Test-Profile', color: '#d97757', icon: 'T' }

describe('ProfileStore.create on a local account (B6.1, B6.2)', () => {
  it('starts lean: no shared items, no servers, no browser, no Claunes tools', () => {
    const s = store()
    const account = s.createAccount({ label: 'Test-Local', provider: 'local', local })
    const profile = s.create({ ...base, accountId: account.id })
    expect(profile.sharedItems).toEqual([])
    expect(profile.mcpServerNames).toEqual([])
    expect(profile.browserMode).toBe('no')
    expect(profile.claunesTools).toBe(false)
  })

  it('keeps what the form sends: the user may switch Claunes tools, a shared item or the browser on', () => {
    const s = store()
    const account = s.createAccount({ label: 'Test-Local', provider: 'local', local })
    const profile = s.create({ ...base, accountId: account.id, claunesTools: true, sharedItems: ['skills'], browserMode: 'standard' })
    expect(profile.claunesTools).toBe(true)
    expect(profile.sharedItems).toEqual(['skills'])
    expect(profile.browserMode).toBe('standard')
  })

  it('a profile on a Claude account is unchanged: all six items, standard browser, no claunesTools field', () => {
    const s = store()
    const account = s.createAccount({ label: 'Test-Claude' })
    const profile = s.create({ ...base, accountId: account.id })
    expect(profile.sharedItems).toEqual([...SHARED_ITEMS])
    expect(profile.browserMode).toBe('standard')
    expect('claunesTools' in profile).toBe(false)
  })

  it('claunesTools survives a reload from profiles.json', () => {
    const s = store()
    const account = s.createAccount({ label: 'Test-Local', provider: 'local', local })
    const profile = s.create({ ...base, accountId: account.id })
    expect(store().get(profile.id)?.claunesTools).toBe(false)
    expect(JSON.parse(readFileSync(file, 'utf8')).profiles[0].claunesTools).toBe(false)
  })
})

describe('ProfileStore.update across providers (B6.1, B6.2)', () => {
  it('a move to a Claude account deletes claunesTools', () => {
    const s = store()
    const localAccount = s.createAccount({ label: 'Test-Local', provider: 'local', local })
    const claudeAccount = s.createAccount({ label: 'Test-Claude' })
    const profile = s.create({ ...base, accountId: localAccount.id })
    const moved = s.update(profile.id, { accountId: claudeAccount.id })
    expect('claunesTools' in moved).toBe(false)
    expect('claunesTools' in JSON.parse(readFileSync(file, 'utf8')).profiles[0]).toBe(false)
  })

  it('a move to a local account resets the model and switches Claunes tools off, and keeps items, servers and browser', () => {
    const s = store()
    const claudeAccount = s.createAccount({ label: 'Test-Claude' })
    const localAccount = s.createAccount({ label: 'Test-Local', provider: 'local', local })
    const profile = s.create({ ...base, accountId: claudeAccount.id, defaultModel: 'claude-opus-5-5', sharedItems: ['skills', 'agents'], browserMode: 'dark' })
    const moved = s.update(profile.id, { accountId: localAccount.id })
    expect(moved.defaultModel).toBeNull()
    expect(moved.claunesTools).toBe(false)
    expect(moved.sharedItems).toEqual(['skills', 'agents'])
    expect(moved.browserMode).toBe('dark')
  })

  it('a profile that stays on a local account keeps a switch the user turned on', () => {
    const s = store()
    const localAccount = s.createAccount({ label: 'Test-Local', provider: 'local', local })
    const profile = s.create({ ...base, accountId: localAccount.id })
    expect(s.update(profile.id, { claunesTools: true }).claunesTools).toBe(true)
    expect(s.update(profile.id, { name: 'Test-Renamed' }).claunesTools).toBe(true)
  })

  it('a Claude profile can switch Claunes tools off and the field is stored', () => {
    const s = store()
    const claudeAccount = s.createAccount({ label: 'Test-Claude' })
    const profile = s.create({ ...base, accountId: claudeAccount.id })
    expect(s.update(profile.id, { claunesTools: false }).claunesTools).toBe(false)
  })
})

describe('the profile input of the window (renderer input is untrusted)', () => {
  const ok = { name: 'Test-A', color: '#336699', icon: 'A' }

  it('passes claunesTools through as a boolean and refuses anything else', () => {
    expect(parseNewProfile({ ...ok, claunesTools: false }, false)).toEqual({ ...ok, claunesTools: false })
    expect(parseNewProfile({ claunesTools: true }, true)).toEqual({ claunesTools: true })
    expect(() => parseNewProfile({ ...ok, claunesTools: 'no' }, false)).toThrow('"claunesTools" must be true or false.')
  })
})
