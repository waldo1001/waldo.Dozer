import type { AccountId, ProfileId, SessionSummary } from '../../shared/contracts'

const BUSY: ReadonlySet<SessionSummary['status']> = new Set(['working', 'waiting'])

/**
 * Pure, so it can be tested without Electron. `src/main/sessions/busy.ts` feeds it the live summaries.
 * A summary carries `accountId` once slice 14b sets it; until then (or for a summary without it) the account is
 * taken from the session's profile through `accountOfProfile`.
 */
export function busyForAccount(
  summaries: readonly SessionSummary[],
  accountId: AccountId,
  accountOfProfile: (profileId: ProfileId) => AccountId | null | undefined = () => null
): boolean {
  return summaries.some((s) => BUSY.has(s.status) && (s.accountId ?? accountOfProfile(s.profileId)) === accountId)
}

export function busyForProfile(summaries: readonly SessionSummary[], profileId: ProfileId): boolean {
  return summaries.some((s) => s.profileId === profileId && BUSY.has(s.status))
}
