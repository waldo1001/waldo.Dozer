import type { Account, Profile, SessionSummary } from '../../../shared/contracts'

/** Slice 262c (B8.1): the tag of a child that runs on another account than its parent; null when there is nothing to say. */
export function otherProfileOf(
  child: Pick<SessionSummary, 'parentSessionId' | 'accountId' | 'profileId'>,
  all: readonly Pick<SessionSummary, 'id' | 'accountId'>[],
  profiles: readonly Pick<Profile, 'id' | 'name'>[],
  accounts: readonly Pick<Account, 'id' | 'label'>[]
): { name: string; title: string } | null {
  if (!child.parentSessionId) return null
  const parent = all.find((s) => s.id === child.parentSessionId)
  if (!parent || parent.accountId === child.accountId) return null
  const profile = profiles.find((p) => p.id === child.profileId)
  const account = accounts.find((a) => a.id === child.accountId)
  if (!profile || !account) return null
  return { name: profile.name, title: `Runs on the profile ${profile.name} (${account.label})` }
}
