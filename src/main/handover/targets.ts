import type { Account, AccountId, HandoverTarget, Profile } from '../../shared/contracts'
import { providerOf } from '../../shared/provider'

const byText = (a: string, b: string): number => a.localeCompare(b, 'en', { sensitivity: 'base' })

/**
 * Decision 90, B7: the profiles a session can continue on. One entry per live profile whose account is live, logged in and
 * not the session's own account, and of the given provider (default Claude; slice 84a: Copilot to Copilot; decisions 639, 709: Codex never), sorted by account label, then profile name, then profile id. `~/.claude` is no account
 * (decision 65), so it can never be in the list. Pure.
 */
export function handoverTargets(profiles: Profile[], accounts: Account[], sourceAccountId: AccountId | null | undefined, provider: 'claude' | 'copilot' = 'claude'): HandoverTarget[] {
  const live = new Map(accounts.filter((a) => a.deletedAt === null && a.lastAuthState === 'logged_in' && providerOf(a) === provider).map((a) => [a.id, a]))
  const entries: { profile: Profile; account: Account }[] = []
  for (const profile of profiles) {
    if (profile.deletedAt !== null || !profile.accountId || profile.accountId === sourceAccountId) continue
    const account = live.get(profile.accountId)
    if (account) entries.push({ profile, account })
  }
  entries.sort((a, b) => byText(a.account.label, b.account.label) || byText(a.profile.name, b.profile.name) || (a.profile.id < b.profile.id ? -1 : a.profile.id > b.profile.id ? 1 : 0))
  return entries.map(({ profile, account }) => ({ profileId: profile.id, accountId: account.id }))
}

/**
 * Slice 45c, B21: the accounts a chat can continue on. Live, logged in, not the chat's own account; by label, then id.
 * `~/.claude` is no account (decision 65). Pure.
 */
export function chatHandoverTargets(accounts: readonly Account[], sourceAccountId: AccountId | null | undefined, provider: 'claude' | 'copilot' = 'claude'): AccountId[] {
  return accounts
    .filter((a) => a.deletedAt === null && a.lastAuthState === 'logged_in' && providerOf(a) === provider && a.id !== sourceAccountId)
    .sort((a, b) => byText(a.label, b.label) || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))
    .map((a) => a.id)
}
