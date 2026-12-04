import { useMemo, useState } from 'react'
import type { Account, AccountId, AccountStatus, OpenAssistantResult } from '../../../shared/contracts'
import { AssistantAccountDialogView, startFromDialog } from './AssistantAccountDialogView'
import { assistantAccounts, assistantErrorText, assistantPreselect } from './model'

export interface AssistantAccountDialogProps {
  accounts: Account[]
  authByAccount: Record<AccountId, AccountStatus>
  /** The account stored for the Assistant; preselected when it is still a Claude account. */
  storedAccountId: AccountId | null
  /** The banner's question, sent to the chat once it started. */
  firstMessage: string | undefined
  /** The text of a call that failed before the dialog opened. */
  initialError?: string
  onOpened(result: OpenAssistantResult): void
  /** The Log in button: the provider opens the account's login sheet and closes this dialog. */
  onLogin(accountId: AccountId): void
  onClose(): void
}

/** Slice 152e (E4): pick the Claude account the Assistant runs on, then start it. */
export function AssistantAccountDialog({ accounts, authByAccount, storedAccountId, firstMessage, initialError, onOpened, onLogin, onClose }: AssistantAccountDialogProps): React.JSX.Element {
  const options = useMemo(() => assistantAccounts(accounts, authByAccount), [accounts, authByAccount])
  const [picked, setPicked] = useState<AccountId | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(initialError ?? null)
  const accountId = picked !== null && options.some((o) => o.id === picked) ? picked : assistantPreselect(options, storedAccountId)

  function submit(): void {
    if (accountId === null) return
    setBusy(true)
    setError(null)
    startFromDialog(accountId, firstMessage).then(onOpened, (e: unknown) => {
      setError(assistantErrorText(e))
      setBusy(false)
    })
  }

  return <AssistantAccountDialogView options={options} accountId={accountId} busy={busy} error={error} onPick={setPicked} onSubmit={submit} onLogin={onLogin} onClose={onClose} />
}
