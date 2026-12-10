/** Slice 158a (decisions 1832, 1838, 1843): the keys for Back and Forward. Separate from `overview/shortcuts.ts` and `workspace/tabShortcuts.ts`; none of the three ever match the same event. */
import type { KeyLike } from '../overview/shortcuts'

export type NavDirection = 'back' | 'forward'

/** Rule 13. Mac: Cmd+[ and Cmd+] always, Cmd+Left and Cmd+Right outside a text field. Windows: Alt+Left and Alt+Right always, Ctrl+[ and Ctrl+]. Alt+Left and Alt+Right are skipped in a terminal by `createNavKeyHandler` (slice 161). */
export function matchNavKey(event: KeyLike, windows: boolean, inText: boolean): NavDirection | null {
  const { key, metaKey, ctrlKey, shiftKey, altKey } = event
  if (shiftKey) return null
  if (windows) {
    if (altKey && !ctrlKey && !metaKey) return key === 'ArrowLeft' ? 'back' : key === 'ArrowRight' ? 'forward' : null
    if (ctrlKey && !altKey && !metaKey) return key === '[' ? 'back' : key === ']' ? 'forward' : null
    return null
  }
  if (!metaKey || ctrlKey || altKey) return null
  if (key === '[') return 'back'
  if (key === ']') return 'forward'
  if (inText) return null
  return key === 'ArrowLeft' ? 'back' : key === 'ArrowRight' ? 'forward' : null
}

/** Slice 161: the event comes from inside a Terminal tab (`.xterm`), as slice 157a's Ctrl+R check. */
export function isTerminalTarget(target: EventTarget | null): boolean {
  return (target as Element | null)?.closest?.('.xterm') != null
}

const NON_TEXT_INPUTS = new Set(['button', 'checkbox', 'radio', 'range', 'submit', 'reset', 'file', 'color', 'image'])

/** Rule 14: a field the user types in. The terminal's hidden textarea counts, so Cmd+Left stays in the terminal. */
export function isTextTarget(target: EventTarget | null): boolean {
  if (!target) return false
  const el = target as { tagName?: string; type?: string; isContentEditable?: boolean }
  const tag = (el.tagName ?? '').toLowerCase()
  if (tag === 'textarea' || tag === 'select') return true
  if (tag === 'input') return !NON_TEXT_INPUTS.has((el.type ?? 'text').toLowerCase())
  return el.isContentEditable === true
}

/**
 * Rule 15 (P13, decision 1843): while a dialog or a sheet is open, nothing here acts. The roles are the same check as decision 1812's; the classes alone
 * miss the Codex picture lightbox and the inline Delete theme confirm (the spec's claim that every dialog sits in `.ov-overlay` or `.sheet-backdrop` was false).
 */
export function dialogOpen(doc: Pick<Document, 'querySelector'> = document): boolean {
  return doc.querySelector('.ov-overlay, .sheet-backdrop, [role="dialog"], [role="alertdialog"]') !== null
}

export interface NavKeyTarget {
  canStep(dir: NavDirection): boolean
  go(dir: NavDirection): void
}
export interface NavKeyEvent extends KeyLike {
  target: EventTarget | null
  preventDefault(): void
}

/**
 * Rule 15: the `keydown` listener. A match is consumed (`preventDefault`) even when there is nothing to go to, so the key does
 * not fall through to the page; a dialog consumes nothing.
 */
export function createNavKeyHandler(opts: { windows: boolean; nav: () => NavKeyTarget; doc?: () => Pick<Document, 'querySelector'> }): (event: NavKeyEvent) => void {
  return (event) => {
    const direction = matchNavKey(event, opts.windows, isTextTarget(event.target))
    if (!direction) return
    if (opts.windows && event.altKey && isTerminalTarget(event.target)) return
    if (dialogOpen(opts.doc ? opts.doc() : document)) return
    event.preventDefault()
    const nav = opts.nav()
    if (nav.canStep(direction)) nav.go(direction)
  }
}
