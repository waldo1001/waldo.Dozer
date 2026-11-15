import { describe, expect, it, vi } from 'vitest'
import { createCopilotAuth } from '../src/main/copilot/auth'
import { createDevFakeCopilot } from '../src/main/copilot/devFakeCopilot'
import { makeAccount } from './fakes/sessionsHarness'

// Slice 70a, B6.2: the built-in fake of the smoke runs speaks the client methods of the check and the login with no process.
const account = makeAccount({ id: 'k1', label: 'Test-Copilot', configDir: '/tmp/claunes-test/accounts/k1/copilot', provider: 'copilot' })

describe('createDevFakeCopilot', () => {
  it('check, web login, check, logout, check', async () => {
    const fake = createDevFakeCopilot({ loginMs: 5 })
    const openUrl = vi.fn()
    const auth = createCopilotAuth({ open: fake.open, openUrl, log: vi.fn(), env: { CLAUNES_HOME: '/tmp/claunes-test' } })
    expect((await auth.check(account)).state).toBe('needs_login')

    const output: string[] = []
    const status = await auth.startLogin(account, (text) => output.push(text)).done
    expect(status).toMatchObject({ state: 'logged_in', email: 'test-copilot' })
    expect(output).toEqual(['https://github.com/login/oauth/authorize?fake=1\n'])
    expect(openUrl).toHaveBeenCalledTimes(1)

    expect(await auth.check(account)).toMatchObject({ state: 'logged_in', email: 'test-copilot' })
    await auth.logout(account)
    expect((await auth.check(account)).state).toBe('needs_login')
  })

  it('a device-code login shows FAKE-0000', async () => {
    const fake = createDevFakeCopilot({ loginMs: 5 })
    const auth = createCopilotAuth({ open: fake.open, openUrl: vi.fn(), log: vi.fn(), env: { CLAUNES_HOME: '/tmp/claunes-test' } })
    const output: string[] = []
    const status = await auth.startLogin(account, (text) => output.push(text), 'device-code').done
    expect(status.state).toBe('logged_in')
    expect(output.join('')).toContain('Device code: FAKE-0000')
    expect(output.join('')).toContain('https://github.com/login/device')
  })

  it('a cancel stops the fake timer and ends cancelled', async () => {
    const fake = createDevFakeCopilot({ loginMs: 60_000 })
    const auth = createCopilotAuth({ open: fake.open, openUrl: vi.fn(), log: vi.fn(), env: { CLAUNES_HOME: '/tmp/claunes-test' } })
    const run = auth.startLogin(account, vi.fn())
    await new Promise((r) => setTimeout(r, 10))
    run.cancel()
    expect((await run.done).cancelled).toBe(true)
    expect((await auth.check(account)).state).toBe('needs_login')
  })
})
