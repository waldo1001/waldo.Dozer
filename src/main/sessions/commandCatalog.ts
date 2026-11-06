import type { CommandRow } from '../../shared/contracts'

/** Decision 278 (P11): a cache entry older than this is refreshed once in the background on the next `/`. */
export const COMMANDS_STALE_MS = 600_000

/**
 * Slice 42, B3 and B4: what `/` can run, per `<profileId>\0<projectPath>`. Memory only, per app run: never in SQLite or a config dir
 * (decision 138). Also knows which keys have a list-only process in flight and which keys failed their last list run.
 */
export interface CommandCatalog {
  get(key: string): { rows: CommandRow[]; at: number } | undefined
  set(key: string, rows: CommandRow[]): void
  isStale(key: string): boolean
  inFlight(key: string): boolean
  begin(key: string, abort: AbortController): void
  end(key: string): void
  failed(key: string): boolean
  setFailed(key: string, failed: boolean): void
  /** Quit: aborts every list run in flight. */
  abortAll(): void
}

export function createCommandCatalog(now: () => number): CommandCatalog {
  const entries = new Map<string, { rows: CommandRow[]; at: number }>()
  const running = new Map<string, AbortController>()
  const failedKeys = new Set<string>()
  return {
    get: (key) => entries.get(key),
    set: (key, rows) => {
      entries.set(key, { rows, at: now() })
    },
    isStale: (key) => {
      const entry = entries.get(key)
      return entry !== undefined && now() - entry.at >= COMMANDS_STALE_MS
    },
    inFlight: (key) => running.has(key),
    begin: (key, abort) => {
      running.set(key, abort)
    },
    end: (key) => {
      running.delete(key)
    },
    failed: (key) => failedKeys.has(key),
    setFailed: (key, failed) => {
      if (failed) failedKeys.add(key)
      else failedKeys.delete(key)
    },
    abortAll: () => {
      for (const abort of running.values()) abort.abort()
    }
  }
}
