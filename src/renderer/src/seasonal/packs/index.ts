import type { SeasonalPackId } from '../../../../shared/seasonal'
import { SEASONAL_PACK_IDS } from '../../../../shared/seasonal'
import type { CanvasBackdropSpec } from '../../theme/backdrops/canvasLoop'
import { christmas } from './christmas'
import { easter } from './easter'
import { halloween } from './halloween'
import { newyear } from './newyear'
import { sinterklaas } from './sinterklaas'

/** Slice 165a B4: what a pack brings. Colours live here (TSX attributes, canvas code), never in a CSS file. */
export interface PackArt {
  /** The object on the mark, an inline SVG positioned against the 22 px mark (mockup values). */
  MarkObject: () => React.JSX.Element
  /** The sidebar edge: lights with their bulb colours, the spider thread, or nothing. */
  edge: { kind: 'lights'; colors: string[] } | { kind: 'thread' } | null
  backdrop: CanvasBackdropSpec<unknown> | null
  /** A data URL of an SVG without any colour (a mask), 24 x 24. */
  symbolMask: string
  /** The symbol's motion: CSS animation name in seasonal.css. */
  symbolMotion: 'season-spin' | 'season-pulse' | 'season-wobble' | 'season-bob'
  snowCap: boolean
}

/** B3.4: a pack without art does not exist for the app. 165a registered christmas, 165b newyear, 165d the other three: all five now. */
export const SEASON_ART: Partial<Record<SeasonalPackId, PackArt>> = {
  christmas,
  easter,
  halloween,
  newyear,
  sinterklaas
}

/** The ids that have art, in calendar order. */
export function availablePacks(): SeasonalPackId[] {
  return SEASONAL_PACK_IDS.filter((id) => SEASON_ART[id] !== undefined)
}
