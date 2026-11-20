import { useState } from 'react'
import { api } from '../lib/api'
import { friendlyError } from '../shell/errors'
import { useShell } from '../shell/ShellProvider'
import type { Route } from '../shell/store'

/** P32: reopens a closed run and selects it. Returns the error text when main refused (nothing is selected then). */
export async function reopenAndSelect(sessionId: string, select: (route: Route) => void): Promise<string | null> {
  try {
    await api.schedules.reopenRun(sessionId)
  } catch (error) {
    return friendlyError(error)
  }
  select({ kind: 'session', sessionId })
  return null
}

/** B9.7: the Reopen button of a closed scheduled run in the history route. */
export function ReopenButton({ sessionId }: { sessionId: string }): React.JSX.Element {
  const { select } = useShell()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  return (
    <div className="sch-reopen">
      <button
        className="button"
        disabled={busy}
        title="Back to idle: the run opens again and you can chat about it"
        onClick={() => {
          setBusy(true)
          void reopenAndSelect(sessionId, select).then((message) => {
            setBusy(false)
            setError(message)
          })
        }}
      >
        Reopen
      </button>
      {error !== null ? <span className="form-error">{error}</span> : null}
    </div>
  )
}
