import type { Account, AccountId, AccountStatus, Profile } from '../../../shared/contracts'
import { isCopilotAccount } from '../../../shared/provider'
import { accountOfProfile } from '../accounts/labels'
import { authStateOf } from '../shell/store'

export interface ProfileRowActionTarget {
  profileId: string
  accountId: AccountId
  accountLabel: string
}

/** Slice 51 (P4): the hover icons of a Profiles row; none for a profile that cannot start (deleted, no live account, login dead or check failed). */
export function profileRowActions(profile: Profile, accounts: readonly Account[], authByAccount: Record<AccountId, AccountStatus>): ProfileRowActionTarget | null {
  if (profile.deletedAt !== null) return null
  const account = accountOfProfile(profile, accounts)
  if (!account) return null
  if (isCopilotAccount(account)) return null // slice 70b, decision 743: no quick action names a Copilot account until Copilot sessions exist
  const state = authStateOf(account, authByAccount)
  if (state === 'needs_login' || state === 'error') return null
  return { profileId: profile.id, accountId: account.id, accountLabel: account.label }
}

export function sessionWithLabel(profileName: string): string {
  return `New session with ${profileName}`
}

export function chatOnLabel(accountLabel: string): string {
  return `New chat on ${accountLabel}`
}
