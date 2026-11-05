import type { TerminalService } from './service'

type Emitter = Pick<NodeJS.EventEmitter, 'on'>

/**
 * Shells are children of the app (decision 94): quitting ends them. `will-quit` only fires when a quit really goes ahead
 * (the quit guard prevents `before-quit` while sessions work); `exit` covers `app.exit()`. Idempotent; SIGHUP, no wait.
 */
export function endShellsOnQuit(app: Emitter, proc: Emitter, service: () => Pick<TerminalService, 'endAll'> | null): void {
  let done = false
  const end = (): void => {
    if (done) return
    done = true
    service()?.endAll()
  }
  app.on('will-quit', end)
  proc.on('exit', end)
}
