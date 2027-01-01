import { useState } from 'react'
import type { Account } from '../../../shared/contracts'
import { NESTED_MAX_OPEN } from '../../../shared/nestedSessions'
import { friendlyError } from '../shell/errors'

/** Slice 100 (B8, P8), slice 121c (B13.5): the hint above the switch; the 5 is `NESTED_MAX_OPEN`. */
export const NEST_SWITCH_HINT = `Sessions on this account can start up to ${NESTED_MAX_OPEN} nested sessions each, and send messages to other sessions on this account, without a card. Off, a card asks first, which stops a prompt injection from starting or steering sessions on this subscription. A message to another account on this computer always asks. With this on, messages and starts on a connected computer go without a card, on any account there.`

interface ViewProps {
  account: Pick<Account, 'nestWithoutAsking'>
  /** True while the call runs: the checkbox is disabled. */
  busy: boolean
  error: string | null
  onToggle(on: boolean): void
}

/** The pure card: the switch "Start and message sessions without asking" of one account. */
export function NestedSessionsCardView({ account, busy, error, onToggle }: ViewProps): React.JSX.Element {
  return (
    <section className="card" aria-label="Nested sessions">
      <div className="card-head">
        <div>
          <h3>Nested sessions</h3>
          <p className="muted small">{NEST_SWITCH_HINT}</p>
        </div>
      </div>
      <label>
        <input type="checkbox" disabled={busy} checked={account.nestWithoutAsking === true} onChange={(e) => onToggle(e.target.checked)} /> Start and message sessions without asking
      </label>
      {error ? (
        <p className="form-error" role="alert">
          {error}
        </p>
      ) : null}
    </section>
  )
}

/** Turns the switch and refreshes the screen's accounts; resolves to the error text to show, or null. */
export async function applyNestSwitch(
  accountId: string,
  on: boolean,
  set: (id: string, on: boolean) => Promise<unknown>,
  refresh: () => Promise<unknown>
): Promise<string | null> {
  try {
    await set(accountId, on)
    await refresh()
    return null
  } catch (e) {
    return friendlyError(e)
  }
}

interface CardProps {
  account: Account
  /** `api.accounts.setNestWithoutAsking`, passed in by the account screen so this file stays free of the window bridge. */
  set: (id: string, on: boolean) => Promise<unknown>
  /** The shell's refresh, to show the stored value again. */
  refresh: () => Promise<unknown>
}

export function NestedSessionsCard({ account, set, refresh }: CardProps): React.JSX.Element {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  async function toggle(on: boolean): Promise<void> {
    setBusy(true)
    setError(null)
    setError(await applyNestSwitch(account.id, on, set, refresh))
    setBusy(false)
  }

  return <NestedSessionsCardView account={account} busy={busy} error={error} onToggle={(on) => void toggle(on)} />
}
