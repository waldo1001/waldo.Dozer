/** Slice 158b (rule 17, decision 1850): the mouse's side buttons. Windows delivers them as `mouseup` with button 3 (back) and 4 (forward); on the Mac nothing arrives (SDK-FACTS), so `NavButtons` installs the listener on Windows only. */
import { dialogOpen, type NavDirection } from './navKeys'

/** `MouseEvent.button`: 3 is the browser Back button, 4 the Forward button. */
export function navButtonOf(button: number): NavDirection | null {
  return button === 3 ? 'back' : button === 4 ? 'forward' : null
}

export interface NavPointerTarget {
  canStep(dir: NavDirection): boolean
  go(dir: NavDirection): void
}

type PointerEvent = { button: number; preventDefault(): void }

/**
 * The two listeners. `down` runs in the capture phase of `mousedown`: a press that starts while a dialog is open is remembered, because that press
 * closes click-away overlays (the quick switcher) before its `mouseup` arrives, and the release must not then step behind the dialog (rule 15).
 * `up` acts on 3 and 4: a match is consumed, even with nothing to go to.
 */
export function createNavPointerHandlers(opts: {
  nav: () => NavPointerTarget
  doc?: () => Pick<Document, 'querySelector'>
}): { down: (event: PointerEvent) => void; up: (event: PointerEvent) => void } {
  let blocked = false
  return {
    down: (event) => {
      if (navButtonOf(event.button)) blocked = dialogOpen(opts.doc?.())
    },
    up: (event) => {
      const dir = navButtonOf(event.button)
      if (!dir) return
      const wasBlocked = blocked || dialogOpen(opts.doc?.())
      blocked = false
      if (wasBlocked) return
      event.preventDefault()
      const nav = opts.nav()
      if (nav.canStep(dir)) nav.go(dir)
    }
  }
}
