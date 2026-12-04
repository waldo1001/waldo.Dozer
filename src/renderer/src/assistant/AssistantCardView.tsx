import type { AccountId } from '../../../shared/contracts'
import type { DialogAccount } from '../chats/model'
import { api } from '../lib/api'
import { ASSISTANT_CARD_NOTE, ASSISTANT_CARD_TEXT, assistantErrorText } from './model'

export interface AssistantCardViewProps {
  options: DialogAccount[]
  /** The stored account; null while none is stored. */
  accountId: AccountId | null
  error: string | null
  onChange(accountId: AccountId): void
}

/** Slice 152e (E8): the Settings card. `Not set` is only shown while no account is stored; picking it is refused (the select snaps back). */
export function AssistantCardView({ options, accountId, error, onChange }: AssistantCardViewProps): React.JSX.Element {
  return (
    <section className="card" aria-label="Claunes Assistant">
      <div className="card-head">
        <div>
          <h3>Claunes Assistant</h3>
          <p className="muted small">{ASSISTANT_CARD_TEXT}</p>
        </div>
      </div>
      <label>
        Account{' '}
        <select
          value={accountId ?? ''}
          onChange={(e) => {
            if (e.target.value !== '') onChange(e.target.value)
          }}
        >
          <option value="">Not set</option>
          {options.map((o) => (
            <option key={o.id} value={o.id}>
              {o.text}
            </option>
          ))}
        </select>
      </label>
      <p className="muted small">{ASSISTANT_CARD_NOTE}</p>
      {error && <p className="muted small">Could not save the setting: {error}</p>}
    </section>
  )
}

/** E8: stores the account; a failure is the text for the card. */
export async function saveAssistantAccount(accountId: AccountId): Promise<{ ok: true; accountId: AccountId | null } | { ok: false; error: string }> {
  try {
    const status = await api.sessions.setAssistantAccount(accountId)
    return { ok: true, accountId: status.accountId }
  } catch (e) {
    return { ok: false, error: assistantErrorText(e) }
  }
}
