import { useEffect, useRef } from 'react'
import type { ChatEvent, SessionId } from '../../../../shared/contracts'
import { api } from '../../lib/api'

/**
 * Slice 17c: calls `load` when the section appears (the panel is rendered with the Overview tab, or the tab is selected: the tab unmounts when
 * another one shows) and whenever one of the session's events of the given types arrives. Context and Connectors refresh together this way.
 */
export function useOverviewRefresh(sessionId: SessionId, load: () => void, types: readonly ChatEvent['type'][]): void {
  const latest = useRef(load)
  latest.current = load
  const watched = types.join(',')
  useEffect(() => {
    latest.current()
    const off = api.on('session:event', ({ sessionId: id, event }) => {
      if (id === sessionId && watched.split(',').includes(event.type)) latest.current()
    })
    return off
  }, [sessionId, watched])
}

export const errorText = (e: unknown): string => (e instanceof Error ? e.message.replace(/^Error invoking remote method '[^']+': (Error: )?/, '') : String(e))
