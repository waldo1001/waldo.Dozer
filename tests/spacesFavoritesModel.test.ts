import { describe, expect, it } from 'vitest'
import { favoriteMenuLabel, splitFavorites } from '../src/renderer/src/spaces/favorites'
import { visibleSpaces } from '../src/renderer/src/spaces/model'
import type { Space } from '../src/shared/contracts'
import { summary } from './overviewHelpers'

function space(name: string, over: Partial<Space> = {}): Space {
  return { path: `/w/${name}`, name, lastActivityAt: '2026-11-01T00:00:00.000Z', lastProfileId: null, defaultProfileId: null, active: [], done: [], historyCount: 0, hidden: false, favorite: false, ...over }
}
const fav = (name: string, over: Partial<Space> = {}): Space => space(name, { favorite: true, ...over })
const names = (list: Space[]): string[] => list.map((s) => s.name)

describe('splitFavorites', () => {
  it('sorts the favorites by name and leaves the rest', () => {
    const { favorites, others } = splitFavorites([fav('b'), fav('a'), space('c')], '')
    expect(names(favorites)).toEqual(['a', 'b'])
    expect(names(others)).toEqual(['c'])
  })

  it('same name: ordered by path', () => {
    const { favorites } = splitFavorites([fav('app', { path: '/y/app' }), fav('app', { path: '/x/app' })], '')
    expect(favorites.map((s) => s.path)).toEqual(['/x/app', '/y/app'])
  })

  it('a hidden favorite is not in favorites but stays in others', () => {
    const { favorites, others } = splitFavorites([fav('a', { hidden: true })], '')
    expect(favorites).toEqual([])
    expect(names(others)).toEqual(['a'])
  })

  it('the name query applies to favorites; a failing favorite is in neither list', () => {
    const { favorites, others } = splitFavorites([fav('alpha'), fav('beta'), space('gamma-al')], 'AL')
    expect(names(favorites)).toEqual(['alpha'])
    expect(names(others)).toEqual(['gamma-al'])
  })

  it('Show all (n) counts only non-favorites; a favorite is never in shown', () => {
    const a = fav('a')
    const b = space('b', { active: [summary({ id: 's1' })] })
    const c = space('c')
    const { favorites, others } = splitFavorites([a, b, c], '')
    const { shown, more } = visibleSpaces(others, { query: '', showAll: false, keepPath: null })
    expect(names(favorites)).toEqual(['a'])
    expect(names(shown)).toEqual(['b'])
    expect(more).toBe(1)
  })

  it('a selected favorite is only in favorites', () => {
    const a = fav('a')
    const { favorites, others } = splitFavorites([a, space('b', { active: [summary({ id: 's1' })] }), space('c')], '')
    const { shown, more } = visibleSpaces(others, { query: '', showAll: false, keepPath: a.path })
    expect(names(favorites)).toEqual(['a'])
    expect(names(shown)).toEqual(['b'])
    expect(more).toBe(1)
  })
})

describe('favoriteMenuLabel', () => {
  it('names the action', () => {
    expect(favoriteMenuLabel(false)).toBe('Add to favorites')
    expect(favoriteMenuLabel(true)).toBe('Remove from favorites')
  })
})
