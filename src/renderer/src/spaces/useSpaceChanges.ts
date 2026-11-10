import { useEffect, useState } from 'react'
import type { SpaceChanges } from '../../../shared/contracts'
import { api } from '../lib/api'

/**
 * Slice 57 (P3): the changes of the one open space, read on mount and path change, 400 ms after the last `session:summary` event and on
 * window focus. No timer, no watcher. A rejected call gives null; a result for a path that is no longer current is dropped.
 */
export function useSpaceChanges(path: string | null): SpaceChanges | null {
  const [state, setState] = useState<{ path: string; changes: SpaceChanges | null } | null>(null)

  useEffect(() => {
    if (path === null) return
    let current = true
    let timer: ReturnType<typeof setTimeout> | null = null
    const load = (): void => {
      void api.git
        .changes(path)
        .catch(() => null)
        .then((changes) => {
          if (current) setState({ path, changes })
        })
    }
    const schedule = (): void => {
      if (timer !== null) clearTimeout(timer)
      timer = setTimeout(() => {
        timer = null
        load()
      }, 400)
    }
    load()
    const offSummary = api.on('session:summary', schedule)
    window.addEventListener('focus', load)
    return () => {
      current = false
      if (timer !== null) clearTimeout(timer)
      offSummary()
      window.removeEventListener('focus', load)
    }
  }, [path])

  return path !== null && state?.path === path ? state.changes : null
}
