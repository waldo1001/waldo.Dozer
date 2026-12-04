import type { AccountId, OpenAssistantResult } from '../../../shared/contracts'
import type { DialogAccount } from '../chats/model'
import { api } from '../lib/api'
import { ASSISTANT_DIALOG_TEXT, NO_CLAUDE_ACCOUNT } from './model'
import { ASSISTANT_TITLE } from '../../../shared/assistant'

export interface AssistantAccountDialogViewProps {
  options: DialogAccount[]
  accountId: AccountId | null
  busy: boolean
  error: string | null
  onPick(accountId: AccountId): void
  onSubmit(): void
  onLogin(accountId: AccountId): void
  onClose(): void
}

/** E4: what Start asks of main. The account is stored first, `firstMessage` (the banner's question) is sent to the chat. */
export function startFromDialog(accountId: AccountId, firstMessage: string | undefined): Promise<OpenAssistantResult> {
  return api.sessions.openAssistant(firstMessage === undefined ? { accountId } : { accountId, firstMessage })
}

/** Slice 152e (E4): the frame and keys of `NewChatDialog`, over props so a test can render it. */
export function AssistantAccountDialogView({ options, accountId, busy, error, onPick, onSubmit, onLogin, onClose }: AssistantAccountDialogViewProps): React.JSX.Element {
  const current = options.find((o) => o.id === accountId)
  const ready = current !== undefined && !current.needsLogin && !busy
  return (
    <div className="ov-overlay" onMouseDown={onClose}>
      <form
        className="ov-dialog new-session"
        aria-label={ASSISTANT_TITLE}
        onMouseDown={(e) => e.stopPropagation()}
        onKeyDown={(e) => {
          if (e.key === 'Escape') onClose()
          // A select does not submit its form on Enter; a button keeps its own Enter.
          else if (e.key === 'Enter' && !e.nativeEvent.isComposing && !(e.target instanceof HTMLButtonElement)) {
            e.preventDefault()
            if (ready) onSubmit()
          }
        }}
        onSubmit={(e) => {
          e.preventDefault()
          if (ready) onSubmit()
        }}
      >
        <h2>{ASSISTANT_TITLE}</h2>
        {options.length === 0 ? (
          <p className="ns-error">{NO_CLAUDE_ACCOUNT}</p>
        ) : (
          <>
            <p className="muted small">{ASSISTANT_DIALOG_TEXT}</p>
            <label className="ns-field">
              <span>Account</span>
              <select autoFocus value={accountId ?? ''} onChange={(e) => onPick(e.target.value)}>
                {options.map((o) => (
                  <option key={o.id} value={o.id}>
                    {o.text}
                  </option>
                ))}
              </select>
            </label>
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
          {options.length > 0 && (
            <button type="submit" className="ov-button primary" disabled={!ready}>
              {busy ? 'Starting…' : 'Start'}
            </button>
          )}
        </div>
      </form>
    </div>
  )
}
