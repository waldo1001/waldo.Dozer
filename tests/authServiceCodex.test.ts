import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createAuthService } from '../src/main/auth/service'
import type { CodexAuth } from '../src/main/codex/auth'
import type { LoginRun } from '../src/main/auth/login'
import type { AccountStatus } from '../src/shared/contracts'
import { FakeCli, makeAccount } from './authFakes'

// Slice 66a, B5: the auth service routes a Codex account to the Codex auth and keeps its timer off.
const loggedIn: AccountStatus = { state: 'logged_in', email: 'test-codex@example.com', organization: null, subscriptionType: 'go', checkedAt: '2026-11-13T10:00:00.000Z', accountChanged: false, warnings: [] }

function stubCodex() {
  const outputs: ((text: string) => void)[] = []
  const codex = {
    check: vi.fn(async () => loggedIn),
    startLogin: vi.fn((_account: unknown, onOutput: (text: string) => void): LoginRun => {
      outputs.push(onOutput)
      onOutput('https://auth.openai.com/x\n')
      return { done: Promise.resolve(loggedIn), cancel: () => undefined, kill: () => undefined, submitCode: () => undefined }
    }),
    logout: vi.fn(async () => undefined)
  }
  return { codex: codex as unknown as CodexAuth & typeof codex, outputs }
}

describe('createAuthService with a Codex account', () => {
  beforeEach(() => vi.useFakeTimers())
  afterEach(() => vi.useRealTimers())

  const setup = (withCodex = true) => {
    const claude = makeAccount({ id: 'c1', label: 'Test-Claude', configDir: '/tmp/claunes-test/accounts/c1/claude' })
    const codexAccount = makeAccount({ id: 'x1', label: 'Test-Codex', configDir: '/tmp/claunes-test/accounts/x1/codex', provider: 'codex' })
    const cli = new FakeCli()
    const { codex } = stubCodex()
    const emitOutput = vi.fn()
    const persist = vi.fn()
    const service = createAuthService({
      accounts: () => [claude, codexAccount],
      persist,
      emitStatus: vi.fn(),
      emitOutput,
      cli,
      codex: withCodex ? codex : undefined,
      baseEnv: { HOME: '/Users/t', PATH: '/usr/bin' },
      log: vi.fn(),
      interval: 1000
    })
    return { service, cli, codex, emitOutput, persist }
  }

  it('checks a Codex account at start and never on the timer; a Claude account is checked on both', async () => {
    const { service, cli, codex } = setup()
    await vi.advanceTimersByTimeAsync(0)
    expect(codex.check).toHaveBeenCalledTimes(1)
    expect(cli.runs).toHaveLength(1)
    await vi.advanceTimersByTimeAsync(1000)
    expect(cli.runs).toHaveLength(2)
    expect(codex.check).toHaveBeenCalledTimes(1)
    service.stop()
  })

  it('login goes to codex.startLogin, never to cli.start; output and the result are routed on', async () => {
    const { service, cli, codex, emitOutput, persist } = setup()
    const status = await service.login('x1')
    expect(status.state).toBe('logged_in')
    expect(codex.startLogin).toHaveBeenCalledTimes(1)
    expect(cli.starts).toHaveLength(0)
    expect(emitOutput).toHaveBeenCalledWith('x1', 'https://auth.openai.com/x\n')
    expect(persist).toHaveBeenCalledWith('x1', expect.objectContaining({ lastAuthState: 'logged_in', lastAccountEmail: 'test-codex@example.com' }))
    service.stop()
  })

  it('logout goes to codex.logout and records needs_login with the email forgotten', async () => {
    const { service, cli, codex, persist } = setup()
    await service.logout('x1')
    expect(codex.logout).toHaveBeenCalledTimes(1)
    expect(cli.runs.some((r) => r.args[0] === 'auth' && r.args[1] === 'logout')).toBe(false)
    expect(persist).toHaveBeenCalledWith('x1', expect.objectContaining({ lastAuthState: 'needs_login', lastAccountEmail: null }))
    service.stop()
  })

  it('without options.codex, login and logout refuse a Codex account', async () => {
    const { service } = setup(false)
    await expect(service.login('x1')).rejects.toThrow('Codex is not available.')
    await expect(service.logout('x1')).rejects.toThrow('Codex is not available.')
    service.stop()
  })
})
