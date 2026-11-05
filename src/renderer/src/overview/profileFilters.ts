import type { Account, Profile } from '../../../shared/contracts'

/** The profiles a session can start on: live, attached to a live account (a profile without one is refused by main). */
export function startableProfiles(profiles: readonly Profile[], accounts: readonly Account[]): Profile[] {
  const live = new Set(accounts.filter((a) => a.deletedAt === null).map((a) => a.id))
  return profiles.filter((p) => p.deletedAt === null && p.accountId !== null && p.accountId !== undefined && live.has(p.accountId))
}
