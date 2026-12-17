import { useState } from 'react'
import type { Account, AccountProvider } from '../../../shared/contracts'
import { api } from '../lib/api'
import { friendlyError } from '../shell/errors'
import { Sheet } from '../shell/Sheet'
import { useShell } from '../shell/ShellProvider'
import { ACCOUNT_LABEL_MAX, validateAccountLabel } from './labels'
import { isCodexAccount, isCopilotAccount, isLocalAccount } from '../../../shared/provider'
import { CodexLoginSheet } from './CodexLoginSheet'
import { CopilotLoginSheet } from './CopilotLoginSheet'
import { LoginSheet } from './LoginSheet'
import { CODEX_TYPE_HINT, COPILOT_TYPE_HINT, LOCAL_TYPE_HINT, PROVIDER_CHOICES } from './provider'
import { LocalAddForm } from './LocalAddForm'
import './provider.css'

/** The label, and the type when it creates an account (decision 645). Creates the account, or renames one. The login is a separate step (decision 17). */
function LabelForm({ account, submitLabel, onDone, onCancel }: { account?: Account; submitLabel: string; onDone(saved: Account): void; onCancel(): void }): React.JSX.Element {
  const { state, refresh } = useShell()
  const [label, setLabel] = useState(account?.label ?? '')
  const [provider, setProvider] = useState<AccountProvider>('claude')
  const [touched, setTouched] = useState(false)
  const [saving, setSaving] = useState(false)
  const [failure, setFailure] = useState<string | null>(null)
  const problem = validateAccountLabel(label, state.accounts, account?.id ?? null)

  async function submit(event: React.FormEvent): Promise<void> {
    event.preventDefault()
    setTouched(true)
    if (problem || saving) return
    setSaving(true)
    setFailure(null)
    try {
      const saved = account ? await api.accounts.update(account.id, { label: label.trim() }) : await api.accounts.create({ label: label.trim(), provider })
      await refresh()
      onDone(saved)
    } catch (error) {
      setFailure(friendlyError(error))
      setSaving(false)
    }
  }

  const typeChoices = account ? null : (
    <fieldset className="field provider-types">
      <legend className="label">Type</legend>
      {PROVIDER_CHOICES.map((choice) => (
        <label key={choice.value} className="check">
          <input type="radio" name="account-type" value={choice.value} checked={provider === choice.value} onChange={() => setProvider(choice.value)} />
          {choice.text}
        </label>
      ))}
      {provider === 'codex' ? <span className="hint">{CODEX_TYPE_HINT}</span> : null}
      {provider === 'copilot' ? <span className="hint">{COPILOT_TYPE_HINT}</span> : null}
      {provider === 'local' ? <span className="hint">{LOCAL_TYPE_HINT}</span> : null}
    </fieldset>
  )

  // Slice 186c (B9.2, B9.4): a local model account has no Label (its label comes from the model and the host) and no login: its own fields create it.
  if (!account && provider === 'local') {
    return (
      <div className="form">
        {typeChoices}
        <LocalAddForm
          onCancel={onCancel}
          onDone={(created) => {
            void refresh().then(() => {
              const first = created[0]
              if (first) onDone(first)
            })
          }}
        />
      </div>
    )
  }

  return (
    <form className="form" onSubmit={(e) => void submit(e)} noValidate>
      {typeChoices}
      <label className="field">
        <span className="label">Label</span>
        <input value={label} onChange={(e) => setLabel(e.target.value)} autoFocus placeholder="Work, Personal, Client X" maxLength={ACCOUNT_LABEL_MAX + 20} />
        <span className="hint">What you call this login. It shows next to every profile that uses it.</span>
        {touched && problem ? <span className="field-error">{problem}</span> : null}
      </label>
      {failure ? (
        <p className="form-error" role="alert">
          {failure}
        </p>
      ) : null}
      <div className="form-actions">
        <button type="button" className="button" onClick={onCancel} disabled={saving}>
          Cancel
        </button>
        <button type="submit" className="button primary" disabled={saving}>
          {saving ? 'Saving…' : submitLabel}
        </button>
      </div>
    </form>
  )
}

/** The "+" of the Accounts section and the onboarding card. Rendered once by the shell. */
export function AddAccountSheet(): React.JSX.Element | null {
  const { addAccount, closeAddAccount, select, openLogin } = useShell()
  if (!addAccount) return null
  return (
    <Sheet title="Add account" onClose={closeAddAccount}>
      <LabelForm
        submitLabel={addAccount.thenLogin ? 'Add and log in' : 'Add account'}
        onCancel={closeAddAccount}
        onDone={(saved) => {
          const { thenLogin } = addAccount
          closeAddAccount()
          select({ kind: 'account', accountId: saved.id })
          if (thenLogin && !isLocalAccount(saved)) openLogin(saved.id) // a local model account has no login (slice 186c)
        }}
      />
    </Sheet>
  )
}

export function RenameAccountSheet({ account, onClose }: { account: Account; onClose(): void }): React.JSX.Element {
  return (
    <Sheet title={`Rename ${account.label}`} onClose={onClose}>
      <LabelForm account={account} submitLabel="Save" onDone={onClose} onCancel={onClose} />
    </Sheet>
  )
}

/** Shown once by the shell: the login sheet of whichever account asked for it. */
export function LoginHost(): React.JSX.Element | null {
  const { loginFor, accountById, closeLogin } = useShell()
  const account = accountById(loginFor)
  if (!account || isLocalAccount(account)) return null // a local model account has no login sheet (slice 186c, B9.4)
  if (isCopilotAccount(account)) return <CopilotLoginSheet key={account.id} account={account} onClose={closeLogin} />
  return isCodexAccount(account) ? <CodexLoginSheet key={account.id} account={account} onClose={closeLogin} /> : <LoginSheet key={account.id} account={account} onClose={closeLogin} />
}
