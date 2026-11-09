import { isChatPath } from '../../../shared/chat'
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import type { SessionId } from '../../../shared/contracts'
import { api } from '../lib/api'
import { useOverview } from '../overview/OverviewProvider'
import { projectName } from '../overview/sessionTree'
import { useShell } from '../shell/ShellProvider'
import { preselectProfileOf } from '../spaces/model'
import { useSpaceChanges } from '../spaces/useSpaceChanges'
import { ThemeBackdrop } from '../theme/ThemeBackdrop'
import {
  clampRatio,
  focusSession,
  isOnScreen,
  MIN_SPLIT_WIDTH,
  normalizePath,
  openInPane,
  reconcileLayout,
  showInPane,
  splitVisible,
  tabsOf,
  toggleSplit,
  visibleSessions,
  type PaneIndex
} from './layout'
import { Pane } from './Pane'
import { TabStrip } from './TabStrip'
import { useWorkspace } from './WorkspaceProvider'

/** B2-B9: the strip and up to two panes of one space. Keyed by path by `WorkspaceRoute`, so switching sessions inside a space never remounts it. */
export function SpaceWorkspace({ path, focusSessionId }: { path: string; focusSessionId: SessionId | null }): React.JSX.Element {
  const { summaries, spaces, spacesLoaded, openNewSession, openNewChat, chatFolder } = useOverview()
  const { select } = useShell()
  const workspace = useWorkspace()
  const rootRef = useRef<HTMLDivElement>(null)
  const [width, setWidth] = useState(0)
  const [dragRatio, setDragRatio] = useState<number | null>(null)
  const [doneError, setDoneError] = useState<{ id: SessionId; text: string } | null>(null)

  useLayoutEffect(() => {
    const el = rootRef.current
    if (!el) return
    const measure = (): void => {
      setWidth(el.clientWidth)
      workspace.reportWidth(el.clientWidth)
    }
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(el)
    return () => {
      observer.disconnect()
      workspace.reportWidth(0)
    }
  }, [workspace.reportWidth])

  const tabs = useMemo(() => tabsOf(summaries, path), [summaries, path])
  const tabIds = useMemo(() => tabs.map((s) => s.id), [tabs])
  const stored = workspace.layoutOf(path)
  const base = useMemo(() => reconcileLayout(stored, tabIds), [stored, tabIds])
  // B5: a route that names one of the tabs is shown at once (no flash of another session); the effect below stores it.
  const layout = useMemo(() => (focusSessionId !== null && tabIds.includes(focusSessionId) ? focusSession(base, focusSessionId, tabIds) : base), [base, focusSessionId, tabIds])
  const splitOn = splitVisible(layout, width)
  const focusedId = layout.panes[layout.focused]
  const space = spaces.find((s) => normalizePath(s.path) === path)
  // Slice 45b (B18): the chat folder is a workspace named Chats; its New opens the chat dialog.
  const isChat = isChatPath(path, chatFolder)
  const name = isChat ? 'Chats' : projectName(path)
  const changes = useSpaceChanges(isChat ? null : path)
  const { update } = workspace

  // B9: what is on screen. Both panes of a rendered split, else the focused one; a background window views nothing (decision 23).
  const visibleIds = useMemo(() => visibleSessions(layout, width), [layout, width])
  const visibleKey = visibleIds.join('\n')
  useEffect(() => {
    workspace.reportVisible(visibleIds)
    const send = (): void => void api.sessions.setVisible(document.hasFocus() ? visibleIds : [])
    send()
    window.addEventListener('focus', send)
    window.addEventListener('blur', send)
    return () => {
      window.removeEventListener('focus', send)
      window.removeEventListener('blur', send)
    }
  }, [visibleKey])
  useEffect(
    () => () => {
      workspace.reportVisible([])
      void api.sessions.setVisible([])
    },
    []
  )

  useEffect(() => workspace.touch(path), [path])

  // B5: the route names a session of this space: store what is shown (idempotent: afterwards `layout === base`, T10).
  useEffect(() => {
    if (layout !== base && focusSessionId !== null) update(path, (l) => focusSession(l, focusSessionId, tabIds))
  }, [layout, base, focusSessionId, tabIds, path, update])
  // B5: the route names a session that stopped being a tab (marked done), or a space with tabs: it follows the focused pane.
  useEffect(() => {
    if (focusSessionId !== null && !tabIds.includes(focusSessionId)) {
      select(focusedId !== null ? { kind: 'session', sessionId: focusedId } : { kind: 'space', path })
    } else if (focusSessionId === null && focusedId !== null) {
      select({ kind: 'session', sessionId: focusedId })
    }
  }, [focusSessionId, focusedId, tabIds, path, select])

  const newSession = useCallback((): void => {
    if (isChat) {
      const focused = tabs.find((s) => s.id === focusedId)
      openNewChat(typeof focused?.accountId === 'string' && focused.accountId !== '' ? focused.accountId : undefined)
      return
    }
    openNewSession((space ? preselectProfileOf(space) : null) ?? undefined, path)
  }, [isChat, tabs, focusedId, openNewChat, openNewSession, space, path])

  const markDone = useCallback(
    (id: SessionId): void => {
      api.sessions.markDone(id).catch((e: unknown) => {
        const text = e instanceof Error ? e.message.replace(/^Error invoking remote method '[^']+': (Error: )?/, '') : String(e)
        // B4: into the pane's own .sv-error when the session is on screen, else the log.
        if (isOnScreen(layout, id, width)) setDoneError({ id, text })
        else console.warn('markDone failed', text)
      })
    },
    [layout, width]
  )

  const focusPaneOf = (pane: PaneIndex): void => {
    if (layout.focused !== pane) update(path, (l) => ({ ...l, focused: pane }))
  }

  const startDrag = (event: React.PointerEvent<HTMLDivElement>): void => {
    event.preventDefault()
    const root = rootRef.current
    if (!root) return
    const box = root.getBoundingClientRect()
    let latest = layout.ratio
    const move = (e: PointerEvent): void => {
      latest = clampRatio((e.clientX - box.left) / box.width)
      setDragRatio(latest)
    }
    const up = (): void => {
      window.removeEventListener('pointermove', move)
      window.removeEventListener('pointerup', up)
      document.body.classList.remove('resizing')
      setDragRatio(null)
      update(path, (l) => ({ ...l, ratio: latest }))
    }
    document.body.classList.add('resizing')
    window.addEventListener('pointermove', move)
    window.addEventListener('pointerup', up)
  }

  const splitDisabledReason = layout.split ? null : tabs.length < 2 ? 'Needs two live sessions' : width < MIN_SPLIT_WIDTH ? 'Window too narrow for two panes' : null
  const ratio = dragRatio ?? layout.ratio
  const summaryOf = (id: SessionId | null) => (id === null ? undefined : tabs.find((s) => s.id === id))
  const errorOf = (id: SessionId): string | null => (doneError !== null && doneError.id === id ? doneError.text : null)
  const left = summaryOf(layout.panes[0])
  const right = summaryOf(layout.panes[1])
  const single = summaryOf(focusedId)

  let body: React.JSX.Element
  if (tabs.length === 0) {
    const known = isChat || space !== undefined || summaries.some((s) => normalizePath(s.projectPath) === path)
    if (!spacesLoaded && !known) body = <p className="ov-empty muted">Loading…</p>
    else if (!known) {
      body = (
        <div className="ov-empty">
          <p className="muted">This folder is not a space.</p>
          <button className="ov-button" onClick={() => select({ kind: 'home' })}>
            Back
          </button>
        </div>
      )
    } else {
      const history = space?.historyCount ?? 0
      body = (
        <div className="theme-backdrop-host">
          <ThemeBackdrop place="empty" />
          <div className="ov-empty">
            <p className="muted">{isChat ? 'No live chat.' : `No live session in ${name}.`}</p>
            <button className="ov-button primary" onClick={newSession}>
              {isChat ? 'New chat' : 'New session'}
            </button>
            {history > 0 && (
              <p className="muted">
                {history} done or history sessions are in the sidebar under Done ({history}).
              </p>
            )}
          </div>
        </div>
      )
    }
  } else if (splitOn && left && right) {
    body = (
      <div className="ws-panes split" style={{ gridTemplateColumns: `minmax(0, ${ratio}fr) 6px minmax(0, ${1 - ratio}fr)` }}>
        <Pane pane={0} summary={left} focused={layout.focused === 0} onFocus={() => focusPaneOf(0)} error={errorOf(left.id)} onDismissError={() => setDoneError(null)} />
        <div className="ws-divider" role="separator" aria-orientation="vertical" aria-label="Resize panes" onPointerDown={startDrag} />
        <Pane pane={1} summary={right} focused={layout.focused === 1} onFocus={() => focusPaneOf(1)} error={errorOf(right.id)} onDismissError={() => setDoneError(null)} />
      </div>
    )
  } else if (single) {
    body = (
      <div className="ws-panes">
        <Pane pane={layout.focused} summary={single} focused onFocus={() => undefined} error={errorOf(single.id)} onDismissError={() => setDoneError(null)} />
      </div>
    )
  } else {
    body = <p className="ov-empty muted">Loading…</p>
  }

  return (
    <div className="ws" ref={rootRef}>
      <TabStrip
        tabs={tabs}
        layout={layout}
        name={name}
        width={width}
        splitDisabledReason={splitDisabledReason}
        onSelect={(id) => update(path, (l) => showInPane(l, id, l.focused, tabIds))}
        onOpenIn={(id, pane) => update(path, (l) => openInPane(l, id, pane, tabIds))}
        onDone={markDone}
        onNew={newSession}
        newLabel={isChat ? 'New chat' : undefined}
        branch={isChat ? null : (space?.branch ?? null)}
        changes={changes}
        onOpenChanges={isChat ? undefined : () => void api.git.openDiffWindow(path).catch(() => undefined)}
        onToggleSplit={() => update(path, (l) => toggleSplit(l, tabIds))}
      />
      {body}
    </div>
  )
}
