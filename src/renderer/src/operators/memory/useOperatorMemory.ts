import { useCallback, useEffect, useRef, useState } from 'react'
import type { OperatorId, OperatorMemory } from '../../../../shared/contracts'
import { api } from '../../lib/api'
import { friendlyError } from '../../shell/errors'

/** Slice 211b (B7.4): the memory of one operator, loaded once and again on each `operators:memory-changed` of this operator. */
export function useOperatorMemory(id: OperatorId, enabled: boolean): { memory: OperatorMemory | null; error: string | null; reload(): void } {
  const [memory, setMemory] = useState<OperatorMemory | null>(null)
  const [error, setError] = useState<string | null>(null)
  const latest = useRef(0)

  const load = useCallback((): void => {
    const mine = ++latest.current
    api.operators.memory(id).then(
      (result) => {
        if (mine !== latest.current) return
        if (result.ok) {
          setMemory(result.memory)
          setError(null)
        } else {
          setError('error' in result ? result.error : 'The memory changed. Try again.')
        }
      },
      (e: unknown) => {
        if (mine === latest.current) setError(friendlyError(e))
      }
    )
  }, [id])

  useEffect(() => {
    if (!enabled) return undefined
    setMemory(null)
    load()
    const off = api.on('operators:memory-changed', (e) => {
      if (e.operatorId === id) load()
    })
    return () => {
      latest.current++
      off()
    }
  }, [id, enabled, load])

  return { memory, error, reload: load }
}
