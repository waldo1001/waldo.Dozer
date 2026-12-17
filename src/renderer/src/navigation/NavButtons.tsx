/** Slice 158a (decisions 1831 to 1844): Back and Forward at the top-left of the detail column. */
import { useEffect, useMemo, useReducer, useRef } from 'react'
import { UiIcon } from '../icons/UiIcon'
import { isWindowsRenderer } from '../lib/platformKeys'
import { ButtonHandlers, HistoryMenuView, createButtonController } from './HistoryMenu'
import { createNavKeyHandler, type NavDirection } from './navKeys'
import { createNavPointerHandlers } from './navPointer'
import type { NavApi } from './useNavHistory'
import { useNavHistory } from './useNavHistory'
import './nav.css'

export interface NavUi {
  /** The direction whose list is open, or null. */
  menu(): NavDirection | null
  handlers: Record<NavDirection, ButtonHandlers>
  pick(index: number): void
  close(): void
  dispose(): void
}

/** What a button press, a hold and a pick do, apart from React. `getNav` is read at each use, so a re-render needs no new ui. */
export function createNavUi(getNav: () => NavApi, onChange: () => void, holdMs?: number): NavUi {
  let open: NavDirection | null = null
  const setOpen = (next: NavDirection | null): void => {
    if (open === next) return
    open = next
    onChange()
  }
  const make = (dir: NavDirection): ButtonHandlers & { dispose(): void } =>
    createButtonController({
      enabled: () => getNav().canStep(dir),
      onStep: () => {
        setOpen(null)
        getNav().go(dir)
      },
      onOpen: () => setOpen(dir),
      holdMs
    })
  const back = make('back')
  const forward = make('forward')
  return {
    menu: () => open,
    handlers: { back, forward },
    pick: (index) => {
      getNav().goTo(index)
      setOpen(null)
    },
    close: () => setOpen(null),
    dispose: () => {
      back.dispose()
      forward.dispose()
    }
  }
}

const TITLES = {
  mac: { back: 'Back (⌘[)', forward: 'Forward (⌘])' },
  windows: { back: 'Back (Alt+Left)', forward: 'Forward (Alt+Right)' }
} as const

export interface NavButtonsViewProps {
  windows: boolean
  nav: NavApi
  ui: NavUi
  /** The rows of the open list (empty when none is open). */
  menu: { index: number; label: string }[]
}

/** A pure view: no hooks, so a test can walk its element tree. */
export function NavButtonsView({ windows, nav, ui, menu }: NavButtonsViewProps): React.JSX.Element {
  const titles = windows ? TITLES.windows : TITLES.mac
  const open = ui.menu()
  const slot = (dir: NavDirection, label: string, enabled: boolean): React.JSX.Element => {
    const h = ui.handlers[dir]
    return (
      <span className="nav-slot">
        <button
          type="button"
          className="nav-btn"
          aria-label={label}
          title={titles[dir]}
          disabled={!enabled}
          onPointerDown={h.onPointerDown}
          onPointerUp={h.onPointerUp}
          onPointerLeave={h.onPointerLeave}
          onClick={h.onClick}
          onContextMenu={h.onContextMenu}
        >
          <UiIcon name={dir === 'back' ? 'back' : 'forward'} />
        </button>
        {open === dir && menu.length > 0 ? <HistoryMenuView items={menu} onPick={ui.pick} /> : null}
      </span>
    )
  }
  return (
    <div className="nav-buttons">
      {slot('back', 'Back', nav.canBack)}
      {slot('forward', 'Forward', nav.canForward)}
    </div>
  )
}

export function NavButtons(): React.JSX.Element {
  const nav = useNavHistory()
  const windows = isWindowsRenderer()
  const [, rerender] = useReducer((n: number) => n + 1, 0)
  const ui = useMemo(() => createNavUi(() => nav, rerender), [nav])
  useEffect(() => () => ui.dispose(), [ui])

  useEffect(() => {
    const handler = createNavKeyHandler({ windows, nav: () => nav })
    window.addEventListener('keydown', handler)
    return () => window.removeEventListener('keydown', handler)
  }, [windows, nav])

  // Slice 158b rule 17: the side buttons are renderer mouse buttons 3 and 4 on Windows only; the Mac sends nothing (SDK-FACTS), so no listener there.
  useEffect(() => {
    if (!windows) return
    const { down, up } = createNavPointerHandlers({ nav: () => nav })
    window.addEventListener('mousedown', down, true)
    window.addEventListener('mouseup', up)
    return () => {
      window.removeEventListener('mousedown', down, true)
      window.removeEventListener('mouseup', up)
    }
  }, [windows, nav])

  const open = ui.menu()
  const latest = useRef(ui)
  latest.current = ui
  useEffect(() => {
    if (open === null) return
    const onKey = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') latest.current.close()
    }
    const onDown = (event: MouseEvent): void => {
      if (!(event.target as Element | null)?.closest?.('.nav-buttons')) latest.current.close()
    }
    window.addEventListener('keydown', onKey)
    window.addEventListener('mousedown', onDown)
    return () => {
      window.removeEventListener('keydown', onKey)
      window.removeEventListener('mousedown', onDown)
    }
  }, [open])

  return <NavButtonsView windows={windows} nav={nav} ui={ui} menu={open ? nav.menu(open) : []} />
}
