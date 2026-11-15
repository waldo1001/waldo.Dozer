import { useEffect, useMemo, useRef, useState } from 'react'
import type { Account, AccountId, AccountStatus, SessionSummary } from '../../../shared/contracts'
import { api } from '../lib/api'
import { dialogAccounts, preselectAccount } from './model'
import { COPILOT_CHATS_NOT_YET } from '../../../shared/provider'

export interface NewChatDialogProps {
  accounts: Account[]
  authByAccount: Record<AccountId, AccountStatus>
  summaries: SessionSummary[]
  chatFolder: string
  /** Opened from ⌘T in a chat or the workspace's New: that chat's account, used when it is live. */
  requestedAccountId?: AccountId
  onStarted(summary: SessionSummary): void
  /** The Log in button: the provider opens the account's login sheet and closes this dialog. */
  onLogin(accountId: AccountId): void
  onClose(): void
}

/** Slice 45b (B13, P2, P16, P20): pick an account and start an empty chat (decision 76: the first message is typed in the chat). */
export function NewChatDialog({ accounts, authByAccount, summaries, chatFolder, requestedAccountId, onStarted, onLogin, onClose }: NewChatDialogProps): React.JSX.Element {
  const options = useMemo(() => dialogAccounts(accounts, authByAccount), [accounts, authByAccount])
  const [picked, setPicked] = useState<AccountId | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const select = useRef<HTMLSelectElement>(null)

  // A pick the user made stays while it is valid; otherwise the preselection (the accounts can arrive after the dialog opened).
  const fallback = useMemo(() => preselectAccount(accounts, summaries, chatFolder, requestedAccountId), [accounts, summaries, chatFolder, requestedAccountId])
  const accountId = picked !== null && options.some((o) => o.id === picked) ? picked : fallback
  const current = options.find((o) => o.id === accountId)
  const ready = current !== undefined && !current.needsLogin && !current.disabled && !busy

  useEffect(() => select.current?.focus(), [])

  async function submit(): Promise<void> {
    if (!ready || accountId === null) return
    setBusy(true)
    setError(null)
    try {
      onStarted(await api.sessions.startChat({ accountId }))
    } catch (e) {
      setError(e instanceof Error ? e.message.replace(/^Error invoking remote method '[^']+': (Error: )?/, '') : String(e))
      setBusy(false)
    }
  }

  return (
    <div className="ov-overlay" onMouseDown={onClose}>
      <form
        className="ov-dialog new-session"
        aria-label="New chat"
        onMouseDown={(e) => e.stopPropagation()}
        onKeyDown={(e) => {
          if (e.key === 'Escape') onClose()
          // A select does not submit its form on Enter; a button keeps its own Enter.
          else if (e.key === 'Enter' && !e.nativeEvent.isComposing && !(e.target instanceof HTMLButtonElement)) {
            e.preventDefault()
            void submit()
          }
        }}
        onSubmit={(e) => {
          e.preventDefault()
          void submit()
        }}
      >
        <h2>New chat</h2>
        {options.length === 0 ? (
          <p className="ns-error">There is no account yet. Add one first.</p>
        ) : (
          <>
            <label className="ns-field">
              <span>Account</span>
              <select ref={select} value={accountId ?? ''} onChange={(e) => setPicked(e.target.value)}>
                {options.map((o) => (
                  <option key={o.id} value={o.id} disabled={o.disabled}>
                    {o.text}
                  </option>
                ))}
              </select>
            </label>
            {options.some((o) => o.disabled) ? <p className="muted small">{COPILOT_CHATS_NOT_YET}</p> : null}
          </>
        )}
        {error && <p className="ns-error">{error}</p>}
        <div className="ov-actions">
          <button type="button" className="ov-button" onClick={onClose}>
            Cancel
          </button>
          {current?.needsLogin && (
            <button type="button" className="ov-button" onClick={() => onLogin(current.id)}>
              Log in
            </button>
          )}
          <button type="submit" className="ov-button primary" disabled={!ready}>
            {busy ? 'Starting…' : 'Start'}
          </button>
        </div>
      </form>
    </div>
  )
}
