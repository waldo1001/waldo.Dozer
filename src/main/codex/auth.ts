import type { Account, AccountStatus } from '../../shared/contracts'
import type { LoginRun } from '../auth/login'
import { errorStatus, neutralStatus, tail } from '../auth/status'
import { log as defaultLog } from '../platform/log'
import type { CodexConnection } from './connection'
import { RpcTimeoutError, codexHandshake, createRpcPeer, type RpcPeer } from './rpc'

/** Slice 66 (decisions 654-669): the Codex login of an account, checked and driven through short `codex app-server` processes. */
export const CODEX_CHECK_TIMEOUT_MS = 20_000
export const CODEX_LOGIN_TIMEOUT_MS = 10 * 60_000
export const CODEX_CANCEL_TIMEOUT_MS = 3_000
export const CODEX_AUTH_HOST = 'auth.openai.com'

export interface CodexAuthDeps {
  connect: (account: Account) => CodexConnection
  openUrl: (url: string) => void | Promise<void>
  /** The app version, sent as clientInfo.version. */
  version: string
  now?: () => Date
  log?: typeof defaultLog
  loginTimeoutMs?: number
  checkTimeoutMs?: number
}

export interface CodexAuth {
  /** The stored login only (`refreshToken: false`, decision 659). Never throws. */
  check(account: Account): Promise<AccountStatus>
  startLogin(account: Account, onOutput: (text: string) => void): LoginRun
  logout(account: Account): Promise<void>
}

const isObject = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value)
const text = (value: unknown): string | null => (typeof value === 'string' && value.length > 0 ? value : null)
const messageOf = (error: unknown): string => (error instanceof Error ? error.message : String(error))

/** P16: only an `https://auth.openai.com/` address is ever shown or opened. The host is compared whole: no suffix, no userinfo trick. */
export function isCodexSignInUrl(value: unknown): value is string {
  if (typeof value !== 'string') return false
  try {
    const url = new URL(value)
    return url.protocol === 'https:' && url.hostname === CODEX_AUTH_HOST && url.username === '' && url.password === ''
  } catch {
    return false
  }
}

/** The answer of `account/read` as an `AccountStatus` (B3.4). */
export function codexStatusOf(answer: unknown, account: Pick<Account, 'lastAccountEmail'>, now: Date): AccountStatus {
  const base = { organization: null, subscriptionType: null, email: null, checkedAt: now.toISOString(), accountChanged: false, warnings: [] as string[] }
  const failed = (warning: string): AccountStatus => ({ ...base, state: 'error', warnings: [warning] })
  if (!isObject(answer) || !('account' in answer)) return failed('Codex gave no usable account answer.')
  const inner = answer['account']
  if (inner === null) return { ...base, state: 'needs_login' }
  if (!isObject(inner)) return failed('Codex gave no usable account answer.')
  if (inner['type'] !== 'chatgpt') return failed('This Codex folder holds a login that is not a ChatGPT login.')
  const email = text(inner['email'])
  const plan = text(inner['planType'])
  return {
    ...base,
    state: 'logged_in',
    email,
    organization: text(inner['workspaceName']),
    subscriptionType: plan === null || plan === 'unknown' ? null : plan,
    accountChanged: email !== null && account.lastAccountEmail !== null && email !== account.lastAccountEmail
  }
}

