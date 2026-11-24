import type { AuthState, Profile } from '../../../shared/contracts'
import { accountMeta, accountOfProfile } from '../accounts/labels'
import { needsYouCount } from '../brain/model'
import { useOverview } from '../overview/OverviewProvider'
import { ProviderTag } from '../accounts/ProviderTag'
import { useShell } from './ShellProvider'
import type { SidebarSectionId } from './sidebarSections'
import { authStateOf, sortedAccounts, sortedProfiles } from './store'
import { UpdateLine } from '../updates/UpdateLine'

export function AuthBadge({ state }: { state: AuthState }): React.JSX.Element {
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

/** The caret button of a section header; the "+" of the header stays a sibling, never inside it. */
export function SectionToggle({ id, label }: { id: SidebarSectionId; label: string }): React.JSX.Element {
  const { collapsedSections, toggleSection } = useShell()
  const collapsed = collapsedSections.has(id)
  return (
    <button className="section-toggle" aria-expanded={!collapsed} aria-controls={`section-${id}`} onClick={() => toggleSection(id)}>
      <span className="section-caret" aria-hidden>
        {collapsed ? '▸' : '▾'}
      </span>
      {label}
    </button>
  )
}

export interface SidebarProps {
  top?: React.ReactNode
  tree?: React.ReactNode
  /** Slice 51: extra controls beside a Profiles row button (a sibling, never inside it). */
  profileActions?: (profile: Profile) => React.ReactNode
}

/** Profiles (named setups, each on one account) and Accounts (the logins), then the session tree (decision 62). */
export function Sidebar({ top, tree, profileActions }: SidebarProps): React.JSX.Element {
  const { state, select, openCreate, openAddAccount, filterSessions, expandSection, collapsedSections } = useShell()
  const profileId = state.route.kind === 'profile' ? String(state.route['profileId']) : null
  const accountId = state.route.kind === 'account' ? String(state.route['accountId']) : null
  const filter = state.sessionFilter
  const filterProfileId = filter?.kind === 'profile' ? filter.profileId : null
  const filterAccountId = filter?.kind === 'account' ? filter.accountId : null
  // Slice 97b (B5.2): the amber count on the Agent Brain row.
  const needYou = needsYouCount(useOverview().summaries)
  return (
    <nav className="sidebar-body" aria-label="Sidebar">
      {top ? <div className="sidebar-slot slot-top">{top}</div> : null}
      <div className="sidebar-section" aria-label="Profiles">
        <div className="section-head">
          <SectionToggle id="profiles" label="Profiles" />
          <button className="icon-button" onClick={() => openCreate()} title="New profile" aria-label="New profile">
            +
          </button>
        </div>
        {collapsedSections.has('profiles') ? null : (
          <div id="section-profiles">
            <ul className="profile-list">
              {sortedProfiles(state.profiles).map((profile) => {
                const account = accountOfProfile(profile, state.accounts)
                return (
                  <li key={profile.id} className="profile-li">
                    <button
                      className={`profile-row${profile.id === profileId ? ' selected' : ''}${profile.id === filterProfileId ? ' filtering' : ''}`}
                      onClick={() => {
                        select({ kind: 'profile', profileId: profile.id })
                        filterSessions({ kind: 'profile', profileId: profile.id })
                        expandSection('spaces')
                      }}
                      aria-current={profile.id === profileId ? 'page' : undefined}
                    >
                      <ProfileIcon profile={profile} />
                      <span className="row-text">
                        <span className="profile-name">
                          {profile.name}
                          <ProviderTag account={account} />
                        </span>
                        <span className="row-sub">{account ? account.label : 'no account'}</span>
                      </span>
                      {account ? <AuthBadge state={authStateOf(account, state.authByAccount)} /> : <span className="badge-pill warn">no account</span>}
                    </button>
                    {profileActions?.(profile)}
                  </li>
                )
              })}
            </ul>
            {state.loaded && state.profiles.length === 0 ? <p className="sidebar-note">No profiles yet.</p> : null}
          </div>
        )}
        {state.error ? <p className="sidebar-note error">{state.error}</p> : null}
      </div>
      <div className="sidebar-section" aria-label="Accounts">
        <div className="section-head">
          <SectionToggle id="accounts" label="Accounts" />
          <button className="icon-button" onClick={() => openAddAccount()} title="Add account" aria-label="Add account">
            +
          </button>
        </div>
        {collapsedSections.has('accounts') ? null : (
          <div id="section-accounts">
            <ul className="profile-list">
              {sortedAccounts(state.accounts).map((account) => {
                const meta = accountMeta(account, state.authByAccount[account.id])
                return (
                  <li key={account.id}>
                    <button
                      className={`profile-row${account.id === accountId ? ' selected' : ''}${account.id === filterAccountId ? ' filtering' : ''}`}
                      onClick={() => {
                        select({ kind: 'account', accountId: account.id })
                        filterSessions({ kind: 'account', accountId: account.id })
                        expandSection('spaces')
                      }}
                      aria-current={account.id === accountId ? 'page' : undefined}
                    >
                      <span className="row-text">
                        <span className="profile-name">
                          {account.label}
                          <ProviderTag account={account} />
                        </span>
                        {meta ? <span className="row-sub">{meta}</span> : null}
                      </span>
                      {account.pendingAccountChange ? <span className="badge-pill warn" title="The login behind this account changed">changed</span> : null}
                      <AuthBadge state={authStateOf(account, state.authByAccount)} />
                    </button>
                  </li>
                )
              })}
            </ul>
            {state.loaded && state.accounts.length === 0 ? <p className="sidebar-note">No accounts yet.</p> : null}
          </div>
        )}
      </div>
      {tree ? <div className="sidebar-slot slot-tree">{tree}</div> : <div className="sidebar-grow" />}
      <div className="sidebar-footer">
        <UpdateLine />
        <button className={state.route.kind === 'brain' ? 'footer-row selected' : 'footer-row'} onClick={() => select({ kind: 'brain' })} aria-current={state.route.kind === 'brain' ? 'page' : undefined}>
          Agent Brain
          {needYou > 0 ? (
            <span className="brain-pill" aria-label={`${needYou} need you`}>
              {needYou}
            </span>
          ) : null}
        </button>
        <button className={state.route.kind === 'archive' ? 'footer-row selected' : 'footer-row'} onClick={() => select({ kind: 'archive' })} aria-current={state.route.kind === 'archive' ? 'page' : undefined}>
          Archive
        </button>
        <button className={state.route.kind === 'settings' ? 'footer-row selected' : 'footer-row'} onClick={() => select({ kind: 'settings' })}>
          Settings
        </button>
      </div>
    </nav>
  )
}
