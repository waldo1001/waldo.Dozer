import { useState } from 'react'
import type { Account } from '../../../shared/contracts'
import { NESTED_MAX_OPEN } from '../../../shared/nestedSessions'
import { friendlyError } from '../shell/errors'
import { ProviderTag } from './ProviderTag'

/** Slice 100 (B8, P8), slice 121c (B13.5): the hint above the switch; the 5 is `NESTED_MAX_OPEN`. */
export const NEST_SWITCH_HINT = `Sessions on this account can start up to ${NESTED_MAX_OPEN} nested sessions each, and send messages to other sessions on this account, without a card. Off, a card asks first, which stops a prompt injection from starting or steering sessions on this subscription. A start on or a message to another account on this computer asks, unless that account ticked this one under From other accounts. With this on, messages and starts on a connected computer go without a card, on any account there.`

/** Slice 262c (B6.2): the hint above the list "From other accounts". */
export const OTHER_ACCOUNTS_HINT = 'Sessions of an account ticked here can start sessions on this account and message its sessions without a card. They run on this subscription. Unticked, a card asks first.'

/** B6.3: every account but this one and the deleted ones, every provider, by label (case-insensitive), ties by id. */
export function otherAccounts(accounts: readonly Account[], ownId: string): Account[] {
  return accounts
    .filter((a) => a.id !== ownId && !a.deletedAt)
    .sort((a, b) => a.label.localeCompare(b.label, undefined, { sensitivity: 'base' }) || a.id.localeCompare(b.id))
}

interface ViewProps {
  account: Pick<Account, 'id' | 'nestWithoutAsking' | 'allowedFromAccounts'>
  /** The accounts to list under "From other accounts"; this account and deleted ones are left out. */
  others: readonly Account[]
  /** True while a call runs: every checkbox is disabled. */
  busy: boolean
  error: string | null
  onToggle(on: boolean): void
  /** Ticks or unticks one account of the list. */
  onAllowFrom(fromId: string, on: boolean): void
}

/** The pure card: the switch "Start and message sessions without asking" of one account, and the accounts allowed to skip the card. */
export function NestedSessionsCardView({ account, others, busy, error, onToggle, onAllowFrom }: ViewProps): React.JSX.Element {
  const listed = otherAccounts(others, account.id)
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
      <h4>From other accounts</h4>
      <p className="muted small">{OTHER_ACCOUNTS_HINT}</p>
      {listed.length === 0 ? <p className="muted small">There is no other account.</p> : null}
      {listed.map((other) => (
        <div key={other.id}>
          <label>
            <input type="checkbox" disabled={busy} checked={account.allowedFromAccounts?.includes(other.id) === true} onChange={(e) => onAllowFrom(other.id, e.target.checked)} /> {other.label}
            <ProviderTag account={other} />
          </label>
        </div>
      ))}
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

/** Slice 262c (B6.4): ticks or unticks one account and refreshes the screen's accounts; resolves to the error text to show, or null. */
export async function applyAllowFrom(
  accountId: string,
  fromId: string,
  on: boolean,
  set: (id: string, fromId: string, on: boolean) => Promise<unknown>,
  refresh: () => Promise<unknown>
): Promise<string | null> {
  try {
    await set(accountId, fromId, on)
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
  /** Every account of the shell; the card lists the others. */
  others: readonly Account[]
  /** `api.accounts.setAllowedFrom`. */
  setAllowedFrom: (id: string, fromId: string, on: boolean) => Promise<unknown>
  /** The shell's refresh, to show the stored value again. */
  refresh: () => Promise<unknown>
}

export function NestedSessionsCard({ account, set, others, setAllowedFrom, refresh }: CardProps): React.JSX.Element {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  async function toggle(on: boolean): Promise<void> {
    setBusy(true)
    setError(null)
    setError(await applyNestSwitch(account.id, on, set, refresh))
    setBusy(false)
  }

  async function allowFrom(fromId: string, on: boolean): Promise<void> {
    setBusy(true)
    setError(null)
    setError(await applyAllowFrom(account.id, fromId, on, setAllowedFrom, refresh))
    setBusy(false)
  }

  return <NestedSessionsCardView account={account} others={others} busy={busy} error={error} onToggle={(on) => void toggle(on)} onAllowFrom={(fromId, on) => void allowFrom(fromId, on)} />
}
