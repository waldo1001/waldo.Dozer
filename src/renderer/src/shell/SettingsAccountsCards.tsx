import { ProviderTag } from '../accounts/ProviderTag'
import { accountMeta, accountOfProfile } from '../accounts/labels'
import { AuthBadge, ProfileIcon } from './Sidebar'
import { useShell } from './ShellProvider'
import { authStateOf, sortedAccounts, sortedProfiles } from './store'

/** Slice 103 (P1): the profiles, as they were in the sidebar; a row opens the profile screen. */
export function ProfilesCard(): React.JSX.Element {
  const { state, select, openCreate } = useShell()
  return (
    <section className="card" aria-label="Profiles">
      <div className="card-head">
        <h3>Profiles</h3>
        <button className="button" onClick={() => openCreate()}>
          + New profile
        </button>
      </div>
      <ul className="profile-list">
        {sortedProfiles(state.profiles).map((profile) => {
          const account = accountOfProfile(profile, state.accounts)
          return (
            <li key={profile.id}>
              <button className="profile-row" onClick={() => select({ kind: 'profile', profileId: profile.id })}>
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
            </li>
          )
        })}
      </ul>
      {state.loaded && state.profiles.length === 0 ? <p className="muted small">No profiles yet.</p> : null}
      {state.error ? <p className="muted small error">{state.error}</p> : null}
    </section>
  )
}

/** Slice 103 (P1): the accounts, as they were in the sidebar; a row opens the account screen. */
export function AccountsCard(): React.JSX.Element {
  const { state, select, openAddAccount } = useShell()
  return (
    <section className="card" aria-label="Accounts">
      <div className="card-head">
        <h3>Accounts</h3>
        <button className="button" onClick={() => openAddAccount()}>
          + Add account
        </button>
      </div>
      <ul className="profile-list">
        {sortedAccounts(state.accounts).map((account) => {
          const meta = accountMeta(account, state.authByAccount[account.id])
          return (
            <li key={account.id}>
              <button className="profile-row" onClick={() => select({ kind: 'account', accountId: account.id })}>
                <span className="row-text">
                  <span className="profile-name">
                    {account.label}
                    <ProviderTag account={account} />
                  </span>
                  {meta ? <span className="row-sub">{meta}</span> : null}
                </span>
                {account.pendingAccountChange ? (
                  <span className="badge-pill warn" title="The login behind this account changed">
                    changed
                  </span>
                ) : null}
                <AuthBadge state={authStateOf(account, state.authByAccount)} />
              </button>
            </li>
          )
        })}
      </ul>
      {state.loaded && state.accounts.length === 0 ? <p className="muted small">No accounts yet.</p> : null}
    </section>
  )
}
