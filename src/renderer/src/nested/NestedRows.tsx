import type { SessionSummary } from '../../../shared/contracts'
import { statusBadge, statusTitle } from '../overview/sessionTree'
import type { RemoteRow } from '../remote/spaceMatch'
import { mixRows } from '../remote/spaceMatch'
import { nestRows } from './tree'
import './nested.css'

export interface NestedRowsProps {
  active: readonly SessionSummary[]
  activeId: string | null
  onSelectSession(id: string): void
  onSelectHistory(id: string): void
  onContextMenu(event: React.MouseEvent, session: SessionSummary): void
  /** Slice 134b (P1): open chats of another Mac that belong in this space, mixed among the local rows by activity. */
  remote?: readonly RemoteRow[]
  selectedRemote?: { hostId: string | null; sessionId: string } | null
  onSelectRemote?(row: RemoteRow): void
}

/** Slice 134b (P9, P10): a chat of another Mac, labelled with its Mac. No context menu: its session is not on this Mac. */
function RemoteRowButton({ row, selected, onSelect }: { row: RemoteRow; selected: boolean; onSelect(row: RemoteRow): void }): React.JSX.Element {
  const s = row.session
  return (
    <button className={`sp-session remote${selected ? ' selected' : ''}`} onClick={() => onSelect(row)} title={`${statusTitle(s)} · ${row.hostName}`}>
      <span className="tr-badge">{statusBadge(s.status, s.unread, s.runningTasks)}</span>
      <span className={`sp-session-title${s.unread ? ' unread' : ''}`}>{s.title || 'Untitled'}</span>
      <span className="sp-host" title={row.hostName}>
        {row.hostName}
      </span>
    </button>
  )
}

/**
 * Slice 62b (B25): the open sessions of one space, children indented under their parent. A Done parent that is still in `active`
 * (it has an open child, B21) is dimmed and opens read-only in history like any Done row. Hook-free, so a test can reach `onClick`.
 */
export function NestedRows({ active, activeId, onSelectSession, onSelectHistory, onContextMenu, remote = [], selectedRemote = null, onSelectRemote }: NestedRowsProps): React.JSX.Element {
  return (
    <>
      {mixRows(nestRows(active), remote).map((m) => {
        if (m.kind === 'remote') {
          const r = m.row
          const selected = selectedRemote !== null && selectedRemote.hostId === r.hostId && selectedRemote.sessionId === r.session.id
          return <RemoteRowButton key={`${r.hostId}:${r.session.id}`} row={r} selected={selected} onSelect={(row) => onSelectRemote?.(row)} />
        }
        const { session: s, depth } = m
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
