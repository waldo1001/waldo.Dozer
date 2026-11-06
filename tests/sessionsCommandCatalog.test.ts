import { describe, expect, it } from 'vitest'
import { COMMANDS_STALE_MS, createCommandCatalog } from '../src/main/sessions/commandCatalog'

describe('CommandCatalog (B3, B4)', () => {
  it('T11: an entry is stale at exactly 600,000 ms and not a millisecond before', () => {
    let clock = 1_000
    const catalog = createCommandCatalog(() => clock)
    expect(COMMANDS_STALE_MS).toBe(600_000)
    catalog.set('k', [])
    clock += 599_999
    expect(catalog.isStale('k')).toBe(false)
    clock += 1
    expect(catalog.isStale('k')).toBe(true)
    expect(catalog.get('k')).toEqual({ rows: [], at: 1_000 })
    expect(catalog.get('other')).toBeUndefined()
  })

  it('T12: begin marks a key in flight until end; abortAll aborts every begun controller', () => {
    const catalog = createCommandCatalog(() => 0)
    const a = new AbortController()
    const b = new AbortController()
    catalog.begin('a', a)
    catalog.begin('b', b)
    expect(catalog.inFlight('a')).toBe(true)
    catalog.end('a')
    expect(catalog.inFlight('a')).toBe(false)
    catalog.abortAll()
    expect(a.signal.aborted).toBe(false) // ended before: not touched
    expect(b.signal.aborted).toBe(true)
  })

  it('keeps the failed mark per key', () => {
    const catalog = createCommandCatalog(() => 0)
    expect(catalog.failed('k')).toBe(false)
    catalog.setFailed('k', true)
    expect(catalog.failed('k')).toBe(true)
    catalog.setFailed('k', false)
    expect(catalog.failed('k')).toBe(false)
  })
})
