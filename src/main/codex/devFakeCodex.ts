import type { Account } from '../../shared/contracts'
import type { CodexConnection } from './connection'

/**
 * Slice 66, B6.2: a built-in fake of `codex app-server` for smoke runs (`CLAUNES_FAKE_CODEX=1`). It speaks the protocol of the check and
 * the login in memory: no process, no browser, no port 1455 and no file. The logged-in set lives in memory, per account id, for the life
 * of the app. Loaded only when the variable is set.
 */
export function createDevFakeCodex(options: { loginMs?: number } = {}): { connect(account: Account): CodexConnection } {
  const loginMs = options.loginMs ?? Number(process.env['CLAUNES_FAKE_CODEX_LOGIN_MS'] ?? 1500)
  const loggedIn = new Set<string>()

  function connect(account: Account): CodexConnection {
    const lineListeners: Array<(line: string) => void> = []
    const closeListeners: Array<(reason: string) => void> = []
    let closed = false
    let timer: ReturnType<typeof setTimeout> | undefined

    const emit = (message: Record<string, unknown>): void => {
      if (closed) return
      const line = JSON.stringify(message)
      for (const listener of [...lineListeners]) listener(line)
    }
    const close = (reason: string): void => {
      if (closed) return
      if (timer) clearTimeout(timer)
      closed = true
      for (const listener of [...closeListeners]) listener(reason)
    }

    const answer = (id: number, method: string): void => {
      switch (method) {
        case 'initialize':
          return emit({ id, result: { userAgent: 'dev-fake', codexHome: account.configDir, platformFamily: 'unix', platformOs: 'macos' } })
        case 'account/read':
          return emit({
            id,
            result: loggedIn.has(account.id)
              ? { account: { type: 'chatgpt', email: 'test-codex@example.com', planType: 'go', workspaceName: null }, userId: null, requiresOpenaiAuth: true }
              : { account: null, userId: null, requiresOpenaiAuth: true }
          })
        case 'account/login/start':
          emit({ id, result: { type: 'chatgpt', loginId: 'fake-login', authUrl: 'https://auth.openai.com/oauth/authorize?fake=1' } })
          timer = setTimeout(() => {
            loggedIn.add(account.id)
            emit({ method: 'account/login/completed', params: { loginId: 'fake-login', success: true, error: null, onboardingEntrypoint: null } })
          }, loginMs)
          return
        case 'account/login/cancel':
          if (timer) clearTimeout(timer)
          return emit({ id, result: { status: 'canceled' } })
        case 'account/logout':
          loggedIn.delete(account.id)
          return emit({ id, result: {} })
        default:
          return emit({ id, error: { code: -32601, message: 'Method not found' } })
      }
    }

    return {
      transport: {
        write(line) {
          if (closed) return
          let message: Record<string, unknown>
          try {
            message = JSON.parse(line) as Record<string, unknown>
          } catch {
            return
          }
          if (typeof message['method'] === 'string' && typeof message['id'] === 'number') answer(message['id'], message['method'])
        },
        onLine: (listener) => void lineListeners.push(listener),
        onClose: (listener) => void closeListeners.push(listener),
        close: () => close('exit 0')
      },
      stop: async () => close('exit 0')
    }
  }

  return { connect }
}
