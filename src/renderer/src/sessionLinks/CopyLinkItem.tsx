import { useEffect, useRef, useState } from 'react'
import { sessionLinkOf } from '../../../shared/sessionLinks'

/** B22: how long the item reads `Copied` before the menu closes. */
export const COPIED_MS = 800

export type CopyLinkState = 'idle' | 'copied' | 'failed'

export function copyLinkLabel(state: CopyLinkState): string {
  return state === 'copied' ? 'Copied' : state === 'failed' ? 'Could not copy' : 'Copy link to session'
}

export interface CopyLinkController {
  /** Writes the link; `copied` then `onDone` after COPIED_MS, or `failed` and no `onDone` (the menu stays). */
  copy(): Promise<void>
  /** Cancels the pending close and ignores a write still on its way. */
  dispose(): void
}

/** The logic of the item without React, so it runs under fake timers (the repo has no DOM). */
export function createCopyLinkController(opts: { link: string; write: (text: string) => Promise<void>; onState: (state: CopyLinkState) => void; onDone: () => void }): CopyLinkController {
  let generation = 0
  let timer: ReturnType<typeof setTimeout> | null = null
  const clear = (): void => {
    if (timer !== null) clearTimeout(timer)
    timer = null
  }
  return {
    async copy(): Promise<void> {
      const mine = ++generation
      clear()
      try {
        await opts.write(opts.link)
      } catch {
        if (mine === generation) opts.onState('failed')
        return
      }
      if (mine !== generation) return
      opts.onState('copied')
      timer = setTimeout(() => {
        timer = null
        opts.onDone()
      }, COPIED_MS)
    },
    dispose(): void {
      generation++
      clear()
    }
  }
}

/** Slice 48b (B22): the one menu item. Writes `claunes://session/<id>` on a click, never on render. */
export function CopyLinkItem({ sessionId, onDone, write }: { sessionId: string; onDone(): void; write?: (text: string) => Promise<void> }): React.JSX.Element {
  const [state, setState] = useState<CopyLinkState>('idle')
  const onDoneRef = useRef(onDone)
  onDoneRef.current = onDone
  const writeRef = useRef(write)
  writeRef.current = write
  const controller = useRef<CopyLinkController | null>(null)
  if (controller.current === null) {
    controller.current = createCopyLinkController({
      link: sessionLinkOf(sessionId),
      write: (text) => (writeRef.current ?? ((t: string) => navigator.clipboard.writeText(t)))(text),
      onState: setState,
      onDone: () => onDoneRef.current()
    })
  }
  useEffect(() => {
    const current = controller.current
    return () => current?.dispose()
  }, [])
  return (
    <button type="button" role="menuitem" onClick={() => void controller.current?.copy()}>
      {copyLinkLabel(state)}
    </button>
  )
}
