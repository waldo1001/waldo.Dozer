import { useEffect, useMemo, useState } from 'react'
import type { AccountPlugin, McpServerOption, Profile } from '../../../shared/contracts'
import { accountMeta, accountOfProfile } from '../accounts/labels'
import { hiddenProfileFields, localBadge, profileModelRow, showsAutoWithoutAsking } from '../accounts/provider'
import { isLocalAccount, providerOf } from '../../../shared/provider'
import { api } from '../lib/api'
import { friendlyError } from '../shell/errors'
import { Sheet } from '../shell/Sheet'
import { useShell } from '../shell/ShellProvider'
import { AuthBadge, ProfileIcon } from '../shell/Sidebar'
import { authStateOf } from '../shell/store'
import { UsageCard } from '../usage/UsageCard'
import { ITEM_LABELS, MODE_LABELS, ProfileForm } from './ProfileForm'
import { SHARED_PREFIX, mcpChoices, sharedPrefixApplies } from './validation'

/** Slice 155 (B6.5): the text of the Built-in browser row, by mode. */
const BROWSER_ROW = { no: 'Off', standard: 'On for sessions of this profile', dark: 'Dark Mode for sessions of this profile' } as const

function AccountSummary({ profile }: { profile: Profile }): React.JSX.Element {
  const { state, select, openLogin } = useShell()
  const account = accountOfProfile(profile, state.accounts)
  if (!account) {
    return (
      <section className="card" aria-label="Account">
        <div className="card-head">
          <h3>Account</h3>
        </div>
        <p className="account-line warn-text">This profile has no account. Edit it and choose one; sessions cannot start without.</p>
      </section>
    )
  }
  const authState = authStateOf(account, state.authByAccount)
  const meta = accountMeta(account, state.authByAccount[account.id])
  return (
    <section className="card" aria-label="Account">
      <div className="card-head">
        <h3>Account</h3>
        <div className="card-actions">
          {authState === 'needs_login' ? (
            <button className="button primary" onClick={() => openLogin(account.id)}>
              Log in
            </button>
          ) : null}
          <button className="button" onClick={() => select({ kind: 'account', accountId: account.id })}>
            Open account
          </button>
        </div>
      </div>
      <div className="account-inline">
        <strong>{account.label}</strong>
        <AuthBadge state={authState} local={localBadge(account, state.authByAccount[account.id])} />
        {meta ? <span className="muted">{meta}</span> : null}
      </div>
      {authState === 'needs_login' ? <p className="muted small">Running sessions are not affected; log in to start new ones.</p> : null}
    </section>
  )
}

