import { useEffect, useState } from 'react'
import type { AccountId, AccountUsage } from '../../../shared/contracts'
import { api } from '../lib/api'

/**
 * The account's usage figures from main (slice 27 B7.1). Subscribes first, then asks once; an event that arrives before the
 * answer wins. Never calls the SDK and never decides when to refresh.
 */
export function useAccountUsage(accountId: AccountId | null): AccountUsage | null {
  const [usage, setUsage] = useState<AccountUsage | null>(null)
  useEffect(() => {
    setUsage(null)
    if (accountId === null) return
    let current = true
    let eventSeen = false
    const off = api.on('usage:changed', (payload) => {
      if (payload.accountId !== accountId) return
      eventSeen = true
      setUsage(payload.usage)
    })
    void api.usage
      .get(accountId)
      .then((answer) => {
        if (current && !eventSeen) setUsage(answer)
      })
      .catch(() => {
        // No figures: nothing to show.
      })
    return () => {
      current = false
      off()
    }
  }, [accountId])
  return usage
}
