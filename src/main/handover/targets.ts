import type { Account, AccountId, HandoverTarget, Profile } from '../../shared/contracts'

const byText = (a: string, b: string): number => a.localeCompare(b, 'en', { sensitivity: 'base' })

/**
 * Decision 90, B7: the profiles a session can continue on. One entry per live profile whose account is live, logged in and
 * not the session's own account, sorted by account label, then profile name, then profile id. `~/.claude` is no account
 * (decision 65), so it can never be in the list. Pure.
 */
export function handoverTargets(profiles: Profile[], accounts: Account[], sourceAccountId: AccountId | null | undefined): HandoverTarget[] {
  const live = new Map(accounts.filter((a) => a.deletedAt === null && a.lastAuthState === 'logged_in').map((a) => [a.id, a]))
  const entries: { profile: Profile; account: Account }[] = []
  for (const profile of profiles) {
    if (profile.deletedAt !== null || !profile.accountId || profile.accountId === sourceAccountId) continue
    const account = live.get(profile.accountId)
    if (account) entries.push({ profile, account })
  }
  entries.sort((a, b) => byText(a.account.label, b.account.label) || byText(a.profile.name, b.profile.name) || (a.profile.id < b.profile.id ? -1 : a.profile.id > b.profile.id ? 1 : 0))
  return entries.map(({ profile, account }) => ({ profileId: profile.id, accountId: account.id }))
}
