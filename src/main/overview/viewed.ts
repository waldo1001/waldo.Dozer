import type { SessionId } from '../../shared/contracts'

let visible: ReadonlySet<SessionId> = new Set()

/** Slice 21 (decision 99): the sessions on screen right now, both panes of a split. Decision 23: none of them gets a notification. Replaces the set. */
export function setVisibleSessions(ids: readonly SessionId[]): void {
  visible = new Set(ids)
}

/** The session the renderer reports as being looked at (api.sessions.setViewed); the one-session form of `setVisibleSessions`. */
export function setViewedSession(id: SessionId | null): void {
  setVisibleSessions(id === null ? [] : [id])
}

export function isViewedSession(id: SessionId): boolean {
  return visible.has(id)
}

/** For `planNotification(previous, next, viewedId, prefs)`, whose signature stays: the id when it is viewed, else null. */
export function viewedIdFor(id: SessionId): SessionId | null {
  return isViewedSession(id) ? id : null
}

/** The first id of the set (the one session of `setViewed`), or null. */
export function getViewedSession(): SessionId | null {
  return visible.values().next().value ?? null
}
