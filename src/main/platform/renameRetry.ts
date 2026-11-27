import { renameSync } from 'node:fs'

const RETRIES = 5
const STEP_MS = 20

function sleepNow(ms: number): void {
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms)
}

/**
 * `renameSync` that survives a brief lock on Windows. Windows refuses to replace a file another process has open (antivirus, the search
 * indexer, a sync tool) with EPERM or EBUSY, and the lock usually lifts within milliseconds. Retries up to 5 times, waiting 20, 40, 60, 80 and
 * 100 ms, then throws the last error. Elsewhere, and for any other error, it throws at once: a POSIX EPERM is a real permission problem.
 * Synchronous on purpose, for callers that are. `rename`, `platform` and `sleep` are for tests.
 */
export function renameWithRetry(
  from: string,
  to: string,
  deps: { rename?: (from: string, to: string) => void; platform?: NodeJS.Platform; sleep?: (ms: number) => void } = {}
): void {
  const rename = deps.rename ?? renameSync
  const windows = (deps.platform ?? process.platform) === 'win32'
  const sleep = deps.sleep ?? sleepNow
  for (let attempt = 0; ; attempt++) {
    try {
      rename(from, to)
      return
    } catch (error) {
      const code = (error as NodeJS.ErrnoException).code
      if (!windows || (code !== 'EPERM' && code !== 'EBUSY') || attempt >= RETRIES) throw error
      sleep(STEP_MS * (attempt + 1))
    }
  }
}
