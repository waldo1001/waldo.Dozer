import type { AccountId, AccountUsageStatus, AuthState } from '../../../shared/contracts'
import { updatedText } from './usageCardRules'

/** Slice 108: the pure rules of the usage block in the Settings Accounts rows. Named apart from AccountRowUsage.tsx for case-insensitive disks. */

export function rowUsageBody(status: AccountUsageStatus | null): 'none' | 'loading' | 'unavailable' | 'failed' | 'figures' {
  if (status === null) return 'none'
  switch (status.kind) {
    case 'off':
      return 'none'
    case 'loading':
      return 'loading'
    case 'unavailable':
      return 'unavailable'
    case 'failed':
      return 'failed'
    case 'figures':
      return 'figures'
  }
}

/** The tooltip line under a ring (P6): `Updated 14:32`, plus `Refresh failed.` after a failed refresh. */
export function rowTitleSuffix(status: AccountUsageStatus | null, nowMs: number, locale?: string, timeZone?: string): string | undefined {
  if (status === null || status.kind !== 'figures') return undefined
  const updated = updatedText(status.usage.fetchedAt, nowMs, locale, timeZone)
  return status.lastRefreshFailed ? `${updated}\nRefresh failed.` : updated
}

export interface RowUsageInput {
  accountId: AccountId
  authState: AuthState
  status: AccountUsageStatus | null
}

/** B5: the refresh-all icon. Targets are the logged-in accounts with a status that is neither null nor off. */
export function refreshAllState(rows: RowUsageInput[]): { visible: boolean; busy: boolean; targets: AccountId[] } {
  const live = rows.filter((r) => r.authState === 'logged_in' && r.status !== null && r.status.kind !== 'off')
  const busy = live.some((r) => r.status !== null && (r.status.kind === 'loading' || (r.status.kind === 'figures' && r.status.refreshing)))
  return { visible: live.length > 0, busy, targets: live.map((r) => r.accountId) }
}

export type StatusMap = Record<AccountId, AccountUsageStatus | null>

/** A `usage:status` event: a new map with that id set, or the same object when the id is not in `ids`. */
export function mergeStatusEvent(held: StatusMap, payload: { accountId: AccountId; status: AccountUsageStatus }, ids: AccountId[]): StatusMap {
  if (!ids.includes(payload.accountId)) return held
  return { ...held, [payload.accountId]: payload.status }
}

/** A `usage.status` answer: ignored (same object) when an event for that id was already seen. */
export function mergeStatusAnswer(held: StatusMap, accountId: AccountId, answer: AccountUsageStatus, eventSeen: ReadonlySet<AccountId>): StatusMap {
  if (eventSeen.has(accountId)) return held
  return { ...held, [accountId]: answer }
}

/** B4.3: ids in `wanted` that were not in `previous`, in `wanted` order. */
export function newFetchIds(previous: ReadonlySet<AccountId>, wanted: AccountId[]): AccountId[] {
  return wanted.filter((id) => !previous.has(id))
}
