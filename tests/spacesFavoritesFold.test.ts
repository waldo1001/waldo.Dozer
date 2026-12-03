import { describe, expect, it } from 'vitest'
import type { SessionSummary, Space } from '../src/shared/contracts'
import {
  FAVORITES_FOLD_KEY,
  favoritesLabel,
  favoritesTitle,
  foldFavorites,
  parseFavoritesFolded,
  serializeFavoritesFolded
} from '../src/renderer/src/spaces/favorites'

// Slice 145: the fold model of the Favorites group (decisions 1612-1621).
const space = (path: string, active: SessionSummary[] = []): Space =>
  ({ path, name: path.slice(1), lastActivityAt: '', lastProfileId: null, defaultProfileId: null, active, done: [], historyCount: 0, hidden: false, favorite: true }) as Space
const summary = { id: 's1' } as unknown as SessionSummary
const base = { folded: true, query: '', keepPath: null as string | null, alsoOpen: new Set<string>() }
const paths = (l: Space[]): string[] => l.map((s) => s.path)

describe('foldFavorites', () => {
  const a = space('/a')
  const b = space('/b')
  const c = space('/c')

  it('open: every favorite shows', () => {
    const r = foldFavorites([a, b], { ...base, folded: false })
    expect(paths(r.shown)).toEqual(['/a', '/b'])
    expect(r.folded).toBe(0)
  })

  it('folded, none open: nothing shows, all are counted', () => {
    const r = foldFavorites([a, b], base)
    expect(r.shown).toEqual([])
    expect(r.folded).toBe(2)
  })

  it('folded, local session: that favorite stays', () => {
    const r = foldFavorites([space('/a', [summary]), b], base)
    expect(paths(r.shown)).toEqual(['/a'])
    expect(r.folded).toBe(1)
  })

  it('folded, remote chat: that favorite stays', () => {
    const r = foldFavorites([a, b], { ...base, alsoOpen: new Set(['/b']) })
    expect(paths(r.shown)).toEqual(['/b'])
    expect(r.folded).toBe(1)
  })

  it('folded, selected: the space being looked at stays', () => {
    const r = foldFavorites([a, b, c], { ...base, keepPath: '/c' })
    expect(paths(r.shown)).toEqual(['/c'])
    expect(r.folded).toBe(2)
  })

  it('folded, order kept', () => {
    const r = foldFavorites([space('/a', [summary]), b, space('/c', [summary])], base)
    expect(paths(r.shown)).toEqual(['/a', '/c'])
  })

  it('folded, filter text: the fold is ignored; blank text is no filter', () => {
    const r = foldFavorites([a, b], { ...base, query: 'x' })
    expect(paths(r.shown)).toEqual(['/a', '/b'])
    expect(r.folded).toBe(0)
    const blank = foldFavorites([a, b], { ...base, query: '  ' })
    expect(blank.shown).toEqual([])
    expect(blank.folded).toBe(2)
  })
})

describe('favoritesLabel and favoritesTitle', () => {
  it('label', () => {
    expect(favoritesLabel(false, 3)).toBe('Favorites')
    expect(favoritesLabel(true, 5)).toBe('Favorites (5)')
    expect(favoritesLabel(true, 0)).toBe('Favorites')
  })
  it('title', () => {
    expect(favoritesTitle(true, 1)).toBe('1 favorite folded')
    expect(favoritesTitle(true, 5)).toBe('5 favorites folded')
    expect(favoritesTitle(true, 0)).toBeUndefined()
    expect(favoritesTitle(false, 5)).toBeUndefined()
  })
})

describe('remembered fold', () => {
  it('parses and serializes', () => {
    expect(parseFavoritesFolded(null)).toBe(false)
    expect(parseFavoritesFolded('1')).toBe(true)
    for (const v of ['0', 'true', '']) expect(parseFavoritesFolded(v)).toBe(false)
    expect(serializeFavoritesFolded(true)).toBe('1')
    expect(serializeFavoritesFolded(false)).toBe('0')
  })
  it('the key', () => {
    expect(FAVORITES_FOLD_KEY).toBe('claunes.sidebar.favoritesFolded')
  })
})
