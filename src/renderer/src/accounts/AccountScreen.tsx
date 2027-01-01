import { useEffect, useState } from 'react'
import type { Account } from '../../../shared/contracts'
import { useOverview } from '../overview/OverviewProvider'
import { api } from '../lib/api'
import { offTitle } from '../remote/remoteModel'
import { useRemote } from '../remote/useRemote'
import { friendlyError } from '../shell/errors'
import { useShell } from '../shell/ShellProvider'
import { ProfileIcon } from '../shell/Sidebar'
import { authStateOf, sortedProfiles } from '../shell/store'
import { blankProfileValues } from '../profiles/validation'
import { AccountCard } from './AccountCard'
import { LocalEndpointCard } from './LocalEndpointCard'
import { RenameAccountSheet } from './AccountSheets'
import { ExtensionsCard } from './ExtensionsCard'
import { AlwaysAllowedCard } from './AlwaysAllowedCard'
import { NestedSessionsCard, otherAccounts } from './NestedSessionsCard'
import { UsageCard } from '../usage/UsageCard'
import { accountDeleteBlockers } from './labels'
import { accountCards, accountSubtitle, folderCard } from './provider'
import { ProviderTag } from './ProviderTag'
import { isCodexAccount, isCopilotAccount, providerOf } from '../../../shared/provider'

const tilde = (path: string): string => path.replace(/^\/Users\/[^/]+/, '~')