export function createCodexAuth(deps: CodexAuthDeps): CodexAuth {
  const log = deps.log ?? defaultLog
  const now = (): Date => (deps.now ?? (() => new Date()))()
  const statusDeps = { now: deps.now, settingsWarnings: (): string[] => [] }
  const timeoutMs = deps.checkTimeoutMs ?? CODEX_CHECK_TIMEOUT_MS
  const failure = (warning: string): AccountStatus => errorStatus(statusDeps, warning)

  const checks = new Map<string, Promise<AccountStatus>>()
  /** The login that runs now, in the whole app (decision 658): one Codex login owns port 1455. */
  let active: { account: Account } | null = null
  /** The login of each account, so a check of that account waits for it. */
  const loginOf = new Map<string, Promise<AccountStatus>>()

  async function runCheck(account: Account): Promise<AccountStatus> {
    for (;;) {
      const login = loginOf.get(account.id)
      if (!login) break
      await login.catch(() => undefined)
    }
    let connection: CodexConnection
    try {
      connection = deps.connect(account)
    } catch (error) {
      return failure(messageOf(error))
    }
    const peer = createRpcPeer(connection.transport, { defaultTimeoutMs: timeoutMs })
    let status: AccountStatus
    try {
      log('debug', 'auth', 'codex account/read', { accountId: account.id })
      await codexHandshake(peer, { version: deps.version })
      const answer = await peer.request('account/read', { refreshToken: false })
      status = codexStatusOf(answer, account, now())
    } catch (error) {
      status = failure(error instanceof RpcTimeoutError ? 'Codex did not answer within 20 seconds.' : `Codex check failed: ${tail(messageOf(error))}`)
    } finally {
      peer.close()
      await connection.stop()
    }
    log('debug', 'auth', 'codex account/read finished', { accountId: account.id, state: status.state })
    return status
  }

  function check(account: Account): Promise<AccountStatus> {
    const running = checks.get(account.id)
    if (running) return running
    const promise = runCheck(account).finally(() => {
      if (checks.get(account.id) === promise) checks.delete(account.id)
    })
    checks.set(account.id, promise)
    return promise
  }

  function startLogin(account: Account, onOutput: (text: string) => void): LoginRun {
    const refuse = (warning: string): LoginRun => ({
      done: Promise.resolve(failure(warning)),
      cancel: () => undefined,
      kill: () => undefined,
      submitCode: () => {
        throw new Error('A Codex login takes no code.')
      }
    })
    if (active) return refuse(`Another Codex login is running (${active.account.label}). Finish or cancel it first.`)
    const slot = { account }
    active = slot

    let cancelRequested = false
    let killed = false
    let ended = false
    let connection: CodexConnection | undefined
    let peer: RpcPeer | undefined
    let loginId: string | undefined
    let stopping: Promise<void> | undefined
    let wake: () => void = () => undefined
    const woken = new Promise<void>((resolve) => (wake = resolve))
    const stopConnection = (): Promise<void> => (stopping ??= connection ? connection.stop() : Promise.resolve())
    const cancelled = (): AccountStatus => ({ ...neutralStatus(statusDeps), cancelled: true })

    /** B4.7: cancel at Codex; the answer and any error are ignored. */
    const cancelAtCodex = async (): Promise<void> => {
      if (!peer || loginId === undefined) return
      try {
        await peer.request('account/login/cancel', { loginId }, { timeoutMs: CODEX_CANCEL_TIMEOUT_MS })
      } catch {
        // the login is over either way
      }
    }

    const body = async (): Promise<AccountStatus> => {
      try {
        connection = deps.connect(account)
      } catch (error) {
        return failure(`could not start Codex: ${messageOf(error)}`)
      }
      const rpc = createRpcPeer(connection.transport, { defaultTimeoutMs: timeoutMs })
      peer = rpc
      const early: unknown[] = []
      let completed: (params: Record<string, unknown>) => void = () => undefined
      const completion = new Promise<Record<string, unknown>>((resolve) => (completed = resolve))
      const matches = (params: Record<string, unknown>): boolean => params['loginId'] === null || params['loginId'] === loginId
      rpc.onNotification((method, params) => {
        if (method !== 'account/login/completed' || !isObject(params)) return
        if (loginId === undefined) early.push(params)
        else if (matches(params)) completed(params)
      })

      let timer: ReturnType<typeof setTimeout> | undefined
      try {
        await codexHandshake(rpc, { version: deps.version })
        if (cancelRequested) return cancelled()
        const answer = await rpc.request<unknown>('account/login/start', { type: 'chatgpt' })
        const id = isObject(answer) ? text(answer['loginId']) : null
        if (id !== null) loginId = id
        if (cancelRequested) {
          if (!killed) await cancelAtCodex()
          return cancelled()
        }
        const authUrl = isObject(answer) ? answer['authUrl'] : undefined
        if (!isObject(answer) || answer['type'] !== 'chatgpt' || id === null || !isCodexSignInUrl(authUrl)) {
          await cancelAtCodex()
          return failure('Codex gave an unexpected sign-in address.')
        }
        for (const params of early) if (isObject(params) && matches(params)) completed(params)
        onOutput(authUrl + '\n')
        try {
          await deps.openUrl(authUrl)
        } catch {
          // the address is on the sheet; never logged (it holds the login's state value)
          log('warn', 'auth', 'could not open the Codex sign-in page', { accountId: account.id })
        }

        const timeout = new Promise<'timeout'>((resolve) => {
          timer = setTimeout(() => resolve('timeout'), deps.loginTimeoutMs ?? CODEX_LOGIN_TIMEOUT_MS)
        })
        const outcome = await Promise.race([
          completion.then((params) => ({ kind: 'completed' as const, params })),
          rpc.closed.then((reason) => ({ kind: 'closed' as const, reason })),
          woken.then(() => ({ kind: 'interrupted' as const })),
          timeout.then(() => ({ kind: 'timeout' as const }))
        ])
        if (killed || outcome.kind === 'interrupted') {
          if (!killed) await cancelAtCodex()
          return cancelled()
        }
        if (outcome.kind === 'closed') return failure(`Codex stopped during the login: ${outcome.reason}`)
        if (outcome.kind === 'timeout') {
          await cancelAtCodex()
          return failure('login timed out after 10 minutes')
        }
        if (outcome.params['success'] !== true) {
          const reason = text(outcome.params['error'])
          return failure(reason ? tail(reason) : 'The login did not finish.')
        }
        const read = await rpc.request('account/read', { refreshToken: false })
        const status = codexStatusOf(read, account, now())
        return status.state === 'logged_in' ? status : failure('The login finished, but Codex reports no account.')
      } catch (error) {
        if (killed) return cancelled()
        return failure(`Codex login failed: ${tail(messageOf(error))}`)
      } finally {
        if (timer) clearTimeout(timer)
      }
    }

    log('info', 'auth', 'login started', { accountId: account.id })
    const self: { done?: Promise<AccountStatus> } = {}
    const done: Promise<AccountStatus> = (self.done = (async () => {
      let status: AccountStatus
      try {
        status = await body()
      } finally {
        peer?.close()
        await stopConnection()
        ended = true
        if (active === slot) active = null
        if (loginOf.get(account.id) === self.done) loginOf.delete(account.id)
      }
      log('info', 'auth', status.cancelled ? 'login cancelled' : 'login finished', status.cancelled ? { accountId: account.id } : { accountId: account.id, state: status.state })
      return status
    })())
    loginOf.set(account.id, done)

    return {
      done,
      cancel() {
        if (ended || cancelRequested) return
        cancelRequested = true
        wake()
      },
      kill() {
        if (ended || killed) return
        killed = true
        cancelRequested = true
        wake()
        peer?.close()
        void stopConnection()
      },
      submitCode() {
        throw new Error('A Codex login takes no code.')
      }
    }
  }

  async function logout(account: Account): Promise<void> {
    let connection: CodexConnection | undefined
    let peer: RpcPeer | undefined
    try {
      connection = deps.connect(account)
      peer = createRpcPeer(connection.transport, { defaultTimeoutMs: timeoutMs })
      await codexHandshake(peer, { version: deps.version })
      await peer.request('account/logout', undefined, { timeoutMs })
    } catch (error) {
      throw new Error(`Codex logout failed: ${tail(messageOf(error))}`)
    } finally {
      peer?.close()
      await connection?.stop()
    }
  }

  return { check, startLogin, logout }
}
