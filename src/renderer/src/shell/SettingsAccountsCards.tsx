import { useEffect, useRef, useState } from 'react'
import type { AccountId } from '../../../shared/contracts'
import { ProviderTag } from '../accounts/ProviderTag'
import { accountMeta, accountOfProfile } from '../accounts/labels'
import { localBadge } from '../accounts/provider'
import { isLocalAccount } from '../../../shared/provider'
import { AuthBadge, ProfileIcon } from './Sidebar'
import { useShell } from './ShellProvider'
import { authStateOf, sortedAccounts, sortedProfiles } from './store'
import { UiIcon } from '../icons/UiIcon'
import { api } from '../lib/api'
import { AccountRowUsage } from '../usage/AccountRowUsage'
import { newFetchIds, refreshAllState } from '../usage/rowUsageRules'
import { shouldFetch } from '../usage/usageCardRules'
import { USAGE_TICK_MS } from '../usage/usageModel'
import { useUsageStatuses } from '../usage/useUsageStatuses'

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
                {account ? <AuthBadge state={authStateOf(account, state.authByAccount)} local={localBadge(account, state.authByAccount[account.id])} /> : <span className="badge-pill warn">no account</span>}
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

/**
 * Slice 103 (P1): the accounts, as they were in the sidebar; a row opens the account screen.
 * Slice 108: every logged-in row shows its usage rings, fetched on open for all accounts at once, with one refresh icon.
 */
export function AccountsCard(): React.JSX.Element {
  const { state, select, openAddAccount } = useShell()
  const accounts = sortedAccounts(state.accounts)
  const ids = accounts.map((a) => a.id)
  const statuses = useUsageStatuses(ids)
  // Slice 186c: a local model account has no usage (B7.5): it is never asked and shows no rings.
  const rows = accounts.map((a) => ({ accountId: a.id, authState: isLocalAccount(a) ? ('unknown' as const) : authStateOf(a, state.authByAccount), status: statuses[a.id] ?? null }))
  const wantedIds = rows.filter((r) => shouldFetch(r.authState, r.status)).map((r) => r.accountId)
  const fetchKey = wantedIds.join(',')
  const asked = useRef<Set<AccountId>>(new Set())
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), USAGE_TICK_MS)
    return () => clearInterval(timer)
  }, [])
  useEffect(() => {
    const wanted = fetchKey === '' ? [] : fetchKey.split(',')
    for (const id of newFetchIds(asked.current, wanted)) void api.usage.fetch(id, 'open').catch(() => undefined)
    asked.current = new Set(wanted)
  }, [fetchKey])
  const refreshAll = refreshAllState(rows)
  const refreshLabel = refreshAll.busy ? 'Refreshing usage…' : 'Refresh usage'
  return (
    <section className="card" aria-label="Accounts">
      <div className="card-head">
        <h3>Accounts</h3>
        <div className="card-actions">
          {refreshAll.visible ? (
            <button
              className="button icon"
              onClick={() => {
                for (const id of refreshAll.targets) void api.usage.fetch(id, 'refresh').catch(() => undefined)
              }}
              disabled={refreshAll.busy}
              aria-label={refreshLabel}
              title={refreshLabel}
            >
              <UiIcon name="refresh" spin={refreshAll.busy} />
            </button>
          ) : null}
          <button className="button" onClick={() => openAddAccount()}>
            + Add account
          </button>
        </div>
      </div>
      <ul className="profile-list">
        {accounts.map((account) => {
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
                {authStateOf(account, state.authByAccount) === 'logged_in' && !isLocalAccount(account) ? <AccountRowUsage status={statuses[account.id] ?? null} nowMs={now} /> : null}
                {account.pendingAccountChange ? (
                  <span className="badge-pill warn" title="The login behind this account changed">
                    changed
                  </span>
                ) : null}
                <AuthBadge state={authStateOf(account, state.authByAccount)} local={localBadge(account, state.authByAccount[account.id])} />
              </button>
            </li>
          )
        })}
      </ul>
      {state.loaded && state.accounts.length === 0 ? <p className="muted small">No accounts yet.</p> : null}
    </section>
  )
}
