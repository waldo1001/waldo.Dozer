import { useSyncExternalStore } from 'react'
import { PACK_GREETINGS, isGreetingDay, type SeasonalPackId } from '../../../shared/seasonal'
import { currentGreeting, onSeasonChange } from './runtime'

/**
 * Slice 165a B10: the line above each Home heading on a greeting day. With `pack` (and `date`) given it is a pure view of that day;
 * without, it follows the runtime, which also switches at midnight inside one pack (24 Dec of Christmas).
 */
export function SeasonGreeting({ pack, date }: { pack?: SeasonalPackId | null; date?: Date }): React.JSX.Element | null {
  const live = useSyncExternalStore(onSeasonChange, currentGreeting, () => null)
  const text = pack === undefined ? live : pack && isGreetingDay(pack, date ?? new Date()) ? PACK_GREETINGS[pack] : null
  return text ? <p className="season-greeting">{text}</p> : null
}
