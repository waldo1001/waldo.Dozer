import { useEffect, useRef, useState } from 'react'
import type { SessionStateChange } from '../../../../../shared/contracts'
import { api } from '../../../lib/api'

/**
 * Slice 170 behaviour 1: the recorded state changes since `now - spanHours`, then every `brain:state` event. Reads again when the span
 * changes; `now` only seeds that read (the 15 s tick never refetches). A rejection leaves the list empty.
 */
export function useHistory(spanHours: 2 | 8 | 24, now: number): SessionStateChange[] {
  const [changes, setChanges] = useState<SessionStateChange[]>([])
  const nowRef = useRef(now)
  nowRef.current = now
  useEffect(() => {
    let live = true
    let loaded = false
    const early: SessionStateChange[] = []
    setChanges([])
    const off = api.on('brain:state', (change) => {
      if (!live) return
      if (loaded) setChanges((current) => [...current, change])
      else early.push(change)
    })
    void api.brain.history(new Date(nowRef.current - spanHours * 3_600_000).toISOString()).then(
      (list) => {
        if (!live) return
        loaded = true
        setChanges([...list, ...early])
      },
      () => {
        if (!live) return
        loaded = true
        setChanges(early)
      }
    )
    return () => {
      live = false
      off()
    }
  }, [spanHours])
  return changes
}
