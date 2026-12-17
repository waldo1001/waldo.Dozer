import { useEffect, useState } from 'react'
import type { Account, AccountId, AccountStatus, HandoverPreview, Profile, ProfileId, SessionSummary } from '../../../shared/contracts'
import { accountOfProfile, profileRowLabel } from '../accounts/labels'
import { api } from '../lib/api'
import { copilotSizeLine, dialogTexts, preselectTarget, sizeLine, targetWarning } from './model'
import './handover.css'

export interface HandoverDialogProps {
  summary: SessionSummary
  profiles: Profile[]
  accounts: Account[]
  authByAccount: Record<string, AccountStatus>
  /** The space's pinned default profile (decision 88); preselected when it is a target. */
  spacePin: ProfileId | null
  /** Slice 45c (B24): a chat has no profile; the rows are accounts and the call is `continueChatOnAccount`. */
  chat?: boolean
  /** Slice 84b (B6.2): the conversation is a Copilot one; the dialog uses Copilot's texts. */
  copilot?: boolean
  /** Success: the new, not yet started session. The caller selects it. */
  onContinued(summary: SessionSummary): void
  onClose(): void
}

const stripIpc = (e: unknown): string => (e instanceof Error ? e.message.replace(/^Error invoking remote method '[^']+': (Error: )?/, '') : String(e))

/** Decision 90 / slice 22, B20: pick a profile on another logged-in account (a chat: the account itself, 45c); the conversation is copied there and continues as a new session. */
export function HandoverDialog({ summary, profiles, accounts, authByAccount, spacePin, chat = false, copilot = false, onContinued, onClose }: HandoverDialogProps): React.JSX.Element {
  const [preview, setPreview] = useState<HandoverPreview | null>(null)
  const [choice, setChoice] = useState<ProfileId | AccountId | null>(null) // a profile id, or an account id for a chat
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    let alive = true
    void api.sessions
      .handoverPreview(summary.id)
      .then((p) => {
        if (!alive) return
        setPreview(p)
        setChoice(chat ? (p.accountTargets?.[0] ?? null) : preselectTarget(p.targets, spacePin))
      })
      .catch((e) => alive && setError(stripIpc(e)))
    return () => {
      alive = false
    }
    // The preview is taken once, when the dialog opens.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [summary.id])

  // One row per target: a profile of a session, or an account of a chat. `key` is the id the radio and the call use.
  const rows: { key: string; text: string; name: string; account: Account | undefined }[] = chat
    ? (preview?.accountTargets ?? []).flatMap((accountId) => {
        const account = accounts.find((a) => a.id === accountId)
        return account ? [{ key: account.id, text: account.label, name: account.label, account }] : []
      })
    : (preview?.targets ?? []).flatMap((t) => {
        const profile = profiles.find((p) => p.id === t.profileId)
        const account = profile ? accountOfProfile(profile, accounts) : accounts.find((a) => a.id === t.accountId)
        return profile ? [{ key: profile.id, text: profileRowLabel(profile, account, authByAccount[t.accountId]), name: profile.name, account }] : []
      })
  const chosen = rows.find((r) => r.key === choice)
  const blocked = preview?.blockedReason ?? null
  const texts = dialogTexts(copilot, chat)
  // Slice 186e (B8.12): the warning follows the chosen target; a Copilot conversation keeps its own text.
  const warning = copilot ? [texts.warning] : targetWarning(accounts.find((a) => a.id === summary.accountId), chosen?.account, chat, texts.warning)
  const ready = preview !== null && blocked === null && chosen !== undefined && !busy

  async function submit(): Promise<void> {
    if (!ready || !chosen) return
    setBusy(true)
    setError(null)
    try {
      onContinued(await (chat ? api.sessions.continueChatOnAccount(summary.id, chosen.key) : api.sessions.continueOnAccount(summary.id, chosen.key)))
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
            <p>{copilot ? copilotSizeLine(preview.transcriptBytes, chat) : sizeLine(preview.transcriptBytes, chat)}</p>
            {preview.source === 'archive' && <p>{texts.archiveLine}</p>}
            <div className="ho-warning">
              {warning.map((paragraph, i) => (
                <div key={paragraph} style={i > 0 ? { marginTop: 6 } : undefined}>
                  {paragraph}
                </div>
              ))}
            </div>
            {blocked !== null && <div className="sv-error">{blocked}</div>}
            {rows.length === 0 ? (
              <p>{texts.noTargets}</p>
            ) : (
              <fieldset className="ho-targets" disabled={busy}>
                {rows.map(({ key, text }) => (
                  <label key={key} className="ho-target">
                    <input type="radio" name="handover-target" value={key} checked={choice === key} onChange={() => setChoice(key)} />
                    <span>{text}</span>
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
            {busy ? texts.busy : `Continue on ${chosen?.name ?? '…'}`}
          </button>
        </div>
      </form>
    </div>
  )
}
