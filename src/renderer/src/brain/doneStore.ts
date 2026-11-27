import { useEffect } from 'react'
import type { ClaunesApi } from '../../../shared/contracts'
import { api } from '../lib/api'
import { createDoneTracker } from './doneTracker'

/** P14: memory only, for the whole run of this renderer; the brain reads it when it opens. */
export const doneTracker = createDoneTracker(() => Date.now())

/** Called once from `App`: starts watching summaries so the brain knows which sessions turned Done while the window ran. */
export function startDoneTracking(source: Pick<ClaunesApi, 'on' | 'sessions'>): () => void {
  const off = source.on('session:summary', (summary) => doneTracker.observe(summary))
  void source.sessions.list().then((list) => doneTracker.seed(list), () => undefined)
  return off
}

export function useDoneTracking(): void {
  useEffect(() => startDoneTracking(api), [])
}