function SetupFacts({ profile }: { profile: Profile }): React.JSX.Element {
  const { state } = useShell()
  // Slice 112b (B7.9): the built-in browser is for Claude profiles; a Codex or Copilot profile has no such row.
  const account = accountOfProfile(profile, state.accounts)
  const showBrowser = !hiddenProfileFields(providerOf(account)).includes('browserMode')
  const modelRow = profileModelRow(profile, account)
  return (
    <section className="card" aria-label="Setup of this profile">
      <div className="card-head">
        <h3>Setup</h3>
      </div>
      <dl className="facts">
        <dt>Shared from ~/.claude</dt>
        <dd>
          {profile.sharedItems.length === 0 ? (
            <span className="muted">nothing</span>
          ) : (
            <span className="chips flush">
              {profile.sharedItems.map((item) => (
                <span className="chip" key={item} title={item === 'plugins' ? "The plugins installed in ~/.claude. Plugins installed on this account are listed under MCP servers below." : undefined}>
                  {item === 'plugins' ? 'Plugins from ~/.claude' : ITEM_LABELS[item]}
                </span>
              ))}
            </span>
          )}
          {sharedPrefixApplies(profile.sharedItems) ? (
            <p className="muted small prefix-note">
              Skills, agents and commands from ~/.claude appear in sessions with the <code>{SHARED_PREFIX}</code> prefix, for example <code>/{SHARED_PREFIX}my-skill</code>. Plugins keep their own names.
            </p>
          ) : null}
        </dd>
        <dt>Default model</dt>
        <dd>
          {modelRow.text ?? <span className="muted">Claude Code's own default</span>}
          {modelRow.note ? <span className="muted small"> ({modelRow.note})</span> : null}
        </dd>
        <dt>Permissions</dt>
        <dd>{MODE_LABELS[profile.defaultPermissionMode]}</dd>
        {showsAutoWithoutAsking(providerOf(account)) ? (
          <>
            <dt>Auto without asking</dt>
            <dd>{profile.autoWithoutAsking === true ? 'On' : 'Off'}</dd>
          </>
        ) : null}
        <dt>Telemetry</dt>
        <dd>{profile.telemetryEnabled ? 'As configured in settings' : 'Off for sessions of this profile'}</dd>
        <dt>Claude in Chrome</dt>
        <dd>{profile.chromeEnabled ? 'On for sessions of this profile' : 'Off'}</dd>
        {showBrowser ? (
          <>
            <dt>Built-in browser</dt>
            <dd>{BROWSER_ROW[profile.browserMode ?? 'standard']}</dd>
          </>
        ) : null}
      </dl>
    </section>
  )
}

function McpFacts({ profile }: { profile: Profile }): React.JSX.Element {
  const [options, setOptions] = useState<McpServerOption[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  useEffect(() => {
    let live = true
    api.accounts.mcpServers().then(
      (list) => live && setOptions(list),
      (e) => live && setError(friendlyError(e))
    )
    return () => {
      live = false
    }
  }, [profile.id])
  // Slice 19b: what the account adds, so the profile shows everything its sessions get. Read-only; it is managed on the account's screen.
  const [fromAccount, setFromAccount] = useState<McpServerOption[]>([])
  const [accountError, setAccountError] = useState<string | null>(null)
  // Slice 19c: the plugins installed on the account (a local read, no CLI call).
  const [accountPlugins, setAccountPlugins] = useState<AccountPlugin[]>([])
  useEffect(() => {
    let live = true
    setFromAccount([])
    setAccountPlugins([])
    setAccountError(null)
    if (profile.accountId) {
      api.extensions.mcpServers(profile.accountId).then(
        (list) => live && setFromAccount(list),
        (e) => live && setAccountError(friendlyError(e))
      )
      api.extensions.plugins(profile.accountId).then(
        (list) => live && setAccountPlugins(list),
        (e) => live && setAccountError(friendlyError(e))
      )
    }
    return () => {
      live = false
    }
  }, [profile.id, profile.accountId])
  const names = profile.mcpServerNames ?? []
  const rows = useMemo(() => mcpChoices(options ?? [], names).filter((r) => r.selected), [options, names])
  return (
    <section className="card" aria-label="MCP servers">
      <div className="card-head">
        <h3>MCP servers</h3>
      </div>
      {error ? <p className="form-error" role="alert">{error}</p> : null}
      {names.length === 0 ? (
        <p className="muted">None selected. Edit the profile to pick from the servers in ~/.claude.json.</p>
      ) : (
        <ul className="attached-list">
          {rows.map((row) => (
            <li key={row.name} className="mcp-row">
              <code>{row.name}</code>
              {row.missing ? <span className="warn-text small">not configured in ~/.claude.json any more</span> : <span className="muted small">{row.transport}</span>}
              {row.hasSecrets ? (
                <span className="secret-flag" title="Its settings contain secrets (tokens or keys). They are given to the session in a file only you can read, which is removed when the session ends, and are never shown or copied." aria-label="Contains secrets">
                  ⚠ secrets
                </span>
              ) : null}
            </li>
          ))}
        </ul>
      )}
      {fromAccount.length > 0 || accountPlugins.length > 0 || accountError ? (
        <>
          <p className="muted small">From this account (MCP servers and plugins), for every profile on it, in new sessions. Managed on the account's screen.</p>
          {accountError ? <p className="form-error" role="alert">{accountError}</p> : null}
          <ul className="attached-list" aria-label="MCP servers and plugins from this account">
            {fromAccount.map((server) => (
              <li key={server.name} className="mcp-row">
                <code>{server.name}</code>
                <span className="muted small">{server.transport}</span>
                {server.hasSecrets ? <span className="secret-flag" aria-label="Contains secrets">⚠ secrets</span> : null}
              </li>
            ))}
            {accountPlugins.map((plugin) => (
              <li key={plugin.id} className="mcp-row">
                <code>{plugin.name}</code>
                <span className="muted small">plugin · {plugin.marketplace}</span>
                {plugin.enabled ? null : <span className="warn-text small">disabled</span>}
              </li>
            ))}
          </ul>
        </>
      ) : null}
    </section>
  )
}

function DeleteSection({ profile }: { profile: Profile }): React.JSX.Element {
  const { refresh, select } = useShell()
  const [confirming, setConfirming] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  async function remove(): Promise<void> {
    setBusy(true)
    setError(null)
    try {
      await api.profiles.delete(profile.id)
      select({ kind: 'home' })
      await refresh()
    } catch (e) {
      setError(friendlyError(e))
      setBusy(false)
    }
  }

  return (
    <section className="card danger" aria-label="Delete profile">
      {confirming ? (
        <>
          <p>
            Delete <strong>{profile.name}</strong>? Its setup folder moves to the Trash. The account and its login stay, and its sessions stay searchable in the archive. Not possible while sessions of this
            profile run.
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
          <span className="muted">Moves this profile's setup folder to the Trash. The account is not touched.</span>
          <button className="button destructive-outline" onClick={() => setConfirming(true)}>
            Delete profile…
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

export function ProfileScreen({ profileId }: { profileId: string }): React.JSX.Element {
  const { state, profileById, select } = useShell()
  const profile = profileById(profileId)
  const [editOpen, setEditOpen] = useState(false)

  if (!profile) return <div className="screen"><p className="muted">This profile no longer exists.</p></div>
  const account = accountOfProfile(profile, state.accounts)

  return (
    <div className="screen">
      <button className="screen-back" onClick={() => select({ kind: 'settings' })}>
        ‹ Settings
      </button>
      <header className="screen-head">
        <ProfileIcon profile={profile} size={44} />
        <div className="screen-title">
          <h1>{profile.name}</h1>
          <p className="muted">{account ? `Profile on ${account.label}` : 'Profile without an account'}</p>
        </div>
        <button className="button" onClick={() => setEditOpen(true)}>
          Edit
        </button>
      </header>
      <AccountSummary profile={profile} />
      {/* Slice 186c: a local model account has no usage. */}
      {account && !isLocalAccount(account) ? <UsageCard account={account} /> : null}
      <SetupFacts profile={profile} />
      <McpFacts profile={profile} />
      <DeleteSection profile={profile} />
      {editOpen ? (
        <Sheet title={`Edit ${profile.name}`} onClose={() => setEditOpen(false)}>
          <ProfileForm profile={profile} onDone={() => setEditOpen(false)} onCancel={() => setEditOpen(false)} />
        </Sheet>
      ) : null}
    </div>
  )
}

/** The "+" sheet. Rendered once by the shell. */
export function NewProfileSheet(): React.JSX.Element | null {
  const { creating, createPrefill, closeCreate, select } = useShell()
  if (!creating) return null
  return (
    <Sheet title="New profile" onClose={closeCreate}>
      <ProfileForm
        prefill={createPrefill ?? undefined}
        onDone={(saved) => {
          closeCreate()
          select({ kind: 'profile', profileId: saved.id })
        }}
        onCancel={closeCreate}
      />
    </Sheet>
  )
}
