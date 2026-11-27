import type { Space } from '../../../shared/contracts'
import { filterSpaces } from './model'

/**
 * Slice 102 (P1, P2, P7): the favorites of the Spaces section and the rest. `favorites` are the visible favorites whose name matches `query`,
 * by name then path; `others` is every space that is not a favorite by that rule alone (a favorite the query hides is in neither list).
 */
export function splitFavorites(spaces: readonly Space[], query: string): { favorites: Space[]; others: Space[] } {
  const isFavorite = (s: Space): boolean => s.favorite === true && !s.hidden
  const favorites = filterSpaces(spaces.filter(isFavorite), query).sort((a, b) => a.name.localeCompare(b.name) || a.path.localeCompare(b.path))
  return { favorites, others: spaces.filter((s) => !isFavorite(s)) }
}

/** The first item of the space menu (P9). */
export function favoriteMenuLabel(favorite: boolean): 'Add to favorites' | 'Remove from favorites' {
  return favorite ? 'Remove from favorites' : 'Add to favorites'
}
