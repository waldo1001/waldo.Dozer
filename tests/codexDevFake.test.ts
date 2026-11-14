import { describe, expect, it, vi } from 'vitest'
import { createCodexAuth } from '../src/main/codex/auth'
import { createDevFakeCodex } from '../src/main/codex/devFakeCodex'
import { makeAccount } from './fakes/sessionsHarness'

// Slice 66a, B6.2: the built-in fake for smoke runs speaks the protocol of the check and the login with no process.
const account = makeAccount({ id: 'x1', label: 'Test-Codex', configDir: '/tmp/claunes-test/accounts/x1/codex', provider: 'codex' })

describe('createDevFakeCodex', () => {
  it('check, login, check, logout, check', async () => {
    const fake = createDevFakeCodex({ loginMs: 5 })
    const openUrl = vi.fn()
    const auth = createCodexAuth({ connect: fake.connect, openUrl, version: '9.9.9', log: vi.fn() })
    expect((await auth.check(account)).state).toBe('needs_login')

    const output: string[] = []
    const status = await auth.startLogin(account, (text) => output.push(text)).done
    expect(status).toMatchObject({ state: 'logged_in', email: 'test-codex@example.com', subscriptionType: 'go' })
    expect(output).toEqual(['https://auth.openai.com/oauth/authorize?fake=1\n'])
    expect(openUrl).toHaveBeenCalledTimes(1)

    expect((await auth.check(account)).state).toBe('logged_in')
    await auth.logout(account)
    expect((await auth.check(account)).state).toBe('needs_login')
  })

  it('answers an unknown method with Method not found and closes with exit 0 on stop', async () => {
    const fake = createDevFakeCodex({ loginMs: 5 })
    const connection = fake.connect(account)
    const closed = new Promise<string>((resolve) => connection.transport.onClose(resolve))
    const lines: string[] = []
    connection.transport.onLine((line) => lines.push(line))
    connection.transport.write(JSON.stringify({ id: 1, method: 'initialize', params: {} }))
    connection.transport.write(JSON.stringify({ method: 'initialized' }))
    connection.transport.write(JSON.stringify({ id: 2, method: 'nonsense/method', params: {} }))
    await new Promise((r) => setTimeout(r, 5))
    const answers = lines.map((l) => JSON.parse(l) as Record<string, unknown>)
    expect(answers.find((a) => a['id'] === 1)).toMatchObject({ result: { userAgent: 'dev-fake', codexHome: account.configDir } })
    expect(answers.find((a) => a['id'] === 2)).toMatchObject({ error: { code: -32601, message: 'Method not found' } })
    await connection.stop()
    expect(await closed).toBe('exit 0')
  })
})
