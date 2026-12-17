import { useEffect, useState } from 'react'
import type { AccountId, UsageSample } from '../../../../../shared/contracts'
import { api } from '../../../lib/api'

/**
 * Slice 172: the usage samples of the given accounts. It asks `usage.samples` for each id on mount and when the id list changes, and again
 * for one id on each `usage:changed` of that id; a rejection keeps the previous value. Never `usage.fetch` or `usage.get` (decision 1141).
 */
export function useSamples(accountIds: readonly AccountId[]): Record<AccountId, UsageSample[]> {
  const [samples, setSamples] = useState<Record<AccountId, UsageSample[]>>({})
  const key = accountIds.join('|')
  useEffect(() => {
    let live = true
    const ids = key ? key.split('|') : []
    const load = (id: AccountId): void => {
      void api.usage.samples(id).then(
        (list) => {
          if (live) setSamples((current) => ({ ...current, [id]: list }))
        },
        () => undefined
      )
    }
    const off = api.on('usage:changed', ({ accountId }) => {
      if (ids.includes(accountId)) load(accountId)
    })
    for (const id of ids) load(id)
    return () => {
      live = false
      off()
    }
  }, [key])
  return samples
}
