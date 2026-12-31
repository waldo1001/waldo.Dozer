import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { clampPanelWidth, loadPanelState, mergeBroadcast, panelKeyToggles, panelShownWidth, panelVisible, savePanelState } from './panelState'
import type { PanelState, PanelTab } from './panelState'
import { keepInSight, scrollIntoSight } from '../lib/keepInSight'
import { tabLabel } from '../schedules/panelModel'
import { ThemeBackdrop } from '../theme/ThemeBackdrop'
import './panel.css'

const PANEL_EVENT = 'dozer:panel-state'
interface PanelBroadcast {
  from: object
  state: PanelState
}

export interface PanelController {
  state: PanelState
  /** Open and show the Terminal tab (a Run click), persisted. */
  openTerminal: () => void
  /** Slice 17b: open and show the Files tab (a path click in the chat), persisted. */
  openFiles: () => void
  /** Slice 112b (B7.8): open and show the Browser tab (the first browser tool call of a session in view), persisted. */
  openBrowser: () => void
  /** Slice 17b (P18): this pane's tab; the choice is saved, so a newly mounted pane starts on the last one chosen anywhere. */
  setTab: (tab: PanelTab) => void
  toggle: () => void
  setWidth: (width: number, persist: boolean) => void
  /** The width the panel is drawn at: `state.width` narrowed to the room the session view has. */
  shownWidth: number
  /** The narrow rule: open and the session view is wide enough. */
  visible: boolean
  /** The same rule as if the panel were open now (what a Run click will see), read at call time. */
  visibleIfOpened: () => boolean
}

/**
 * State and behaviour of the right panel frame (slice 24b, B9.1, P1, P2): persisted in `dozer.panel`, Cmd+\ toggles it, the narrow rule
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
    // Slice 21b: `dozer.panel` is one global state, so every mounted pane follows (the sender ignores its own event).
    window.dispatchEvent(new CustomEvent<PanelBroadcast>(PANEL_EVENT, { detail: { from: self, state: next } }))
  }, [self])

  useEffect(() => {
    const onBroadcast = (e: Event): void => {
      const { from, state: next } = (e as CustomEvent<PanelBroadcast>).detail
      if (from === self) return
      // P18: only open and width follow the other pane; the tab stays this pane's own.
      const merged = mergeBroadcast(latest.current.state, next)
      latest.current = { ...latest.current, state: merged }
      setState(merged)
    }
    window.addEventListener(PANEL_EVENT, onBroadcast)
    return () => window.removeEventListener(PANEL_EVENT, onBroadcast)
  }, [self])

  const toggle = useCallback((): void => update({ ...latest.current.state, open: !latest.current.state.open }), [update])
  const openTerminal = useCallback((): void => update({ ...latest.current.state, open: true, tab: 'terminal' }), [update])
  const openFiles = useCallback((): void => update({ ...latest.current.state, open: true, tab: 'files' }), [update])
  const openBrowser = useCallback((): void => update({ ...latest.current.state, open: true, tab: 'browser' }), [update])
  const setTab = useCallback((tab: PanelTab): void => update({ ...latest.current.state, tab }), [update])
  const setWidth = useCallback((width: number, persist: boolean): void => update({ ...latest.current.state, width: clampPanelWidth(width, latest.current.viewWidth || undefined) }, persist), [update])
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

  const shownWidth = viewWidth > 0 ? panelShownWidth(state.width, viewWidth) : state.width
  return { state, openTerminal, openFiles, openBrowser, setTab, toggle, setWidth, shownWidth, visible: panelVisible(state.open, state.width, viewWidth), visibleIfOpened }
}

const TAB_LABELS: Record<PanelTab, string> = { overview: 'Overview', files: 'Files', terminal: 'Terminal', browser: 'Browser', schedules: 'Schedules' }
/** The tabs of a panel whose caller names none: the three of before slice 112. `SessionView` always names its own (`panelTabsFor`). */
const DEFAULT_TABS: readonly PanelTab[] = ['overview', 'files', 'terminal']

