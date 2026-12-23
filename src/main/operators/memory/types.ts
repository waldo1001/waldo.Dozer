import type { MemoryResult } from '../../../shared/contracts'

/** Slice 211 (B1.2): one operator's memory folder and the clock its stamps use. */
export interface MemoryCtx {
  dir: string
  now: () => Date
}

/** Every function of B2 answers `{ ok: true, ... }` or `{ ok: false, error }`, and `{ ok: false, reason: 'changed' }` for a save on an old version. */
export type Res<T = object> = MemoryResult<T>

export const fail = (error: string): { ok: false; error: string } => ({ ok: false, error })

export const SUB = { notes: 'notes', removed: 'removed', log: 'log', inbox: 'inbox', done: 'inbox/done' } as const
