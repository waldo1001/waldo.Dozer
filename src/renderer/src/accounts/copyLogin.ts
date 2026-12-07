import type { LoginCommandsResult } from '../../../shared/contracts'
import { COPIED_MS } from '../sessionLinks/CopyLinkItem'

// Slice 154b (B6): the wording and the logic of the Copy login commands button. The block itself never reaches the renderer (P1): main writes the clipboard.

export const COPY_LOGIN_BUTTON = 'Copy login commands'
export const COPY_LOGIN_PANEL_TEXT =
  'This server asks for a login. Click Copy login commands, paste them in a terminal (Terminal app or the Terminal tab), and finish the login in the browser. Then click Reconnect.'
export const COPY_LOGIN_ACCOUNT_TEXT =
  'This server asks for a login. Click Copy login commands, paste them in a terminal (Terminal app or the Terminal tab), and finish the login in the browser. New sessions on this account then use it; in a running session click Reconnect under Connectors.'
export const COPY_LOGIN_SECRETS = "The copied commands contain this server's headers, secrets included. They stay on the clipboard until you copy something else."
export const COPY_LOGIN_IPC_FAILED = 'Claunes could not copy the login commands.'

export type CopyLoginState = 'idle' | 'copied' | 'failed'

export function copyLoginLabel(state: CopyLoginState): string {
  return state === 'copied' ? 'Copied' : state === 'failed' ? 'Could not copy' : COPY_LOGIN_BUTTON
}

export interface CopyLoginController {
  /** Runs the copy; a click while one runs is ignored. */
  copy(): Promise<void>
  /** Cancels the pending return to `idle` and ignores a result still on its way. */
  dispose(): void
}

/**
 * The logic of the button without React, so it runs under fake timers (the repo has no DOM). `copied` and `failed` return to `idle` after
 * `COPIED_MS`; the error line stays until the next click; `secrets` stays true once a copy reported it.
 */
export function createCopyLoginController(opts: {
  run(): Promise<LoginCommandsResult>
  onState(state: CopyLoginState, detail: { error: string | null; secrets: boolean }): void
}): CopyLoginController {
  let running = false
  let disposed = false
  let error: string | null = null
  let secrets = false
  let timer: ReturnType<typeof setTimeout> | null = null
  const clear = (): void => {
    if (timer !== null) clearTimeout(timer)
    timer = null
  }
  const emit = (state: CopyLoginState): void => opts.onState(state, { error, secrets })
  const settle = (state: 'copied' | 'failed'): void => {
    emit(state)
    timer = setTimeout(() => {
      timer = null
      emit('idle')
    }, COPIED_MS)
  }
  return {
    async copy(): Promise<void> {
      if (running || disposed) return
      running = true
      clear()
      error = null
      emit('idle')
      let result: LoginCommandsResult | null = null
      try {
        result = await opts.run()
      } catch {
        result = null
      }
      running = false
      if (disposed) return
      if (result !== null && result.ok) {
        if (result.secrets) secrets = true
        settle('copied')
      } else {
        error = result === null ? COPY_LOGIN_IPC_FAILED : result.error
        settle('failed')
      }
    },
    dispose(): void {
      disposed = true
      clear()
    }
  }
}
