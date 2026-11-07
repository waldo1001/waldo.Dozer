import type { AccountUsageStatus, AuthState } from '../../../shared/contracts'

/** Slice 49 B4: the pure rules of the Usage card on the account and profile screens. */

/** `Updated 14:32` on the same local day, `Updated 6 Nov 14:32` on another (P6). */
export function updatedText(fetchedAt: string, nowMs: number, locale?: string, timeZone?: string): string {
  const at = new Date(fetchedAt)
  const dayOf = (d: Date): string => d.toLocaleDateString(locale, { year: 'numeric', month: 'numeric', day: 'numeric', timeZone })
  const time = at.toLocaleTimeString(locale, { hour: '2-digit', minute: '2-digit', timeZone })
  if (dayOf(at) === dayOf(new Date(nowMs))) return `Updated ${time}`
  // Date and time are formatted apart and joined with a space: the separator of a combined format differs by locale and ICU version.
  return `Updated ${at.toLocaleDateString(locale, { day: 'numeric', month: 'short', timeZone })} ${time}`
}

/** Which body the card shows; `none` when the meter is off (P7). */
export function cardBody(status: AccountUsageStatus): 'loading' | 'unavailable' | 'failed' | 'figures' | 'none' {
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

/**
 * Ask main for figures only for a logged-in account and a meter that is on (P5, P7). `null` is a status not answered yet.
 * The card runs its fetch effect on this value, so switching the meter back on (off to loading) with the screen open fetches again.
 */
export function shouldFetch(authState: AuthState, status: AccountUsageStatus | null): boolean {
  return authState === 'logged_in' && (status === null || status.kind !== 'off')
}
