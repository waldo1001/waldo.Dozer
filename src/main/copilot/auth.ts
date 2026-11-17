import type { Account, AccountStatus } from '../../shared/contracts'
import type { LoginRun } from '../auth/login'
import { errorStatus, neutralStatus, tail } from '../auth/status'
import { log as defaultLog } from '../platform/log'
import { paths } from '../platform/paths'
import { stopCopilotClient } from './client'
import type { CopilotAccountClient } from './connection'

/** Slice 70 (decisions 705, 706, 710, 724): the Copilot login of an account, checked and driven through short runtimes. */
export const COPILOT_CHECK_TIMEOUT_MS = 30_000
export const COPILOT_LOGIN_TIMEOUT_MS = 10 * 60_000
export const COPILOT_CANCEL_TIMEOUT_MS = 3_000
export const COPILOT_AUTH_HOST = 'github.com'
export const COPILOT_DEVICE_URL = 'https://github.com/login/device'
const COPILOT_HOST_URL = 'https://github.com'

export type CopilotLoginMethod = 'web' | 'device-code'

export interface CopilotAuthDeps {
  open: (account: Account) => CopilotAccountClient
  openUrl: (url: string) => void | Promise<void>
  env?: NodeJS.ProcessEnv
  now?: () => Date
  log?: typeof defaultLog
  loginTimeoutMs?: number
  checkTimeoutMs?: number
  /** Slice 70 follow-up (decision 752): the pause between two getAuthStatus calls after a login; tests pass 1. */
  confirmPollMs?: number
}

export interface CopilotAuth {
  /** The stored login only; one short runtime asking `getAuthStatus`. Never throws. */
  check(account: Account): Promise<AccountStatus>
  startLogin(account: Account, onOutput: (text: string) => void, method?: CopilotLoginMethod): LoginRun
  logout(account: Account): Promise<void>
}

/** The one text for an answer Claunes cannot read; the login's fresh-runtime fallback compares against it. */
const NO_USABLE_ANSWER = 'Copilot gave no usable account answer.'

const isObject = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value)
const text = (value: unknown): string | null => (typeof value === 'string' && value.length > 0 ? value : null)
const messageOf = (error: unknown): string => (error instanceof Error ? error.message : String(error))

/** P11: only an `https://github.com/` address (default port) is ever shown or opened. The host is compared whole: no suffix, no userinfo trick. */
export function isCopilotSignInUrl(value: unknown): value is string {
  if (typeof value !== 'string') return false
  try {
    const url = new URL(value)
    return url.protocol === 'https:' && url.hostname === COPILOT_AUTH_HOST && url.port === '' && url.username === '' && url.password === ''
  } catch {
    return false
  }
}

/**
 * The answer of `getAuthStatus()` as an `AccountStatus` (B3.4). The GitHub login goes where Claude has the email (P4). A login that is
 * not the folder's own (`authType` other than `user`) or not on github.com is an error, never `logged_in`. `statusMessage` is never used.
 */
export function copilotStatusOf(answer: unknown, account: Pick<Account, 'lastAccountEmail'>, now: Date): AccountStatus {
  const base = { organization: null, subscriptionType: null, email: null, checkedAt: now.toISOString(), accountChanged: false, warnings: [] as string[] }
  const failed = (warning: string): AccountStatus => ({ ...base, state: 'error', warnings: [warning] })
  if (!isObject(answer)) return failed(NO_USABLE_ANSWER)
  if (answer['isAuthenticated'] !== true) return { ...base, state: 'needs_login' }
  const authType = text(answer['authType'])
  if (authType !== 'user') return failed(`Copilot used a login that is not this account's own (${authType ?? 'none'}). Log out and sign in again.`)
  const host = text(answer['host'])
  if (host !== null && host !== COPILOT_HOST_URL) return failed(`This Copilot folder holds a login for ${host}; only github.com is supported.`)
  const login = text(answer['login'])
  if (login === null) return failed(NO_USABLE_ANSWER)
  return {
    ...base,
    state: 'logged_in',
    email: login,
    accountChanged: account.lastAccountEmail !== null && login !== account.lastAccountEmail
  }
}

/** Raised inside a login to leave it with a finished status. */
class Finished extends Error {
  constructor(readonly status: AccountStatus) {
    super('login finished')
  }
}

