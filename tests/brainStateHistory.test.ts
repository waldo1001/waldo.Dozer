import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { RETENTION_MS, createStateHistory, stateOf } from '../src/main/brain/stateHistory'
import { openDatabase, type ClaunesDb } from '../src/main/db/database'
import type { SessionStateChange, SessionSummary } from '../src/shared/contracts'

// Slice 169a (A1): the 24-hour history of session states.
let dir: string
let cdb: ClaunesDb
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'claunes-statehist-'))
  cdb = openDatabase(join(dir, 'claunes.db'))
})
afterEach(() => {
  try {
    cdb.close()
  } catch {
    /* already closed by the test */
  }
  rmSync(dir, { recursive: true, force: true })
})

const limit = { at: '2026-12-14T09:00:00.000Z', resetsAt: null, rateLimitType: 'five_hour', overageDisabledReason: null }
const sum = (over: Partial<SessionSummary> = {}): SessionSummary => ({
  id: 's1', profileId: 'p1', projectPath: '/work/a', title: 'T', titleSource: 'first_message', origin: 'claunes', status: 'idle', waitingKind: null,
  unread: false, needsMeSince: null, model: null, permissionMode: 'default', startedAt: '2026-12-14T09:00:00.000Z', endedAt: null, turns: 0, ...over
})
const NOW = new Date('2026-12-14T13:00:00.000Z')
const insert = (id: string, state: string, at: string) => cdb.db.prepare('INSERT INTO session_states (session_id, state, at) VALUES (?, ?, ?)').run(id, state, at)
const rows = () => cdb.db.prepare('SELECT session_id, state, at FROM session_states ORDER BY rowid').all() as { session_id: string; state: string; at: string }[]
const make = (now: () => Date = () => NOW) => {
  const emitted: SessionStateChange[] = []
  const history = createStateHistory({ db: cdb.db, now, emit: (c) => emitted.push(c) })
  return { history, emitted }
}

describe('stateOf', () => {
  it('is limit when not done and usageLimit is set, done stays done', () => {
    expect(stateOf({ status: 'idle', usageLimit: limit })).toBe('limit')
    expect(stateOf({ status: 'error', usageLimit: limit })).toBe('limit')
    expect(stateOf({ status: 'done', usageLimit: limit })).toBe('done')
    expect(stateOf({ status: 'working', usageLimit: null })).toBe('working')
  })
})

describe('observe', () => {
  it('working, working, waiting writes 2 rows and emits twice', () => {
    const { history, emitted } = make()
    history.observe(sum({ status: 'working' }))
    history.observe(sum({ status: 'working' }))
    history.observe(sum({ status: 'waiting' }))
    expect(rows().map((r) => r.state)).toEqual(['working', 'waiting'])
    expect(emitted.map((c) => c.state)).toEqual(['working', 'waiting'])
    expect(emitted[0]).toEqual({ sessionId: 's1', state: 'working', at: NOW.toISOString() })
  })

  it('is seeded from the newest row of the table: same state adds no row', () => {
    insert('s1', 'idle', '2026-12-14T12:00:00.000Z')
    const { history, emitted } = make()
    history.observe(sum({ status: 'idle' }))
    expect(rows()).toHaveLength(1)
    expect(emitted).toEqual([])
  })

  it('ignores an imported session', () => {
    const { history } = make()
    history.observe(sum({ origin: 'imported' as never }))
    expect(rows()).toEqual([])
  })

  it('does not throw when the database is closed', () => {
    const { history } = make()
    cdb.close()
    expect(() => history.observe(sum({ status: 'working' }))).not.toThrow()
  })
})

describe('list', () => {
  it('returns the row before since and the rows after it', () => {
    insert('s1', 'working', '2026-12-14T10:00:00.000Z')
    insert('s1', 'waiting', '2026-12-14T11:00:00.000Z')
    insert('s1', 'idle', '2026-12-14T12:30:00.000Z')
    const { history } = make()
    expect(history.list('2026-12-14T11:30:00.000Z')).toEqual([
      { sessionId: 's1', state: 'waiting', at: '2026-12-14T11:00:00.000Z' },
      { sessionId: 's1', state: 'idle', at: '2026-12-14T12:30:00.000Z' }
    ])
  })

  it('orders by at, then session id', () => {
    insert('s2', 'working', '2026-12-14T10:00:00.000Z')
    insert('s1', 'working', '2026-12-14T10:00:00.000Z')
    const { history } = make()
    expect(history.list('2026-12-14T09:00:00.000Z').map((c) => c.sessionId)).toEqual(['s1', 's2'])
  })

  it('a since without milliseconds includes a row at the same second plus 500 ms', () => {
    insert('s1', 'working', '2026-12-14T11:00:00.000Z')
    insert('s1', 'waiting', '2026-12-14T11:30:00.500Z')
    const { history } = make()
    expect(history.list('2026-12-14T11:30:00Z')).toEqual([
      { sessionId: 's1', state: 'working', at: '2026-12-14T11:00:00.000Z' },
      { sessionId: 's1', state: 'waiting', at: '2026-12-14T11:30:00.500Z' }
    ])
  })

  it('a since with an offset or a date only compares as the instant it names', () => {
    insert('s1', 'working', '2026-12-14T09:00:00.000Z')
    insert('s1', 'idle', '2026-12-14T11:30:00.500Z')
    const { history } = make()
    expect(history.list('2026-12-14T12:30:00+01:00').map((c) => c.state)).toEqual(['working', 'idle'])
    expect(history.list('2026-12-14').map((c) => c.state)).toEqual(['working', 'idle'])
  })

  it('rejects a since that is not a date', () => {
    const { history } = make()
    expect(() => history.list('nope')).toThrow('since must be an ISO date')
  })
})

describe('prune', () => {
  it('deletes rows older than 24 h and returns the count', () => {
    expect(RETENTION_MS).toBe(86_400_000)
    insert('s1', 'working', new Date(NOW.getTime() - 25 * 3_600_000).toISOString())
    insert('s1', 'idle', new Date(NOW.getTime() - 3_600_000).toISOString())
    const { history } = make()
    expect(history.prune()).toBe(1)
    expect(rows().map((r) => r.state)).toEqual(['idle'])
  })
})
