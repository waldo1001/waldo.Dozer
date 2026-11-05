import { useEffect, useState } from 'react'
import type { Profile } from '../../../shared/contracts'
import { SOURCE_CARD_TEXT, isSourceOnly } from '../../../shared/sourceOnly'
import { api } from '../lib/api'
import { friendlyError } from '../shell/errors'
import { Sheet } from '../shell/Sheet'
import { useShell } from '../shell/ShellProvider'
import { ProfileIcon } from '../shell/Sidebar'
import { AccountCard } from './AccountCard'
import { LoginSheet } from './LoginSheet'
import { McpSection } from './McpSection'
import { MODE_LABELS, ProfileForm } from './ProfileForm'

const tilde = (path: string): string => path.replace(/^\/Users\/[^/]+/, '~')

function SharingFacts({ profile }: { profile: Profile }): React.JSX.Element {
  const { profileById } = useShell()
  const source = profile.shareFromId ? profileById(profile.shareFromId) : undefined
  return (
    <section className="card" aria-label="Settings of this profile">
      <div className="card-head">
        <h3>Settings</h3>
      </div>
      <dl className="facts">
        <dt>Config folder</dt>
        <dd>
          <code>{tilde(profile.configDir)}</code>
        </dd>
        <dt>Shares from</dt>
        <dd>
          {source ? (
            <>
              {source.name}
              <span className="chips">
                {profile.sharedItems.length === 0 ? <span className="muted">no items</span> : profile.sharedItems.map((item) => <span className="chip" key={item} title="A link to the source profile; changes made here change the source">{item} ↗</span>)}
              </span>
            </>
          ) : (
            <span className="muted">{profile.isDefault ? 'Other profiles can share from this one' : 'Nothing, this profile has its own'}</span>
          )}
        </dd>
        {isSourceOnly(profile) ? null : (
          <>
            <dt>Default model</dt>
            <dd>{profile.defaultModel ?? <span className="muted">Claude Code's own default</span>}</dd>
            <dt>Permissions</dt>
            <dd>{MODE_LABELS[profile.defaultPermissionMode]}</dd>
            <dt>Telemetry</dt>
            <dd>{profile.telemetryEnabled ? 'As configured in settings' : 'Off for sessions of this profile'}</dd>
          </>
        )}
      </dl>
    </section>
  )
}

function DeleteSection({ profile }: { profile: Profile }): React.JSX.Element | null {
  const { refresh, select } = useShell()
  const [confirming, setConfirming] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  if (profile.isDefault) return null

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
            Delete <strong>{profile.name}</strong>? Its config folder moves to the Trash, so you can still get it back. Its sessions stay searchable in the archive.
            Not possible while sessions of this profile run, or while other profiles share from it.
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
          <span className="muted">Moves this profile's config folder to the Trash.</span>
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
  const { state, profileById, checkNow, refresh, openCreate } = useShell()
  const profile = profileById(profileId)
  const status = state.authByProfile[profileId] ?? null
  const [checking, setChecking] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [loginOpen, setLoginOpen] = useState(false)
  const [editOpen, setEditOpen] = useState(false)
  const [loggingOut, setLoggingOut] = useState(false)
  const [dismissing, setDismissing] = useState(false)
  const hasStatus = status !== null
  const sourceOnly = profile !== undefined && isSourceOnly(profile) // decision 60: never asked, never logged in

  async function check(): Promise<void> {
    setChecking(true)
    setError(null)
    try {
      await checkNow(profileId)
    } catch (e) {
      setError(friendlyError(e))
    }
    setChecking(false)
  }

  // The live status may have been missed while the window was loading; ask once when a profile is opened.
  useEffect(() => {
    setError(null)
    if (!hasStatus && !sourceOnly) void check()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [profileId])

  if (!profile) return <div className="screen"><p className="muted">This profile no longer exists.</p></div>

  async function logout(): Promise<void> {
    setLoggingOut(true)
    setError(null)
    try {
      await api.auth.logout(profileId)
      await refresh()
    } catch (e) {
      setError(friendlyError(e))
    }
    setLoggingOut(false)
  }

  async function dismissChange(): Promise<void> {
    setDismissing(true)
    try {
      await api.auth.acknowledgeAccountChange(profileId)
      await refresh()
    } catch (e) {
      setError(friendlyError(e))
    }
    setDismissing(false)
  }

  const pending = profile.pendingAccountChange ?? null
  const onlyDefault = state.profiles.length === 1 && profile.isDefault && !sourceOnly

  return (
    <div className="screen">
      <header className="screen-head">
        <ProfileIcon profile={profile} size={44} />
        <div className="screen-title">
          <h1>{profile.name}</h1>
          <p className="muted">{sourceOnly ? 'Source only: shared skills, settings and MCP servers' : profile.isDefault ? 'Default profile, your existing Claude Code login' : 'Profile'}</p>
        </div>
        <button className="button" onClick={() => setEditOpen(true)}>
          Edit
        </button>
      </header>

      {onlyDefault ? (
        <section className="card intro" aria-label="About profiles">
          <h3>What is a profile?</h3>
          <p>
            A profile is one Claude account together with its own session history. Skills, agents, commands, plugins and settings are shared between profiles by
            default, so each account works the same way.
          </p>
          <button className="button primary" onClick={() => openCreate()}>
            New profile
          </button>
        </section>
      ) : null}

      {pending && !sourceOnly ? (
        <section className="banner warn" role="alert" aria-label="Account changed">
          <div>
            <strong>The account behind this profile changed.</strong>
            <p>
              It was <code>{pending.from}</code> and is now <code>{pending.to}</code>. If you did not expect this, check what switched the login (for example a
              clauth switch) before starting sessions.
            </p>
          </div>
          <button className="button" onClick={() => void dismissChange()} disabled={dismissing}>
            Dismiss
          </button>
        </section>
      ) : null}

      {sourceOnly ? (
        <section className="card source-card" aria-label="Login managed outside Claunes">
          <h3>No login here</h3>
          <p>
            {SOURCE_CARD_TEXT.split('`').map((part, i) => (i % 2 === 1 ? <code key={i}>{part}</code> : part))}
          </p>
        </section>
      ) : (
        <AccountCard
          profile={profile}
          status={status}
          checking={checking}
          error={error}
          onLogin={() => setLoginOpen(true)}
          onLogout={() => void logout()}
          onCheck={() => void check()}
          loggingOut={loggingOut}
        />
      )}
      <SharingFacts profile={profile} />
      <McpSection profile={profile} readOnly={sourceOnly} />
      <DeleteSection profile={profile} />

      {loginOpen && !sourceOnly ? <LoginSheet profile={profile} onClose={() => setLoginOpen(false)} /> : null}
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
