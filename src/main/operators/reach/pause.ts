import type { ScheduleStore } from '../../schedules/store'

/**
 * Slice 212 (B1.4, P11): Remove of an operator pauses every schedule of it that is not deleted. Returns how many changed, so the caller sends
 * one `schedules:changed` when it is above zero. Restore resumes nothing.
 */
export function pauseOperatorSchedules(store: Pick<ScheduleStore, 'list' | 'patch'>, operatorId: string, now: () => Date = () => new Date()): number {
  let changed = 0
  for (const s of store.list()) {
    if (s.operatorId !== operatorId || s.deletedAt !== null || s.paused) continue
    store.patch(s.id, { paused: true, updatedAt: now().toISOString() })
    changed += 1
  }
  return changed
}
