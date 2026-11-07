import type { UpdateService } from './service'

type Emitter = Pick<NodeJS.EventEmitter, 'on'>

/**
 * B11. `will-quit` fires only when a quit really goes ahead (the quit guard of slice 08 prevents `before-quit` while sessions
 * work), so the helper never starts for a quit that was cancelled. Not on `exit`: `app.exit()` and a crash must not swap the bundle.
 */
export function installUpdateOnQuit(app: Emitter, pid: number, service: () => Pick<UpdateService, 'onWillQuit'> | undefined): void {
  let done = false
  app.on('will-quit', () => {
    if (done) return
    done = true
    service()?.onWillQuit(pid)
  })
}
