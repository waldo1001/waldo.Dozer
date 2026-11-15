import type { Account } from '../../shared/contracts'
import type { CopilotAccountClient } from './connection'

/**
 * Slice 70, B6.2: the built-in fake of `CLAUNES_FAKE_COPILOT=1` for smoke runs. It answers the client methods of a check, a login and a
 * logout with no runtime, no browser and no port. The logged-in set lives in memory for the life of the app and writes no file.
 */
export function createDevFakeCopilot(options: { loginMs?: number } = {}): { open(account: Account): CopilotAccountClient } {
  const loginMs = options.loginMs ?? Number(process.env['CLAUNES_FAKE_COPILOT_LOGIN_MS'] ?? 1500)
  const loggedIn = new Set<string>()

  function open(account: Account): CopilotAccountClient {
    let timer: ReturnType<typeof setTimeout> | undefined
    let rejectWait: ((error: Error) => void) | undefined
    let method: 'web' | 'device-code' = 'web'
    let advances = 0

    const stopWaiting = (): void => {
      if (timer) clearTimeout(timer)
      timer = undefined
      rejectWait?.(new Error('fake: the login was cancelled'))
      rejectWait = undefined
    }

    const login = {
      begin: async (params: { method?: 'web' | 'device-code' }) => {
        method = params.method ?? 'web'
        advances = 0
        return method === 'device-code'
          ? { flowId: 'fake-flow', step: { kind: 'device-code', userCode: 'FAKE-0000', verificationUri: 'https://github.com/login/device', expiresIn: 900, interval: 5 } }
          : { flowId: 'fake-flow', step: { kind: 'open-url', url: 'https://github.com/login/oauth/authorize?fake=1' } }
      },
      advance: async (params: { flowId: string; input?: string }) => {
        advances += 1
        if (params.input === 'allow') {
          loggedIn.add(account.id)
          return { kind: 'completed', result: { status: 'completed', host: 'https://github.com', login: 'test-copilot' } }
        }
        if (advances === 1) {
          await new Promise<void>((resolve, reject) => {
            rejectWait = reject
            timer = setTimeout(resolve, loginMs)
          })
        }
        return { kind: 'completed', result: { status: 'needs-plaintext-consent' } }
      },
      cancel: async () => stopWaiting()
    }
    const session = { rpc: { accounts: { login } } }
    const client = {
      start: async () => undefined,
      stop: async () => {
        stopWaiting()
        return [] as Error[]
      },
      forceStop: async () => undefined,
      getAuthStatus: async () => (loggedIn.has(account.id) ? { isAuthenticated: true, authType: 'user', host: 'https://github.com', login: 'test-copilot' } : { isAuthenticated: false }),
      createSession: async () => session,
      rpc: {
        account: {
          getAllUsers: async () => (loggedIn.has(account.id) ? [{ selectionId: 'fake-user' }] : []),
          logout: async () => {
            loggedIn.delete(account.id)
            return {}
          }
        }
      }
    }
    return client as unknown as CopilotAccountClient
  }

  return { open }
}
