import { mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createCodexAuth, codexStatusOf, isCodexSignInUrl } from '../src/main/codex/auth'
import { assertCodexAccount, openCodexConnection } from '../src/main/codex/connection'
import { createFakeCodex } from './fakes/fakeCodex'
import { makeAccount } from './fakes/sessionsHarness'

// Slice 66a, B3: the connection and the check, on the fake Codex. No Codex process, no browser, no port.
const NOW = new Date('2026-11-13T10:00:00.000Z')
const GO = { account: { type: 'chatgpt', email: 'test-codex@example.com', planType: 'go', workspaceName: null }, userId: null, requiresOpenaiAuth: true }

const codexAccount = (over = {}) => makeAccount({ id: 'x1', label: 'Test-Codex', configDir: '/tmp/dozer-test/accounts/x1/codex', provider: 'codex', lastAccountEmail: null, ...over })

describe('codexStatusOf (B3.4)', () => {
  const account = { lastAccountEmail: null as string | null }
  it('no account is needs_login with nothing known', () => {
    expect(codexStatusOf({ account: null, userId: null, requiresOpenaiAuth: true }, account, NOW)).toEqual({
      state: 'needs_login', email: null, organization: null, subscriptionType: null, checkedAt: NOW.toISOString(), accountChanged: false, warnings: []
    })
  })

  it('a ChatGPT account is logged_in with email, workspace as organization and the plan', () => {
    const status = codexStatusOf({ account: { type: 'chatgpt', email: 'a@example.com', planType: 'go', workspaceName: 'W' } }, account, NOW)
    expect(status).toEqual({ state: 'logged_in', email: 'a@example.com', organization: 'W', subscriptionType: 'go', checkedAt: NOW.toISOString(), accountChanged: false, warnings: [] })
  })

  it('an unknown plan and a null email give null', () => {
    const status = codexStatusOf({ account: { type: 'chatgpt', email: null, planType: 'unknown', workspaceName: null } }, account, NOW)
    expect(status).toMatchObject({ state: 'logged_in', email: null, subscriptionType: null, organization: null })
  })

  it('another login type is an error with its own warning', () => {
    const status = codexStatusOf({ account: { type: 'apiKey' } }, account, NOW)
    expect(status.state).toBe('error')
    expect(status.warnings).toEqual(['This Codex folder holds a login that is not a ChatGPT login.'])
  })

  it('an answer that is not an object, or has no account key, is an error', () => {
    for (const answer of ['text', {}, null, 7]) {
      const status = codexStatusOf(answer, account, NOW)
      expect(status.state).toBe('error')
      expect(status.warnings).toEqual(['Codex gave no usable account answer.'])
    }
  })

  it('accountChanged only when a stored email differs from the email of the login', () => {
    const answer = { account: { type: 'chatgpt', email: 'new@example.com', planType: 'go', workspaceName: null } }
    expect(codexStatusOf(answer, { lastAccountEmail: 'old@example.com' }, NOW).accountChanged).toBe(true)
    expect(codexStatusOf(answer, { lastAccountEmail: 'new@example.com' }, NOW).accountChanged).toBe(false)
    expect(codexStatusOf(answer, { lastAccountEmail: null }, NOW).accountChanged).toBe(false)
  })
})

describe('createCodexAuth().check (B3.3 to B3.7)', () => {
  const logs = vi.fn()
  const setup = (over: { checkTimeoutMs?: number } = {}) => {
    const fake = createFakeCodex()
    const stop = vi.fn(async () => undefined)
    const connect = vi.fn(() => ({ transport: fake.transport, stop }))
    const auth = createCodexAuth({ connect, openUrl: vi.fn(), version: '9.9.9', now: () => NOW, log: logs, ...over })
    return { fake, stop, connect, auth }
  }

  it('handshakes, reads the account without a refresh, and stops the connection once', async () => {
    const { fake, stop, auth } = setup()
    fake.on('account/read', () => GO)
    const status = await auth.check(codexAccount())
    expect(status).toMatchObject({ state: 'logged_in', email: 'test-codex@example.com', subscriptionType: 'go' })
    expect(fake.received.map((m) => m.method)).toEqual(['initialize', 'initialized', 'account/read'])
    expect(fake.received[2]!.params).toEqual({ refreshToken: false })
    expect(stop).toHaveBeenCalledTimes(1)
  })

  it('an unanswered read ends as an error after the timeout, and still stops the connection', async () => {
    const { fake, stop, auth } = setup({ checkTimeoutMs: 20 })
    fake.on('account/read', () => new Promise(() => undefined))
    const status = await auth.check(codexAccount())
    expect(status.state).toBe('error')
    expect(status.warnings).toEqual(['Codex did not answer within 20 seconds.'])
    expect(stop).toHaveBeenCalledTimes(1)
  })

  it('a failed connect becomes an error with its own message', async () => {
    const auth = createCodexAuth({
      connect: () => {
        throw new Error('The Codex folder of this account is missing.')
      },
      openUrl: vi.fn(),
      version: '9.9.9',
      now: () => NOW,
      log: logs
    })
    const status = await auth.check(codexAccount())
    expect(status.state).toBe('error')
    expect(status.warnings).toEqual(['The Codex folder of this account is missing.'])
  })

  it('any other failure is reported as Codex check failed', async () => {
    const { fake, auth } = setup()
    fake.on('account/read', () => {
      throw new Error('boom')
    })
    const status = await auth.check(codexAccount())
    expect(status.warnings).toEqual(['Codex check failed: boom'])
  })

  it('two checks before the answer share one connection and one promise', async () => {
    const { fake, connect, auth } = setup()
    fake.on('account/read', () => GO)
    const account = codexAccount()
    const first = auth.check(account)
    const second = auth.check(account)
    expect(second).toBe(first)
    await first
    expect(connect).toHaveBeenCalledTimes(1)
  })

  it('never logs the answer or the email', async () => {
    logs.mockClear()
    const { fake, auth } = setup()
    fake.on('account/read', () => GO)
    await auth.check(codexAccount())
    expect(JSON.stringify(logs.mock.calls)).not.toContain('test-codex@example.com')
    expect(logs).toHaveBeenCalledWith('debug', 'auth', 'codex account/read', { accountId: 'x1' })
  })
})

