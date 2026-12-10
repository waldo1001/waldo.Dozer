import { useEffect, useState } from 'react'
import type { AccountUsage } from '../../../shared/contracts'
import { USAGE_TICK_MS, panelDot } from './usageModel'
import { UiIcon } from '../icons/UiIcon'
import { shortcutLabel } from '../lib/platformKeys'
import './usage.css'

const baseTitle = (): string => `Show or hide the panel (${shortcutLabel(['primary', '\\'])})`

/** Slice 33 B6: the header's Panel button; a dot from 70 % while the panel is out of sight. Keeps its own tick so the session view does not re-render. */
export function UsagePanelButton({
  usage,
  pressed,
  panelVisible,
  onToggle
}: {
  usage: AccountUsage | null
  pressed: boolean
  panelVisible: boolean
  onToggle: () => void
}): React.JSX.Element {
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), USAGE_TICK_MS)
    return () => clearInterval(timer)
  }, [])
  const dot = panelDot(usage, panelVisible, now)
  const label = dot ? `${dot.title}. ${baseTitle()}` : baseTitle()
  return (
    <button className="ov-button ov-icon-button" aria-pressed={pressed} title={label} aria-label={label} onClick={onToggle}>
      {dot && <span className={`usage-dot tone-${dot.tone}`} aria-hidden />}
      <UiIcon name="panel" />
    </button>
  )
}
