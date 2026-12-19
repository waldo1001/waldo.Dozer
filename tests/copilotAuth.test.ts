import { mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { COPILOT_CHECK_TIMEOUT_MS, copilotStatusOf, createCopilotAuth, isCopilotSignInUrl } from '../src/main/copilot/auth'
import { assertCopilotAccount, openCopilotClient, type CopilotAccountClient } from '../src/main/copilot/connection'
import { createFakeCopilot } from './fakes/fakeCopilot'
import { makeAccount } from './fakes/sessionsHarness'

// Slice 70a, B3: the Copilot client of an account and the check. No runtime, no browser, no port.
const NOW = new Date('2026-11-15T10:00:00.000Z')
const copilot = makeAccount({ id: 'k1', label: 'Test-Copilot', configDir: '/tmp/dozer-test/accounts/k1/copilot', provider: 'copilot' })
const USER = { isAuthenticated: true, authType: 'user', host: 'https://github.com', login: 'waldo' }

describe('copilotStatusOf (B3.4)', () => {
  const status = (answer: unknown, lastAccountEmail: string | null = null) => copilotStatusOf(answer, { lastAccountEmail }, NOW)

  it('not authenticated is needs_login', () => {
    expect(status({ isAuthenticated: false })).toMatchObject({ state: 'needs_login', email: null, organization: null, subscriptionType: null, accountChanged: false, warnings: [], checkedAt: NOW.toISOString() })
  })

  it('a user on github.com is logged_in with the login as email; no host is fine too', () => {
    expect(status(USER)).toMatchObject({ state: 'logged_in', email: 'waldo', organization: null, subscriptionType: null, accountChanged: false, warnings: [] })
    expect(status({ isAuthenticated: true, authType: 'user', login: 'waldo' })).toMatchObject({ state: 'logged_in', email: 'waldo' })
  })

  it('accountChanged only when a stored login differs', () => {
    expect(status(USER, 'waldo').accountChanged).toBe(false)
    expect(status(USER, null).accountChanged).toBe(false)
    expect(status(USER, 'someone-else').accountChanged).toBe(true)
  })

  it('a login that is not the account own (gh-cli, env, none) is an error, never logged_in', () => {
    expect(status({ ...USER, authType: 'gh-cli' })).toMatchObject({ state: 'error', warnings: ["Copilot used a login that is not this account's own (gh-cli). Log out and sign in again."] })
    expect(status({ ...USER, authType: 'env' })).toMatchObject({ state: 'error', warnings: ["Copilot used a login that is not this account's own (env). Log out and sign in again."] })
    expect(status({ isAuthenticated: true, login: 'waldo' })).toMatchObject({ state: 'error', warnings: ["Copilot used a login that is not this account's own (none). Log out and sign in again."] })
  })

  it('another host is an error', () => {
    expect(status({ ...USER, host: 'https://example.ghe.com' })).toMatchObject({ state: 'error', warnings: ['This Copilot folder holds a login for https://example.ghe.com; only github.com is supported.'] })
  })

  it('anything but an object is an error', () => {
    expect(status('yes')).toMatchObject({ state: 'error', warnings: ['Copilot gave no usable account answer.'] })
    expect(status(null)).toMatchObject({ state: 'error' })
  })
})

function fakeClient(over: { getAuthStatus?: () => Promise<unknown>; start?: () => Promise<void> } = {}) {
  const calls: string[] = []
  const client = {
    start: vi.fn(async () => {
      calls.push('start')
      await over.start?.()
    }),
    stop: vi.fn(async () => {
      calls.push('stop')
      return []
    }),
    forceStop: vi.fn(async () => undefined),
    getAuthStatus: vi.fn(async () => {
      calls.push('getAuthStatus')
      return over.getAuthStatus ? over.getAuthStatus() : USER
    }),
    createSession: vi.fn(),
    rpc: {}
  }
  return { client: client as unknown as CopilotAccountClient & typeof client, calls }
}

describe('check (B3.3 to B3.7)', () => {
  it('opens, starts, asks getAuthStatus, stops once, and logs no login', async () => {
    const { client, calls } = fakeClient()
    const open = vi.fn(() => client)
    const log = vi.fn()
    const auth = createCopilotAuth({ open, openUrl: vi.fn(), now: () => NOW, log })
    const status = await auth.check(copilot)
    expect(status).toMatchObject({ state: 'logged_in', email: 'waldo' })
    expect(calls).toEqual(['start', 'getAuthStatus', 'stop'])
    expect(client.stop).toHaveBeenCalledTimes(1)
    expect(log).toHaveBeenCalledWith('debug', 'auth', 'copilot getAuthStatus', { accountId: 'k1' })
    expect(JSON.stringify(log.mock.calls)).not.toContain('waldo')
  })

  it('a getAuthStatus that never answers ends in the timeout text and still stops', async () => {
    expect(COPILOT_CHECK_TIMEOUT_MS).toBe(30_000)
    const { client } = fakeClient({ getAuthStatus: () => new Promise(() => undefined) })
    const auth = createCopilotAuth({ open: () => client, openUrl: vi.fn(), now: () => NOW, log: vi.fn(), checkTimeoutMs: 20 })
    const status = await auth.check(copilot)
    expect(status.state).toBe('error')
    expect(status.warnings).toEqual(['Copilot did not answer within 30 seconds.'])
    expect(client.stop).toHaveBeenCalledTimes(1)
  })

  it('a failing open gives its message as it is; any other failure the check-failed text', async () => {
    const auth = createCopilotAuth({
      open: () => {
        throw new Error('The Copilot folder of this account is missing.')
      },
      openUrl: vi.fn(),
      log: vi.fn()
    })
    expect((await auth.check(copilot)).warnings).toEqual(['The Copilot folder of this account is missing.'])
    const { client } = fakeClient({ getAuthStatus: async () => Promise.reject(new Error('boom')) })
    const other = createCopilotAuth({ open: () => client, openUrl: vi.fn(), log: vi.fn() })
    expect((await other.check(copilot)).warnings).toEqual(['Copilot check failed: boom'])
    expect(client.stop).toHaveBeenCalledTimes(1)
  })

  it('two checks before the answer give one open and the same promise', async () => {
    let release: (value: unknown) => void = () => undefined
    const { client } = fakeClient({ getAuthStatus: () => new Promise((resolve) => (release = resolve)) })
    const open = vi.fn(() => client)
    const auth = createCopilotAuth({ open, openUrl: vi.fn(), log: vi.fn() })
    const first = auth.check(copilot)
    const second = auth.check(copilot)
    expect(second).toBe(first)
    await new Promise((r) => setTimeout(r, 5))
    release(USER)
    await first
    expect(open).toHaveBeenCalledTimes(1)
  })
})

describe('isCopilotSignInUrl (B4.4)', () => {
  it('accepts only https on github.com itself', () => {
    expect(isCopilotSignInUrl('https://github.com/login/oauth/authorize?x=1')).toBe(true)
    for (const bad of ['http://github.com/x', 'https://github.com.evil.test/x', 'https://evil.test/?u=github.com', 'https://gist.github.com/x', 'https://github.com:8443/x', 'file:///x', '', 7]) {
      expect(isCopilotSignInUrl(bad)).toBe(false)
    }
  })
})

describe('connection (B3.1, B3.2)', () => {
  let home: string
  let env: NodeJS.ProcessEnv
  beforeEach(() => {
    home = realpathSync(mkdtempSync(join(tmpdir(), 'dozer-copilot-conn-')))
    env = { DOZER_HOME: home }
  })
  afterEach(() => rmSync(home, { recursive: true, force: true }))
  const own = (id = 'k9') => makeAccount({ id, label: 'Test-Own', configDir: join(home, 'accounts', id, 'copilot'), provider: 'copilot' })

  it('assertCopilotAccount refuses a Codex account and a Copilot account on the wrong folder', () => {
    const codex = makeAccount({ id: 'x1', label: 'Test-Codex', configDir: join(home, 'accounts', 'x1', 'codex'), provider: 'codex' })
    expect(() => assertCopilotAccount(codex, env)).toThrow('Refusing to run Copilot on "Test-Codex": it is not a Copilot account')
    const wrong = makeAccount({ id: 'k2', label: 'Test-Wrong', configDir: join(home, 'accounts', 'k2', 'claude'), provider: 'copilot' })
    expect(() => assertCopilotAccount(wrong, env)).toThrow('Refusing to run Copilot on "Test-Wrong"')
    expect(() => assertCopilotAccount(own(), env)).not.toThrow()
  })

  it('assertCopilotAccount accepts an account that still stores the old data folder while that folder is the link to the new one (slice 190c)', () => {
    const newHome = join(home, 'new')
    const oldHome = join(home, 'old')
    mkdirSync(join(newHome, 'accounts', 'k1', 'copilot'), { recursive: true })
    symlinkSync(newHome, oldHome)
    const newEnv = { DOZER_HOME: newHome }
    const stored = makeAccount({ id: 'k1', label: 'Test-Old', configDir: join(oldHome, 'accounts', 'k1', 'copilot'), provider: 'copilot' })
    expect(() => assertCopilotAccount(stored, newEnv, { oldHome, newHome })).not.toThrow()
    expect(() => assertCopilotAccount(stored, newEnv, undefined)).toThrow(/not a Copilot account/)
    const claudeDir = makeAccount({ id: 'k1', label: 'Test-Old', configDir: join(oldHome, 'accounts', 'k1', 'claude'), provider: 'copilot' })
    expect(() => assertCopilotAccount(claudeDir, newEnv, { oldHome, newHome })).toThrow(/not a Copilot account/)
  })

  it('assertCopilotAccount refuses the old data folder when it is a real folder, not the link', () => {
    const newHome = join(home, 'new')
    const oldHome = join(home, 'old')
    mkdirSync(join(oldHome, 'accounts', 'k1', 'copilot'), { recursive: true })
    const stored = makeAccount({ id: 'k1', label: 'Test-Old', configDir: join(oldHome, 'accounts', 'k1', 'copilot'), provider: 'copilot' })
    expect(() => assertCopilotAccount(stored, { DOZER_HOME: newHome }, { oldHome, newHome })).toThrow(/not a Copilot account/)
  })

  it('openCopilotClient passes the account folder, the empty cwd and an env with no Claude key', () => {
    const account = own()
    mkdirSync(account.configDir, { recursive: true })
    const fake = createFakeCopilot()
    openCopilotClient({ account, runtimePath: '/rt/copilot-runtime', baseEnv: { HOME: home, PATH: '/usr/bin', CLAUDE_CONFIG_DIR: '/x' }, version: '1.2.3', env, Client: fake.Client as never })
    const options = fake.instances[0]!.options as { baseDirectory: string; workingDirectory: string; connection: { env: Record<string, string> } }
    expect(options.baseDirectory).toBe(account.configDir)
    expect(options.workingDirectory).toBe(join(home, 'copilot-cwd'))
    expect(options.connection.env['COPILOT_HOME']).toBe(account.configDir)
    expect(options.connection.env['COPILOT_CACHE_HOME']).toBe(join(home, 'copilot-cache'))
    expect(Object.keys(options.connection.env).some((k) => k.startsWith('CLAUDE_'))).toBe(false)
  })

  it('with the folder removed it throws the missing text, makes nothing and constructs nothing', () => {
    const account = own()
    const fake = createFakeCopilot()
    expect(() => openCopilotClient({ account, runtimePath: '/rt/x', baseEnv: { HOME: home, PATH: '/usr/bin' }, version: '1', env, Client: fake.Client as never })).toThrow('The Copilot folder of this account is missing.')
    expect(fake.instances).toHaveLength(0)
  })
})