function AttachedProfiles({ account }: { account: Account }): React.JSX.Element {
  const { state, select, openCreate } = useShell()
  const attached = sortedProfiles(state.profiles.filter((p) => p.accountId === account.id))
  return (
    <section className="card" aria-label="Profiles on this account">
      <div className="card-head">
        <h3>Profiles</h3>
        <button
          className="button"
          onClick={() => openCreate(blankProfileValues(account.id, providerOf(account)))}
        >
          New profile on this account
        </button>
      </div>
      {attached.length === 0 ? (
        <p className="muted">No profile uses this account yet. Sessions start from a profile.</p>
      ) : (
        <ul className="attached-list">
          {attached.map((profile) => (
            <li key={profile.id}>
              <button className="attached-row" onClick={() => select({ kind: 'profile', profileId: profile.id })}>
                <ProfileIcon profile={profile} />
                <span className="profile-name">{profile.name}</span>
                <span className="muted small">{profile.sharedItems.length === 0 ? 'shares nothing' : `shares ${profile.sharedItems.length} of 6 items`}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}

function DeleteSection({ account }: { account: Account }): React.JSX.Element {
  const { state, refresh, select } = useShell()
  const { summaries } = useOverview()
  const [confirming, setConfirming] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const blockers = accountDeleteBlockers(account, state.profiles, summaries)

  async function remove(): Promise<void> {
    setBusy(true)
    setError(null)
    try {
      await api.accounts.delete(account.id)
      select({ kind: 'home' })
      await refresh()
    } catch (e) {
      setError(friendlyError(e))
      setBusy(false)
    }
  }

  return (
    <section className="card danger" aria-label="Delete account">
      {blockers.length > 0 ? (
        <div className="card-head">
          <div>
            <span className="muted">This account cannot be deleted yet.</span>
            <ul className="reasons" aria-label="Why it cannot be deleted">
              {blockers.map((reason) => (
                <li key={reason}>{reason}</li>
              ))}
            </ul>
          </div>
          <button className="button destructive-outline" disabled title={blockers.join(' ')}>
            Delete account…
          </button>
        </div>
      ) : confirming ? (
        <>
          <p>
            Delete <strong>{account.label}</strong>? Its login and sign-in data move to the Trash, so you can still get them back. Its sessions stay searchable in the archive.
          </p>
          <div className="form-actions left">
            <button className="button" onClick={() => setConfirming(false)} disabled={busy}>
              Cancel
            </button>
            <button className="button destructive" onClick={() => void remove()} disabled={busy}>
              {busy ? 'Moving…' : 'Move to the Trash'}
            </button>
          </div>
        </>
      ) : (
        <div className="card-head">
          <span className="muted">Moves this account's login folder to the Trash.</span>
          <button className="button destructive-outline" onClick={() => setConfirming(true)}>
            Delete account…
          </button>
        </div>
      )}
      {error ? (
        <p className="form-error" role="alert">
          {error}
        </p>
      ) : null}
    </section>
  )
}

function FolderCard({ account }: { account: Account }): React.JSX.Element {
  const { label, note } = folderCard(account)
  return (
    <section className="card" aria-label="Where it lives">
      <div className="card-head">
        <h3>Folder</h3>
      </div>
      <dl className="facts">
        <dt>{label}</dt>
        <dd>
          <code>{tilde(account.configDir)}</code>
        </dd>
      </dl>
      <p className="muted small">{note}</p>
    </section>
  )
}

export function AccountScreen({ accountId }: { accountId: string }): React.JSX.Element {
  const { state, accountById, checkNow, refresh, openLogin, select } = useShell()
  const account = accountById(accountId)
  const status = state.authByAccount[accountId] ?? null
  const [checking, setChecking] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [renaming, setRenaming] = useState(false)
  const [loggingOut, setLoggingOut] = useState(false)
  const [dismissing, setDismissing] = useState(false)
  // Slice 122e (P9, P22): log in and log out happen on the host itself.
  const { status: remoteStatus } = useRemote()
  const offText = offTitle(remoteStatus)
  const hasStatus = status !== null

  async function check(): Promise<void> {
    setChecking(true)
    setError(null)
    try {
      await checkNow(accountId)
    } catch (e) {
      setError(friendlyError(e))
    }
    setChecking(false)
  }

  // The live status may have been missed while the window was loading; ask once when an account is opened.
  // A Codex or Copilot account is never checked on a timer (P1, P8), so opening its screen always asks (B11.4, slice 70b B11.3).
  const codex = isCodexAccount(account) || isCopilotAccount(account)
  useEffect(() => {
    setError(null)
    if (codex || !hasStatus) void check()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [accountId])

  if (!account) return <div className="screen"><p className="muted">This account no longer exists.</p></div>

  async function logout(): Promise<void> {
    setLoggingOut(true)
    setError(null)
    try {
      await api.accounts.logout(accountId)
      await refresh()
      await checkNow(accountId).catch(() => undefined)
    } catch (e) {
      setError(friendlyError(e))
    }
    setLoggingOut(false)
  }

  async function dismissChange(): Promise<void> {
    setDismissing(true)
    try {
      await api.accounts.acknowledgeAccountChange(accountId)
      await refresh()
    } catch (e) {
      setError(friendlyError(e))
    }
    setDismissing(false)
  }

  const pending = account.pendingAccountChange ?? null
  const live = { ...account, lastAuthState: authStateOf(account, state.authByAccount) }

  return (
    <div className="screen">
      <button className="screen-back" onClick={() => select({ kind: 'settings' })}>
        ‹ Settings
      </button>
      <header className="screen-head">
        <div className="screen-title">
          <h1>
            {account.label}
            <ProviderTag account={account} />
          </h1>
          <p className="muted">{accountSubtitle(account)}</p>
        </div>
        <button className="button" onClick={() => setRenaming(true)}>
          Rename
        </button>
      </header>

      {pending ? (
        <section className="banner warn" role="alert" aria-label="Account changed">
          <div>
            <strong>The login behind this account changed.</strong>
            <p>
              It was <code>{pending.from}</code> and is now <code>{pending.to}</code>. If you did not expect this, check what changed the login before starting sessions.
            </p>
          </div>
          <button className="button" onClick={() => void dismissChange()} disabled={dismissing}>
            Dismiss
          </button>
        </section>
      ) : null}

      {accountCards(account).map((kind) => {
        switch (kind) {
          case 'endpoint':
            return <LocalEndpointCard key={kind} account={account} status={status} checking={checking} error={error} onCheck={() => void check()} />
          case 'login':
            return (
              <AccountCard
                key={kind}
                account={live}
                status={status}
                checking={checking}
                error={error}
                onLogin={() => openLogin(account.id)}
                onLogout={() => void logout()}
                onCheck={() => void check()}
                loggingOut={loggingOut}
                offTitle={offText}
                offNote={offText === null ? null : `Log in on ${remoteStatus.name ?? 'the host'} itself.`}
              />
            )
          case 'usage':
            return <UsageCard key={kind} account={account} />
          case 'nesting':
            return <NestedSessionsCard key={kind} account={account} set={(id, on) => api.accounts.setNestWithoutAsking(id, on)} others={otherAccounts(state.accounts, account.id)} setAllowedFrom={(id, fromId, on) => api.accounts.setAllowedFrom(id, fromId, on)} refresh={refresh} />
          case 'always':
            return <AlwaysAllowedCard key={kind} account={account} remove={(id, tool) => api.accounts.removeAlwaysAllowedTool(id, tool)} refresh={refresh} />
          case 'folder':
            return <FolderCard key={kind} account={account} />
          case 'extensions':
            return <ExtensionsCard key={kind} account={account} />
          case 'profiles':
            return <AttachedProfiles key={kind} account={account} />
          case 'delete':
            return <DeleteSection key={kind} account={account} />
        }
      })}
    </div>
  )
}
