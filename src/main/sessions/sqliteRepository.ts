import type { SessionId, SessionSummary } from '../../shared/contracts'
import type { makeSessionsRepo } from '../db/repositories'
import type { SessionRepository } from './repository'

type SessionsTable = Pick<ReturnType<typeof makeSessionsRepo>, 'upsert' | 'get' | 'list' | 'setStatus'>

/** The session manager's repository on top of slice 01's `sessionsRepo`. Rows are plain values, so copies come for free. */
export class SqliteSessionRepository implements SessionRepository {
  constructor(private readonly table: SessionsTable) {}

  upsert(summary: SessionSummary): void {
    this.table.upsert(summary)
  }

  get(id: SessionId): SessionSummary | undefined {
    return this.table.get(id)
  }

  list(): SessionSummary[] {
    return this.table.list()
  }
}

/**
 * Decision 22: no agent acts unobserved after a restart. Sessions that were working or waiting when the previous run
 * ended (quit while the dialog was open, crash, kill) become `interrupted` and resumable. Returns the ids it changed.
 */
export function interruptStaleSessions(table: SessionsTable): SessionId[] {
  const stale = [...table.list({ status: 'working' }), ...table.list({ status: 'waiting' })]
  for (const s of stale) table.setStatus(s.id, 'interrupted', null, null)
  return stale.map((s) => s.id)
}
