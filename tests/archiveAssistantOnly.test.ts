import { describe, expect, it } from 'vitest'
import type { ArchiveHit } from '../src/shared/contracts'
import { ASSISTANT_ONLY_NOTE, routeArchiveFilter, visibleHits } from '../src/renderer/src/archive/model'

// Slice 219a (B3): Dozer's `Show all in Archive` lists only Dozer's chats.
const hit = (sessionId: string): ArchiveHit => ({ sessionId }) as ArchiveHit
const hits = [hit('h1'), hit('h2'), hit('h3')]
const summaries = [{ id: 'h1' }, { id: 'h2', assistant: true }, { id: 'h3', assistant: false }]

describe('routeArchiveFilter assistantOnly (B3.2)', () => {
  const route = { kind: 'archive', projectPath: '/c', alsoProjectPaths: [] }

  it('T7: true only for an archive route that carries the boolean true', () => {
    expect(routeArchiveFilter({ ...route, assistantOnly: true }).assistantOnly).toBe(true)
    expect(routeArchiveFilter(route).assistantOnly).toBe(false)
    expect(routeArchiveFilter({ ...route, assistantOnly: 'true' }).assistantOnly).toBe(false)
    expect(routeArchiveFilter({ kind: 'home' }).assistantOnly).toBe(false)
  })
})

describe('visibleHits (B3.4)', () => {
  it("T8: keeps only Dozer's chats under the filter, everything without it, and null stays null", () => {
    expect(visibleHits(hits, true, summaries)).toEqual([hits[1]])
    expect(visibleHits(hits, false, summaries)).toEqual(hits)
    expect(visibleHits(hits, undefined, summaries)).toEqual(hits)
    expect(visibleHits(null, true, summaries)).toBeNull()
  })

  it('T9: a hit whose session is not in the summaries is left out under the filter', () => {
    expect(visibleHits([hit('gone'), hits[1]!], true, summaries)).toEqual([hits[1]])
  })

  it('T10: the note', () => {
    expect(ASSISTANT_ONLY_NOTE).toBe("Only Dozer's chats")
  })
})
