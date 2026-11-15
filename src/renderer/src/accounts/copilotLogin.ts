import type { AccountStatus } from '../../../shared/contracts'

/** Slice 70b, B10: the pure parts of the Copilot login sheet. */
export type CopilotLoginPhase = 'intro' | 'running' | 'confirm' | 'failed' | 'signed_out'

/** B10.2: where the sheet goes when `accounts.login` or `accounts.loginWithCode` resolves. Main's warning is shown as it is. */
export function copilotLoginOutcome(result: AccountStatus): { phase: CopilotLoginPhase; message: string | null } {
  if (result.cancelled) return { phase: 'intro', message: 'Login cancelled.' }
  if (result.state === 'logged_in') return { phase: 'confirm', message: null }
  return { phase: 'failed', message: result.warnings[0] ?? 'The login did not finish.' }
}

const DEVICE_CODE_MARK = 'Device code: '
const DEVICE_CODE = /^[A-Z0-9]{4}-[A-Z0-9]{4}$/

/** B10.1: the text after the last `Device code: ` up to the line end, when it has the shape `ABCD-1234`; else null. */
export function deviceCodeOf(output: string): string | null {
  const at = output.lastIndexOf(DEVICE_CODE_MARK)
  if (at < 0) return null
  const rest = output.slice(at + DEVICE_CODE_MARK.length)
  const end = rest.search(/\r|\n/)
  const code = (end < 0 ? rest : rest.slice(0, end)).trim()
  return DEVICE_CODE.test(code) ? code : null
}

/** B10 confirm: the GitHub login with an @ in bold, under it the host (Copilot logins are github.com only, P11). */
export function copilotConfirmLine(status: AccountStatus): { login: string; detail: string } {
  return { login: status.email ? `@${status.email}` : 'Login not reported', detail: 'github.com' }
}
