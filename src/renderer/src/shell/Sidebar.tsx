import type { Profile } from '../../../shared/contracts'
import { isSourceOnly } from '../../../shared/sourceOnly'
import { useShell } from './ShellProvider'
import { authStateOf, sortedProfiles } from './store'

export function AuthBadge({ state }: { state: Profile['lastAuthState'] }): React.JSX.Element {
  if (state === 'logged_in') return <span className="badge-dot ok" title="Logged in" aria-label="Logged in" />
  if (state === 'needs_login') return <span className="badge-pill warn">needs login</span>
  if (state === 'error') return <span className="badge-pill bad">check failed</span>
  return <span className="badge-dot unknown" title="Not checked yet" aria-label="Not checked yet" />
}

export function ProfileIcon({ profile, size = 22 }: { profile: Pick<Profile, 'color' | 'icon' | 'name'>; size?: number }): React.JSX.Element {
  return (
    <span className="profile-icon" style={{ background: profile.color, width: size, height: size, fontSize: Math.round(size * 0.55) }} aria-hidden="true">
      {profile.icon}
    </span>
  )
}

export interface SidebarProps {
  top?: React.ReactNode
  tree?: React.ReactNode
}

export function Sidebar({ top, tree }: SidebarProps): React.JSX.Element {
  const { state, select, openCreate } = useShell()
  const selectedId = state.route.kind === 'profile' ? String(state.route['profileId']) : null
  return (
    <nav className="sidebar-body" aria-label="Sidebar">
      {top ? <div className="sidebar-slot slot-top">{top}</div> : null}
      <div className="sidebar-section">
        <div className="section-head">
          <span>Profiles</span>
          <button className="icon-button" onClick={() => openCreate()} title="New profile" aria-label="New profile">
            +
          </button>
        </div>
        <ul className="profile-list">
          {sortedProfiles(state.profiles).map((profile) => (
            <li key={profile.id}>
              <button
                className={`${profile.id === selectedId ? 'profile-row selected' : 'profile-row'}${isSourceOnly(profile) ? ' source' : ''}`}
                onClick={() => select({ kind: 'profile', profileId: profile.id })}
                aria-current={profile.id === selectedId ? 'page' : undefined}
              >
                <ProfileIcon profile={profile} />
                <span className="profile-name">{profile.name}</span>
                {isSourceOnly(profile) ? (
                  <span className="badge-pill source" title="Source only: shared skills, settings and MCP servers; no sessions or login">source</span>
                ) : (
                  <AuthBadge state={authStateOf(profile, state.authByProfile)} />
                )}
              </button>
            </li>
          ))}
        </ul>
        {state.loaded && state.profiles.length === 0 ? <p className="sidebar-note">No profiles yet.</p> : null}
        {state.error ? <p className="sidebar-note error">{state.error}</p> : null}
      </div>
      {tree ? <div className="sidebar-slot slot-tree">{tree}</div> : <div className="sidebar-grow" />}
      <div className="sidebar-footer">
        <button className={state.route.kind === 'settings' ? 'footer-row selected' : 'footer-row'} onClick={() => select({ kind: 'settings' })}>
          Settings
        </button>
      </div>
    </nav>
  )
}
