import { useEffect, useState } from 'react'
import type { Account, AccountStatus, HandoverPreview, Profile, ProfileId, SessionSummary } from '../../../shared/contracts'
import { accountOfProfile, profileRowLabel } from '../accounts/labels'
import { api } from '../lib/api'
import { preselectTarget, sizeLine } from './model'
import './handover.css'

export interface HandoverDialogProps {
  summary: SessionSummary
  profiles: Profile[]
  accounts: Account[]
  authByAccount: Record<string, AccountStatus>
  /** The space's pinned default profile (decision 88); preselected when it is a target. */
  spacePin: ProfileId | null
  /** Success: the new, not yet started session. The caller selects it. */
  onContinued(summary: SessionSummary): void
  onClose(): void
}

const stripIpc = (e: unknown): string => (e instanceof Error ? e.message.replace(/^Error invoking remote method '[^']+': (Error: )?/, '') : String(e))

/** Decision 90 / slice 22, B20: pick a profile on another logged-in account; the conversation is copied there and continues as a new session. */
export function HandoverDialog({ summary, profiles, accounts, authByAccount, spacePin, onContinued, onClose }: HandoverDialogProps): React.JSX.Element {
  const [preview, setPreview] = useState<HandoverPreview | null>(null)
  const [choice, setChoice] = useState<ProfileId | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    let alive = true
    void api.sessions
      .handoverPreview(summary.id)
      .then((p) => {
        if (!alive) return
        setPreview(p)
        setChoice(preselectTarget(p.targets, spacePin))
      })
      .catch((e) => alive && setError(stripIpc(e)))
    return () => {
      alive = false
    }
    // The preview is taken once, when the dialog opens.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [summary.id])

  const rows = (preview?.targets ?? []).flatMap((t) => {
    const profile = profiles.find((p) => p.id === t.profileId)
    const account = profile ? accountOfProfile(profile, accounts) : accounts.find((a) => a.id === t.accountId)
    return profile ? [{ profile, label: profileRowLabel(profile, account, authByAccount[t.accountId]) }] : []
  })
  const chosen = rows.find((r) => r.profile.id === choice)
  const blocked = preview?.blockedReason ?? null
  const ready = preview !== null && blocked === null && chosen !== undefined && !busy

  async function submit(): Promise<void> {
    if (!ready || !chosen) return
    setBusy(true)
    setError(null)
    try {
      onContinued(await api.sessions.continueOnAccount(summary.id, chosen.profile.id))
    } catch (e) {
      setError(stripIpc(e))
      setBusy(false)
    }
  }

  return (
    <div className="ov-overlay" onMouseDown={() => !busy && onClose()}>
      <form
        className="ov-dialog handover"
        aria-label="Continue on another account"
        onMouseDown={(e) => e.stopPropagation()}
        onKeyDown={(e) => {
          if (e.key === 'Escape' && !busy) onClose()
        }}
        onSubmit={(e) => {
          e.preventDefault()
          void submit()
        }}
      >
        <h2>Continue on another account</h2>
        {preview === null && !error && <p className="muted">Looking at the transcript…</p>}
        {preview !== null && (
          <>
            <p>{sizeLine(preview.transcriptBytes)}</p>
            {preview.source === 'archive' && <p>The account no longer has the transcript; the archive copy is used.</p>}
            <div className="ho-warning">The first message on the other account re-reads the whole conversation without the prompt cache. That uses more of its usage than a normal turn; for a long session, much more.</div>
            {blocked !== null && <div className="sv-error">{blocked}</div>}
            {rows.length === 0 ? (
              <p>No other account is logged in. Log in to another account first.</p>
            ) : (
              <fieldset className="ho-targets" disabled={busy}>
                {rows.map(({ profile, label }) => (
                  <label key={profile.id} className="ho-target">
                    <input type="radio" name="handover-target" value={profile.id} checked={choice === profile.id} onChange={() => setChoice(profile.id)} />
                    <span>{label}</span>
                  </label>
                ))}
              </fieldset>
            )}
          </>
        )}
        {error && <div className="sv-error">{error}</div>}
        <div className="ov-actions">
          <button type="button" className="ov-button" disabled={busy} onClick={onClose}>
            Cancel
          </button>
          <button type="submit" className="ov-button primary" disabled={!ready}>
            {busy ? 'Copying…' : `Continue on ${chosen?.profile.name ?? '…'}`}
          </button>
        </div>
      </form>
    </div>
  )
}
