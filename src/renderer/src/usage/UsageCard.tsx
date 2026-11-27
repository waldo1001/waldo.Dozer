import { useEffect, useState } from 'react'
import type { Account, AccountUsageStatus } from '../../../shared/contracts'
import { UiIcon } from '../icons/UiIcon'
import { api } from '../lib/api'
import { useShell } from '../shell/ShellProvider'
import { authStateOf } from '../shell/store'
import { cardBody, shouldFetch, updatedText } from './usageCardRules'
import { USAGE_TICK_MS, usageRows } from './usageModel'
import { useUsageStatus } from './useUsageStatus'
import './usage.css'

interface ViewProps {
  status: AccountUsageStatus
  nowMs: number
  onRefresh: () => void
}

/** Slice 49 B4: the pure card. Renders nothing when the meter is off. */
export function UsageCardView({ status, nowMs, onRefresh }: ViewProps): React.JSX.Element | null {
  const body = cardBody(status)
  if (body === 'none') return null
  const busy = status.kind === 'loading' || (status.kind === 'figures' && status.refreshing)
  const label = busy ? 'Refreshing…' : 'Refresh'
  return (
    <section className="card usage-card" aria-label="Usage">
      <div className="card-head">
        <h3>Usage</h3>
        <button className="button icon" onClick={onRefresh} disabled={busy} aria-label={label} title={label}>
          <UiIcon name="refresh" spin={busy} />
        </button>
      </div>
      {body === 'loading' && <p className="muted">Loading usage…</p>}
      {body === 'unavailable' && <p className="muted">This login has no plan limits.</p>}
      {body === 'failed' && <p className="muted">Usage could not be loaded.</p>}
      {status.kind === 'figures' && (
        <>
          <div className="usage-rows">
            {usageRows(status.usage, nowMs).map((row) => (
              <div className={`usage-row tone-${row.tone}`} key={row.key}>
                <div className="usage-row-top">
                  <span className="usage-row-label">{row.label}</span>
                  <span className="usage-row-value">{row.valueText}</span>
                </div>
                <div className="usage-track" role="meter" aria-label={row.label} aria-valuemin={0} aria-valuemax={100} aria-valuenow={row.fill}>
                  <div className="usage-fill" style={{ width: `${row.fill}%` }} />
                </div>
                {row.resetText && (
                  <div className="usage-reset" title={row.resetTitle}>
                    {row.resetText}
                  </div>
                )}
              </div>
            ))}
          </div>
          <p className="muted small usage-updated">{updatedText(status.usage.fetchedAt, nowMs)}</p>
          {status.lastRefreshFailed && <p className="muted small usage-updated">Refresh failed.</p>}
        </>
      )}
    </section>
  )
}

/**
 * The Usage card of an account (account screen) or of a profile's account (profile screen). Only for a logged-in account and a
 * meter that is on (P5, P7). Asks main to fetch on open, on an account change, when the login becomes `logged_in`, and when the
 * status leaves `off` (the meter switched back on); the countdown ticks without any call.
 */
export function UsageCard({ account }: { account: Account }): React.JSX.Element | null {
  const { state } = useShell()
  const status = useUsageStatus(account.id)
  const authState = authStateOf(account, state.authByAccount)
  const wantFetch = shouldFetch(authState, status)
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), USAGE_TICK_MS)
    return () => clearInterval(timer)
  }, [])
  useEffect(() => {
    if (wantFetch) void api.usage.fetch(account.id, 'open').catch(() => undefined)
  }, [account.id, wantFetch])
  if (authState !== 'logged_in' || status === null) return null
  return <UsageCardView status={status} nowMs={now} onRefresh={() => void api.usage.fetch(account.id, 'refresh').catch(() => undefined)} />
}
