import type { ChildProcess } from 'node:child_process'
import type { Account, AccountStatus } from '../../shared/contracts'
import { checkAccount, errorStatus, neutralStatus, tail, type AuthDeps } from './status'

export const LOGIN_TIMEOUT_MS = 10 * 60_000

export interface LoginDeps extends AuthDeps {
  timeoutMs?: number
}

/** SIGTERM first; a login that is still alive this long after it gets SIGKILL. */
export const CANCEL_KILL_AFTER_MS = 3_000
/** Safety net after SIGKILL: the login is reported cancelled even if the process never reports its end. */
const CANCEL_GIVE_UP_MS = 2_000
export const LOGIN_CODE_MAX = 512

/**
 * The code the browser shows, ready for stdin. Trims the ends (a paste often carries a newline or spaces), then refuses
 * empty text, more than 512 characters and any control character (C0, DEL, C1): the only newline written is the one we add.
 */
export function validateLoginCode(code: unknown): string {
  if (typeof code !== 'string') throw new Error('The code must be text.')
  const trimmed = code.trim()
  if (trimmed.length === 0) throw new Error('Paste the code first.')
  if (trimmed.length > LOGIN_CODE_MAX) throw new Error(`The code is too long (at most ${LOGIN_CODE_MAX} characters).`)
  // eslint-disable-next-line no-control-regex
  if (/[\u0000-\u001f\u007f-\u009f]/.test(trimmed)) throw new Error('The code contains characters that cannot be part of a code.')
  return trimmed
}

export interface LoginRun {
  /** Settles when the process has ended. `cancelled: true` after `cancel()` or `kill()`; otherwise the usual outcome. */
  done: Promise<AccountStatus>
  /** SIGTERM, then SIGKILL after 3 s. Does nothing once the process has ended. */
  cancel(): void
  /** SIGKILL at once (the app is quitting). */
  kill(): void
  /** Writes the validated code plus a newline to the stdin of the process. Throws for an invalid code or a process that has ended. */
  submitCode(code: string): void
}

/**
 * Decision 17: official `claude auth login --claudeai`. Output is forwarded as it arrives (the UI shows it, including a
 * pasted-code prompt that has no trailing newline). `done` settles after the process closes; it does NOT decide whether the
 * account is the right one, the UI asks the user and calls logout on "wrong account". stdin is a pipe: the CLI reads one line
 * `code#state` from it while the browser flow runs (docs/SDK-FACTS.md, "Login output and stdin").
 */
export function startLogin(account: Account, deps: LoginDeps, onOutput: (text: string) => void): LoginRun {
  let child: ChildProcess
  try {
    child = deps.cli.start(['auth', 'login', '--claudeai'], deps.env)
  } catch (error) {
    const failed = errorStatus(deps, `could not start claude auth login: ${error instanceof Error ? error.message : String(error)}`)
    return { done: Promise.resolve(failed), cancel: () => undefined, kill: () => undefined, submitCode: () => { throw new Error('No login is running.') } }
  }
  let errorText = ''
  let ended = false
  let cancelled = false
  let killTimer: ReturnType<typeof setTimeout> | undefined
  child.stdout?.setEncoding('utf8')
  child.stderr?.setEncoding('utf8')
  child.stdout?.on('data', (chunk: string) => onOutput(chunk))
  child.stderr?.on('data', (chunk: string) => {
    errorText += chunk
    onOutput(chunk)
  })
  // A closed pipe (the process ended first) must not become an unhandled error event.
  child.stdin?.on('error', () => undefined)

  type Outcome = { kind: 'exit'; code: number | null } | { kind: 'timeout' } | { kind: 'spawn'; message: string } | { kind: 'cancelled' }
  let settle: (outcome: Outcome) => void = () => undefined
  const outcome = new Promise<Outcome>((resolve) => {
    settle = resolve
    const timer = setTimeout(() => {
      resolve({ kind: 'timeout' })
      child.kill()
    }, deps.timeoutMs ?? LOGIN_TIMEOUT_MS)
    child.once('error', (error: Error) => {
      clearTimeout(timer)
      resolve({ kind: 'spawn', message: error.message })
    })
    child.once('close', (code: number | null) => {
      clearTimeout(timer)
      resolve(cancelled ? { kind: 'cancelled' } : { kind: 'exit', code })
    })
  })
  void outcome.then(() => {
    ended = true
    if (killTimer) clearTimeout(killTimer)
  })

  const done = outcome.then(async (result): Promise<AccountStatus> => {
    if (result.kind === 'cancelled' || cancelled) return { ...neutralStatus(deps), cancelled: true }
    if (result.kind === 'timeout') return errorStatus(deps, 'login timed out after 10 minutes')
    if (result.kind === 'spawn') return errorStatus(deps, `could not run claude auth login: ${result.message}`)
    if (result.code !== 0) return errorStatus(deps, tail(errorText) || `claude auth login exited with code ${result.code ?? 'none'}`)
    return checkAccount(account, deps)
  })

  return {
    done,
    cancel() {
      if (ended || cancelled) return
      cancelled = true
      child.kill('SIGTERM')
      killTimer = setTimeout(() => {
        if (ended) return
        child.kill('SIGKILL')
        killTimer = setTimeout(() => settle({ kind: 'cancelled' }), CANCEL_GIVE_UP_MS)
      }, CANCEL_KILL_AFTER_MS)
    },
    kill() {
      if (ended) return
      cancelled = true
      if (killTimer) clearTimeout(killTimer)
      child.kill('SIGKILL')
      killTimer = setTimeout(() => settle({ kind: 'cancelled' }), CANCEL_GIVE_UP_MS)
    },
    submitCode(code) {
      const clean = validateLoginCode(code)
      if (ended || cancelled || !child.stdin || child.stdin.destroyed || !child.stdin.writable) throw new Error('No login is running for this account.')
      child.stdin.write(`${clean}\n`)
    }
  }
}

/** Runs a login to its end. The UI uses `startLogin` through the auth service so it can cancel and paste a code. */
export function login(account: Account, deps: LoginDeps, onOutput: (text: string) => void): Promise<AccountStatus> {
  return startLogin(account, deps, onOutput).done
}

/** `claude auth logout` for the account's config dir. Used for "wrong account, try again" (decision 17). */
export async function logout(_account: Account, deps: AuthDeps): Promise<void> {
  const result = await deps.cli.run(['auth', 'logout'], deps.env)
  if (result.code !== 0) throw new Error(`claude auth logout failed: ${tail(result.stderr) || `exit ${result.code ?? 'none'}`}`)
}
