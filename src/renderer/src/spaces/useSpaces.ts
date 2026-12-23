import { useCallback, useEffect, useRef, useState } from 'react'
import type { Space } from '../../../shared/contracts'
import { api } from '../lib/api'

/**
 * The spaces of `api.sessions.spaces()`, refreshed (debounced) when a session changes and, more slowly, while the
 * archive import brings in history. Hide and unhide refresh at once.
 */
export function useSpaces(): {
  spaces: Space[]
  loaded: boolean
  refresh(): void
  hide(path: string): Promise<void>
  unhide(path: string): Promise<void>
  /** Slice 90: Remove and Trash of a hidden space; both reload the spaces after main answered. */
  remove(path: string): Promise<void>
  trash(path: string): Promise<{ failedHistoryFiles: number }>
  setDefaultProfile(path: string, profileId: string | null): Promise<void>
  /** Slice 102: adds or removes a favorite; a refusal is swallowed and the reload shows the real state. */
  setFavorite(path: string, favorite: boolean): Promise<void>
} {
  const [spaces, setSpaces] = useState<Space[]>([])
  const [loaded, setLoaded] = useState(false)
  const sequence = useRef(0)
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)

  const load = useCallback(() => {
    const mine = ++sequence.current
    void api.sessions
      .spaces()
      .then((list) => {
        if (mine !== sequence.current) return
        setSpaces(list)
        setLoaded(true)
      })
      .catch(() => undefined)
  }, [])

  const schedule = useCallback(
    (delay: number, replace: boolean) => {
      if (timer.current !== null) {
        if (!replace) return
        clearTimeout(timer.current)
      }
      timer.current = setTimeout(() => {
        timer.current = null
        load()
      }, delay)
    },
    [load]
  )

  useEffect(() => {
    load()
    const offSummary = api.on('session:summary', () => schedule(400, true))
    const offProgress = api.on('archive:progress', () => schedule(4000, false))
    // Slice 210b (B5.6): an operator gained or lost its folder, so the spaces change with no session event.
    const offOperators = api.on('operators:changed', () => schedule(400, true))
    // Slice 56: a checkout made outside the app shows when the window gets focus again.
    const onFocus = (): void => schedule(400, true)
    window.addEventListener('focus', onFocus)
    return () => {
      window.removeEventListener('focus', onFocus)
      offSummary()
      offProgress()
      offOperators()
      if (timer.current !== null) clearTimeout(timer.current)
    }
  }, [load, schedule])

  const hide = useCallback(async (path: string) => {
    await api.sessions.hideSpace(path)
    load()
  }, [load])
  const unhide = useCallback(async (path: string) => {
    await api.sessions.unhideSpace(path)
    load()
  }, [load])

  const remove = useCallback(async (path: string) => {
    await api.sessions.removeSpace(path)
    load()
  }, [load])
  const trash = useCallback(async (path: string) => {
    const result = await api.sessions.trashSpace(path)
    load()
    return result
  }, [load])

  const setDefaultProfile = useCallback(async (path: string, profileId: string | null) => {
    try {
      await api.sessions.setSpaceDefaultProfile(path, profileId)
    } catch {
      // The next refresh shows the real state.
    }
    load()
  }, [load])

  const setFavorite = useCallback(async (path: string, favorite: boolean) => {
    try {
      await api.sessions.setSpaceFavorite(path, favorite)
    } catch {
      // The next refresh shows the real state.
    }
    load()
  }, [load])

  return { spaces, loaded, refresh: load, hide, unhide, remove, trash, setDefaultProfile, setFavorite }
}
