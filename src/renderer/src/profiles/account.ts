import type { AccountStatus } from '../../../shared/contracts'

export type AccountSummary =
  | { kind: 'details'; email: string | null; organization: string | null; subscription: string | null }
  /** Logged in, but `claude auth status` gave neither email nor organization (observed on ~/.claude, SDK-FACTS slice 03). */
  | { kind: 'not_reported'; subscription: string | null }
  | { kind: 'signed_out' }
  | { kind: 'failed' }
  | { kind: 'unknown' }

export function subscriptionLabel(type: string | null): string | null {
  return type ? type.charAt(0).toUpperCase() + type.slice(1) : null
}

/** What the account card shows. A logged-in profile with no details must say so, never render blanks. */
export function accountSummary(status: AccountStatus | null): AccountSummary {
  if (!status) return { kind: 'unknown' }
  switch (status.state) {
    case 'logged_in': {
      const subscription = subscriptionLabel(status.subscriptionType)
      if (status.email === null && status.organization === null) return { kind: 'not_reported', subscription }
      return { kind: 'details', email: status.email, organization: status.organization, subscription }
    }
    case 'needs_login':
      return { kind: 'signed_out' }
    case 'error':
      return { kind: 'failed' }
    default:
      return { kind: 'unknown' }
  }
}
