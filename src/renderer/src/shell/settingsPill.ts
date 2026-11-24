import type { Account, AccountId, AccountStatus } from '../../../shared/contracts'
import { authStateOf } from './store'

/** Slice 103 (P8): the accounts whose login is lost or whose check failed; a pending account change does not count. */
export function attentionCount(accounts: readonly Pick<Account, 'id' | 'lastAuthState'>[], authByAccount: Record<AccountId, AccountStatus>): number {
  return accounts.filter((account) => {
    const state = authStateOf(account, authByAccount)
    return state === 'needs_login' || state === 'error'
  }).length
}

export function attentionLabel(n: number): string {
  return n === 1 ? '1 account needs attention' : `${n} accounts need attention`
}

/** The Settings row stays highlighted on the profile and account screens, which open from its cards (P7). */
export function settingsSelected(kind: string): boolean {
  return kind === 'settings' || kind === 'profile' || kind === 'account'
}
