import { describe, expect, it } from 'vitest'
import { buildSpaces } from '../src/main/spaces/buildSpaces'
import { summary } from './overviewHelpers'

// Slice 62, B21 (P15): a Done parent with an open child keeps its row in the open list.
describe('buildSpaces with nested sessions', () => {
  const parent = (over = {}) => summary({ id: 'parent', projectPath: '/w/alpha', status: 'done', endedAt: '2026-11-05T11:00:00.000Z', ...over })
  const child = (over = {}) => summary({ id: 'child', projectPath: '/w/alpha', status: 'working', parentSessionId: 'parent', ...over })

  it('a Done parent and an open child: both in active, the parent not in done, historyCount without it', () => {
    const [space] = buildSpaces([parent(), child(), summary({ id: 'old', projectPath: '/w/alpha', status: 'done' })], [], [])
    expect(space!.active.map((s) => s.id).sort()).toEqual(['child', 'parent'])
    expect(space!.done.map((s) => s.id)).toEqual(['old'])
    expect(space!.historyCount).toBe(1)
  })

  it('with the child Done too: the parent is back in done', () => {
    const [space] = buildSpaces([parent(), child({ status: 'done' })], [], [])
    expect(space!.active).toEqual([])
    expect(space!.done.map((s) => s.id).sort()).toEqual(['child', 'parent'])
    expect(space!.historyCount).toBe(2)
  })

  it('a Done session whose child is in another space, or not a Claunes session, stays done', () => {
    const [a] = buildSpaces([parent(), child({ projectPath: '/w/beta' })], [], []).filter((s) => s.path === '/w/alpha')
    expect(a!.active).toEqual([])
    const [b] = buildSpaces([parent(), child({ origin: 'import' })], [], [])
    expect(b!.active).toEqual([])
  })

  it('a non-Done parent is unchanged', () => {
    const [space] = buildSpaces([parent({ status: 'idle', endedAt: null }), child()], [], [])
    expect(space!.active.map((s) => s.id).sort()).toEqual(['child', 'parent'])
  })
})
