import type { Account, Profile, ScheduleView, SessionSummary } from '../../../shared/contracts'
import { usageReason } from '../handover/model'
import { isUsageLimited } from '../../../main/overview/needsMe'
import { useShell } from '../shell/ShellProvider'
import { isChatPath } from '../../../shared/chat'
import { chatRowSub } from '../chats/model'
import { runSub, scheduleRoute } from '../schedules/model'
import { shortcutLabel } from '../lib/platformKeys'
import type { RemoteRef } from '../remote/inlineModel'
import { projectName, statusBadge } from './sessionTree'

export interface NeedsMeProps {
  sessions: SessionSummary[]
  profiles: Profile[]
  /** Accounts whose login is dead (decision 18). */
  loginAccounts: Account[]
  /** Slice 45b (B19): a chat's row reads `<account label> · Chat`; without these it reads like a session. */
  accounts?: Account[]
  chatFolder?: string
  /** Slice 88c (B9.6, P19): schedules that could not start a run; one row each, below the login rows. */
  scheduleAlerts?: ScheduleView[]
  selectedId: string | null
  onSelect(id: string): void
  /** Slice 128b (decision 1506): the Mac a row belongs to; null (or no function) is the side the window shows, which gets no label. */
  remoteOf?: (s: SessionSummary) => RemoteRef | null
  /** Slice 128b (decision 1505): a click on a row of another Mac opens it inline. */
  onSelectRemote?: (ref: RemoteRef, id: string) => void
  /** Slice 128b: the session open inline (the route `remote-session`), for the highlight. */
  selectedRemote?: { hostId: string | null; sessionId: string } | null
}

function reason(s: SessionSummary): string {
  if (s.status === 'waiting') return s.waitingKind === 'question' ? 'has a question' : 'needs permission'
  if (s.usageLimit && isUsageLimited(s)) return usageReason(s.usageLimit, new Date())
  return 'finished'
}

/** Decision 20: waiting sessions first (oldest first), then unread finished turns; one entry per account with a dead login on top (decision 18). */
export function NeedsMe({ sessions, profiles, loginAccounts, accounts = [], chatFolder = '', scheduleAlerts = [], selectedId, onSelect, remoteOf, onSelectRemote, selectedRemote = null }: NeedsMeProps): React.JSX.Element {
  const { select, openLogin } = useShell()
  const nameOf = (id: string): string => profiles.find((p) => p.id === id)?.name ?? 'Unknown profile'
  const empty = sessions.length === 0 && loginAccounts.length === 0 && scheduleAlerts.length === 0
  return (
    <section className="needs-me" aria-label="Needs me">
      <h2>Needs me</h2>
      {loginAccounts.map((a) => (
        <div key={a.id} className="nm-row nm-login">
          <span className="nm-badge">🔑</span>
          <span className="nm-text">
            <span className="nm-title">{a.label} needs login</span>
            <span className="nm-sub">Sign-in needed; running sessions are left alone</span>
          </span>
          <button
            className="ov-button"
            onClick={() => {
              select({ kind: 'account', accountId: a.id })
              openLogin(a.id)
            }}
          >
            Log in
          </button>
        </div>
      ))}
      {scheduleAlerts.map((sc) => (
        <button key={`schedule-${sc.id}`} className="nm-row nm-schedule" onClick={() => select(scheduleRoute(sc.id))}>
          <span className="nm-badge">⏰</span>
          <span className="nm-text">
            <span className="nm-title">{sc.name} could not run</span>
            <span className="nm-sub">{sc.attention}</span>
          </span>
        </button>
      ))}
      {sessions.map((s, i) => {
        const remote = remoteOf?.(s) ?? null
        const selected = remote ? selectedRemote !== null && selectedRemote.hostId === remote.hostId && selectedRemote.sessionId === s.id : s.id === selectedId
        return (
          <button key={remote ? `${remote.hostId ?? 'this-mac'}:${s.id}` : s.id} className={`nm-row${selected ? ' selected' : ''}`} onClick={() => (remote && onSelectRemote ? onSelectRemote(remote, s.id) : onSelect(s.id))}>
            <span className="nm-badge">{statusBadge(s.status, s.unread, s.runningTasks)}</span>
            <span className="nm-text">
              {remote ? (
                <span className="nm-titleline">
                  <span className={`nm-title${s.unread ? ' unread' : ''}`}>{s.title || 'Untitled'}</span>
                  <span className="nm-host" title={remote.name}>
                    {remote.name}
                  </span>
                </span>
              ) : (
                <span className={`nm-title${s.unread ? ' unread' : ''}`}>{s.title || 'Untitled'}</span>
              )}
              <span className="nm-sub">
                {s.scheduleId ? runSub(s, reason(s)) : isChatPath(s.projectPath, chatFolder) ? chatRowSub(s, accounts, reason(s)) : `${remote ? projectName(s.projectPath) : nameOf(s.profileId)} · ${remote ? '' : `${projectName(s.projectPath)} · `}${reason(s)}`}
              </span>
            </span>
            {i < 9 && <kbd className="nm-key">{shortcutLabel(['primary', String(i + 1)])}</kbd>}
          </button>
        )
      })}
      {empty && <p className="nm-empty">Nothing needs you.</p>}
    </section>
  )
}
