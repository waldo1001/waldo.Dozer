import type { SessionId, SessionSummary } from '../../../shared/contracts'

export interface DoneTracker {
  /** The sessions known when tracking starts; a Done one among them was not seen turning Done (P14). */
  seed(list: readonly SessionSummary[]): void
  observe(summary: SessionSummary): void
  /** When this renderer saw each session turn Done; a copy. */
  seen(): Record<SessionId, number>
}

/**
 * P6, P14: memory only. A session counts as "seen turning Done" when a summary says `done` after this tracker knew it as
 * something else. A session that was already Done when tracking began, or that was never seen before, does not.
 */
export function createDoneTracker(now: () => number): DoneTracker {
  const last = new Map<SessionId, SessionSummary['status']>()
  const doneAt = new Map<SessionId, number>()
  return {
    seed(list) {
      for (const s of list) if (!last.has(s.id)) last.set(s.id, s.status)
    },
    observe(s) {
      const before = last.get(s.id)
      last.set(s.id, s.status)
      if (s.status !== 'done') {
        doneAt.delete(s.id)
        return
      }
      if (before !== undefined && before !== 'done') doneAt.set(s.id, now())
    },
    seen() {
      return Object.fromEntries(doneAt)
    }
  }
}
