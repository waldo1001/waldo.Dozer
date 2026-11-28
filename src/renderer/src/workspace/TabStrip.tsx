import { useEffect, useRef, useState } from 'react'
import type { SessionId, SessionSummary, SpaceChanges } from '../../../shared/contracts'
import { shortcutLabel } from '../lib/platformKeys'
import { statusBadge } from '../overview/sessionTree'
import { branchText, changesTitle, stateSuffix } from '../spaces/BranchLabel'
import { CopyLinkItem } from '../sessionLinks/CopyLinkItem'
import { showOnState, tabMark, type PaneIndex, type SpaceLayout } from './layout'

/** The statuses a session can be marked done from (the same rule as the Done button of `SessionView`). */
const DONE_FROM: ReadonlySet<SessionSummary['status']> = new Set(['idle', 'error', 'interrupted'])
const DONE_DISABLED_TITLE = 'Only a session that is not working can be marked done'

interface TabStripProps {
  tabs: SessionSummary[]
  layout: SpaceLayout
  name: string
  /** The measured workspace width: the strip shows what is rendered (below 720 px the other pane is off screen). */
  width: number
  splitDisabledReason: string | null
  onSelect(id: SessionId): void
  onOpenIn(id: SessionId, pane: PaneIndex): void
  onDone(id: SessionId): void
  onNew(): void
  /** Slice 45b (B18): `New chat` for the chat folder; default is the session wording (`New session in <name>`). */
  newLabel?: string
  onToggleSplit(): void
  /** Slice 56: the space's branch, shown before +; null or absent shows nothing. */
  branch?: string | null
  /** Slice 57: uncommitted files and unpushed commits of the branch; null, absent or zero shows nothing extra. */
  changes?: SpaceChanges | null
  /** Slice 57b: the branch label opens the space's Changes window; absent keeps it a plain label. */
  onOpenChanges?: () => void
}

/** Slice 57b (P6, P14): the branch label is a button that opens the Changes window when the workspace can; else a plain label. */
function BranchLabelBox(props: { title: string; onOpenChanges?: () => void; children: React.ReactNode }): React.JSX.Element {
  const { title, onOpenChanges, children } = props
  if (onOpenChanges) {
    return (
      <button type="button" className="ws-branch" title={title} aria-label={title} onClick={onOpenChanges}>
        {children}
      </button>
    )
  }
  return (
    <span className="ws-branch" title={title} aria-label={title}>
      {children}
    </span>
  )
}

/** B2-B4, B6: the tab strip of a space, with the + and Split buttons at its end. */
export function TabStrip({ tabs, layout, name, width, splitDisabledReason, onSelect, onOpenIn, onDone, onNew, newLabel, onToggleSplit, branch, changes, onOpenChanges }: TabStripProps): React.JSX.Element {
  const [menuFor, setMenuFor] = useState<SessionId | null>(null)
  const listRef = useRef<HTMLDivElement>(null)
  const focusedId = layout.panes[layout.focused]

  // The focused tab stays in view when the strip scrolls.
  useEffect(() => {
    const el = listRef.current?.querySelector<HTMLElement>('.ws-tab.active')
    el?.scrollIntoView?.({ inline: 'nearest', block: 'nearest' })
  }, [focusedId, tabs.length])

  useEffect(() => {
    if (menuFor === null) return
    const close = (): void => setMenuFor(null)
    const onKey = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') close()
    }
    window.addEventListener('mousedown', close)
    window.addEventListener('keydown', onKey)
    return () => {
      window.removeEventListener('mousedown', close)
      window.removeEventListener('keydown', onKey)
    }
  }, [menuFor])

  return (
    <div className="ws-strip-row">
      <div className="ws-strip" role="tablist" ref={listRef}>
        {tabs.map((s) => {
          const mark = tabMark(layout, s.id, width)
          const active = mark === 'active'
          const shown = mark === 'shown'
          const title = s.title || 'Untitled'
          const canDone = DONE_FROM.has(s.status)
          const showLeft = showOnState(layout, s.id, tabs.length, width, 0)
          const showRight = showOnState(layout, s.id, tabs.length, width, 1)
          return (
            <div
              key={s.id}
              className={`ws-tab${active ? ' active' : ''}${shown ? ' shown' : ''}`}
              role="tab"
              aria-selected={active}
              title={title}
              onContextMenu={(e) => {
                e.preventDefault()
                setMenuFor(s.id)
              }}
            >
              <button className="ws-tab-main" onClick={() => onSelect(s.id)}>
                <span className="tr-badge">{statusBadge(s.status, s.unread, s.runningTasks)}</span>
                <span className={`ws-tab-title${s.unread ? ' unread' : ''}`}>{title}</span>
              </button>
              <button className="ws-tab-more" aria-label={`More for ${title}`} aria-haspopup="menu" aria-expanded={menuFor === s.id} onClick={() => setMenuFor(menuFor === s.id ? null : s.id)}>
                ⋯
              </button>
              <button className="ws-tab-close" aria-label={`Mark ${title} done`} disabled={!canDone} title={canDone ? `Mark ${title} done` : DONE_DISABLED_TITLE} onClick={() => onDone(s.id)}>
                ×
              </button>
              {menuFor === s.id && (
                <div className="ws-menu" role="menu" onMouseDown={(e) => e.stopPropagation()}>
                  <button
                    role="menuitem"
                    disabled={showLeft.disabled}
                    onClick={() => {
                      setMenuFor(null)
                      onOpenIn(s.id, 0)
                    }}
                  >
                    Show on the left
                  </button>
                  <button
                    role="menuitem"
                    disabled={showRight.disabled}
                    title={showRight.title}
                    onClick={() => {
                      setMenuFor(null)
                      onOpenIn(s.id, 1)
                    }}
                  >
                    Show on the right
                  </button>
                  <button
                    role="menuitem"
                    disabled={!canDone}
                    title={canDone ? undefined : DONE_DISABLED_TITLE}
                    onClick={() => {
                      setMenuFor(null)
                      onDone(s.id)
                    }}
                  >
                    Mark done
                  </button>
                  {s.origin === 'claunes' && <CopyLinkItem sessionId={s.id} onDone={() => setMenuFor(null)} />}
                </div>
              )}
            </div>
          )
        })}
      </div>
      {typeof branch === 'string' && branch !== '' && (
        <BranchLabelBox title={changesTitle(branch, changes ?? null)} onOpenChanges={onOpenChanges}>
          <span className="ws-branch-name">
            {branchText(branch)}
            {stateSuffix(changes)}
          </span>
          {changes && changes.changed > 0 && <span className="ws-dirty">● {changes.changed}</span>}
          {changes && changes.ahead > 0 && <span className="ws-ahead">↑{changes.ahead}</span>}
        </BranchLabelBox>
      )}
      <button className="ws-act" aria-label={newLabel ?? `New session in ${name}`} title={`${newLabel ?? `New session in ${name}`} (${shortcutLabel(['primary', 'T'])})`} onClick={onNew}>
        +
      </button>
      <button
        className="ws-act ws-split"
        aria-label="Split panes"
        aria-pressed={layout.split}
        disabled={splitDisabledReason !== null}
        title={splitDisabledReason ?? (layout.split ? `Show one session (${shortcutLabel(['primary', 'shift', 'D'])})` : `Show two sessions side by side (${shortcutLabel(['primary', 'shift', 'D'])})`)}
        onClick={onToggleSplit}
      >
        {layout.split ? 'Unsplit' : 'Split'}
      </button>
    </div>
  )
}
