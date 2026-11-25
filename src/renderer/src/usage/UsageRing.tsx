import type { UsageWindow } from '../../../shared/contracts'
import { displayPercent, ringDash, ringTitle, shortResetText, usageLabel, usageTone } from './usageModel'

/** Slice 60 B14: one limit as a ring. The label sits in the ring, the percent and the short reset under it. Pure, no api. */
export function UsageRing({ window, nowMs, titleSuffix }: { window: UsageWindow; nowMs: number; titleSuffix?: string }): React.JSX.Element {
  const tone = usageTone(window.percent)
  const fill = Math.max(0, Math.min(100, window.percent))
  const reset = shortResetText(window.resetsAt, nowMs)
  return (
    <div className={`usage-ring-item tone-${tone}`} title={titleSuffix === undefined ? ringTitle(window) : `${ringTitle(window)}\n${titleSuffix}`}>
      <div className="usage-ring-box">
        <svg className="usage-ring" width="44" height="44" viewBox="0 0 44 44" role="meter" aria-label={usageLabel(window)} aria-valuemin={0} aria-valuemax={100} aria-valuenow={fill}>
          <circle className="usage-ring-track" cx="22" cy="22" r="20" strokeWidth="4" fill="none" />
          {fill > 0 && (
            <circle className="usage-ring-arc" cx="22" cy="22" r="20" strokeWidth="4" fill="none" strokeLinecap="round" strokeDasharray={ringDash(fill)} transform="rotate(-90 22 22)" />
          )}
        </svg>
        <span className="usage-ring-label">{window.label}</span>
      </div>
      <span className="usage-ring-pct">{`${displayPercent(window.percent)}%`}</span>
      {reset !== null && <span className="usage-ring-reset">{reset}</span>}
    </div>
  )
}
