import { nestRowsByFirst } from '../../nested/tree'
import { statusBadge, statusTitle } from '../../overview/sessionTree'
import { ProfileIcon } from '../../shell/Sidebar'
import { remoteBadgeOf, remoteKey, remoteRowTitle, type RemoteOperatorEntry } from './model'

export interface RemoteOperatorRowsProps {
  entries: readonly RemoteOperatorEntry[]
  /** The remote conversation open inline, for the highlight. */
  activeRemote: { hostId: string | null; sessionId: string } | null
  /** The `hostId:operatorId` keys of the rows that are folded. */
  folded: ReadonlySet<string>
  /** The keys whose `New conversation` call is running; while there is one, every `New conversation` is disabled (one start dialog in main). */
  pending: ReadonlySet<string>
  /** A failed `New conversation`, by key. */
  errors: ReadonlyMap<string, string>
  onToggleFold(key: string): void
  onOpenSession(hostId: string, sessionId: string): void
  onNewConversation(hostId: string, operatorId: string): void
  /** A click on the operator's name: the window attaches to that Mac. */
  onAttach(hostId: string): void
}

function glyphOf(name: string): string {
  return [...new Intl.Segmenter(undefined, { granularity: 'grapheme' }).segment(name.trim())][0]?.segment.toUpperCase() ?? '?'
}

/** Slice 215b (B5.3 to B5.7): the operators of the other Macs, one row each with its open conversations. No hooks: the view owns the state. */
export function RemoteOperatorRows({ entries, activeRemote, folded, pending, errors, onToggleFold, onOpenSession, onNewConversation, onAttach }: RemoteOperatorRowsProps): React.JSX.Element {
  return (
    <>
      {entries.map((entry) => {
        const { operator, hostId, hostName } = entry
        const key = remoteKey(hostId, operator.id)
        const isFolded = folded.has(key)
        const reach = remoteRowTitle(entry)
        const offline = reach !== null
        const badge = remoteBadgeOf(entry)
        const error = errors.get(key)
        const startLabel = `New conversation with ${operator.name} on ${hostName}`
        return (
          <div key={key} className={offline ? 'sp-space op-remote op-remote-off' : 'sp-space op-remote'}>
            <div className="sp-head" title={reach ?? `${operator.name} on ${hostName}`}>
              <button className="sp-expand" aria-expanded={!isFolded} aria-label={isFolded ? `Expand ${operator.name} on ${hostName}` : `Collapse ${operator.name} on ${hostName}`} onClick={() => onToggleFold(key)}>
                <span className="sp-caret" aria-hidden>
                  {isFolded ? '▸' : '▾'}
                </span>
              </button>
              <ProfileIcon profile={{ color: operator.color ?? '#8a8780', icon: operator.icon ?? glyphOf(operator.name), name: operator.name }} size={18} />
              <div className="sp-name op-name" role="button" aria-label={`Switch to ${hostName} for ${operator.name}`} onClick={() => onAttach(hostId)}>
                <span className="sp-title">{operator.name}</span>
                <span className="op-host">{`· ${hostName}`}</span>
              </div>
              {badge.waiting > 0 ? (
                <span className="section-count" title={`${badge.waiting} waiting`}>
                  {badge.waiting}
                </span>
              ) : badge.unread ? (
                <span className="panel-tab-dot" aria-label="Unread" />
              ) : null}
              <button className="sp-act" aria-label={startLabel} title={reach ?? startLabel} disabled={offline || pending.size > 0} onClick={() => onNewConversation(hostId, operator.id)}>
                <svg className="action-icon" width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                  <circle cx="6" cy="5" r="2.5" />
                  <path d="M1.5 13.5c0-2.5 2-4 4.5-4s4.5 1.5 4.5 4" />
                  <path d="M13 3.5v4M11 5.5h4" />
                </svg>
              </button>
            </div>
            {error !== undefined && (
              <p className="form-error" role="alert">
                {error}
              </p>
            )}
            {!isFolded &&
              nestRowsByFirst(entry.live).map(({ session: s, depth }) => {
                const selected = activeRemote !== null && activeRemote.hostId === hostId && activeRemote.sessionId === s.id
                return (
                  <button key={s.id} className={`sp-session${depth === 1 ? ' child' : ''}${selected ? ' selected' : ''}`} onClick={() => onOpenSession(hostId, s.id)} title={statusTitle(s)}>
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
          </div>
        )
      })}
    </>
  )
}
