import type { SessionId } from '../../shared/contracts'

let viewed: SessionId | null = null

/** The session the renderer reports as being looked at (api.sessions.setViewed). Decision 23: it gets no notifications. */
export function setViewedSession(id: SessionId | null): void {
  viewed = id
}

export function getViewedSession(): SessionId | null {
  return viewed
}
