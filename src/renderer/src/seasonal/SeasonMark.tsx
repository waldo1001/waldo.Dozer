import { useSyncExternalStore } from 'react'
import type { SeasonalPackId } from '../../../shared/seasonal'
import { SEASON_ART } from './packs'
import { currentSeason, onSeasonChange } from './runtime'

/** The Claunes mark of `resources/icon.svg` at 22 px: the rounded square and its three arcs. Art colours are attributes, not CSS. */
function ClaunesMark(): React.JSX.Element {
  return (
    <svg className="season-mark-logo" viewBox="100 100 824 824" width="22" height="22">
      <defs>
        <linearGradient id="season-mark-bg" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#2b2a33" />
          <stop offset="1" stopColor="#15141a" />
        </linearGradient>
      </defs>
      <rect x="100" y="100" width="824" height="824" rx="185" fill="url(#season-mark-bg)" />
      <g fill="none" strokeWidth="104">
        <path stroke="#d97757" d="M656.7 333.3 A230 230 0 0 0 367.3 333.3" />
        <path stroke="#3f8f8b" d="M333.3 367.3 A230 230 0 0 0 333.3 656.7" />
        <path stroke="#4f7cac" d="M367.3 690.7 A230 230 0 0 0 656.7 690.7" />
      </g>
    </svg>
  )
}

/** Slice 165a B5: the pack's mark in the sidebar strip. Nothing without a pack (P9). */
export function SeasonMarkView({ pack }: { pack: SeasonalPackId | null }): React.JSX.Element | null {
  const art = pack ? SEASON_ART[pack] : undefined
  if (!art) return null
  return (
    <div className="season-mark" aria-hidden="true">
      <ClaunesMark />
      <art.MarkObject />
    </div>
  )
}

export function SeasonMark(): React.JSX.Element | null {
  const pack = useSyncExternalStore(onSeasonChange, currentSeason, () => null)
  return <SeasonMarkView pack={pack} />
}
