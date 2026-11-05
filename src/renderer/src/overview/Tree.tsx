import { useMemo } from 'react'
import type { Profile, SessionSummary } from '../../../shared/contracts'
import { isSourceOnly } from '../../../shared/sourceOnly'
import { buildTree, statusBadge } from './sessionTree'

export interface TreeProps {
  sessions: SessionSummary[]
  profiles: Profile[]
  selectedId: string | null
  onSelect(id: string): void
  onNewSession(profileId: string): void
}

/** Profile -> Project -> Session with status badges (slice 08, behaviour 1). Done sessions are not shown (decision 27). */
export function Tree({ sessions, profiles, selectedId, onSelect, onNewSession }: TreeProps): React.JSX.Element {
  // Decision 60: a source-only profile has no "+" and appears only while old Claunes sessions of it are listed.
  const tree = useMemo(() => buildTree(sessions, profiles).filter(({ profile, projects }) => !isSourceOnly(profile) || projects.length > 0), [sessions, profiles])
  return (
    <nav className="ov-tree" aria-label="Sessions">
      {tree.map(({ profile, projects }) => (
        <div key={profile.id} className="tr-profile">
          <div className="tr-profile-head">
            <span className="tr-dot" style={{ background: profile.color }} aria-hidden />
            <span className="tr-profile-name">{profile.name}</span>
            {isSourceOnly(profile) ? null : (
              <button className="tr-add" title={`New session in ${profile.name}`} aria-label={`New session in ${profile.name}`} onClick={() => onNewSession(profile.id)}>
                +
              </button>
            )}
          </div>
          {projects.map((project) => (
            <div key={project.path} className="tr-project">
              <div className="tr-project-name" title={project.path}>
                {project.name}
              </div>
              {project.sessions.map((s) => (
                <button key={s.id} className={`tr-session${s.id === selectedId ? ' selected' : ''}`} onClick={() => onSelect(s.id)} title={`${s.status}${s.unread ? ' (unread)' : ''}`}>
                  <span className="tr-badge">{statusBadge(s.status)}</span>
                  <span className={`tr-title${s.unread ? ' unread' : ''}`}>{s.title || 'Untitled'}</span>
                </button>
              ))}
            </div>
          ))}
        </div>
      ))}
    </nav>
  )
}
