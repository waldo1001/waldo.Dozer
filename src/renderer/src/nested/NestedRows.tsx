import type { SessionSummary } from '../../../shared/contracts'
import { UiIcon } from '../icons/UiIcon'
import { statusBadge, statusTitle } from '../overview/sessionTree'
import type { RemoteRow } from '../remote/spaceMatch'
import { mixRows } from '../remote/spaceMatch'
import { BUSY_LABEL, canMarkDone } from '../schedules/doneChecks'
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
  /** Slice 164: when given, each local row that is not a Done parent gets a Done check mark. */
  onMarkDone?(sessionId: string): void
  /** Slice 164 (P5): sessions whose Done call runs; their check is disabled with `Marking done…`. */
  busyIds?: ReadonlySet<string>
  /** Slice 262c (B8.2): when given, a child row with a tag shows it after its title. */
  profileTag?(session: SessionSummary): { name: string; title: string } | null
}

const NOT_DONE_REASON = 'Only a session that is not working can be marked done'

/** Slice 134b (P9, P10): a chat of another Mac, labelled with its Mac. No context menu: its session is not on this Mac. */
function RemoteRowButton({ row, depth, selected, onSelect }: { row: RemoteRow; depth: number; selected: boolean; onSelect(row: RemoteRow): void }): React.JSX.Element {
  const s = row.session
  return (
    <button className={`sp-session remote${depth === 1 ? ' child' : ''}${selected ? ' selected' : ''}`} onClick={() => onSelect(row)} title={`${statusTitle(s)} · ${row.hostName}`}>
      {depth === 1 && (
        <span className="sp-child-mark" aria-hidden>
          ↳
        </span>
      )}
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
export function NestedRows({ active, activeId, onSelectSession, onSelectHistory, onContextMenu, remote = [], selectedRemote = null, onSelectRemote, onMarkDone, busyIds, profileTag }: NestedRowsProps): React.JSX.Element {
  return (
    <>
      {mixRows(nestRows(active), remote).map((m) => {
        if (m.kind === 'remote') {
          const r = m.row
          const selected = selectedRemote !== null && selectedRemote.hostId === r.hostId && selectedRemote.sessionId === r.session.id
          return <RemoteRowButton key={`${r.hostId}:${r.session.id}`} row={r} depth={m.depth} selected={selected} onSelect={(row) => onSelectRemote?.(row)} />
        }
        const { session: s, depth } = m
        const doneParent = s.status === 'done'
        const tag = depth === 1 ? (profileTag?.(s) ?? null) : null
        const className = `sp-session${depth === 1 ? ' child' : ''}${doneParent ? ' done-parent' : ''}${s.id === activeId ? ' selected' : ''}`
        const row = (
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
            {tag && (
              <span className="sp-profile" title={tag.title}>
                {tag.name}
              </span>
            )}
          </button>
        )
        if (doneParent || onMarkDone === undefined) return row
        // Slice 164: a sibling button, not inside the row button, so a click on the check selects nothing.
        const busy = busyIds?.has(s.id) ?? false
        const label = busy ? BUSY_LABEL : canMarkDone(s.status) ? 'Mark done' : NOT_DONE_REASON
        return (
          <div key={s.id} className={`sp-session-row${s.id === activeId ? ' selected' : ''}`}>
            {row}
            <button className="sp-done-btn" title={label} aria-label={label} disabled={!canMarkDone(s.status) || busy} onClick={() => onMarkDone(s.id)}>
              <UiIcon name="done" />
            </button>
          </div>
        )
      })}
    </>
  )
}
