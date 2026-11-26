import { join } from 'node:path'
import { describe, expect, it, vi, type Mock } from 'vitest'
import { createCopilotAuth } from '../src/main/copilot/auth'
import type { CopilotAccountClient } from '../src/main/copilot/connection'
import { makeAccount } from './fakes/sessionsHarness'

// Slice 70a, B4: the browser and device-code login, the cancel and the logout, on a scripted client. No runtime, no browser.
const ADDRESS = 'https://github.com/login/oauth/authorize?x=1'
const USER = { isAuthenticated: true, authType: 'user', host: 'https://github.com', login: 'waldo' }
const accountOf = (id: string, label: string) => makeAccount({ id, label, configDir: `/tmp/claunes-test/accounts/${id}/copilot`, provider: 'copilot' })
const A = accountOf('ka', 'Test-A')
const B = accountOf('kb', 'Test-B')
const tick = (ms = 5) => new Promise((resolve) => setTimeout(resolve, ms))
const NEVER = (): Promise<never> => new Promise(() => undefined)

const consent = { kind: 'completed', result: { status: 'needs-plaintext-consent' } }
const done = { kind: 'completed', result: { status: 'completed', host: 'https://github.com', login: 'waldo' } }

interface Script {
  begin?: unknown
  /** Answers of `advance`, in order; a function is called and its result awaited. */
  advances?: unknown[]
  authStatus?: unknown
  /** Per client (in the order they are opened): getAuthStatus answers in order; afterwards `authStatus ?? USER`. */
  authStatuses?: unknown[][]
  users?: unknown[]
  logoutRejects?: boolean
}

interface ScriptedClient {
  client: CopilotAccountClient
  raw: { start: Mock; stop: Mock; forceStop: Mock; getAuthStatus: Mock; createSession: Mock }
  login: { begin: Mock; advance: Mock; cancel: Mock }
  accountRpc: { getAllUsers: Mock; logout: Mock }
  inputs: unknown[]
}

function setup(script: Script = {}, over: { loginTimeoutMs?: number; openUrl?: (url: string) => void | Promise<void> } = {}) {
  const clients: ScriptedClient[] = []
  function makeClient(): ScriptedClient {
    const queue = [...(script.advances ?? [consent, done])]
    const statuses = [...(script.authStatuses?.[clients.length] ?? [])]
    const inputs: unknown[] = []
    const login = {
      begin: vi.fn(async () => script.begin ?? { flowId: 'F', step: { kind: 'open-url', url: ADDRESS } }),
      advance: vi.fn(async (params: { flowId: string; input?: string }) => {
        inputs.push(params.input)
        const next = queue.shift()
        return typeof next === 'function' ? (next as () => unknown)() : next
      }),
      cancel: vi.fn(async () => undefined)
    }
    const accountRpc = {
      getAllUsers: vi.fn(async () => script.users ?? []),
      logout: vi.fn(async (_p: unknown) => {
        if (script.logoutRejects) throw new Error('boom')
        return {}
      })
    }
    const session = { rpc: { accounts: { login } } }
    const client = {
      start: vi.fn(async () => undefined),
      stop: vi.fn(async () => []),
      forceStop: vi.fn(async () => undefined),
      getAuthStatus: vi.fn(async () => (statuses.length > 0 ? statuses.shift() : (script.authStatus ?? USER))),
      createSession: vi.fn(async (_config: unknown) => session),
      rpc: { account: accountRpc }
    }
    const entry = { client: client as unknown as CopilotAccountClient, raw: client, login, accountRpc, inputs }
    clients.push(entry)
    return entry
  }
  const open = vi.fn(() => makeClient().client)
  const openUrl = vi.fn(over.openUrl ?? (() => undefined))
  const log = vi.fn()
  const auth = createCopilotAuth({ open, openUrl, now: () => new Date('2026-11-15T10:00:00.000Z'), log, loginTimeoutMs: over.loginTimeoutMs, confirmPollMs: 1, env: { CLAUNES_HOME: '/tmp/claunes-test' } })
  return { auth, open, openUrl, clients, log }
}

