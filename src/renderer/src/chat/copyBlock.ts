/** Slice 36: the pure logic of the Copy button on code blocks (no React, no DOM). */
export type CopyState = 'idle' | 'copied' | 'failed'

/** How long the check or cross icon stays before the button goes back to idle. */
export const COPY_FEEDBACK_MS = 1500

/** The text a Copy click puts on the clipboard: `raw` with one trailing newline removed. */
export function copyTextOf(raw: string): string {
  return raw.endsWith('\n') ? raw.slice(0, -1) : raw
}

export function copyTitle(state: CopyState, streaming: boolean, blocked: boolean): string {
  if (state === 'copied') return 'Copied'
  if (state === 'failed') return 'Could not copy. Select the text and copy it yourself.'
  if (streaming) return 'Wait until the message is complete'
  if (blocked) return 'Copy (contains control or invisible characters)'
  return 'Copy'
}

export interface CopyController {
  /** Calls `write`, reports 'copied' or 'failed', then 'idle' after COPY_FEEDBACK_MS. A new copy cancels the pending reset and any older result. */
  copy(text: string): Promise<void>
  /** Clears the pending reset and ignores a result still on its way. The controller stays usable (React StrictMode runs effects twice). */
  dispose(): void
}

/** A `write` that throws synchronously or rejects counts as 'failed'. */
export function createCopyController(write: (text: string) => Promise<void>, onState: (state: CopyState) => void): CopyController {
  let generation = 0
  let timer: ReturnType<typeof setTimeout> | null = null
  const clear = (): void => {
    if (timer !== null) clearTimeout(timer)
    timer = null
  }
  return {
    async copy(text: string): Promise<void> {
      const mine = ++generation
      clear()
      let state: CopyState = 'copied'
      try {
        await write(text)
      } catch {
        state = 'failed'
      }
      if (mine !== generation) return
      onState(state)
      timer = setTimeout(() => {
        timer = null
        onState('idle')
      }, COPY_FEEDBACK_MS)
    },
    dispose(): void {
      generation++
      clear()
    }
  }
}
