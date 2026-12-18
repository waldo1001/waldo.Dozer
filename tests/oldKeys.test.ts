import { describe, expect, it } from 'vitest'
import { adoptOldKeys } from '../src/renderer/src/shell/oldKeys'

/** A Storage stand-in with insertion order, like localStorage. */
function fakeStorage(initial: Record<string, string>) {
  const map = new Map(Object.entries(initial))
  return {
    map,
    get length() {
      return map.size
    },
    key: (i: number) => [...map.keys()][i] ?? null,
    getItem: (k: string) => map.get(k) ?? null,
    setItem: (k: string, v: string) => void map.set(k, v)
  }
}

describe('adoptOldKeys (slice 190c)', () => {
  it('copies claunes.panel to dozer.panel when dozer.panel is missing, and keeps the old key', () => {
    const s = fakeStorage({ 'claunes.panel': '{"open":true}' })
    expect(adoptOldKeys(s)).toBe(1)
    expect(s.map.get('dozer.panel')).toBe('{"open":true}')
    expect(s.map.get('claunes.panel')).toBe('{"open":true}')
  })

  it('does not overwrite a dozer key that exists', () => {
    const s = fakeStorage({ 'claunes.panel': 'old', 'dozer.panel': 'new' })
    expect(adoptOldKeys(s)).toBe(0)
    expect(s.map.get('dozer.panel')).toBe('new')
  })

  it('copies every claunes.* key and nothing else, and counts what it copied', () => {
    const s = fakeStorage({ 'claunes.a': '1', 'claunes.b.c': '2', 'dozer.b.c': 'x', other: '3', 'xclaunes.d': '4' })
    expect(adoptOldKeys(s)).toBe(1)
    expect([...s.map.keys()].sort()).toEqual(['claunes.a', 'claunes.b.c', 'dozer.a', 'dozer.b.c', 'other', 'xclaunes.d'])
  })

  it('a second call copies nothing', () => {
    const s = fakeStorage({ 'claunes.a': '1' })
    adoptOldKeys(s)
    expect(adoptOldKeys(s)).toBe(0)
  })

  it('does not copy a key whose value is gone', () => {
    const s = fakeStorage({})
    expect(adoptOldKeys(s)).toBe(0)
  })
})
