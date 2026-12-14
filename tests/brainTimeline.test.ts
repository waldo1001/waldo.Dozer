import { describe, expect, it } from 'vitest'
import type { SessionStateChange, SessionStateKind, SessionSummary, Space } from '../src/shared/contracts'
import { toTimeline, type TimelineModel, type TimelineRow } from '../src/renderer/src/brain/lenses/timeline/timeline'
import { summary } from './overviewHelpers'

// Local times of one day: the lens formats with `clock`, which is local.
const T = (h: number, m = 0): number => new Date(2026, 11, 14, h, m).getTime()
const iso = (h: number, m = 0): string => new Date(T(h, m)).toISOString()
const SINCE = T(10)
const NOW = T(12)
const CHAT = '/scratch/chat-cwd'
const ch = (sessionId: string, state: SessionStateKind, h: number, m = 0): SessionStateChange => ({ sessionId, state, at: iso(h, m) })
const sess = (id: string, over: Partial<SessionSummary> = {}): SessionSummary => summary({ id, title: `Test-${id}`, accountId: 'a1', projectPath: '/r/a', status: 'idle', startedAt: iso(8), ...over })
const space = (path: string): Space => ({ path, name: path.split('/').pop()!, lastActivityAt: '', lastProfileId: null, defaultProfileId: null, active: [], done: [], historyCount: 0, hidden: false })
const run = (changes: SessionStateChange[], summaries: SessionSummary[], spaces: Space[] = [space('/r/a')]): TimelineModel =>
  toTimeline({ changes, summaries, accounts: [], profiles: [], spaces, chatFolder: CHAT, since: SINCE, now: NOW })
const rows = (m: TimelineModel): TimelineRow[] => m.groups.flatMap((g) => g.rows)
const row = (m: TimelineModel, id: string): TimelineRow => rows(m).find((r) => r.id === id)!

describe('toTimeline (slice 170)', () => {
  it('segments: each change runs from max(at, since) to the next change or now', () => {
    const m = run([ch('s1', 'working', 9, 30), ch('s1', 'waiting', 10, 30), ch('s1', 'idle', 11)], [sess('s1')])
    expect(row(m, 's1').segments).toEqual([
      { from: T(10), to: T(10, 30), state: 'working' },
      { from: T(10, 30), to: T(11), state: 'waiting' },
      { from: T(11), to: T(12), state: 'idle' }
    ])
  })
  it('unknown: the part before the first change of a session started inside the span', () => {
    const m = run([ch('s1', 'working', 10, 50)], [sess('s1', { startedAt: iso(10, 20) })])
    expect(row(m, 's1').segments).toEqual([
      { from: T(10, 20), to: T(10, 50), state: 'unknown' },
      { from: T(10, 50), to: T(12), state: 'working' }
    ])
  })
  it('unknown: a session with no change is one unknown piece from its start to now', () => {
    const m = run([], [sess('s1', { startedAt: iso(11) })])
    expect(row(m, 's1').segments).toEqual([{ from: T(11), to: T(12), state: 'unknown' }])
  })
  it('no unknown piece when the state at since is the first change', () => {
    const m = run([ch('s1', 'working', 9, 40)], [sess('s1')])
    expect(row(m, 's1').segments).toEqual([{ from: T(10), to: T(12), state: 'working' }])
  })
  it('done ends the row: no segment after it and a doneAt marker; a done session that ended before since has no row', () => {
    const m = run(
      [ch('s1', 'working', 10), ch('s1', 'done', 11, 15), ch('s2', 'working', 8), ch('s2', 'done', 9)],
      [sess('s1', { status: 'done' }), sess('s2', { status: 'done' })]
    )
    expect(row(m, 's1').segments).toEqual([{ from: T(10), to: T(11, 15), state: 'working' }])
    expect(row(m, 's1').doneAt).toBe(T(11, 15))
    expect(rows(m).map((r) => r.id)).toEqual(['s1'])
  })
  it('waits: 10 and 25 minutes in two sessions total 35 minutes, the longest is 25 with its title; limit is not a wait', () => {
    const m = run(
      [ch('s1', 'waiting', 10), ch('s1', 'idle', 10, 10), ch('s2', 'waiting', 11), ch('s2', 'idle', 11, 25), ch('s3', 'limit', 10), ch('s3', 'idle', 11, 50)],
      [sess('s1'), sess('s2'), sess('s3')]
    )
    expect(m.totalWait).toBe(35 * 60_000)
    expect(m.longest).toEqual({ ms: 25 * 60_000, title: 'Test-s2' })
  })
  it('no waits: totalWait 0 and no longest', () => {
    const m = run([ch('s1', 'working', 10)], [sess('s1')])
    expect(m.totalWait).toBe(0)
    expect(m.longest).toBeNull()
  })
  it('order inside a group: q, p, then the child of p with the arrow prefix', () => {
    const m = run(
      [],
      [sess('p', { startedAt: iso(10, 10) }), sess('c', { startedAt: iso(10, 5), parentSessionId: 'p' }), sess('q', { startedAt: iso(10) })]
    )
    expect(rows(m).map((r) => r.id)).toEqual(['q', 'p', 'c'])
    expect(row(m, 'c').title).toBe('↳ Test-c')
    expect(row(m, 'p').title).toBe('Test-p')
  })
  it('groups: a chat and a session in no space end the groups with other then chats', () => {
    const m = run([], [sess('s1'), sess('s2', { projectPath: CHAT }), sess('s3', { projectPath: '/r/x' })])
    expect(m.groups.map((g) => g.id)).toEqual(['space:/r/a', 'other', 'chats'])
    expect(m.groups.map((g) => g.label)).toEqual(['a', 'Other spaces', 'Chats'])
  })
  it('rows: only Claunes sessions that are not trashed', () => {
    const m = run([], [sess('s1'), sess('s2', { origin: 'import' as SessionSummary['origin'] }), sess('s3', { trashedAt: iso(9) })])
    expect(rows(m).map((r) => r.id)).toEqual(['s1'])
  })
})
