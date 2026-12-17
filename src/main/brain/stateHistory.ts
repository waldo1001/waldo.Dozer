import type Database from 'better-sqlite3'
import type { SessionStateChange, SessionStateKind, SessionSummary } from '../../shared/contracts'
import { log } from '../platform/log'

/** Slice 169 (P3): how long the history is kept. */
export const RETENTION_MS = 86_400_000

/** Slice 169 (P18): `limit` = out of usage (a usage limit set on a session that is not Done), else the status. */
export function stateOf(s: Pick<SessionSummary, 'status' | 'usageLimit'>): SessionStateKind {
  return s.status !== 'done' && s.usageLimit ? 'limit' : s.status
}

export interface StateHistory {
  observe(summary: SessionSummary): void
  list(since: string): SessionStateChange[]
  prune(): number
}

interface Row {
  session_id: string
  state: string
  at: string
}

const toChange = (r: Row): SessionStateChange => ({ sessionId: r.session_id, state: r.state as SessionStateKind, at: r.at })

/** Slice 169a (A1): records a row whenever the state of a Claunes session changes; reads and prunes it. Never throws on a write. */
export function createStateHistory(deps: { db: Database.Database; now: () => Date; emit: (change: SessionStateChange) => void }): StateHistory {
  const { db } = deps
  const last = new Map<string, SessionStateKind | null>()
  const warned = new Set<string>()
  const warn = (sessionId: string, error: unknown): void => {
    if (warned.has(sessionId)) return
    warned.add(sessionId)
    log('warn', 'brain', 'stateHistory write failed', { sessionId, error: error instanceof Error ? error.message : String(error) })
  }
  return {
    observe(summary) {
      if (summary.origin !== 'claunes') return
      const id = summary.id
      try {
        if (!last.has(id)) {
          const row = db.prepare('SELECT state FROM session_states WHERE session_id = ? ORDER BY at DESC, rowid DESC LIMIT 1').get(id) as { state: string } | undefined
          last.set(id, row ? (row.state as SessionStateKind) : null)
        }
        const state = stateOf(summary)
        if (last.get(id) === state) return
        const at = deps.now().toISOString()
        db.prepare('INSERT INTO session_states (session_id, state, at) VALUES (?, ?, ?)').run(id, state, at)
        last.set(id, state)
        deps.emit({ sessionId: id, state, at })
      } catch (error) {
        warn(id, error)
      }
    },
    list(since) {
      const parsed = Date.parse(since)
      if (Number.isNaN(parsed)) throw new Error('since must be an ISO date')
      since = new Date(parsed).toISOString() // rows hold toISOString() text: compare the instant, not the caller's spelling
      const inSpan = db.prepare('SELECT session_id, state, at, rowid AS rid FROM session_states WHERE at >= ?').all(since) as (Row & { rid: number })[]
      // The state each session had at `since`: its newest row before it, for every session that has a row at or after it or before it.
      const before = db
        .prepare(
          `SELECT s.session_id, s.state, s.at, s.rowid AS rid FROM session_states s
           WHERE s.at < ? AND s.rowid = (SELECT t.rowid FROM session_states t WHERE t.session_id = s.session_id AND t.at < ? ORDER BY t.at DESC, t.rowid DESC LIMIT 1)`
        )
        .all(since, since) as (Row & { rid: number })[]
      return [...before, ...inSpan]
        .sort((a, b) => (a.at < b.at ? -1 : a.at > b.at ? 1 : a.session_id < b.session_id ? -1 : a.session_id > b.session_id ? 1 : a.rid - b.rid))
        .map(toChange)
    },
    prune() {
      const cutoff = new Date(deps.now().getTime() - RETENTION_MS).toISOString()
      return db.prepare('DELETE FROM session_states WHERE at < ?').run(cutoff).changes
    }
  }
}
