import type { AccountStatus, Profile } from '../../shared/contracts'
import { checkAccount, errorStatus, tail, type AuthDeps } from './status'

export const LOGIN_TIMEOUT_MS = 10 * 60_000

export interface LoginDeps extends AuthDeps {
  timeoutMs?: number
}

/**
 * Decision 17: official `claude auth login --claudeai`. Output is forwarded as it arrives (the UI shows it, including a
 * pasted-code prompt that has no trailing newline). Resolves after the process closes; it does NOT decide whether the
 * account is the right one, the UI asks the user and calls logout on "wrong account".
 */
export async function login(profile: Profile, deps: LoginDeps, onOutput: (text: string) => void): Promise<AccountStatus> {
  let child
  try {
    child = deps.cli.start(['auth', 'login', '--claudeai'], deps.env)
  } catch (error) {
    return errorStatus(deps, `could not start claude auth login: ${error instanceof Error ? error.message : String(error)}`)
  }
  let errorText = ''
  child.stdout?.setEncoding('utf8')
  child.stderr?.setEncoding('utf8')
  child.stdout?.on('data', (chunk: string) => onOutput(chunk))
  child.stderr?.on('data', (chunk: string) => {
    errorText += chunk
    onOutput(chunk)
  })

  const outcome = await new Promise<{ kind: 'exit'; code: number | null } | { kind: 'timeout' } | { kind: 'spawn'; message: string }>((resolve) => {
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
      resolve({ kind: 'exit', code })
    })
  })

  if (outcome.kind === 'timeout') return errorStatus(deps, 'login timed out after 10 minutes')
  if (outcome.kind === 'spawn') return errorStatus(deps, `could not run claude auth login: ${outcome.message}`)
  if (outcome.code !== 0) return errorStatus(deps, tail(errorText) || `claude auth login exited with code ${outcome.code ?? 'none'}`)
  return checkAccount(profile, deps)
}

/** `claude auth logout` for the profile's config dir. Used for "wrong account, try again" (decision 17). */
export async function logout(_profile: Profile, deps: AuthDeps): Promise<void> {
  const result = await deps.cli.run(['auth', 'logout'], deps.env)
  if (result.code !== 0) throw new Error(`claude auth logout failed: ${tail(result.stderr) || `exit ${result.code ?? 'none'}`}`)
}
