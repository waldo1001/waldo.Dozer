import { useEffect, useState } from 'react'
import type { Operator } from '../../../shared/contracts'
import { api } from '../lib/api'

/** Slice 210b (B5.1): every operator (removed ones too, the callers decide), loaded once and replaced by each `operators:changed` event. */
export function useOperators(): { operators: Operator[]; loaded: boolean } {
  const [operators, setOperators] = useState<Operator[]>([])
  const [loaded, setLoaded] = useState(false)
  useEffect(() => {
    // An event that arrives before the first list() answers is newer than the list.
    let fresh = false
    const off = api.on('operators:changed', (list) => {
      fresh = true
      setOperators(list)
      setLoaded(true)
    })
    void api.operators.list().then(
      (list) => {
        if (fresh) return
        setOperators(list)
        setLoaded(true)
      },
      () => undefined
    )
    return off
  }, [])
  return { operators, loaded }
}
