import type { AccountUsageStatus } from '../../../shared/contracts'
import { rowTitleSuffix, rowUsageBody } from './rowUsageRules'
import { UsageRing } from './UsageRing'
import './usage.css'

/** Slice 108 B2: the small rings of one account inside its Settings row. Pure; the row button handles the click (P8). */
export function AccountRowUsage({ status, nowMs }: { status: AccountUsageStatus | null; nowMs: number }): React.JSX.Element | null {
  const body = rowUsageBody(status)
  if (body === 'none' || status === null) return null
  return (
    <span className="account-row-usage">
      {body === 'loading' && <span className="muted small">Loading…</span>}
      {body === 'unavailable' && <span className="muted small">No plan limits</span>}
      {body === 'failed' && <span className="muted small">Usage unavailable</span>}
      {body === 'figures' && status.kind === 'figures' && status.usage.windows.map((w) => <UsageRing key={w.key} window={w} nowMs={nowMs} titleSuffix={rowTitleSuffix(status, nowMs)} />)}
    </span>
  )
}