describe('startLogin, the browser flow (B4)', () => {
  it('shows the address once, opens it once, answers allow once, and ends logged_in', async () => {
    const { auth, openUrl, clients, log } = setup()
    const onOutput = vi.fn()
    const status = await auth.startLogin(A, onOutput).done
    expect(status).toMatchObject({ state: 'logged_in', email: 'waldo' })
    expect(onOutput).toHaveBeenCalledTimes(1)
    expect(onOutput).toHaveBeenCalledWith(ADDRESS + '\n')
    expect(openUrl).toHaveBeenCalledTimes(1)
    expect(openUrl).toHaveBeenCalledWith(ADDRESS)
    expect(clients[0]!.login.begin).toHaveBeenCalledWith({ kind: 'githubDotCom', method: 'web' })
    expect(clients[0]!.inputs).toEqual([undefined, 'allow'])
    expect(clients[0]!.raw.stop).toHaveBeenCalledTimes(1)
    const config = clients[0]!.raw.createSession.mock.calls[0]![0] as { workingDirectory: string; onPermissionRequest: () => unknown }
    expect(config.workingDirectory).toBe(join('/tmp/claunes-test', 'copilot-cwd'))
    expect(config).toMatchObject({ enableConfigDiscovery: false }) // slice 82b (P18): the login session discovers nothing either
    expect(config).not.toHaveProperty('trustWorkingDirectory')
    expect(config.onPermissionRequest()).toEqual({ kind: 'reject' })
    const logged = JSON.stringify(log.mock.calls)
    expect(logged).not.toContain('github.com')
    expect(logged).not.toContain('waldo')
  })

  it('declined after allow says the login was not stored', async () => {
    const { auth } = setup({ advances: [consent, { kind: 'completed', result: { status: 'declined' } }] })
    const status = await auth.startLogin(A, vi.fn()).done
    expect(status).toMatchObject({ state: 'error', warnings: ['Copilot did not store the login.'] })
  })

  it('a completed login that leaves no user is an error', async () => {
    const { auth } = setup({ authStatus: { isAuthenticated: false } })
    const status = await auth.startLogin(A, vi.fn()).done
    expect(status).toMatchObject({ state: 'error', warnings: ['The login finished, but Copilot reports no account.'] })
  })

  it('slice 70 M1: a login not visible yet on the same runtime is asked again until it shows (no second runtime)', async () => {
    const { auth, open, clients } = setup({ authStatuses: [[{ isAuthenticated: false }, { isAuthenticated: true, authType: 'user' }, USER]] })
    const status = await auth.startLogin(A, vi.fn()).done
    expect(status).toMatchObject({ state: 'logged_in', email: 'waldo' })
    expect(clients[0]!.raw.getAuthStatus).toHaveBeenCalledTimes(3)
    expect(open).toHaveBeenCalledTimes(1)
  })

  it('slice 70 M1: still not visible after the polls, a fresh runtime confirms the stored login', async () => {
    const notYet = Array.from({ length: 9 }, () => ({ isAuthenticated: false }))
    const { auth, open, clients } = setup({ authStatuses: [notYet, [USER]] })
    const status = await auth.startLogin(A, vi.fn()).done
    expect(status).toMatchObject({ state: 'logged_in', email: 'waldo' })
    expect(clients[0]!.raw.getAuthStatus).toHaveBeenCalledTimes(9)
    expect(open).toHaveBeenCalledTimes(2)
    // never two runtimes on one home: the first is stopped before the fresh one is opened
    expect(clients[0]!.raw.stop.mock.invocationCallOrder[0]!).toBeLessThan(open.mock.invocationCallOrder[1]!)
    expect(clients[1]!.raw.stop).toHaveBeenCalledTimes(1)
  })

  it('slice 70 M1: a login that is not the folder own is refused at once, never polled or accepted', async () => {
    const { auth, open, clients } = setup({ authStatuses: [[{ isAuthenticated: true, authType: 'gh-cli', login: 'someone' }]] })
    const status = await auth.startLogin(A, vi.fn()).done
    expect(status.state).toBe('error')
    expect(status.warnings[0]).toMatch(/not this account's own \(gh-cli\)/)
    expect(clients[0]!.raw.getAuthStatus).toHaveBeenCalledTimes(1)
    expect(open).toHaveBeenCalledTimes(1)
  })

  it('needs-account-selection cancels the flow, signs the folder out and gives the P11 text', async () => {
    const { auth, clients } = setup({ advances: [consent, { kind: 'completed', result: { status: 'needs-account-selection' } }], users: [{ selectionId: 'u1' }] })
    const status = await auth.startLogin(A, vi.fn()).done
    expect(status.state).toBe('error')
    expect(status.warnings).toEqual(['Copilot asks to pick an account, which Claunes does not support yet. Log out of the other GitHub account in your browser and try again.'])
    expect(clients[0]!.login.cancel).toHaveBeenCalledWith({ flowId: 'F' })
    expect(clients[0]!.accountRpc.logout).toHaveBeenCalledWith({ selectionId: 'u1' })
  })

  it('an address that is not github.com is never shown or opened, and the flow is cancelled', async () => {
    const { auth, openUrl, clients } = setup({ begin: { flowId: 'F', step: { kind: 'open-url', url: 'https://evil.test/x' } } })
    const onOutput = vi.fn()
    const status = await auth.startLogin(A, onOutput).done
    expect(status).toMatchObject({ state: 'error', warnings: ['Copilot gave an unexpected sign-in address.'] })
    expect(onOutput).not.toHaveBeenCalled()
    expect(openUrl).not.toHaveBeenCalled()
    expect(clients[0]!.login.cancel).toHaveBeenCalledWith({ flowId: 'F' })
  })

  it('a device-code step with another page gives the same refusal', async () => {
    const { auth, openUrl } = setup({ begin: { flowId: 'F', step: { kind: 'device-code', userCode: 'ABCD-1234', verificationUri: 'https://evil.test/device', expiresIn: 900, interval: 5 } } })
    const onOutput = vi.fn()
    const status = await auth.startLogin(A, onOutput, 'device-code').done
    expect(status.warnings).toEqual(['Copilot gave an unexpected sign-in address.'])
    expect(onOutput).not.toHaveBeenCalled()
    expect(openUrl).not.toHaveBeenCalled()
  })

  it('an open that fails does not stop the login', async () => {
    const { auth, log } = setup({}, { openUrl: () => Promise.reject(new Error(`no browser for ${ADDRESS}`)) })
    const status = await auth.startLogin(A, vi.fn()).done
    expect(status.state).toBe('logged_in')
    expect(JSON.stringify(log.mock.calls)).not.toContain('github.com')
  })
})

describe('startLogin, the device code (B4.8)', () => {
  it('begins with the method, shows the code and the page, then consent and success', async () => {
    const step = { kind: 'device-code', userCode: 'ABCD-1234', verificationUri: 'https://github.com/login/device', expiresIn: 900, interval: 5 }
    const { auth, openUrl, clients, log } = setup({ begin: { flowId: 'F', step } })
    const onOutput = vi.fn()
    const status = await auth.startLogin(A, onOutput, 'device-code').done
    expect(status.state).toBe('logged_in')
    expect(clients[0]!.login.begin).toHaveBeenCalledWith({ kind: 'githubDotCom', method: 'device-code' })
    expect(onOutput).toHaveBeenCalledWith('Device code: ABCD-1234\nhttps://github.com/login/device\n')
    expect(openUrl).toHaveBeenCalledWith('https://github.com/login/device')
    expect(clients[0]!.inputs).toEqual([undefined, 'allow'])
    expect(JSON.stringify(log.mock.calls)).not.toContain('ABCD')
  })
})

describe('startLogin, timeout and strange steps (B4.9)', () => {
  it('an advance that never answers times out, cancels the flow and says so', async () => {
    const { auth, clients } = setup({ advances: [NEVER] }, { loginTimeoutMs: 20 })
    const status = await auth.startLogin(A, vi.fn()).done
    expect(status).toMatchObject({ state: 'error', warnings: ['login timed out after 10 minutes'] })
    expect(clients[0]!.login.cancel).toHaveBeenCalledWith({ flowId: 'F' })
    expect(clients[0]!.raw.stop).toHaveBeenCalledTimes(1)
  })

  it('input-required is refused with its kind and the flow is cancelled', async () => {
    const { auth, clients } = setup({ begin: { flowId: 'F', step: { kind: 'input-required', prompt: 'host?' } } })
    const status = await auth.startLogin(A, vi.fn()).done
    expect(status.warnings).toEqual(['Copilot asked for something Claunes does not support (input-required).'])
    expect(clients[0]!.login.cancel).toHaveBeenCalledTimes(1)
  })

  it('an error step gives its message, or a plain line', async () => {
    const withMessage = setup({ advances: [{ kind: 'error', message: 'access denied' }] })
    expect((await withMessage.auth.startLogin(A, vi.fn()).done).warnings).toEqual(['access denied'])
    const without = setup({ advances: [{ kind: 'error', message: '' }] })
    expect((await without.auth.startLogin(A, vi.fn()).done).warnings).toEqual(['The login did not finish.'])
  })

  it('a rejected call is a plain failure with its text, never "stopped" while Claunes did not stop the client', async () => {
    const { auth } = setup({ advances: [() => Promise.reject(new Error('Connection is closed.'))] })
    const status = await auth.startLogin(A, vi.fn()).done
    expect(status.warnings).toEqual(['Copilot login failed: Connection is closed.'])
  })

  it('an awaiting step advances again', async () => {
    const { auth, clients } = setup({ advances: [{ kind: 'awaiting' }, consent, done] })
    const status = await auth.startLogin(A, vi.fn()).done
    expect(status.state).toBe('logged_in')
    expect(clients[0]!.inputs).toEqual([undefined, undefined, 'allow'])
  })

  it('a failed open gives the could-not-start text', async () => {
    const auth = createCopilotAuth({
      open: () => {
        throw new Error('no runtime')
      },
      openUrl: vi.fn(),
      log: vi.fn()
    })
    const status = await auth.startLogin(A, vi.fn()).done
    expect(status.warnings).toEqual(['could not start Copilot: no runtime'])
  })
})

describe('cancel, kill and submitCode (B4.10)', () => {
  it('cancel after the address cancels at Copilot, stops the client and resolves cancelled', async () => {
    const { auth, clients } = setup({ advances: [NEVER] })
    const onOutput = vi.fn()
    const run = auth.startLogin(A, onOutput)
    await tick()
    expect(onOutput).toHaveBeenCalledTimes(1)
    run.cancel()
    const status = await run.done
    expect(status.cancelled).toBe(true)
    expect(clients[0]!.login.cancel).toHaveBeenCalledWith({ flowId: 'F' })
    expect(clients[0]!.raw.stop).toHaveBeenCalledTimes(1)
  })

  it('kill stops the client and sends no cancel', async () => {
    const { auth, clients } = setup({ advances: [NEVER] })
    const run = auth.startLogin(A, vi.fn())
    await tick()
    run.kill()
    const status = await run.done
    expect(status.cancelled).toBe(true)
    expect(clients[0]!.raw.stop).toHaveBeenCalled()
    expect(clients[0]!.login.cancel).not.toHaveBeenCalled()
  })

  it('submitCode always throws', () => {
    const { auth } = setup({ advances: [NEVER] })
    const run = auth.startLogin(A, vi.fn())
    expect(() => run.submitCode('x')).toThrow('A Copilot login takes no code.')
    run.kill()
  })

  it('cancel and kill after the end do nothing', async () => {
    const { auth, clients } = setup()
    const run = auth.startLogin(A, vi.fn())
    await run.done
    run.cancel()
    run.kill()
    expect(clients[0]!.login.cancel).not.toHaveBeenCalled()
  })
})

describe('one Copilot login at a time (B4.1)', () => {
  it('a second account is refused at once and opens nothing', async () => {
    const { auth, open } = setup({ advances: [NEVER] })
    const first = auth.startLogin(A, vi.fn())
    await tick()
    const second = auth.startLogin(B, vi.fn())
    const status = await second.done
    expect(status).toMatchObject({ state: 'error', warnings: ['Another Copilot login is running (Test-A). Finish or cancel it first.'] })
    expect(open).toHaveBeenCalledTimes(1)
    first.kill()
    await first.done
    // the slot is free again
    const third = auth.startLogin(B, vi.fn())
    await tick()
    expect(open).toHaveBeenCalledTimes(2)
    third.kill()
    await third.done
  })

  it('a check of that account waits for its login', async () => {
    const { auth, clients } = setup({ advances: [consent, done] })
    const run = auth.startLogin(A, vi.fn())
    const check = auth.check(A)
    await run.done
    const status = await check
    expect(status.state).toBe('logged_in')
    expect(clients).toHaveLength(2)
  })
})

describe('logout (B4.11)', () => {
  it('signs out every user with a selectionId and stops each time', async () => {
    const { auth, clients } = setup({ users: [{ selectionId: 'u1' }, { selectionId: 'u2' }, { selectionId: '' }, {}] })
    await auth.logout(A)
    expect(clients[0]!.accountRpc.logout.mock.calls).toEqual([[{ selectionId: 'u1' }], [{ selectionId: 'u2' }]])
    expect(clients[0]!.raw.stop).toHaveBeenCalledTimes(1)
  })

  it('no user, no call', async () => {
    const { auth, clients } = setup({ users: [] })
    await auth.logout(A)
    expect(clients[0]!.accountRpc.logout).not.toHaveBeenCalled()
    expect(clients[0]!.raw.stop).toHaveBeenCalledTimes(1)
  })

  it('a rejecting logout throws the text and still stops', async () => {
    const { auth, clients } = setup({ users: [{ selectionId: 'u1' }], logoutRejects: true })
    await expect(auth.logout(A)).rejects.toThrow('Copilot logout failed: boom')
    expect(clients[0]!.raw.stop).toHaveBeenCalledTimes(1)
  })
})
