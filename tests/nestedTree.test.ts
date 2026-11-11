import { describe, expect, it } from 'vitest'
import { nestRows } from '../src/renderer/src/nested/tree'
import { summary } from './overviewHelpers'

describe('nestRows (slice 62b, B24)', () => {
  it('N1 children sit right after their parent in start order; top-level order is kept', () => {
    const P = summary({ id: 'P', startedAt: '2026-11-05T10:00:00.000Z' })
    const A = summary({ id: 'A', startedAt: '2026-11-05T10:05:00.000Z' })
    const C2 = summary({ id: 'C2', parentSessionId: 'P', startedAt: '2026-11-05T10:30:00.000Z' })
    const C1 = summary({ id: 'C1', parentSessionId: 'P', startedAt: '2026-11-05T10:10:00.000Z' })
    const rows = nestRows([P, A, C2, C1])
    expect(rows.map((r) => r.session.id)).toEqual(['P', 'C1', 'C2', 'A'])
    expect(rows.map((r) => r.depth)).toEqual([0, 1, 1, 0])
  })

  it('N2 a child whose parent is absent stays top-level in its place', () => {
    const A = summary({ id: 'A' })
    const orphan = summary({ id: 'O', parentSessionId: 'gone' })
    const B = summary({ id: 'B' })
    const rows = nestRows([A, orphan, B])
    expect(rows.map((r) => r.session.id)).toEqual(['A', 'O', 'B'])
    expect(rows.map((r) => r.depth)).toEqual([0, 0, 0])
  })

  it('N3 equal start times order by id; a null parent is top-level', () => {
    const P = summary({ id: 'P' })
    const Cb = summary({ id: 'Cb', parentSessionId: 'P', startedAt: '2026-11-05T11:00:00.000Z' })
    const Ca = summary({ id: 'Ca', parentSessionId: 'P', startedAt: '2026-11-05T11:00:00.000Z' })
    const N = summary({ id: 'N', parentSessionId: null })
    expect(nestRows([P, Cb, Ca, N]).map((r) => r.session.id)).toEqual(['P', 'Ca', 'Cb', 'N'])
  })

  it('N4 a grandchild is not lost: it stays top-level (no grandchildren in the tree)', () => {
    const P = summary({ id: 'P' })
    const C = summary({ id: 'C', parentSessionId: 'P' })
    const G = summary({ id: 'G', parentSessionId: 'C' })
    const rows = nestRows([P, C, G])
    expect(rows.map((r) => r.session.id).sort()).toEqual(['C', 'G', 'P'])
    expect(rows).toHaveLength(3)
  })
})
