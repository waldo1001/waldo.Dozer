import type { Account, AccountStatus } from '../../shared/contracts'
import type { CliRunner } from '../platform/cli'

export interface AuthDeps {
  cli: CliRunner
  /** Already built with buildSessionEnv() for this account. */
  env: Record<string, string>
  settingsWarnings: () => string[]
  now?: () => Date
}

export interface ParsedAuthStatus {
  loggedIn: boolean
  email: string | null
  organization: string | null
  subscriptionType: string | null
  expiresAt: string | null
}

const str = (value: unknown): string | null => (typeof value === 'string' && value.length > 0 ? value : null)

/** Parses `claude auth status --json` (docs/SDK-FACTS.md, "CLI commands"). Throws when it is not that. */
export function parseAuthStatus(stdout: string): ParsedAuthStatus {
  const data: unknown = JSON.parse(stdout)
  if (typeof data !== 'object' || data === null || Array.isArray(data)) throw new Error('auth status is not a JSON object')
  const record = data as Record<string, unknown>
  if (typeof record['loggedIn'] !== 'boolean') throw new Error('auth status has no loggedIn flag')
  return {
    loggedIn: record['loggedIn'],
    email: str(record['email']),
    organization: str(record['orgName']),
    subscriptionType: str(record['subscriptionType']),
    expiresAt: str(record['loginExpiresAt'])
  }
}

/** Last `max` characters of CLI output, for error messages. Output of the auth commands holds no tokens. */
export function tail(text: string, max = 300): string {
  const trimmed = text.trim()
  return trimmed.length > max ? trimmed.slice(trimmed.length - max) : trimmed
}

export function errorStatus(deps: Pick<AuthDeps, 'now' | 'settingsWarnings'>, message: string): AccountStatus {
  return {
    state: 'error',
    email: null,
    organization: null,
    subscriptionType: null,
    checkedAt: (deps.now ?? (() => new Date()))().toISOString(),
    accountChanged: false,
    warnings: [message]
  }
}

/** A status that claims nothing (state `unknown`); the carrier of a cancelled login, which the service swaps for the last known one. */
export function neutralStatus(deps: Pick<AuthDeps, 'now'>): AccountStatus {
  return { state: 'unknown', email: null, organization: null, subscriptionType: null, checkedAt: (deps.now ?? (() => new Date()))().toISOString(), accountChanged: false, warnings: [] }
}

/**
 * Decision 17/18/40 (per account since decision 62). NOTE (observed, CLI 2.1.318): a logged-out `auth status --json` prints valid JSON and exits 1,
 * so the JSON wins over the exit code; `error` is only for output that is not the status JSON.
 */
export async function checkAccount(account: Account, deps: AuthDeps): Promise<AccountStatus> {
  const now = deps.now ?? (() => new Date())
  const result = await deps.cli.run(['auth', 'status', '--json'], deps.env)
  if (result.code === null) return errorStatus(deps, tail(result.stderr) || 'claude auth status did not finish (timed out or could not start)')
  let parsed: ParsedAuthStatus
  try {
    parsed = parseAuthStatus(result.stdout)
  } catch {
    return errorStatus(deps, tail(result.stderr) || `claude auth status gave no usable output (exit ${result.code})`)
  }
  return {
    state: parsed.loggedIn ? 'logged_in' : 'needs_login',
    email: parsed.email,
    organization: parsed.organization,
    subscriptionType: parsed.subscriptionType,
    checkedAt: now().toISOString(),
    accountChanged: parsed.loggedIn && parsed.email !== null && account.lastAccountEmail !== null && parsed.email !== account.lastAccountEmail,
    warnings: deps.settingsWarnings()
  }
}
