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
  // A snapshot that is rejected (a chat opened while the window is reconnecting: `Not connected to <name>.`) leaves the log not ready;
  // the next `attached` takes it again (slice 122f FIX 3).
  const snapshot = (): void => {
    void api.sessions.events(id).then(
      (events) => {
        if (gone) return
        set(events)
        ready = true
      },
      () => undefined
    )
  }
  snapshot()
  // Slice 122f (B6.6): when the window shows a host and the connection came back, the events of the time it was down are missing: take
  // the snapshot again and replace the log, under the same ready and gone rules as the first one. Also when the first one never arrived.
  let last: string | null = null
  const offStatus = api.on('remote:status', (status) => {
    const was = last
    last = status.state
    if (gone || status.state !== 'attached' || (was !== 'reconnecting' && ready)) return
    ready = false
    snapshot()
  })
  return () => {
    gone = true
    off()
    offStatus()
  }
}

/** The chat log of session `id`, shared by SessionView and the Agents panel. */
export function useSessionEvents(id: SessionId): ChatEvent[] {
  const [events, setEvents] = useState<ChatEvent[]>([])
  useEffect(() => watchSessionEvents(id, setEvents), [id])
  return events
}
