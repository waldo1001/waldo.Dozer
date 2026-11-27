import { EventEmitter } from 'node:events'
import type { log as logFn } from '../platform/log'
import { log as realLog } from '../platform/log'
import type { TerminalService } from '../terminal/service'

export interface QuitSequenceDeps {
  app: Pick<NodeJS.EventEmitter, 'on'> & { quit(): void }
  shells: () => Pick<TerminalService, 'liveCount' | 'endAllAndWait'> | null
  now?: () => number
  log?: typeof logFn
}

/**
 * Slice 106 (decision 1227): the one `will-quit` listener of the app. A quit with live Terminal shells is cancelled once, the shells
 * are ended and waited for (node-pty delivers a shell's exit to JS; one that lands in Node's teardown aborts the process), and
 * then `app.quit()` runs the quit again. The other quit steps listen on `steps` and run once, in registration order, in the pass
 * that really quits. `app.exit()` and a crash do not emit `will-quit`; `endShellsOnQuit` keeps the immediate SIGHUP for them.
 */
export function createQuitSequence(deps: QuitSequenceDeps): { steps: EventEmitter } {
  const steps = new EventEmitter()
  const now = deps.now ?? Date.now
  const log = deps.log ?? realLog
  let state: 'idle' | 'waiting' | 'done' = 'idle'
  let emitted = false

  const emitSteps = (): void => {
    if (emitted) return
    emitted = true
    steps.emit('will-quit')
  }

  deps.app.on('will-quit', (event: { preventDefault(): void }) => {
    if (state === 'waiting') {
      event.preventDefault()
      return
    }
    if (state === 'done') {
      emitSteps()
      return
    }
    const shells = deps.shells()
    const count = shells?.liveCount() ?? 0
    if (!shells || count === 0) {
      state = 'done'
      emitSteps()
      return
    }
    state = 'waiting'
    event.preventDefault()
    log('info', 'terminal', 'waiting for shells before quit', { count })
    const started = now()
    const finish = (data: Record<string, unknown>): void => {
      log('info', 'terminal', 'shells ended before quit', { ms: Math.round(now() - started), ...data })
      state = 'done'
      deps.app.quit()
    }
    shells.endAllAndWait().then(
      (result) => finish({ killed: result.killed }),
      (error: unknown) => finish({ killed: 0, error: error instanceof Error ? error.message : String(error) })
    )
  })

  return { steps }
}