describe('isCodexSignInUrl (P16)', () => {
  it('accepts only https on auth.openai.com', () => {
    expect(isCodexSignInUrl('https://auth.openai.com/oauth/authorize?x=1')).toBe(true)
    for (const bad of ['http://auth.openai.com/x', 'https://auth.openai.com.evil.test/x', 'https://evil.test/?u=auth.openai.com', 'file:///x', '', 7]) {
      expect(isCodexSignInUrl(bad)).toBe(false)
    }
  })
})

describe('the connection (B3.1, B3.2)', () => {
  let home: string
  let env: NodeJS.ProcessEnv
  beforeEach(() => {
    home = realpathSync(mkdtempSync(join(tmpdir(), 'dozer-codex-conn-')))
    env = { DOZER_HOME: home }
  })
  afterEach(() => rmSync(home, { recursive: true, force: true }))

  it('assertCodexAccount refuses a Claude account and a Codex account on a Claude config dir', () => {
    expect(() => assertCodexAccount(makeAccount({ id: 'a1', label: 'Test-Claude', configDir: join(home, 'accounts', 'a1', 'claude') }), env)).toThrow(/not a Codex account/)
    expect(() => assertCodexAccount(codexAccount({ id: 'a1', configDir: join(home, 'accounts', 'a1', 'claude') }), env)).toThrow('Refusing to run Codex on "Test-Codex": it is not a Codex account')
    expect(() => assertCodexAccount(codexAccount({ id: 'a1', configDir: join(home, 'accounts', 'a1', 'codex') }), env)).not.toThrow()
  })

  it('assertCodexAccount accepts an account that still stores the old data folder while that folder is the link to the new one (slice 190c)', () => {
    const newHome = join(home, 'new')
    const oldHome = join(home, 'old')
    mkdirSync(join(newHome, 'accounts', 'a1', 'codex'), { recursive: true })
    symlinkSync(newHome, oldHome)
    const newEnv = { DOZER_HOME: newHome }
    const stored = codexAccount({ id: 'a1', configDir: join(oldHome, 'accounts', 'a1', 'codex') })
    expect(() => assertCodexAccount(stored, newEnv, { oldHome, newHome })).not.toThrow()
    // Without the legacy option, and on a Claude folder under the old home, it still refuses.
    expect(() => assertCodexAccount(stored, newEnv, undefined)).toThrow(/not a Codex account/)
    expect(() => assertCodexAccount(codexAccount({ id: 'a1', configDir: join(oldHome, 'accounts', 'a1', 'claude') }), newEnv, { oldHome, newHome })).toThrow(/not a Codex account/)
  })

  it('assertCodexAccount refuses the old data folder when it is a real folder, not the link', () => {
    const newHome = join(home, 'new')
    const oldHome = join(home, 'old')
    mkdirSync(join(oldHome, 'accounts', 'a1', 'codex'), { recursive: true })
    const stored = codexAccount({ id: 'a1', configDir: join(oldHome, 'accounts', 'a1', 'codex') })
    expect(() => assertCodexAccount(stored, { DOZER_HOME: newHome }, { oldHome, newHome })).toThrow(/not a Codex account/)
  })

  it('starts the server with CODEX_HOME, no CLAUDE_ variable and the codex-cwd, and refuses a missing folder', () => {
    const account = codexAccount({ id: 'a1', configDir: join(home, 'accounts', 'a1', 'codex') })
    const start = vi.fn(() => ({ transport: createFakeCodex().transport, pid: 1, onStderr: () => undefined, stop: async () => undefined }))
    expect(() => openCodexConnection({ account, binary: '/opt/codex', baseEnv: { PATH: '/usr/bin', CLAUDE_CONFIG_DIR: '/x', HOME: '/h' }, env, start })).toThrow('The Codex folder of this account is missing.')
    expect(start).not.toHaveBeenCalled()
    mkdirSync(account.configDir, { recursive: true })
    const connection = openCodexConnection({ account, binary: '/opt/codex', baseEnv: { PATH: '/usr/bin', CLAUDE_CONFIG_DIR: '/x', HOME: '/h' }, env, start })
    expect(start).toHaveBeenCalledTimes(1)
    const input = (start.mock.calls[0] as unknown as [{ binary: string; env: Record<string, string>; cwd: string }])[0]
    expect(input.binary).toBe('/opt/codex')
    expect(input.env['CODEX_HOME']).toBe(account.configDir)
    expect(Object.keys(input.env).filter((k) => k.startsWith('CLAUDE_'))).toEqual([])
    expect(input.cwd).toBe(join(home, 'codex-cwd'))
    expect(typeof connection.stop).toBe('function')
  })
})
