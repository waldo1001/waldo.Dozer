import { useEffect, useState } from 'react'
import type { AccountId, AccountUsageStatus } from '../../../shared/contracts'
import { api } from '../lib/api'
import { mergeStatusAnswer, mergeStatusEvent, type StatusMap } from './rowUsageRules'

/**
 * Slice 108: the usage statuses of a list of accounts. One `usage:status` subscription for all ids, registered first, then
 * `usage.status(id)` per id; an event for an id before its answer wins. Re-runs when the joined id list changes; ids no longer
 * in the list are dropped. Never calls the SDK and never decides when to fetch.
 */
export function useUsageStatuses(accountIds: AccountId[]): Record<AccountId, AccountUsageStatus | null> {
  const key = accountIds.join(',')
  const [held, setHeld] = useState<StatusMap>({})
  useEffect(() => {
    const ids = key === '' ? [] : key.split(',')
    // Keep what is known for ids that stay; drop the rest.
    setHeld((prev) => Object.fromEntries(ids.filter((id) => id in prev).map((id) => [id, prev[id] ?? null])))
    let current = true
    const seen = new Set<AccountId>()
    const off = api.on('usage:status', (payload) => {
      if (!ids.includes(payload.accountId)) return
      seen.add(payload.accountId)
      setHeld((prev) => mergeStatusEvent(prev, payload, ids))
    })
    for (const id of ids) {
      void api.usage
        .status(id)
        .then((answer) => {
          if (current) setHeld((prev) => mergeStatusAnswer(prev, id, answer, seen))
        })
        .catch(() => {
          // No status: the row waits for an event.
        })
    }
    return () => {
      current = false
      off()
    }
  }, [key])
  const out: StatusMap = {}
  for (const id of accountIds) out[id] = held[id] ?? null
  return out
}
