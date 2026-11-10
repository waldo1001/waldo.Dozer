import { useCallback, useEffect, useState } from 'react'

/** Slice 60a B5: the fold of the Tasks block, its own key like the Usage block's. First use is folded; only a click opens it (P6). */
export const TASKS_FOLD_KEY = 'claunes.tasksSection'
const TASKS_FOLD_EVENT = 'claunes:tasks-fold'

export function parseTasksFold(raw: string | null): boolean {
  if (raw === null) return true
  try {
    const value: unknown = JSON.parse(raw)
    if (typeof value !== 'object' || value === null) return true
    const folded = (value as { folded?: unknown }).folded
    return typeof folded === 'boolean' ? folded : true
  } catch {
    return true
  }
}

function load(): boolean {
  try {
    return typeof window === 'undefined' ? true : parseTasksFold(window.localStorage.getItem(TASKS_FOLD_KEY))
  } catch {
    return true
  }
}

export function useTasksFold(): [boolean, (folded: boolean) => void] {
  const [folded, setFolded] = useState<boolean>(() => load())
  useEffect(() => {
    if (typeof window === 'undefined') return
    const onChange = (e: Event): void => setFolded((e as CustomEvent<boolean>).detail)
    window.addEventListener(TASKS_FOLD_EVENT, onChange)
    return () => window.removeEventListener(TASKS_FOLD_EVENT, onChange)
  }, [])
  const set = useCallback((next: boolean): void => {
    setFolded(next)
    if (typeof window === 'undefined') return
    try {
      window.localStorage.setItem(TASKS_FOLD_KEY, JSON.stringify({ folded: next }))
    } catch {
      // storage unavailable: the fold is just not remembered
    }
    window.dispatchEvent(new CustomEvent<boolean>(TASKS_FOLD_EVENT, { detail: next }))
  }, [])
  return [folded, set]
}
