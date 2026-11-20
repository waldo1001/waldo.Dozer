import { useEffect, useState } from 'react'
import type { ScheduleView } from '../../../shared/contracts'
import { api } from '../lib/api'

/** Slice 88c: every schedule (deleted ones too, the section decides), loaded once and replaced by each `schedules:changed` event. */
export function useSchedules(): { schedules: ScheduleView[]; loaded: boolean } {
  const [schedules, setSchedules] = useState<ScheduleView[]>([])
  const [loaded, setLoaded] = useState(false)
  useEffect(() => {
    // An event that arrives before the first list() answers is newer than the list.
    let fresh = false
    const off = api.on('schedules:changed', (list) => {
      fresh = true
      setSchedules(list)
      setLoaded(true)
    })
    void api.schedules.list().then(
      (list) => {
        if (fresh) return
        setSchedules(list)
        setLoaded(true)
      },
      () => undefined
    )
    return off
  }, [])
  return { schedules, loaded }
}
