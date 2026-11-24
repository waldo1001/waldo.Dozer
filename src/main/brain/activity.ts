import type { BrainSpark } from '../../shared/contracts'

/**
 * Slice 97a (B2): what the brain hears of `read_session` and `wait_for_session`, one event per call. Memory only: nothing is stored
 * and nothing is logged above debug.
 */
export interface BrainActivity {
  read(readerId: string, targetId: string): void
  waitStart(readerId: string, targetId: string): void
  waitEnd(readerId: string, targetId: string): void
}

/** `now` gives a Date (the manager's clock) or epoch milliseconds. */
export function createBrainActivity(emit: (spark: BrainSpark) => void, now: () => Date | number): BrainActivity {
  const send = (kind: BrainSpark['kind'], readerId: string, targetId: string): void => {
    const at = new Date(now()).toISOString()
    try {
      emit({ readerId, targetId, kind, at })
    } catch {
      // a listener that throws never changes what the tool answers
    }
  }
  return {
    read: (readerId, targetId) => send('read', readerId, targetId),
    waitStart: (readerId, targetId) => send('wait-start', readerId, targetId),
    waitEnd: (readerId, targetId) => send('wait-end', readerId, targetId)
  }
}
