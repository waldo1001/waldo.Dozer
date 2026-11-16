import { describe, expect, it, vi } from 'vitest'
import { createCodexAuth } from '../src/main/codex/auth'
import { createFakeCodex, type FakeCodex } from './fakes/fakeCodex'
import { makeAccount } from './fakes/sessionsHarness'

// Slice 66a, B4: the browser login and the logout, on the fake Codex. No process, no browser, no port.
const GO = { account: { type: 'chatgpt', email: 'test-codex@example.com', planType: 'go', workspaceName: null }, userId: null, requiresOpenaiAuth: true }
const ADDRESS = 'https://auth.openai.com/oauth/authorize?fake=1'
const accountOf = (id: string, label: string) => makeAccount({ id, label, configDir: `/tmp/claunes-test/accounts/${id}/codex`, provider: 'codex' })
const A = accountOf('xa', 'Test-A')
const B = accountOf('xb', 'Test-B')
const tick = (ms = 5) => new Promise((resolve) => setTimeout(resolve, ms))
const cancels = (fake: FakeCodex) => fake.received.filter((m) => m.method === 'account/login/cancel')

function setup(over: { loginTimeoutMs?: number; openUrl?: (url: string) => void | Promise<void>; configure?: (fake: FakeCodex) => void } = {}) {
  const fakes: FakeCodex[] = []
  const stops: ReturnType<typeof vi.fn>[] = []
  const connect = vi.fn(() => {
    const fake = createFakeCodex()
    const stop = vi.fn(async () => undefined)
    fakes.push(fake)
    stops.push(stop)
    fake.on('account/login/start', () => ({ type: 'chatgpt', loginId: 'L', authUrl: ADDRESS }))
    fake.on('account/login/cancel', () => ({ status: 'canceled' }))
    fake.on('account/read', () => GO)
    fake.on('account/logout', () => ({}))
    over.configure?.(fake)
    return { transport: fake.transport, stop }
  })
  const openUrl = vi.fn(over.openUrl ?? (() => undefined))
  const log = vi.fn()
  const auth = createCodexAuth({ connect, openUrl, version: '9.9.9', now: () => new Date('2026-11-13T10:00:00.000Z'), log, loginTimeoutMs: over.loginTimeoutMs })
  return { auth, connect, openUrl, fakes, stops, log }
}

