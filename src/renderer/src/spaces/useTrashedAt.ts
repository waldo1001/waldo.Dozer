import { useEffect, useState } from 'react'
import { api } from '../lib/api'

/**
 * Slice 90 (B11.3): when a session that is not in the list was moved to the Trash. `undefined` while main is asked (or when
 * `enabled` is false), `null` when it was not trashed, else the date.
 */
export function useTrashedAt(sessionId: string, enabled: boolean): string | null | undefined {
  const [answer, setAnswer] = useState<{ id: string; at: string | null } | undefined>(undefined)
  useEffect(() => {
    if (!enabled) return
    let live = true
    api.sessions.trashedAt(sessionId).then(
      (at) => live && setAnswer({ id: sessionId, at }),
      () => undefined // Slice 126b: a failed ask shows nothing (it is not "not trashed").
    )
    return () => {
      live = false
    }
  }, [sessionId, enabled])
  return enabled && answer?.id === sessionId ? answer.at : undefined
}

/** The line of an unknown session: the Trash date when there is one. */
export function trashedMessage(trashedAt: string | null): string {
  if (trashedAt === null) return 'This session is not in the list.'
  const date = new Date(trashedAt)
  if (Number.isNaN(date.getTime())) return 'This session was moved to the Trash.'
  return `This session was moved to the Trash on ${date.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })}.`
}
