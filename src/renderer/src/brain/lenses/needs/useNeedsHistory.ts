import { useEffect, useRef, useState } from 'react'
import type { SessionStateChange } from '../../../../../shared/contracts'
import { api } from '../../../lib/api'

/** B2: the last 24 hours of state changes, read on mount and again on every `brain:state` event; a rejection leaves an empty list. */
export function useNeedsHistory(now: number): SessionStateChange[] {
  const [changes, setChanges] = useState<SessionStateChange[]>([])
  const nowRef = useRef(now)
  nowRef.current = now
  useEffect(() => {
    let alive = true
    const load = (): void => {
      void api.brain
        .history(new Date(nowRef.current - 86_400_000).toISOString())
        .then((list) => alive && setChanges(list))
        .catch(() => alive && setChanges([]))
    }
    load()
    const off = api.on('brain:state', load)
    return () => {
      alive = false
      off()
    }
  }, [])
  return changes
}
