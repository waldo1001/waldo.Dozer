/** Slice 17b (decision 152): one file watcher per session, debounced. Everything is injected, so tests need no OS events. */
export interface WatchHandle {
  close(): void
}

export interface WatcherDeps {
  /** `fs.watch` on a file; may throw when the file cannot be watched. `eventType` is `change` or `rename`. */
  watch(path: string, onEvent: (eventType: string) => void): WatchHandle
  exists(path: string): boolean
  emit(sessionId: string, path: string, deleted: boolean): void
  debounceMs?: number
}

export interface FileWatchers {
  /** Starts the session's watcher on `watchPath` (closing its previous one); `reportPath` is what the event carries. `null` stops it. */
  watch(sessionId: string, reportPath: string | null, watchPath: string | null): void
  closeAll(): void
}

interface Entry {
  handle: WatchHandle
  timer: ReturnType<typeof setTimeout> | null
  rename: boolean
}

export function createFileWatchers(deps: WatcherDeps): FileWatchers {
  const debounceMs = deps.debounceMs ?? 300
  const entries = new Map<string, Entry>()

  const stop = (sessionId: string): void => {
    const entry = entries.get(sessionId)
    if (!entry) return
    entries.delete(sessionId)
    if (entry.timer !== null) clearTimeout(entry.timer)
    try {
      entry.handle.close()
    } catch {
      // already closed
    }
  }

  const start = (sessionId: string, reportPath: string, watchPath: string): void => {
    stop(sessionId)
    if (!deps.exists(watchPath)) return
    const entry: Entry = { handle: { close: () => undefined }, timer: null, rename: false }
    const onEvent = (eventType: string): void => {
      if (entries.get(sessionId) !== entry) return
      if (eventType === 'rename') entry.rename = true
      if (entry.timer !== null) clearTimeout(entry.timer)
      entry.timer = setTimeout(() => {
        entry.timer = null
        if (entries.get(sessionId) !== entry) return
        const deleted = !deps.exists(watchPath)
        // An editor that saves by replacing the file leaves the old watcher on a dead inode: watch the new one.
        if (entry.rename && !deleted) start(sessionId, reportPath, watchPath)
        deps.emit(sessionId, reportPath, deleted)
      }, debounceMs)
    }
    try {
      entry.handle = deps.watch(watchPath, onEvent)
    } catch {
      return
    }
    entries.set(sessionId, entry)
  }

  return {
    watch(sessionId, reportPath, watchPath) {
      if (reportPath === null || watchPath === null) stop(sessionId)
      else start(sessionId, reportPath, watchPath)
    },
    closeAll() {
      for (const sessionId of [...entries.keys()]) stop(sessionId)
    }
  }
}
