import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react'
import { isChatPath } from '../../../shared/chat'
import type { SessionId } from '../../../shared/contracts'
import { api } from '../lib/api'
import { useOverview } from '../overview/OverviewProvider'
import { useShell } from '../shell/ShellProvider'
import { preselectProfileOf } from '../spaces/model'
import {
  EMPTY_STATE,
  focusPane,
  layoutOf as layoutIn,
  parseWorkspaceState,
  reconcileLayout,
  rememberLayout,
  restoreTarget,
  routeTarget,
  serializeWorkspaceState,
  splitVisible,
  stepTab,
  tabsOf,
  toggleSplit,
  WORKSPACE_STORAGE_KEY,
  MIN_SPLIT_WIDTH,
  type SpaceLayout,
  type WorkspaceState
} from './layout'
import { matchTabShortcut } from './tabShortcuts'

export interface WorkspaceValue {
  state: WorkspaceState
  /** The stored layout of a path (EMPTY_LAYOUT when none); callers reconcile it against their tabs. */
  layoutOf(path: string): SpaceLayout
  /** Stores `fn(reconciled layout)` (B12) and applies B5 to the result: the route names the focused pane's session. */
  update(path: string, fn: (layout: SpaceLayout) => SpaceLayout): void
  /** B1/B9: the ids the workspace showed in its panes at the last report; [] when no workspace is mounted. */
  visible: SessionId[]
  /** B9: called by `SpaceWorkspace` only (never by `SingleSession`). */
  reportVisible(ids: SessionId[]): void
  /** Added by 21b (P11): the workspace's measured width, for the split shortcut (B6, B7); 0 when none is mounted. */
  reportWidth(width: number): void
  /** Added by 21b (P11): marks `path` as the last space (B12, B13) without touching its layout or the route. */
  touch(path: string): void
}

const WorkspaceContext = createContext<WorkspaceValue | null>(null)

export function useWorkspace(): WorkspaceValue {
  const value = useContext(WorkspaceContext)
  if (!value) throw new Error('useWorkspace needs a WorkspaceProvider')
  return value
}

function readStored(): WorkspaceState {
  try {
    return parseWorkspaceState(window.localStorage.getItem(WORKSPACE_STORAGE_KEY))
  } catch {
    return EMPTY_STATE
  }
}

function writeStored(state: WorkspaceState): void {
  try {
    window.localStorage.setItem(WORKSPACE_STORAGE_KEY, serializeWorkspaceState(state))
  } catch {
    // storage unavailable: the layout is just not remembered
  }
}

/**
 * Slice 21b: the remembered layout per space (B12), the route that follows the focused pane (B5), the tab shortcuts (B11) and the
 * reopen at start (B13). Sits inside `OverviewProvider` and `ShellProvider`.
 */
export function WorkspaceProvider({ children }: { children: React.ReactNode }): React.JSX.Element {
  const { summaries, spaces, openNewSession, openNewChat, chatFolder } = useOverview()
  const { state: shell, select } = useShell()
  const [state, setState] = useState<WorkspaceState>(readStored)
  const [visible, setVisible] = useState<SessionId[]>([])
  const stateRef = useRef(state)
  const widthRef = useRef(0)
  const latest = useRef({ summaries, route: shell.route, visible })
  latest.current = { summaries, route: shell.route, visible }

  const commit = useCallback((next: WorkspaceState): void => {
    stateRef.current = next
    setState(next)
    writeStored(next)
  }, [])

  const layoutOf = useCallback((path: string): SpaceLayout => layoutIn(stateRef.current, path), [])

  const update = useCallback(
    (path: string, fn: (layout: SpaceLayout) => SpaceLayout): void => {
      const tabIds = tabsOf(latest.current.summaries, path).map((s) => s.id)
      const next = reconcileLayout(fn(reconcileLayout(layoutIn(stateRef.current, path), tabIds)), tabIds)
      commit(rememberLayout(stateRef.current, path, next))
      // B5: the route names the focused pane's session; a space without tabs is the space route.
      const id = next.panes[next.focused]
      select(id !== null ? { kind: 'session', sessionId: id } : { kind: 'space', path })
    },
    [commit, select]
  )

  const touch = useCallback(
    (path: string): void => {
      if (stateRef.current.lastSpace === path) return
      commit({ ...stateRef.current, lastSpace: path })
    },
    [commit]
  )

  const reportVisible = useCallback((ids: SessionId[]): void => {
    setVisible((current) => (current.length === ids.length && current.every((id, i) => id === ids[i]) ? current : ids))
  }, [])
  const reportWidth = useCallback((width: number): void => {
    widthRef.current = width
  }, [])

  // B13: at start, with the route still home, reopen the last space on its remembered session.
  useEffect(() => {
    let cancelled = false
    void api.sessions.list().then((list) => {
      if (cancelled || latest.current.route.kind !== 'home') return
      const target = restoreTarget(stateRef.current, list)
      if (target !== null) select({ kind: 'session', sessionId: target })
    })
    return () => {
      cancelled = true
    }
  }, [select])

  // B11
  useEffect(() => {
    const onKey = (event: KeyboardEvent): void => {
      const action = matchTabShortcut(event)
      if (!action) return
      event.preventDefault()
      const { route, summaries: list, visible: shown } = latest.current
      const target = route.kind === 'session' || route.kind === 'space' ? routeTarget(route, list, shown) : null
      const path = target !== null && target.kind === 'workspace' ? target.path : null
      if (action.type === 'new-tab') {
        // Slice 45b (B12, P9): in the chat workspace Cmd+T opens the New chat dialog with the focused chat's account.
        if (path !== null && isChatPath(path, chatFolder)) {
          const tabIds = tabsOf(list, path).map((s) => s.id)
          const layout = reconcileLayout(layoutIn(stateRef.current, path), tabIds)
          const focused = list.find((s) => s.id === layout.panes[layout.focused])
          openNewChat(typeof focused?.accountId === 'string' && focused.accountId !== '' ? focused.accountId : undefined)
          return
        }
        const space = path !== null ? spaces.find((s) => s.path === path) : undefined
        if (path !== null) openNewSession((space ? preselectProfileOf(space) : null) ?? undefined, path)
        else openNewSession()
        return
      }
      if (path === null) return
      const tabIds = tabsOf(list, path).map((s) => s.id)
      switch (action.type) {
        case 'next-tab':
          update(path, (l) => stepTab(l, tabIds, 1))
          break
        case 'prev-tab':
          update(path, (l) => stepTab(l, tabIds, -1))
          break
        case 'toggle-split':
          if (layoutIn(stateRef.current, path).split || (tabIds.length >= 2 && widthRef.current >= MIN_SPLIT_WIDTH)) update(path, (l) => toggleSplit(l, tabIds))
          break
        case 'focus-pane':
          update(path, (l) => (splitVisible(l, widthRef.current) ? focusPane(l, action.pane) : l))
          break
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [spaces, openNewSession, openNewChat, chatFolder, update])

  const value = useMemo<WorkspaceValue>(
    () => ({ state, layoutOf, update, visible, reportVisible, reportWidth, touch }),
    [state, layoutOf, update, visible, reportVisible, reportWidth, touch]
  )
  return <WorkspaceContext.Provider value={value}>{children}</WorkspaceContext.Provider>
}
