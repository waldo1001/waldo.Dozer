import type { AuthState, Profile } from '../../../shared/contracts'
import { needsYouCount } from '../brain/model'
import { useOverview } from '../overview/OverviewProvider'
import { useShell } from './ShellProvider'
import type { SidebarSectionId } from './sidebarSections'
import { attentionCount, attentionLabel, settingsSelected } from './settingsPill'
import { UpdateLine } from '../updates/UpdateLine'

/** Slice 186c (B10.4): `local` is the pill of a local model account whose check failed (`localBadge`): it says `unreachable` or `model missing` instead of `check failed`. */
export function AuthBadge({ state, local = null }: { state: AuthState; local?: string | null }): React.JSX.Element {
  if (local !== null && state === 'error') return <span className="badge-pill bad">{local}</span>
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
export function SectionToggle({ id, label, count }: { id: SidebarSectionId; label: string; count?: number }): React.JSX.Element {
  const { collapsedSections, toggleSection } = useShell()
  const collapsed = collapsedSections.has(id)
  return (
    <button className={count !== undefined ? 'section-toggle stretch' : 'section-toggle'} aria-expanded={!collapsed} aria-controls={`section-${id}`} onClick={() => toggleSection(id)}>
      <span className="section-caret" aria-hidden>
        {collapsed ? '▸' : '▾'}
      </span>
      {label}
      {count !== undefined && Number.isFinite(count) && count > 0 && (
        <span className="section-count" title={`${count} open`} aria-label={`${count} open`}>
          {count}
        </span>
      )}
    </button>
  )
}

export interface SidebarProps {
  top?: React.ReactNode
  tree?: React.ReactNode
}

/** The Needs me slot, the session tree and the footer. Profiles and Accounts live on the Settings screen (slice 103). */
export function Sidebar({ top, tree }: SidebarProps): React.JSX.Element {
  const { state, select } = useShell()
  // Slice 97b (B5.2): the amber count on the Agents row.
  const needYou = needsYouCount(useOverview().summaries)
  // Slice 103 (P4, P7): the amber count of lost logins, and the row stays lit on the profile and account screens.
  const attention = attentionCount(state.accounts, state.authByAccount)
  const settingsRowSelected = settingsSelected(state.route.kind)
  return (
    <nav className="sidebar-body" aria-label="Sidebar">
      {top ? <div className="sidebar-slot slot-top">{top}</div> : null}
      {tree ? <div className="sidebar-slot slot-tree">{tree}</div> : <div className="sidebar-grow" />}
      <div className="sidebar-footer">
        <UpdateLine />
        <button className={state.route.kind === 'brain' ? 'footer-row selected' : 'footer-row'} onClick={() => select({ kind: 'brain' })} aria-current={state.route.kind === 'brain' ? 'page' : undefined}>
          Agents
          {needYou > 0 ? (
            <span className="brain-pill" aria-label={`${needYou} need you`}>
              {needYou}
            </span>
          ) : null}
        </button>
        <button className={state.route.kind === 'archive' ? 'footer-row selected' : 'footer-row'} onClick={() => select({ kind: 'archive' })} aria-current={state.route.kind === 'archive' ? 'page' : undefined}>
          Archive
        </button>
        <button className={settingsRowSelected ? 'footer-row selected' : 'footer-row'} onClick={() => select({ kind: 'settings' })} aria-current={settingsRowSelected ? 'page' : undefined}>
          Settings
          {attention > 0 ? (
            <span className="brain-pill" title={attentionLabel(attention)} aria-label={attentionLabel(attention)}>
              {attention}
            </span>
          ) : null}
        </button>
      </div>
    </nav>
  )
}
