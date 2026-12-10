/** Slice 158a (P4, P10, rule 12): the list of earlier places, and the press-and-hold that opens it. */
import './nav.css'

/** P10: the list opens after holding a button this long. */
export const HOLD_MS = 500

export interface ButtonHandlers {
  onPointerDown(event: { button: number }): void
  onPointerUp(): void
  onPointerLeave(): void
  onClick(event: { preventDefault(): void }): void
  onContextMenu(event: { preventDefault(): void }): void
}

/**
 * One button's pointer logic, apart from React so it can be tested with fake timers: a primary press held for `HOLD_MS` opens the list
 * and swallows the click that follows; a shorter press is a click; a right-click opens the list at once; a disabled button does nothing.
 */
export function createButtonController(opts: { enabled(): boolean; onStep(): void; onOpen(): void; holdMs?: number }): ButtonHandlers & { dispose(): void } {
  let timer: ReturnType<typeof setTimeout> | undefined
  let swallow = false
  let downAt = 0
  const hold = opts.holdMs ?? HOLD_MS
  const cancel = (): void => {
    if (timer !== undefined) clearTimeout(timer)
    timer = undefined
  }
  const fire = (): void => {
    cancel()
    swallow = true
    opts.onOpen()
  }
  return {
    onPointerDown: (event) => {
      swallow = false
      cancel()
      if (event.button !== 0 || !opts.enabled()) return
      downAt = Date.now()
      timer = setTimeout(fire, hold)
    },
    // A busy window runs a pointer event before a due timer: a press that lasted long enough still counts as a hold.
    onPointerUp: () => {
      if (timer !== undefined && Date.now() - downAt >= hold) fire()
      else cancel()
    },
    onPointerLeave: cancel,
    onClick: (event) => {
      if (swallow) {
        swallow = false
        event.preventDefault()
        return
      }
      if (opts.enabled()) opts.onStep()
    },
    onContextMenu: (event) => {
      event.preventDefault()
      if (opts.enabled()) opts.onOpen()
    },
    dispose: cancel
  }
}

export interface HistoryMenuProps {
  items: { index: number; label: string }[]
  onPick(index: number): void
}

/** `role="menu"`, one `role="menuitem"` per earlier place, nearest first. */
export function HistoryMenuView({ items, onPick }: HistoryMenuProps): React.JSX.Element {
  return (
    <div className="nav-menu" role="menu">
      {items.map((item) => (
        <button key={item.index} type="button" className="nav-menu-item" role="menuitem" onClick={() => onPick(item.index)}>
          {item.label}
        </button>
      ))}
    </div>
  )
}
