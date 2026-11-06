import { useCallback, useEffect, useState } from 'react'

/** Slice 33 B3: the fold of the usage block, its own key because 17b rewrites the panel state (P7). */
export const USAGE_FOLD_KEY = 'claunes.usageSection'
const USAGE_FOLD_EVENT = 'claunes:usage-fold'

export function parseUsageFold(raw: string | null): boolean {
  if (raw === null) return false
  try {
    const value: unknown = JSON.parse(raw)
    if (typeof value !== 'object' || value === null) return false
    const folded = (value as { folded?: unknown }).folded
    return typeof folded === 'boolean' ? folded : false
  } catch {
    return false
  }
}

function load(): boolean {
  try {
    return typeof window === 'undefined' ? false : parseUsageFold(window.localStorage.getItem(USAGE_FOLD_KEY))
  } catch {
    return false
  }
}

export function useUsageFold(): [boolean, (folded: boolean) => void] {
  const [folded, setFolded] = useState<boolean>(() => load())
  useEffect(() => {
    if (typeof window === 'undefined') return
    const onChange = (e: Event): void => setFolded((e as CustomEvent<boolean>).detail)
    window.addEventListener(USAGE_FOLD_EVENT, onChange)
    return () => window.removeEventListener(USAGE_FOLD_EVENT, onChange)
  }, [])
  const set = useCallback((next: boolean): void => {
    setFolded(next)
    if (typeof window === 'undefined') return
    try {
      window.localStorage.setItem(USAGE_FOLD_KEY, JSON.stringify({ folded: next }))
    } catch {
      // storage unavailable: the fold is just not remembered
    }
    window.dispatchEvent(new CustomEvent<boolean>(USAGE_FOLD_EVENT, { detail: next }))
  }, [])
  return [folded, set]
}
