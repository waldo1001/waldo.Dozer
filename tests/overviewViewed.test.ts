import { describe, expect, it } from 'vitest'
import { getViewedSession, isViewedSession, setViewedSession, setVisibleSessions, viewedIdFor } from '../src/main/overview/viewed'
import { parseIdList } from '../src/main/sessions/validate'

describe('visible sessions (slice 21a, decision 99 P4)', () => {
  it('T1: every id of the set is viewed, others are not; viewedIdFor gives the id or null', () => {
    setVisibleSessions(['a', 'b'])
    expect([isViewedSession('a'), isViewedSession('b'), isViewedSession('c')]).toEqual([true, true, false])
    expect([viewedIdFor('a'), viewedIdFor('c')]).toEqual(['a', null])
  })

  it('T2: setViewedSession replaces the whole set; getViewedSession is the first id or null', () => {
    setVisibleSessions(['a', 'b'])
    setViewedSession('x')
    expect([isViewedSession('x'), isViewedSession('a'), isViewedSession('b')]).toEqual([true, false, false])
    expect(getViewedSession()).toBe('x')
    setViewedSession(null)
    expect([isViewedSession('x'), getViewedSession()]).toEqual([false, null])
  })

  it('T3: parseIdList accepts a list of at most 8 valid ids and throws "Invalid session ids" otherwise', () => {
    expect(parseIdList(['a', 'b'])).toEqual(['a', 'b'])
    expect(parseIdList([])).toEqual([])
    for (const bad of ['a', [1], [''], ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h', 'i'], null, ['x'.repeat(201)]]) {
      expect(() => parseIdList(bad)).toThrow('Invalid session ids')
    }
  })
})
