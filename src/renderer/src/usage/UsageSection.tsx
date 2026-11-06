import { useEffect, useState } from 'react'
import type { AccountUsage } from '../../../shared/contracts'
import { useUsageFold } from './usageFold'
import { USAGE_TICK_MS, displayPercent, figures, highestWindow, usageLabel, usageRows, usageTone } from './usageModel'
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
        <div className="usage-rows">
          {usageRows(usage, nowMs).map((row) => (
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
