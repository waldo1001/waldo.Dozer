import { useEffect, useState } from 'react'
import type { UpdateStatus } from '../../../shared/contracts'
import { api } from '../lib/api'

/**
 * The updater's status from main (slice 50 B16). Subscribes first, then asks once; an event that arrives before the answer
 * wins. Never decides anything: `null` until main answered.
 */
export function useUpdateStatus(): UpdateStatus | null {
  const [status, setStatus] = useState<UpdateStatus | null>(null)
  useEffect(() => {
    let current = true
    let eventSeen = false
    const off = api.on('updates:status', (next) => {
      eventSeen = true
      setStatus(next)
    })
    void api.updates
      .status()
      .then((answer) => {
        if (current && !eventSeen) setStatus(answer)
      })
      .catch(() => {
        // No status: the line and the card wait for an event.
      })
    return () => {
      current = false
      off()
    }
  }, [])
  return status
}
