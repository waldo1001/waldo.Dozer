import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createAuthService } from '../src/main/auth/service'
import type { AccountStatus } from '../src/shared/contracts'
import { FakeCli, makeAccount } from './authFakes'
import { startFakeOllama, type FakeOllama } from './fakes/fakeOllama'

// Slice 186a, B5: the auth service checks a local account against the (fake) server, on the timer too, and refuses every login.
let fake: FakeOllama | null = null
afterEach(async () => {
  vi.useRealTimers()
  await fake?.close()
  fake = null
})

const NO_LOGIN = 'A local model account has no login.'
const localAccount = (url: string) => makeAccount({ id: 'l1', label: 'Test-Local', configDir: '/tmp/claunes-test/accounts/l1/claude', provider: 'local', local: { baseUrl: url, model: 'test-tools:1b', token: 'ollama', contextWindow: 65536 } })

async function setup(mode: 'ok' | 'forbidden' = 'ok', modelsHere = [{ name: 'test-tools:1b', capabilities: ['tools'] }]) {
  fake = await startFakeOllama({ models: modelsHere, mode })
  const cli = new FakeCli()
  const account = localAccount(fake.url)
  const persist = vi.fn()
  const emitStatus = vi.fn()
  const service = createAuthService({ accounts: () => [account], persist, emitStatus, emitOutput: vi.fn(), cli, baseEnv: { HOME: '/Users/t', PATH: '/usr/bin' }, log: vi.fn(), interval: 100 })
  return { service, cli, persist, emitStatus, account }
}

describe('createAuthService with a local account', () => {
  it('the start pass checks it against the server, starts no claude, and stores the state and the local check', async () => {
    const { service, cli, persist, emitStatus } = await setup()
    await vi.waitFor(() => expect(persist).toHaveBeenCalled())
    expect(cli.runs).toHaveLength(0)
    expect(persist).toHaveBeenCalledWith('l1', expect.objectContaining({ lastAuthState: 'logged_in', lastLocalCheck: 'reachable' }))
    const status = emitStatus.mock.calls[0]?.[1] as AccountStatus
    expect(status).toMatchObject({ state: 'logged_in', local: 'reachable', warnings: [] })
    service.stop()
  })

  it('status() on a local account calls the server and no claude, and reports model_missing', async () => {
    const { service, cli } = await setup('ok', [{ name: 'other:1b', capabilities: ['tools'] }])
    const status = await service.status('l1')
    expect(status).toMatchObject({ state: 'error', local: 'model_missing' })
    expect(cli.runs).toHaveLength(0)
    expect(fake!.requests.every((r) => r.startsWith('GET /api/tags'))).toBe(true)
    service.stop()
  })

  it('an unreachable server persists an error with local unreachable', async () => {
    const { service, persist } = await setup('forbidden')
    await vi.waitFor(() => expect(persist).toHaveBeenCalled())
    expect(persist).toHaveBeenCalledWith('l1', expect.objectContaining({ lastAuthState: 'error', lastLocalCheck: 'unreachable' }))
    service.stop()
  })

  it('is on the timer: it is checked again after the interval', async () => {
    const { service } = await setup()
    await vi.waitFor(() => expect(fake!.requests.length).toBeGreaterThanOrEqual(1))
    const before = fake!.requests.length
    await vi.waitFor(() => expect(fake!.requests.length).toBeGreaterThan(before), { timeout: 3000 })
    service.stop()
  })

  it.each([
    ['login', (s: Awaited<ReturnType<typeof setup>>['service']) => s.login('l1')],
    ['login with a code', (s: Awaited<ReturnType<typeof setup>>['service']) => s.login('l1', { method: 'device-code' })],
    ['submitLoginCode', (s: Awaited<ReturnType<typeof setup>>['service']) => s.submitLoginCode('l1', '123456')],
    ['logout', (s: Awaited<ReturnType<typeof setup>>['service']) => s.logout('l1')]
  ])('%s throws that a local model account has no login', async (_name, call) => {
    const { service, cli } = await setup()
    await expect(call(service)).rejects.toThrow(NO_LOGIN)
    expect(cli.runs.filter((r) => /login|logout/.test(JSON.stringify(r)))).toHaveLength(0)
    service.stop()
  })

  it('markNeedsLogin leaves a local account alone: a 401 in a local session is only a recheck, never needs_login or Needs me (P10)', async () => {
    const { service, persist, emitStatus } = await setup()
    await vi.waitFor(() => expect(persist).toHaveBeenCalled())
    const before = persist.mock.calls.length
    const emitted = emitStatus.mock.calls.length
    service.markNeedsLogin('l1')
    expect(persist.mock.calls.length).toBe(before)
    expect(emitStatus.mock.calls.length).toBe(emitted)
    expect(service.getLastStatus('l1')?.state).toBe('logged_in')
    // a later check is not forced to needs_login either
    expect(await service.status('l1')).toMatchObject({ state: 'logged_in', local: 'reachable' })
    expect(persist.mock.calls.every((c) => (c[1] as { lastAuthState: string }).lastAuthState !== 'needs_login')).toBe(true)
    service.stop()
  })
})
