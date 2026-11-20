import type { ClaunesApi } from '../../shared/contracts'
import { scheduleRuntime } from '../schedules/instance'
import { registerGroup } from './registry'

/** Slice 88b: the `schedules` group. Every argument is checked in `createScheduleApi`; the runtime is built on the first call. */
export function schedulesHandlers(api: () => ClaunesApi['schedules']): ClaunesApi['schedules'] {
  return {
    list: () => api().list(),
    get: (id) => api().get(id),
    update: (id, patch) => api().update(id, patch),
    setPaused: (id, paused) => api().setPaused(id, paused),
    runNow: (id) => api().runNow(id),
    remove: (id) => api().remove(id),
    markSeen: (id) => api().markSeen(id),
    reopenRun: (sessionId) => api().reopenRun(sessionId)
  }
}

export function registerSchedules(): void {
  registerGroup('schedules', schedulesHandlers(() => scheduleRuntime().api))
}
