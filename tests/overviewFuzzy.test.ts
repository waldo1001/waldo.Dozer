import { describe, expect, it } from 'vitest'
import { fuzzyScore, rankByQuery } from '../src/renderer/src/overview/fuzzy'

describe('fuzzyScore', () => {
  it('matches subsequences case-insensitively and rejects non-subsequences', () => {
    expect(fuzzyScore('fxb', 'Fix the build')).toBeGreaterThan(0)
    expect(fuzzyScore('FIX', 'fix the build')).toBeGreaterThan(0)
    expect(fuzzyScore('xyz', 'Fix the build')).toBe(0)
    expect(fuzzyScore('build fix', 'fix the build')).toBe(0)
  })

  it('scores a prefix above a word-start match above scattered letters', () => {
    const prefix = fuzzyScore('fix', 'Fix the build')
    const wordStart = fuzzyScore('fix', 'Please fix it')
    const scattered = fuzzyScore('fix', 'f-i-x scattered')
    const loose = fuzzyScore('fix', 'fabulous index')
    expect(prefix).toBeGreaterThan(wordStart)
    expect(wordStart).toBeGreaterThan(loose)
    expect(scattered).toBeGreaterThan(0)
  })

  it('prefers a shorter target when the match is equal', () => {
    expect(fuzzyScore('api', 'api')).toBeGreaterThan(fuzzyScore('api', 'api gateway refactor'))
  })

  it('treats an empty query as a match of everything', () => {
    expect(fuzzyScore('', 'anything')).toBeGreaterThan(0)
  })
})

describe('rankByQuery', () => {
  const items = [
    { id: 1, fields: ['Fix the build', 'alpha', 'Test-D'] },
    { id: 2, fields: ['Write docs', 'beta-api', 'Test-I'] },
    { id: 3, fields: ['Refactor', 'gamma', 'Test-D'] }
  ]
  const fields = (item: (typeof items)[number]): string[] => item.fields

  it('returns everything in the original order for an empty query', () => {
    expect(rankByQuery('  ', items, fields).map((i) => i.id)).toEqual([1, 2, 3])
  })

  it('searches title, project and profile, best match first, dropping non-matches', () => {
    expect(rankByQuery('api', items, fields).map((i) => i.id)).toEqual([2])
    expect(rankByQuery('test-d', items, fields).map((i) => i.id)).toEqual([1, 3])
    expect(rankByQuery('zzz', items, fields)).toEqual([])
  })

  it('ranks a title hit above a weaker hit elsewhere', () => {
    const ranked = rankByQuery('ref', [{ id: 'a', fields: ['Something else', 'refactor-tool', 'p'] }, { id: 'b', fields: ['Refactor', 'x', 'p'] }], (i) => i.fields)
    expect(ranked.map((i) => i.id)).toEqual(['b', 'a'])
  })
})
