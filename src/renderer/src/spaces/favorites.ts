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

/** Slice 145 (P4): where the fold of the Favorites group is remembered (renderer localStorage, nothing else). */
export const FAVORITES_FOLD_KEY = 'claunes.sidebar.favoritesFolded'

/**
 * Slice 145 (P2, P3): folded, only the favorites in view stay: an open session on this Mac, a chat of another Mac (`alsoOpen`), or the space
 * being looked at (`keepPath`), the same rule as `visibleSpaces`. A filter with text ignores the fold. The input order is kept.
 */
export function foldFavorites(
  favorites: readonly Space[],
  o: { folded: boolean; query: string; keepPath: string | null; alsoOpen: ReadonlySet<string> }
): { shown: Space[]; folded: number } {
  if (!o.folded || o.query.trim() !== '') return { shown: [...favorites], folded: 0 }
  const shown = favorites.filter((s) => s.active.length > 0 || o.alsoOpen.has(s.path) || s.path === o.keepPath)
  return { shown, folded: favorites.length - shown.length }
}

/** Slice 145 (P6, P7): `Favorites (5)` while folded with 5 folded away, else `Favorites`. */
export function favoritesLabel(folded: boolean, n: number): string {
  return folded && n > 0 ? `Favorites (${n})` : 'Favorites'
}

/** Slice 145 (P8): the tooltip only while something is folded away. */
export function favoritesTitle(folded: boolean, n: number): string | undefined {
  if (!folded) return undefined
  if (n === 1) return '1 favorite folded'
  return n > 1 ? `${n} favorites folded` : undefined
}

export function parseFavoritesFolded(stored: string | null): boolean {
  return stored === '1'
}

export function serializeFavoritesFolded(folded: boolean): '1' | '0' {
  return folded ? '1' : '0'
}
