import type { SessionSummary } from '../../../shared/contracts'
import { statusBadge, statusTitle } from '../overview/sessionTree'
import { nestRows } from './tree'
import './nested.css'

export interface NestedRowsProps {
  active: readonly SessionSummary[]
  activeId: string | null
  onSelectSession(id: string): void
  onSelectHistory(id: string): void
  onContextMenu(event: React.MouseEvent, session: SessionSummary): void
}

/**
 * Slice 62b (B25): the open sessions of one space, children indented under their parent. A Done parent that is still in `active`
 * (it has an open child, B21) is dimmed and opens read-only in history like any Done row. Hook-free, so a test can reach `onClick`.
 */
export function NestedRows({ active, activeId, onSelectSession, onSelectHistory, onContextMenu }: NestedRowsProps): React.JSX.Element {
  return (
    <>
      {nestRows(active).map(({ session: s, depth }) => {
        const doneParent = s.status === 'done'
        const className = `sp-session${depth === 1 ? ' child' : ''}${doneParent ? ' done-parent' : ''}${s.id === activeId ? ' selected' : ''}`
        return (
          <button
            key={s.id}
            className={className}
            onClick={() => (doneParent ? onSelectHistory(s.id) : onSelectSession(s.id))}
            onContextMenu={(e) => onContextMenu(e, s)}
            title={statusTitle(s)}
          >
            {depth === 1 && (
              <span className="sp-child-mark" aria-hidden>
                ↳
              </span>
            )}
            <span className="tr-badge">{statusBadge(s.status, s.unread, s.runningTasks)}</span>
            <span className={`sp-session-title${s.unread ? ' unread' : ''}`}>{s.title || 'Untitled'}</span>
          </button>
        )
      })}
    </>
  )
}
