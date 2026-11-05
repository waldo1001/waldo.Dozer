import { useEffect, useState } from 'react'
import type { AccountUsage } from '../../../shared/contracts'
import { USAGE_TICK_MS, bandItems } from './usageBand'

/** Slice 27: the plan limits of the session's account above the composer. The countdown ticks here; no call on a tick. */
export function UsageBand({ usage }: { usage: AccountUsage }): React.JSX.Element {
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), USAGE_TICK_MS)
    return () => clearInterval(timer)
  }, [])
  return (
    <div className="usage-band" role="status" aria-label="Usage limits">
      {bandItems(usage, now).map((item) => (
        <span className="usage-item" key={item.key}>
          <span className="usage-label">{item.label}</span> <span className={`usage-bar tone-${item.tone}`}>{item.bar}</span> <span className="usage-pct">{item.percentText}</span>
          {item.reset && <span className="usage-reset"> ↻{item.reset}</span>}
        </span>
      ))}
    </div>
  )
}
