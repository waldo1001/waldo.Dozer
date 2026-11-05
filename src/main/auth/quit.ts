import type { AuthService } from './service'

type Emitter = Pick<NodeJS.EventEmitter, 'on'>

/**
 * A running `claude auth login` must not outlive the app: it keeps a callback listener and a browser flow open, and a
 * second login for the same account started after a restart then opens a second browser tab ("Couldn't verify your
 * browser"). `will-quit` only fires when a quit really goes ahead (the quit guard of slice 08 prevents `before-quit`
 * while sessions work and a prevented quit leaves the login running); `exit` covers `app.exit()`. `stop()` is idempotent.
 */
export function killLoginsOnQuit(app: Emitter, proc: Emitter, service: () => Pick<AuthService, 'stop'> | null): void {
  let done = false
  const stop = (): void => {
    if (done) return
    done = true
    service()?.stop()
  }
  app.on('will-quit', stop)
  proc.on('exit', stop)
}
