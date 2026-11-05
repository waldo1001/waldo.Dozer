import type { SessionId, SessionSummary } from '../../shared/contracts'

/**
 * Where the session manager keeps summaries. Slice 08 swaps in a database-backed implementation;
 * the manager only ever talks to this interface. Implementations store and return copies.
 */
export interface SessionRepository {
  upsert(summary: SessionSummary): void
  get(id: SessionId): SessionSummary | undefined
  list(): SessionSummary[]
}

export class InMemorySessionRepository implements SessionRepository {
  private readonly rows = new Map<SessionId, SessionSummary>()

  upsert(summary: SessionSummary): void {
    this.rows.set(summary.id, { ...summary })
  }

  get(id: SessionId): SessionSummary | undefined {
    const row = this.rows.get(id)
    return row ? { ...row } : undefined
  }

  list(): SessionSummary[] {
    return [...this.rows.values()].map((row) => ({ ...row }))
  }
}
