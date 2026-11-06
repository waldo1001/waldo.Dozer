import { powerSaveBlocker } from 'electron'
import { appSettings } from '../appSettings/instance'
import { onSessionSummary, onSessionTasks } from '../sessions/singleton'
import { BLOCKER_TYPE, KeepAwake } from './hold'

let instance: KeepAwake | undefined

/** Slice 46: creates the KeepAwake with `appSettings().keepAwake` and subscribes to summaries and task lists. Calling it twice is a no-op. */
export function startKeepAwake(): void {
  if (instance) return
  const keepAwake = new KeepAwake(
    {
      start: () => powerSaveBlocker.start(BLOCKER_TYPE),
      stop: (id) => {
        powerSaveBlocker.stop(id)
      },
      setTimer: (fn, ms) => {
        const timer = setTimeout(fn, ms)
        timer.unref?.()
        return timer
      },
      clearTimer: (timer) => clearTimeout(timer as NodeJS.Timeout)
    },
    appSettings().keepAwake
  )
  instance = keepAwake
  onSessionSummary((summary) => keepAwake.onSummary(summary))
  onSessionTasks((payload) => keepAwake.onTasks(payload.sessionId, payload.tasks))
}

/** No-op before startKeepAwake. */
export function setKeepAwakeEnabled(enabled: boolean): void {
  instance?.setEnabled(enabled)
}

/** No-op before startKeepAwake. */
export function stopKeepAwake(): void {
  instance?.stop()
}
