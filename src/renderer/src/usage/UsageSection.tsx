import { useEffect, useState } from 'react'
import type { AccountUsage } from '../../../shared/contracts'
import { useUsageFold } from './usageFold'
import { UsageRing } from './UsageRing'
import { USAGE_TICK_MS, displayPercent, figures, highestWindow, usageLabel, usageTone } from './usageModel'
import './usage.css'

interface ViewProps {
  usage: AccountUsage
  accountLabel: string
  folded: boolean
  onToggle: (folded: boolean) => void
  nowMs: number
}

/** Slice 33 B4: the pure block. */
export function UsageSectionView({ usage, accountLabel, folded, onToggle, nowMs }: ViewProps): React.JSX.Element {
  const top = highestWindow(usage)
  const tone = top ? usageTone(top.percent) : 'calm'
  return (
    <section className="usage-section" aria-label="Usage limits">
      <button className="usage-head" aria-expanded={!folded} onClick={() => onToggle(!folded)}>
        <span className="usage-caret" aria-hidden>
          {folded ? '▸' : '▾'}
        </span>
        <span className="usage-title">Usage</span>
        {folded ? (
          <span className="usage-summary">
            {tone !== 'calm' && <span className={`usage-dot tone-${tone}`} aria-hidden />}
            {top ? `${usageLabel(top)} ${displayPercent(top.percent)}%` : ''}
          </span>
        ) : (
          <span className="usage-account" title={accountLabel}>
            {accountLabel}
          </span>
        )}
      </button>
      {!folded && (
        <div className="usage-rings">
          {usage.windows.map((w) => (
            <UsageRing key={w.key} window={w} nowMs={nowMs} />
          ))}
        </div>
      )}
    </section>
  )
}

/** The block at the bottom of the right panel. Renders nothing without figures (P6). The countdown ticks here; no call on a tick. */
export function UsageSection({ usage, accountLabel }: { usage: AccountUsage | null; accountLabel: string }): React.JSX.Element | null {
  const [now, setNow] = useState(() => Date.now())
  const [folded, setFolded] = useUsageFold()
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), USAGE_TICK_MS)
    return () => clearInterval(timer)
  }, [])
  const f = figures(usage)
  if (f === null) return null
  return <UsageSectionView usage={f} accountLabel={accountLabel} folded={folded} onToggle={setFolded} nowMs={now} />
}
