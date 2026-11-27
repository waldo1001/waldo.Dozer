import type { TerminalService } from './service'

type Emitter = Pick<NodeJS.EventEmitter, 'on'>

/**
 * Shells are children of the app (decision 94). `will-quit` is the quit sequence's job since slice 106 (`src/main/quit/sequence.ts`
 * ends the shells and waits for them before any other quit step); this covers `app.exit()` and a crash path through `process` `exit`:
 * SIGHUP, no wait. Idempotent.
 */
export function endShellsOnQuit(proc: Emitter, service: () => Pick<TerminalService, 'endAll'> | null): void {
  let done = false
  proc.on('exit', () => {
    if (done) return
    done = true
    service()?.endAll()
  })
}
