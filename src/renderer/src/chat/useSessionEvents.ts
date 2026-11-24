import { useEffect, useState } from 'react'
import type { ChatEvent, SessionId } from '../../../shared/contracts'
import { api } from '../lib/api'
import { foldEvent } from './model'

type SetEvents = (update: ChatEvent[] | ((current: ChatEvent[]) => ChatEvent[])) => void

/**
 * The log of one session: the `sessions.events` snapshot plus the live `session:event`s of that session. Events that reach the
 * renderer before the snapshot's answer were emitted before the snapshot was taken (one ordered pipe), so they are already inside
 * it; everything after is appended. A snapshot that answers after `stop()` (id changed, view gone) is dropped (slice 105b B5.1).
 * Returns the unsubscribe function.
 */
export function watchSessionEvents(id: SessionId, set: SetEvents): () => void {
  let ready = false
  let gone = false
  set([])
  const off = api.on('session:event', ({ sessionId, event }) => {
    if (sessionId === id && ready && !gone) set((current) => foldEvent(current, event))
  })
  void api.sessions.events(id).then((snapshot) => {
    if (gone) return
    set(snapshot)
    ready = true
  })
  return () => {
    gone = true
    off()
  }
}

/** The chat log of session `id`, shared by SessionView and the Agents panel. */
export function useSessionEvents(id: SessionId): ChatEvent[] {
  const [events, setEvents] = useState<ChatEvent[]>([])
  useEffect(() => watchSessionEvents(id, setEvents), [id])
  return events
}
