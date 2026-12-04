import { useEffect, useMemo, useState } from 'react'
import type { AccountId } from '../../../shared/contracts'
import { api } from '../lib/api'
import { useShell } from '../shell/ShellProvider'
import { AssistantCardView, saveAssistantAccount } from './AssistantCardView'
import { assistantAccounts } from './model'

/** Slice 152e (E8): the Claunes Assistant card of Settings, after the message suggestions. */
export function AssistantCard(): React.JSX.Element {
  const { state } = useShell()
  const options = useMemo(() => assistantAccounts(state.accounts, state.authByAccount), [state.accounts, state.authByAccount])
  const [accountId, setAccountId] = useState<AccountId | null>(null)
  const [error, setError] = useState<string | null>(null)
  useEffect(() => {
    let current = true
    void api.sessions
      .assistantStatus()
      .then((status) => {
        if (current) setAccountId(status.accountId)
      })
      .catch(() => undefined)
    return () => {
      current = false
    }
  }, [])
  const change = (next: AccountId): void => {
    setError(null)
    void saveAssistantAccount(next).then((result) => {
      if (result.ok) setAccountId(result.accountId)
      else setError(result.error)
    })
  }
  return <AssistantCardView options={options} accountId={options.some((o) => o.id === accountId) ? accountId : null} error={error} onChange={change} />
}
