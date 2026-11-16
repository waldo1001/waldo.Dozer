import type { AccountStatus } from '../../../shared/contracts'
import { subscriptionLabel } from './summary'

/** Slice 66b, B10: the pure parts of the Codex login sheet. */
export type CodexLoginPhase = 'intro' | 'running' | 'confirm' | 'failed' | 'signed_out'

/** B10.2: where the sheet goes when `accounts.login` resolves. Main's warning is shown as it is (the refusal of B4.1, the timeout text). */
export function codexLoginOutcome(result: AccountStatus): { phase: CodexLoginPhase; message: string | null } {
  if (result.cancelled) return { phase: 'intro', message: 'Login cancelled.' }
  if (result.state === 'logged_in') return { phase: 'confirm', message: null }
  return { phase: 'failed', message: result.warnings[0] ?? 'The login did not finish.' }
}

/** B10 confirm: the email in bold, under it `<workspace> · <plan>` (the parts that exist). */
export function codexConfirmLine(status: AccountStatus): { email: string; detail: string } {
  return {
    email: status.email ?? 'Email not reported',
    detail: [status.organization, subscriptionLabel(status.subscriptionType)].filter((part): part is string => !!part).join(' · ')
  }
}
