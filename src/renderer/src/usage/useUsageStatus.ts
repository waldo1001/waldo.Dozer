import { useEffect, useState } from 'react'
import type { AccountId, AccountUsageStatus } from '../../../shared/contracts'
import { api } from '../lib/api'

/**
 * The account's usage status from main (slice 49 B4.4). Subscribes first, then asks once; an event that arrives before the answer
 * wins. Never calls the SDK and never decides when to fetch. The status is kept with its account id, so a stale answer of the
 * previous account is never returned after the id changed.
 */
export function useUsageStatus(accountId: AccountId | null): AccountUsageStatus | null {
  const [held, setHeld] = useState<{ accountId: AccountId; status: AccountUsageStatus } | null>(null)
  useEffect(() => {
    setHeld(null)
    if (accountId === null) return
    let current = true
    let eventSeen = false
    const off = api.on('usage:status', (payload) => {
      if (payload.accountId !== accountId) return
      eventSeen = true
      setHeld({ accountId, status: payload.status })
    })
    void api.usage
      .status(accountId)
      .then((answer) => {
        if (current && !eventSeen) setHeld({ accountId, status: answer })
      })
      .catch(() => {
        // No status: the card waits for an event.
      })
    return () => {
      current = false
      off()
    }
  }, [accountId])
  return held !== null && held.accountId === accountId ? held.status : null
}