describe('startLogin (B4)', () => {
  it('shows the address, opens it once, waits for the completion and answers the logged in status', async () => {
    const { auth, openUrl, fakes, stops, log } = setup()
    const onOutput = vi.fn()
    const run = auth.startLogin(A, onOutput)
    await tick()
    expect(fakes[0]!.received.find((m) => m.method === 'account/login/start')!.params).toEqual({ type: 'chatgpt' })
    expect(onOutput).toHaveBeenCalledTimes(1)
    expect(onOutput).toHaveBeenCalledWith(ADDRESS + '\n')
    expect(openUrl).toHaveBeenCalledTimes(1)
    expect(openUrl).toHaveBeenCalledWith(ADDRESS)
    fakes[0]!.notify('account/login/completed', { loginId: 'L', success: true, error: null })
    const status = await run.done
    expect(status).toMatchObject({ state: 'logged_in', email: 'test-codex@example.com', subscriptionType: 'go' })
    expect(stops[0]).toHaveBeenCalledTimes(1)
    expect(JSON.stringify(log.mock.calls)).not.toContain('auth.openai.com')
    expect(log).toHaveBeenCalledWith('info', 'auth', 'login started', { accountId: 'xa' })
  })

  it('a failed completion shows the error text, or a plain line when there is none', async () => {
    for (const [error, expected] of [['access denied', 'access denied'], [null, 'The login did not finish.']] as const) {
      const { auth, fakes } = setup()
      const run = auth.startLogin(A, vi.fn())
      await tick()
      fakes[0]!.notify('account/login/completed', { loginId: 'L', success: false, error })
      const status = await run.done
      expect(status.state).toBe('error')
      expect(status.warnings).toEqual([expected])
    }
  })

  it('a completion that leaves no account is an error', async () => {
    const { auth, fakes } = setup()
    const run = auth.startLogin(A, vi.fn())
    await tick()
    fakes[0]!.on('account/read', () => ({ account: null, userId: null, requiresOpenaiAuth: true }))
    fakes[0]!.notify('account/login/completed', { loginId: 'L', success: true, error: null })
    const status = await run.done
    expect(status.warnings).toEqual(['The login finished, but Codex reports no account.'])
  })

  it('a sign-in address that is not on auth.openai.com is never shown or opened, and the login is cancelled', async () => {
    const { auth, openUrl, fakes } = setup({ configure: (fake) => fake.on('account/login/start', () => ({ type: 'chatgpt', loginId: 'L', authUrl: 'https://evil.test/x' })) })
    const onOutput = vi.fn()
    const status = await auth.startLogin(A, onOutput).done
    expect(status.state).toBe('error')
    expect(status.warnings).toEqual(['Codex gave an unexpected sign-in address.'])
    expect(onOutput).not.toHaveBeenCalled()
    expect(openUrl).not.toHaveBeenCalled()
    expect(cancels(fakes[0]!)[0]!.params).toEqual({ loginId: 'L' })
  })

  it('without a completion it is cancelled at Codex and ends with the timeout text', async () => {
    const { auth, fakes } = setup({ loginTimeoutMs: 20 })
    const run = auth.startLogin(A, vi.fn())
    const status = await run.done
    expect(status.state).toBe('error')
    expect(status.warnings).toEqual(['login timed out after 10 minutes'])
    expect(cancels(fakes[0]!)[0]!.params).toEqual({ loginId: 'L' })
  })

  it('cancel() cancels at Codex, stops the connection and resolves cancelled; kill() stops without cancelling', async () => {
    const one = setup()
    const run = one.auth.startLogin(A, vi.fn())
    await tick()
    run.cancel()
    const status = await run.done
    expect(status).toMatchObject({ cancelled: true, state: 'unknown' })
    expect(cancels(one.fakes[0]!)[0]!.params).toEqual({ loginId: 'L' })
    expect(one.stops[0]).toHaveBeenCalledTimes(1)

    const two = setup()
    const killed = two.auth.startLogin(A, vi.fn())
    await tick()
    killed.kill()
    const status2 = await killed.done
    expect(status2).toMatchObject({ cancelled: true, state: 'unknown' })
    expect(cancels(two.fakes[0]!)).toHaveLength(0)
    expect(two.stops[0]).toHaveBeenCalledTimes(1)
  })

  it('a cancel that arrives while the connection is still opening takes effect once it is open', async () => {
    const { auth, fakes } = setup()
    const run = auth.startLogin(A, vi.fn())
    run.cancel()
    const status = await run.done
    expect(status.cancelled).toBe(true)
    expect(fakes).toHaveLength(1)
  })

  it('only one Codex login runs at a time, and the slot is freed when it ends', async () => {
    const { auth, connect } = setup()
    const first = auth.startLogin(A, vi.fn())
    await tick()
    const second = auth.startLogin(B, vi.fn())
    const refused = await second.done
    expect(refused.state).toBe('error')
    expect(refused.warnings).toEqual(['Another Codex login is running (Test-A). Finish or cancel it first.'])
    expect(connect).toHaveBeenCalledTimes(1)
    second.cancel()
    second.kill()
    first.cancel()
    await first.done
    const third = auth.startLogin(B, vi.fn())
    await tick()
    expect(connect).toHaveBeenCalledTimes(2)
    third.kill()
    await third.done
  })

  it('when Codex stops during the login the reason is shown; a Codex login takes no code', async () => {
    const { auth, fakes } = setup()
    const run = auth.startLogin(A, vi.fn())
    await tick()
    fakes[0]!.end('exit 1')
    const status = await run.done
    expect(status.warnings).toEqual(['Codex stopped during the login: exit 1'])
    expect(() => run.submitCode('x')).toThrow('A Codex login takes no code.')
  })

  it('a failing openUrl does not end the login', async () => {
    const { auth, fakes } = setup({
      openUrl: () => {
        throw new Error('no browser')
      }
    })
    const run = auth.startLogin(A, vi.fn())
    await tick()
    fakes[0]!.notify('account/login/completed', { loginId: 'L', success: true, error: null })
    expect((await run.done).state).toBe('logged_in')
  })
})

describe('logout (B4.12)', () => {
  it('sends account/logout and stops the connection; a failure is reported with its text', async () => {
    const { auth, fakes, stops } = setup()
    await auth.logout(A)
    expect(fakes[0]!.received.map((m) => m.method)).toContain('account/logout')
    expect(stops[0]).toHaveBeenCalledTimes(1)

    const failing = setup({
      configure: (fake) =>
        fake.on('account/logout', () => {
          throw new Error('boom')
        })
    })
    await expect(failing.auth.logout(A)).rejects.toThrow('Codex logout failed: boom')
  })
})

describe('check beside a login (B3.3)', () => {
  it('waits for the login of its account to end before it connects', async () => {
    const { auth, connect } = setup()
    const run = auth.startLogin(A, vi.fn())
    await tick()
    expect(connect).toHaveBeenCalledTimes(1)
    const check = auth.check(A)
    await tick(20)
    expect(connect).toHaveBeenCalledTimes(1)
    run.cancel()
    await run.done
    const status = await check
    expect(connect).toHaveBeenCalledTimes(2)
    expect(status.state).toBe('logged_in')
  })
})
