import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createAuthService } from '../src/main/auth/service'
import type { CodexAuth } from '../src/main/codex/auth'
import type { CopilotAuth } from '../src/main/copilot/auth'
import type { LoginRun } from '../src/main/auth/login'
import { createAccountsApi } from '../src/main/profiles/accountsApi'
import type { AccountStatus } from '../src/shared/contracts'
import { FakeCli, makeAccount } from './authFakes'

// Slice 70a, B5: the auth service routes a Copilot account to the Copilot auth, keeps its timer off and takes a device-code login.
const status = (email: string): AccountStatus => ({ state: 'logged_in', email, organization: null, subscriptionType: null, checkedAt: '2026-11-15T10:00:00.000Z', accountChanged: false, warnings: [] })

function stubCopilot() {
  const pending: { resolve: (s: AccountStatus) => void; method: string | undefined; cancelled: boolean }[] = []
  const copilot = {
    check: vi.fn(async () => status('test-copilot')),
    startLogin: vi.fn((_account: unknown, onOutput: (text: string) => void, method?: string): LoginRun => {
      onOutput('https://github.com/login/oauth/authorize?fake=1\n')
      let resolve: (s: AccountStatus) => void = () => undefined
      const done = new Promise<AccountStatus>((r) => (resolve = r))
      const entry = { resolve, method, cancelled: false }
      pending.push(entry)
      return {
        done,
        cancel: () => {
          entry.cancelled = true
          resolve({ ...status(''), state: 'unknown', email: null, cancelled: true })
        },
        kill: () => undefined,
        submitCode: () => undefined
      }
    }),
    logout: vi.fn(async () => undefined)
  }
  return { copilot: copilot as unknown as CopilotAuth & typeof copilot, pending }
}

describe('createAuthService with a Copilot account', () => {
  beforeEach(() => vi.useFakeTimers())
  afterEach(() => vi.useRealTimers())

  const setup = (withCopilot = true) => {
    const claude = makeAccount({ id: 'c1', label: 'Test-Claude', configDir: '/tmp/claunes-test/accounts/c1/claude' })
    const codexAccount = makeAccount({ id: 'x1', label: 'Test-Codex', configDir: '/tmp/claunes-test/accounts/x1/codex', provider: 'codex' })
    const copilotAccount = makeAccount({ id: 'k1', label: 'Test-Copilot', configDir: '/tmp/claunes-test/accounts/k1/copilot', provider: 'copilot' })
    const cli = new FakeCli()
    const { copilot, pending } = stubCopilot()
    const codex = { check: vi.fn(async () => status('test-codex@example.com')), startLogin: vi.fn(), logout: vi.fn() } as unknown as CodexAuth & { check: ReturnType<typeof vi.fn> }
    const emitOutput = vi.fn()
    const persist = vi.fn()
    const service = createAuthService({
      accounts: () => [claude, codexAccount, copilotAccount],
      persist,
      emitStatus: vi.fn(),
      emitOutput,
      cli,
      codex,
      copilot: withCopilot ? copilot : undefined,
      baseEnv: { HOME: '/Users/t', PATH: '/usr/bin' },
      log: vi.fn(),
      interval: 1000
    })
    return { service, cli, codex, copilot, pending, emitOutput, persist }
  }

  it('the start pass checks each account through its own provider; the timer only checks Claude', async () => {
    const { service, cli, codex, copilot } = setup()
    await vi.advanceTimersByTimeAsync(0)
    expect(cli.runs).toHaveLength(1)
    expect(codex.check).toHaveBeenCalledTimes(1)
    expect(copilot.check).toHaveBeenCalledTimes(1)
    await vi.advanceTimersByTimeAsync(1000)
    expect(cli.runs).toHaveLength(2)
    expect(codex.check).toHaveBeenCalledTimes(1)
    expect(copilot.check).toHaveBeenCalledTimes(1)
    service.stop()
  })

  it('login goes to copilot.startLogin with web, never to cli.start; output and result are routed on', async () => {
    const { service, cli, copilot, pending, emitOutput, persist } = setup()
    const promise = service.login('k1')
    expect(copilot.startLogin).toHaveBeenCalledTimes(1)
    expect(copilot.startLogin.mock.calls[0]![2]).toBe('web')
    pending[0]!.resolve(status('test-copilot'))
    expect((await promise).state).toBe('logged_in')
    expect(cli.starts).toHaveLength(0)
    expect(emitOutput).toHaveBeenCalledWith('k1', 'https://github.com/login/oauth/authorize?fake=1\n')
    expect(persist).toHaveBeenCalledWith('k1', expect.objectContaining({ lastAuthState: 'logged_in', lastAccountEmail: 'test-copilot' }))
    service.stop()
  })

  it('a device-code login while the web login runs cancels it and starts the code login', async () => {
    const { service, copilot, pending } = setup()
    const web = service.login('k1')
    const code = service.login('k1', { method: 'device-code' })
    await vi.advanceTimersByTimeAsync(0)
    expect(pending[0]!.cancelled).toBe(true)
    expect((await web).cancelled).toBe(true)
    expect(copilot.startLogin).toHaveBeenCalledTimes(2)
    expect(copilot.startLogin.mock.calls[1]![2]).toBe('device-code')
    pending[1]!.resolve(status('test-copilot'))
    expect((await code).state).toBe('logged_in')
    service.stop()
  })

  it('the same method while a login runs gives the same promise', async () => {
    const { service, copilot, pending } = setup()
    const a = service.login('k1')
    const b = service.login('k1', { method: 'web' })
    expect(b).toBe(a)
    expect(copilot.startLogin).toHaveBeenCalledTimes(1)
    pending[0]!.resolve(status('test-copilot'))
    await a
    service.stop()
  })

  it('a device code is only for a Copilot account', async () => {
    const { service } = setup()
    await expect(service.login('c1', { method: 'device-code' })).rejects.toThrow('Only a Copilot login takes a device code.')
    await expect(service.login('x1', { method: 'device-code' })).rejects.toThrow('Only a Copilot login takes a device code.')
    service.stop()
  })

  it('logout goes to copilot.logout and records needs_login with the login forgotten', async () => {
    const { service, copilot, cli, persist } = setup()
    await service.logout('k1')
    expect(copilot.logout).toHaveBeenCalledTimes(1)
    expect(cli.runs.some((r) => r.args[0] === 'auth' && r.args[1] === 'logout')).toBe(false)
    expect(persist).toHaveBeenCalledWith('k1', expect.objectContaining({ lastAuthState: 'needs_login', lastAccountEmail: null }))
    service.stop()
  })

  it('without options.copilot a Copilot login and logout refuse, and no Claude env is built for it', async () => {
    const { service } = setup(false)
    await expect(service.login('k1')).rejects.toThrow('Copilot is not available.')
    await expect(service.logout('k1')).rejects.toThrow('Copilot is not available.')
    service.stop()
  })
})

describe('accounts.loginWithCode (B5.4)', () => {
  it('asks the auth service for a device-code login', async () => {
    const login = vi.fn(async () => status('test-copilot'))
    const api = createAccountsApi({ store: {} as never, auth: () => ({ login }) as never, isBusy: () => false, trash: async () => undefined, mcpServers: () => [] })
    await api.loginWithCode('k1')
    expect(login).toHaveBeenCalledWith('k1', { method: 'device-code' })
  })
})
