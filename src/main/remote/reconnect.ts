/** Slice 122f (B6.2, decision 1440): after a lost connection the client tries again after 1, 2, 5, 10 and 30 s, then every 30 s, without end. */
const DELAYS_MS = [1_000, 2_000, 5_000, 10_000, 30_000]

/** `attempt` counts the failed tries since the loss, from 0. */
export function retryDelay(attempt: number): number {
  const index = Number.isFinite(attempt) ? Math.max(0, Math.floor(attempt)) : 0
  return DELAYS_MS[Math.min(index, DELAYS_MS.length - 1)]!
}
