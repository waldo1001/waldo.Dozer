import type { ClaunesApi, ScheduleDetail, ScheduleId } from '../../../shared/contracts'
import { friendlyError } from '../shell/errors'
import { patchOf, type ScreenAction, type ScreenState } from './screenState'

/** Slice 88c: what the buttons of the schedule screen do. Each returns the reducer action for its outcome; none throws. */

type Schedules = ClaunesApi['schedules']

/** B9.3: opening the screen clears the schedule's attention first, then loads it. */
export async function openSchedule(api: Pick<Schedules, 'markSeen' | 'get'>, id: ScheduleId): Promise<ScheduleDetail> {
  await api.markSeen(id)
  return api.get(id)
}

export async function saveAction(api: Pick<Schedules, 'update'>, state: ScreenState): Promise<ScreenAction> {
  if (!state.detail || !state.draft) return { type: 'saveFailed', error: 'Nothing to save.' }
  try {
    const result = await api.update(state.detail.schedule.id, patchOf(state.detail.schedule, state.draft))
    return result.ok ? { type: 'saved', schedule: result.schedule } : { type: 'saveFailed', error: result.error }
  } catch (error) {
    return { type: 'saveFailed', error: friendlyError(error) }
  }
}

/** Resume only when paused, Pause only when not (88b's review: resuming a running schedule would reset its last slot). */
export async function pauseAction(api: Pick<Schedules, 'setPaused'>, state: ScreenState): Promise<ScreenAction> {
  if (!state.detail) return { type: 'actionFailed', message: 'Nothing loaded.' }
  const schedule = state.detail.schedule
  try {
    return { type: 'paused', schedule: await api.setPaused(schedule.id, !schedule.paused) }
  } catch (error) {
    return { type: 'actionFailed', message: friendlyError(error) }
  }
}

export async function runNowAction(api: Pick<Schedules, 'runNow'>, id: ScheduleId): Promise<ScreenAction> {
  try {
    const result = await api.runNow(id)
    return result.ok ? { type: 'runNowStarted' } : { type: 'runNowRefused', reason: result.reason }
  } catch (error) {
    return { type: 'runNowRefused', reason: friendlyError(error) }
  }
}

export async function removeAction(api: Pick<Schedules, 'remove'>, id: ScheduleId): Promise<ScreenAction> {
  try {
    await api.remove(id)
    return { type: 'removed' }
  } catch (error) {
    return { type: 'actionFailed', message: friendlyError(error) }
  }
}
