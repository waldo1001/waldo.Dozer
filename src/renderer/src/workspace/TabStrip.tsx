import { useEffect, useRef, useState } from 'react'
import type { SessionId, SessionSummary } from '../../../shared/contracts'
import { statusBadge } from '../overview/sessionTree'
import type { PaneIndex, SpaceLayout } from './layout'

/** The statuses a session can be marked done from (the same rule as the Done button of `SessionView`). */
const DONE_FROM: ReadonlySet<SessionSummary['status']> = new Set(['idle', 'error', 'interrupted'])
const DONE_DISABLED_TITLE = 'Only a session that is not working can be marked done'

interface TabStripProps {
  tabs: SessionSummary[]
  layout: SpaceLayout
  name: string
  splitDisabledReason: string | null
  onSelect(id: SessionId): void
  onOpenIn(id: SessionId, pane: PaneIndex): void
  onDone(id: SessionId): void
  onNew(): void
  onToggleSplit(): void
}

/** B2-B4, B6: the tab strip of a space, with the + and Split buttons at its end. */
export function TabStrip({ tabs, layout, name, splitDisabledReason, onSelect, onOpenIn, onDone, onNew, onToggleSplit }: TabStripProps): React.JSX.Element {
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

  const shownId = layout.split ? layout.panes[layout.focused === 0 ? 1 : 0] : null

  return (
    <div className="ws-strip-row">
      <div className="ws-strip" role="tablist" ref={listRef}>
        {tabs.map((s) => {
          const active = s.id === focusedId
          const shown = !active && s.id === shownId
          const title = s.title || 'Untitled'
          const canDone = DONE_FROM.has(s.status)
          const onLeft = layout.panes[0] === s.id
          const onRight = layout.split && layout.panes[1] === s.id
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
                <span className="tr-badge">{statusBadge(s.status)}</span>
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
                    disabled={onLeft}
                    onClick={() => {
                      setMenuFor(null)
                      onOpenIn(s.id, 0)
                    }}
                  >
                    Show on the left
                  </button>
                  <button
                    role="menuitem"
                    disabled={onRight || (!layout.split && tabs.length < 2)}
                    title={!layout.split && tabs.length < 2 ? 'Needs two live sessions' : undefined}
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
                </div>
              )}
            </div>
          )
        })}
      </div>
      <button className="ws-act" aria-label={`New session in ${name}`} title={`New session in ${name} (⌘T)`} onClick={onNew}>
        +
      </button>
      <button
        className="ws-act ws-split"
        aria-label="Split panes"
        aria-pressed={layout.split}
        disabled={splitDisabledReason !== null}
        title={splitDisabledReason ?? (layout.split ? 'Show one session (⌘⇧D)' : 'Show two sessions side by side (⌘⇧D)')}
        onClick={onToggleSplit}
      >
        {layout.split ? 'Unsplit' : 'Split'}
      </button>
    </div>
  )
}
