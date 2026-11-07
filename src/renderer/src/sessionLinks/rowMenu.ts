import type { SessionSummary } from '../../../shared/contracts'

/** Slice 48b (B20): where a row menu is open. */
export interface RowMenuState {
  sessionId: string
  x: number
  y: number
}

/** B20: the menu for a right-click on a row, or null for a row that cannot be linked (a history row, `origin !== 'claunes'`), which keeps the default. */
export function menuAt(event: { preventDefault(): void; clientX: number; clientY: number }, session: Pick<SessionSummary, 'id' | 'origin'>): RowMenuState | null {
  if (session.origin !== 'claunes') return null
  event.preventDefault()
  return { sessionId: session.id, x: event.clientX, y: event.clientY }
}

/** B20: the menu closes on Escape (and on a mousedown outside, which `SessionRowMenu` listens for). */
export function isMenuCloseKey(key: string): boolean {
  return key === 'Escape'
}
