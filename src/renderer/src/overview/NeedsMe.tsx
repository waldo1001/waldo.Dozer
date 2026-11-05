import type { Profile, SessionSummary } from '../../../shared/contracts'
import { api } from '../lib/api'
import { projectName, statusBadge } from './sessionTree'

export interface NeedsMeProps {
  sessions: SessionSummary[]
  profiles: Profile[]
  loginProfiles: Profile[]
  selectedId: string | null
  onSelect(id: string): void
}

function reason(s: SessionSummary): string {
  if (s.status === 'waiting') return s.waitingKind === 'question' ? 'has a question' : 'needs permission'
  return 'finished'
}

/** Decision 20: waiting sessions first (oldest first), then unread finished turns; dead logins on top (decision 18). */
export function NeedsMe({ sessions, profiles, loginProfiles, selectedId, onSelect }: NeedsMeProps): React.JSX.Element {
  const nameOf = (id: string): string => profiles.find((p) => p.id === id)?.name ?? 'Unknown profile'
  const empty = sessions.length === 0 && loginProfiles.length === 0
  return (
    <section className="needs-me" aria-label="Needs me">
      <h2>Needs me</h2>
      {loginProfiles.map((p) => (
        <div key={p.id} className="nm-row nm-login">
          <span className="nm-badge">🔑</span>
          <span className="nm-text">
            <span className="nm-title">{p.name} needs login</span>
            <span className="nm-sub">Sign-in needed; running sessions are left alone</span>
          </span>
          <button className="ov-button" onClick={() => void api.auth.login(p.id).catch(() => undefined)}>
            Log in
          </button>
        </div>
      ))}
      {sessions.map((s, i) => (
        <button key={s.id} className={`nm-row${s.id === selectedId ? ' selected' : ''}`} onClick={() => onSelect(s.id)}>
          <span className="nm-badge">{statusBadge(s.status)}</span>
          <span className="nm-text">
            <span className={`nm-title${s.unread ? ' unread' : ''}`}>{s.title || 'Untitled'}</span>
            <span className="nm-sub">
              {nameOf(s.profileId)} · {projectName(s.projectPath)} · {reason(s)}
            </span>
          </span>
          {i < 9 && <kbd className="nm-key">⌘{i + 1}</kbd>}
        </button>
      ))}
      {empty && <p className="nm-empty">Nothing needs you.</p>}
    </section>
  )
}