interface RightPanelProps {
  controller: PanelController
  /** The three tabs. Overview and Terminal render only while active; Files stays mounted but hidden (P22), so its folders and preview survive. */
  overview: React.ReactNode
  /** Slice 45b (B16): absent in a chat, which lists only the tabs it has. */
  files?: React.ReactNode
  terminal?: React.ReactNode
  /** Slice 112b (B7.1): the Browser tab; it stays mounted while hidden, like Files, so its surface and address field survive a tab change. */
  browser?: React.ReactNode
  /** Slice 112b (B7.8): the dot after the Browser tab's label. */
  browserDot?: boolean
  /** Slice 209 (B3): the Schedules tab; it renders only while shown. */
  schedules?: React.ReactNode
  /** Slice 209 (B3): the number of schedules in the space, shown in the tab label (`Schedules (3)`), nothing at 0. */
  schedulesCount?: number
  /** Slice 209 (B3, P6): the dot after the label while a schedule could not start or an open run waits. */
  schedulesDot?: boolean
  /** Slice 45b (B16, P6): the tabs on offer, default all. One tab draws no tab row; the shown tab is `state.tab` if listed, else the first, and the saved tab is never written. */
  tabs?: readonly PanelTab[]
  /** Slice 60a: the Tasks block, pinned between the tab body and the usage block; absent in a chat. */
  tasks?: React.ReactNode
  /** Slice 33: the usage block, pinned under the tab body. */
  usage?: React.ReactNode
}

const ACTIVE_TAB = '.panel-tab.active'

/** The frame: a left-edge resizer (copied from the sidebar's), the tab row (Overview, Files, Terminal) and the body. */
export function RightPanel({ controller, overview, files, terminal, browser, browserDot = false, schedules, schedulesCount = 0, schedulesDot = false, tasks, usage, tabs = DEFAULT_TABS }: RightPanelProps): React.JSX.Element {
  const { state, setWidth, setTab, shownWidth } = controller
  const widthRef = useRef(shownWidth)
  widthRef.current = shownWidth
  const shown: PanelTab = tabs.includes(state.tab) ? state.tab : (tabs[0] ?? 'overview')
  const tabRow = useRef<HTMLDivElement>(null)
  const hasTabRow = tabs.length > 1
  // 257 (B2.3): another active tab or a label that got wider, then a row that appears or a panel of another width. A scroll by hand is left alone.
  useEffect(() => scrollIntoSight(tabRow.current, ACTIVE_TAB), [shown, schedulesCount, browserDot, schedulesDot, tabs.length])
  useEffect(() => keepInSight(tabRow.current, ACTIVE_TAB), [hasTabRow])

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
    <aside className="panel" style={{ width: shownWidth }} aria-label="Panel">
      <ThemeBackdrop place="panel" />
      <div className="panel-edge" role="separator" aria-orientation="vertical" aria-label="Resize panel" onPointerDown={startResize} />
      {tabs.length > 1 && (
        <div className="panel-tabs" role="tablist" ref={tabRow}>
          {tabs.map((tab) => (
            <button key={tab} className={`panel-tab${shown === tab ? ' active' : ''}`} role="tab" aria-selected={shown === tab} onClick={() => setTab(tab)}>
              {tab === 'schedules' ? tabLabel(schedulesCount) : TAB_LABELS[tab]}
              {tab === 'browser' && browserDot && <span className="panel-tab-dot" aria-label="New activity" />}
              {tab === 'schedules' && schedulesDot && <span className="panel-tab-dot" aria-label="Needs attention" />}
            </button>
          ))}
        </div>
      )}
      <div className="panel-body">
        {shown === 'overview' && <div className="panel-pane">{overview}</div>}
        {tabs.includes('files') && (
          <div className="panel-pane" hidden={shown !== 'files'}>
            {files}
          </div>
        )}
        {shown === 'terminal' && <div className="panel-pane">{terminal}</div>}
        {tabs.includes('browser') && (
          <div className="panel-pane" hidden={shown !== 'browser'}>
            {browser}
          </div>
        )}
        {shown === 'schedules' && <div className="panel-pane">{schedules}</div>}
      </div>
      {tasks}
      {usage}
    </aside>
  )
}
