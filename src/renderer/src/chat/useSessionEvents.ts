import { useEffect, useState } from 'react'
import type { ChatEvent, SessionId } from '../../../shared/contracts'
import { api } from '../lib/api'
import { shouldRetakeLog, type InlineState } from '../remote/inlineModel'
import { foldEvent } from './model'

type SetEvents = (update: ChatEvent[] | ((current: ChatEvent[]) => ChatEvent[])) => void

/**
 * The log of one session: the `sessions.events` snapshot plus the live `session:event`s of that session. Events that reach the
 * renderer before the snapshot's answer were emitted before the snapshot was taken (one ordered pipe), so they are already inside
 * it; everything after is appended. A snapshot that answers after `stop()` (id changed, view gone) is dropped (slice 105b B5.1).
 * `inline` (slice 128b, rule 13): the session is the one open inline on that Mac (null: This Mac); `remote:inline` coming back to `open` takes
 * the snapshot again, like `remote:status` does for an attached window. Returns the unsubscribe function.
 */
export function watchSessionEvents(id: SessionId, set: SetEvents, inline?: { hostId: string | null }): () => void {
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
  // Slice 128b (rule 13, decision 1510): the same for the session open inline, on the status of its own connection.
  let lastInline: InlineState | null = null
  const offInline = inline
    ? api.on('remote:inline', (status) => {
        if (status.hostId !== inline.hostId) return
        const was = lastInline
        lastInline = status.state
        if (gone || !shouldRetakeLog(was, status.state, ready)) return
        ready = false
        snapshot()
      })
    : () => undefined
  return () => {
    gone = true
    off()
    offStatus()
    offInline()
  }
}

/** The chat log of session `id`, shared by SessionView and the Agents panel. */
export function useSessionEvents(id: SessionId, inline?: { hostId: string | null }): ChatEvent[] {
  const [events, setEvents] = useState<ChatEvent[]>([])
  const inlineHost = inline === undefined ? undefined : inline.hostId
  useEffect(() => watchSessionEvents(id, setEvents, inlineHost === undefined ? undefined : { hostId: inlineHost }), [id, inlineHost])
  return events
}
