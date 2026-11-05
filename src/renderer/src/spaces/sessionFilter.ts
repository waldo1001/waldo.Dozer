import type { Account, AccountId, Profile, SessionSummary, Space } from '../../../shared/contracts'
import type { SessionFilter } from '../shell/store'

/** Pure rules of the "open sessions of an account or profile" filter (slice 23, decision 92). */

type Summaryish = Pick<SessionSummary, 'accountId' | 'profileId'>
type ProfileAccount = Pick<Profile, 'id' | 'accountId'>

/** The account a session runs under: the recorded one, else its profile's current account, else null (P4). */
export function sessionAccountId(s: Summaryish, profiles: readonly ProfileAccount[]): AccountId | null {
  if (typeof s.accountId === 'string' && s.accountId !== '') return s.accountId
  return profiles.find((p) => p.id === s.profileId)?.accountId ?? null
}

export function matchesFilter(s: Summaryish, filter: SessionFilter, profiles: readonly ProfileAccount[]): boolean {
  return filter.kind === 'account' ? sessionAccountId(s, profiles) === filter.accountId : s.profileId === filter.profileId
}

/** Keeps the open (`active`) sessions that match, drops spaces without one; kept spaces lose their Done group and are never hidden. */
export function filterSpacesBySession(spaces: readonly Space[], filter: SessionFilter | null, profiles: readonly ProfileAccount[]): Space[] {
  if (filter === null) return [...spaces]
  const result: Space[] = []
  for (const space of spaces) {
    const active = space.active.filter((s) => matchesFilter(s, filter, profiles))
    if (active.length > 0) result.push({ ...space, active, done: [], historyCount: 0, hidden: false })
  }
  return result
}

function targetOf(filter: SessionFilter, profiles: readonly Pick<Profile, 'id' | 'name'>[], accounts: readonly Pick<Account, 'id' | 'label'>[]): { on: string; of: string } {
  if (filter.kind === 'account') {
    const account = accounts.find((a) => a.id === filter.accountId)
    return { on: account ? account.label : 'an unknown account', of: '' }
  }
  const profile = profiles.find((p) => p.id === filter.profileId)
  return { on: '', of: profile ? profile.name : 'an unknown profile' }
}

export function filterLabel(filter: SessionFilter, profiles: readonly Pick<Profile, 'id' | 'name'>[], accounts: readonly Pick<Account, 'id' | 'label'>[]): string {
  const t = targetOf(filter, profiles, accounts)
  return filter.kind === 'account' ? `Open sessions on ${t.on}` : `Open sessions of ${t.of}`
}

export function emptyFilterNote(filter: SessionFilter, profiles: readonly Pick<Profile, 'id' | 'name'>[], accounts: readonly Pick<Account, 'id' | 'label'>[]): string {
  const t = targetOf(filter, profiles, accounts)
  return filter.kind === 'account' ? `No open session on ${t.on}.` : `No open session of ${t.of}.`
}