/** Slice 70 follow-up: how often and how fast the login asks again before it tries a fresh runtime (8 x 250 ms = 2 s). */
export const COPILOT_CONFIRM_POLLS = 8
export const COPILOT_CONFIRM_POLL_MS = 250

/** The login is not visible yet: not authenticated, or the folder's own login without its name. Anything else is an answer. */
export function loginPending(answer: unknown): boolean {
  if (!isObject(answer)) return true
  if (answer['isAuthenticated'] !== true) return true
  return answer['authType'] === 'user' && (typeof answer['login'] !== 'string' || answer['login'] === '')
}

export function createCopilotAuth(deps: CopilotAuthDeps): CopilotAuth {
  const log = deps.log ?? defaultLog
  const now = (): Date => (deps.now ?? (() => new Date()))()
  const statusDeps = { now: deps.now, settingsWarnings: (): string[] => [] }
  const checkTimeoutMs = deps.checkTimeoutMs ?? COPILOT_CHECK_TIMEOUT_MS
  const failure = (warning: string): AccountStatus => errorStatus(statusDeps, warning)

  const checks = new Map<string, Promise<AccountStatus>>()
  /** The login that runs now, in the whole app (P2). */
  let active: { account: Account } | null = null
  /** The login of each account, so a check of that account waits for it. */
  const loginOf = new Map<string, Promise<AccountStatus>>()

  /** Rejects with `TIMEOUT` after `ms`; the timer is cleared when the work settles. */
  const TIMEOUT = Symbol('timeout')
  async function within<T>(ms: number, work: Promise<T>): Promise<T> {
    let timer: ReturnType<typeof setTimeout> | undefined
    const timeout = new Promise<never>((_, reject) => {
      timer = setTimeout(() => reject(TIMEOUT), ms)
    })
    try {
      return await Promise.race([work, timeout])
    } finally {
      if (timer) clearTimeout(timer)
    }
  }

  async function runCheck(account: Account): Promise<AccountStatus> {
    for (;;) {
      const login = loginOf.get(account.id)
      if (!login) break
      await login.catch(() => undefined)
    }
    return readStatus(account)
  }

  /** One short runtime asking getAuthStatus, without waiting for a login (the login itself uses it to confirm on a fresh runtime). */
  async function readStatus(account: Account): Promise<AccountStatus> {
    let client: CopilotAccountClient
    try {
      client = deps.open(account)
    } catch (error) {
      return failure(messageOf(error))
    }
    let status: AccountStatus
    try {
      log('debug', 'auth', 'copilot getAuthStatus', { accountId: account.id })
      const answer = await within(
        checkTimeoutMs,
        (async () => {
          await client.start()
          return client.getAuthStatus()
        })()
      )
      status = copilotStatusOf(answer, account, now())
    } catch (error) {
      status = failure(error === TIMEOUT ? 'Copilot did not answer within 30 seconds.' : `Copilot check failed: ${tail(messageOf(error))}`)
    } finally {
      await stopCopilotClient(client)
    }
    log('debug', 'auth', 'copilot getAuthStatus finished', { accountId: account.id, state: status.state })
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

  /** B4.11 on a started client: every user of the folder is signed out. A folder with no user makes no call. */
  async function logoutUsers(client: CopilotAccountClient): Promise<void> {
    const users = await client.rpc.account.getAllUsers()
    for (const user of users) {
      const selectionId = user.selectionId
      if (typeof selectionId === 'string' && selectionId.length > 0) await client.rpc.account.logout({ selectionId })
    }
  }

  async function logout(account: Account): Promise<void> {
    let client: CopilotAccountClient | undefined
    try {
      client = deps.open(account)
      const open = client
      await within(
        checkTimeoutMs,
        (async () => {
          await open.start()
          await logoutUsers(open)
        })()
      )
    } catch (error) {
      throw new Error(`Copilot logout failed: ${tail(error === TIMEOUT ? 'Copilot did not answer within 30 seconds.' : messageOf(error))}`)
    } finally {
      if (client) await stopCopilotClient(client)
    }
  }

  function startLogin(account: Account, onOutput: (text: string) => void, method: CopilotLoginMethod = 'web'): LoginRun {
    const refuse = (warning: string): LoginRun => ({
      done: Promise.resolve(failure(warning)),
      cancel: () => undefined,
      kill: () => undefined,
      submitCode: () => {
        throw new Error('A Copilot login takes no code.')
      }
    })
    if (active) return refuse(`Another Copilot login is running (${active.account.label}). Finish or cancel it first.`)
    const slot = { account }
    active = slot

    let cancelRequested = false
    let killed = false
    let ended = false
    let client: CopilotAccountClient | undefined
    let flow: { id: string; rpc: SessionLogin } | undefined
    let flowCancelled = false
    let stopping: Promise<void> | undefined
    let wake: () => void = () => undefined
    const woken = new Promise<void>((resolve) => (wake = resolve))
    const stopClient = (): Promise<void> => (stopping ??= client ? stopCopilotClient(client) : Promise.resolve())
    const cancelled = (): AccountStatus => ({ ...neutralStatus(statusDeps), cancelled: true })

    /** B4.10: cancel at Copilot, once per flow; the answer and any error are ignored. */
    const cancelAtCopilot = async (): Promise<void> => {
      if (!flow || flowCancelled) return
      flowCancelled = true
      try {
        await within(COPILOT_CANCEL_TIMEOUT_MS, Promise.resolve(flow.rpc.cancel({ flowId: flow.id })))
      } catch {
        // the flow is over either way
      }
    }

    const body = async (): Promise<AccountStatus> => {
      try {
        client = deps.open(account)
      } catch (error) {
        return failure(`could not start Copilot: ${messageOf(error)}`)
      }
      const open = client
      let timer: ReturnType<typeof setTimeout> | undefined
      const timedOut = new Promise<'timeout'>((resolve) => {
        timer = setTimeout(() => resolve('timeout'), deps.loginTimeoutMs ?? COPILOT_LOGIN_TIMEOUT_MS)
      })

      /** Every call of the login: bounded by what is left of the 10 minutes, and interrupted by a cancel or a kill. */
      const call = async <T>(work: () => Promise<T> | T): Promise<T> => {
        if (killed) throw new Finished(cancelled())
        if (cancelRequested) {
          await cancelAtCopilot()
          throw new Finished(cancelled())
        }
        const outcome = await Promise.race([
          Promise.resolve()
            .then(work)
            .then(
              (value) => ({ kind: 'value' as const, value }),
              (error: unknown) => ({ kind: 'error' as const, error })
            ),
          woken.then(() => ({ kind: 'interrupted' as const })),
          timedOut.then(() => ({ kind: 'timeout' as const }))
        ])
        if (outcome.kind === 'value') return outcome.value
        if (killed) throw new Finished(cancelled())
        if (outcome.kind === 'interrupted') {
          await cancelAtCopilot()
          throw new Finished(cancelled())
        }
        if (outcome.kind === 'timeout') {
          await cancelAtCopilot()
          throw new Finished(failure('login timed out after 10 minutes'))
        }
        if (cancelRequested) {
          await cancelAtCopilot()
          throw new Finished(cancelled())
        }
        const reason = messageOf(outcome.error)
        // Only a client that Claunes itself stopped counts as closed; the SDK exports no closed-connection error to recognise (no message guessing).
        throw new Finished(failure(stopping !== undefined ? 'Copilot stopped during the login.' : `Copilot login failed: ${tail(reason)}`))
      }

      const unsupported = async (warning: string): Promise<never> => {
        await cancelAtCopilot()
        throw new Finished(failure(warning))
      }

      try {
        await call(() => open.start())
        const session = await call(() => open.createSession({ workingDirectory: paths.copilotCwd(deps.env), enableConfigDiscovery: false, onPermissionRequest: () => ({ kind: 'reject' }) }))
        const rpc = session.rpc.accounts.login
        const begun = await call(() => rpc.begin({ kind: 'githubDotCom', method }))
        flow = { id: begun.flowId, rpc }
        const flowId = begun.flowId
        let step: LoginStep = begun.step
        let consented = false
        for (;;) {
          switch (step.kind) {
            case 'open-url': {
              if (!isCopilotSignInUrl(step.url)) return await unsupported('Copilot gave an unexpected sign-in address.')
              onOutput(step.url + '\n')
              await openPage(step.url)
              step = await call(() => rpc.advance({ flowId }))
              break
            }
            case 'device-code': {
              if (method !== 'device-code') return await unsupported('Copilot asked for something Claunes does not support (device-code).')
              if (step.verificationUri !== COPILOT_DEVICE_URL) return await unsupported('Copilot gave an unexpected sign-in address.')
              onOutput(`Device code: ${step.userCode}\n${step.verificationUri}\n`)
              await openPage(step.verificationUri)
              step = await call(() => rpc.advance({ flowId }))
              break
            }
            case 'awaiting':
              step = await call(() => rpc.advance({ flowId }))
              break
            case 'error': {
              const message = text(step.message)
              return await unsupported(message ? tail(message) : 'The login did not finish.')
            }
            case 'completed': {
              const status = step.result.status
              if (status === 'needs-plaintext-consent' && !consented) {
                consented = true // decision 706: the login lives in plain text in the account's own home
                step = await call(() => rpc.advance({ flowId, input: 'allow' }))
                break
              }
              if (status === 'completed') {
                // M1 of slice 70: right after the flow completes, getAuthStatus on the same runtime may not show the new login yet
                // (the first attempt failed, the second, on a new runtime, worked). Ask again for a short while, then on a fresh
                // runtime, which reads the stored login. A login that is not the folder's own is never accepted (decision 735).
                for (let attempt = 0; ; attempt++) {
                  const answer = await call(() => open.getAuthStatus())
                  if (!loginPending(answer)) {
                    const read = copilotStatusOf(answer, account, now())
                    return read.state === 'logged_in' || read.state === 'error' ? read : failure('The login finished, but Copilot reports no account.')
                  }
                  if (attempt >= COPILOT_CONFIRM_POLLS) break
                  await call(() => new Promise<void>((resolve) => setTimeout(resolve, deps.confirmPollMs ?? COPILOT_CONFIRM_POLL_MS)))
                }
                await stopClient()
                if (killed || cancelRequested) return cancelled() // never open a second runtime once the login was cancelled or the app quits
                const fresh = await readStatus(account)
                return fresh.state === 'logged_in' || (fresh.state === 'error' && fresh.warnings[0] !== NO_USABLE_ANSWER) ? fresh : failure('The login finished, but Copilot reports no account.')
              }
              if (status === 'needs-account-selection') {
                await cancelAtCopilot()
                try {
                  await call(() => logoutUsers(open))
                } catch (error) {
                  if (!(error instanceof Finished)) throw error
                  log('warn', 'auth', 'copilot logout after account selection failed', { accountId: account.id })
                }
                return failure('Copilot asks to pick an account, which Claunes does not support yet. Log out of the other GitHub account in your browser and try again.')
              }
              return failure('Copilot did not store the login.')
            }
            default:
              return await unsupported(`Copilot asked for something Claunes does not support (${step.kind}).`)
          }
        }
      } catch (error) {
        if (error instanceof Finished) return error.status
        if (killed) return cancelled()
        return failure(`Copilot login failed: ${tail(messageOf(error))}`)
      } finally {
        if (timer) clearTimeout(timer)
      }
    }

    /** B4.5: a failure to open the page is logged without the address; the address is on the sheet. */
    async function openPage(url: string): Promise<void> {
      try {
        await deps.openUrl(url)
      } catch {
        log('warn', 'auth', 'could not open the Copilot sign-in page', { accountId: account.id })
      }
    }

    const self: { done?: Promise<AccountStatus> } = {}
    const done: Promise<AccountStatus> = (self.done = (async () => {
      let status: AccountStatus
      try {
        status = await body()
      } finally {
        await stopClient()
        ended = true
        if (active === slot) active = null
        if (loginOf.get(account.id) === self.done) loginOf.delete(account.id)
      }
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
        void stopClient()
      },
      submitCode() {
        throw new Error('A Copilot login takes no code.')
      }
    }
  }

  return { check, startLogin, logout }
}

type SessionLogin = Awaited<ReturnType<CopilotAccountClient['createSession']>>['rpc']['accounts']['login']
type LoginStep = Awaited<ReturnType<SessionLogin['advance']>>
