import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { clampPanelWidth, loadPanelState, panelKeyToggles, panelVisible, savePanelState } from './panelState'
import type { PanelState } from './panelState'
import './panel.css'

const PANEL_EVENT = 'claunes:panel-state'
interface PanelBroadcast {
  from: object
  state: PanelState
}

export interface PanelController {
  state: PanelState
  /** Open and show the Terminal tab (a Run click), persisted. */
  openTerminal: () => void
  toggle: () => void
  setWidth: (width: number, persist: boolean) => void
  /** The narrow rule: open and the session view is wide enough. */
  visible: boolean
  /** The same rule as if the panel were open now (what a Run click will see), read at call time. */
  visibleIfOpened: () => boolean
}

/**
 * State and behaviour of the right panel frame (slice 24b, B9.1, P1, P2): persisted in `claunes.panel`, Cmd+\ toggles it, the narrow rule
 * hides it when the session view (`containerRef`) is too small for chat and panel. `shortcuts.ts` is not touched: the listener is here.
 */
export function usePanel(containerRef: React.RefObject<HTMLElement | null>, enabled: boolean, shortcutsActive = true): PanelController {
  const [state, setState] = useState<PanelState>(() => loadPanelState())
  const [viewWidth, setViewWidth] = useState(0)
  const [self] = useState(() => ({}))
  const latest = useRef({ state, viewWidth })
  latest.current = { state, viewWidth }

  useLayoutEffect(() => {
    const el = containerRef.current
    if (!el) return
    setViewWidth(el.clientWidth)
    const observer = new ResizeObserver(() => setViewWidth(el.clientWidth))
    observer.observe(el)
    return () => observer.disconnect()
  }, [containerRef])

  const update = useCallback((next: PanelState, persist = true): void => {
    latest.current = { ...latest.current, state: next }
    setState(next)
    if (persist) savePanelState(next)
    // Slice 21b: `claunes.panel` is one global state, so every mounted pane follows (the sender ignores its own event).
    window.dispatchEvent(new CustomEvent<PanelBroadcast>(PANEL_EVENT, { detail: { from: self, state: next } }))
  }, [self])

  useEffect(() => {
    const onBroadcast = (e: Event): void => {
      const { from, state: next } = (e as CustomEvent<PanelBroadcast>).detail
      if (from === self) return
      latest.current = { ...latest.current, state: next }
      setState(next)
    }
    window.addEventListener(PANEL_EVENT, onBroadcast)
    return () => window.removeEventListener(PANEL_EVENT, onBroadcast)
  }, [self])

  const toggle = useCallback((): void => update({ ...latest.current.state, open: !latest.current.state.open }), [update])
  const openTerminal = useCallback((): void => update({ ...latest.current.state, open: true, tab: 'terminal' }), [update])
  const setWidth = useCallback((width: number, persist: boolean): void => update({ ...latest.current.state, width: clampPanelWidth(width) }, persist), [update])
  const visibleIfOpened = useCallback((): boolean => panelVisible(true, latest.current.state.width, latest.current.viewWidth), [])

  useEffect(() => {
    if (!enabled) return
    const onKey = (e: KeyboardEvent): void => {
      // Slice 21b: with two panes only the one that owns the shortcuts (the focused pane) toggles; every pane's listener asks the same gate.
      if (!panelKeyToggles(e, shortcutsActive)) return
      e.preventDefault()
      toggle()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [enabled, shortcutsActive, toggle])

  return { state, openTerminal, toggle, setWidth, visible: panelVisible(state.open, state.width, viewWidth), visibleIfOpened }
}

interface RightPanelProps {
  controller: PanelController
  children: React.ReactNode
  /** Slice 33: the usage block, pinned under the tab body. */
  usage?: React.ReactNode
}

/** The frame: a left-edge resizer (copied from the sidebar's), the tab row (one tab, `Terminal`) and the body. */
export function RightPanel({ controller, children, usage }: RightPanelProps): React.JSX.Element {
  const { state, setWidth } = controller
  const widthRef = useRef(state.width)
  widthRef.current = state.width

  const startResize = (event: React.PointerEvent<HTMLDivElement>): void => {
    event.preventDefault()
    const startX = event.clientX
    const startWidth = widthRef.current
    // The panel is on the right: dragging left widens it.
    const move = (e: PointerEvent): void => setWidth(startWidth - (e.clientX - startX), false)
    const up = (): void => {
      window.removeEventListener('pointermove', move)
      window.removeEventListener('pointerup', up)
      document.body.classList.remove('resizing')
      setWidth(widthRef.current, true)
    }
    document.body.classList.add('resizing')
    window.addEventListener('pointermove', move)
    window.addEventListener('pointerup', up)
  }

  return (
    <aside className="panel" style={{ width: state.width }} aria-label="Panel">
      <div className="panel-edge" role="separator" aria-orientation="vertical" aria-label="Resize panel" onPointerDown={startResize} />
      <div className="panel-tabs" role="tablist">
        <button className="panel-tab active" role="tab" aria-selected>
          Terminal
        </button>
      </div>
      <div className="panel-body">{children}</div>
      {usage}
    </aside>
  )
}
