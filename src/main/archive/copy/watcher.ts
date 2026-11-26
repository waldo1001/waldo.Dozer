import { existsSync, watch, promises as fs, type FSWatcher } from 'node:fs'
import { join, resolve } from 'node:path'
import { log } from '../../platform/log'
import { paths } from '../../platform/paths'
import { acceptsSource, sourceDirsOf } from './codexLayout'
import { archiveDirFor, copyOne, decide, type ArchiveRoot, type CopyDecision } from './copier'
import { isInside } from './importer'
import type { Manifest } from './manifest'
import { walkFiles } from './walk'

export interface WatcherOptions {
  roots: () => ArchiveRoot[]
  manifest: Manifest
  archiveRoot?: string
  /** Quiet time after the last write before a file is copied. Default 3 s (decision 29). */
  debounceMs?: number
  /** A steadily written file is copied at the latest this long after its first pending write. Default 30 s. */
  maxWaitMs?: number
  /** Reconcile roots and sweep for missed events. Default 60 s. */
  rescanMs?: number
  onCopied?: (sourcePath: string, decision: CopyDecision, root: ArchiveRoot) => void
}

export interface ArchiveWatcher {
  /** Resolves after the first reconcile (watchers installed). */
  ready: Promise<void>
  /** Copy everything pending now (session end) and save the manifest. */
  flush: () => Promise<void>
  /** Copy one source file now, e.g. when its session ends. */
  copyNow: (sourcePath: string) => Promise<void>
  /** Reconcile roots and sweep for changes the fs events missed. */
  rescan: () => Promise<void>
  /** Copy what is pending, save the manifest, close every watcher. */
  stop: () => Promise<void>
}

interface Pending {
  root: ArchiveRoot
  timer: NodeJS.Timeout
  firstAt: number
}

/**
 * Live archive copy: `fs.watch` (recursive, macOS) on each `<configDir>/projects`, a debounced `copyOne` per
 * changed file, and a periodic rescan that adds new roots and catches missed events. Read-only on config dirs.
 */
export function startArchiveWatcher(options: WatcherOptions): ArchiveWatcher {
  const archiveRoot = options.archiveRoot ?? paths.archive()
  const debounceMs = options.debounceMs ?? 3000
  const maxWaitMs = options.maxWaitMs ?? 30_000
  const rescanMs = options.rescanMs ?? 60_000
  const { manifest } = options
  const startedAt = Date.now()
  const watchers = new Map<string, { watcher: FSWatcher; root: ArchiveRoot }>()
  const pending = new Map<string, Pending>()
  const inFlight = new Set<Promise<void>>()
  let stopped = false

  const track = (promise: Promise<void>): Promise<void> => {
    inFlight.add(promise)
    void promise.finally(() => inFlight.delete(promise))
    return promise
  }

  const copy = async (root: ArchiveRoot, sourcePath: string): Promise<void> => {
    try {
      if (!acceptsSource(root, sourcePath)) return // slice 77a: a Codex root copies only rollouts and pictures
      // Never follow a link (the walk skips them too): a symlink named like a rollout could point at auth.json.
      const st = await fs.lstat(sourcePath)
      if (!st.isFile()) return
      const decision = await copyOne(sourcePath, archiveDirFor(archiveRoot, root, sourcePath), manifest)
      if (decision.kind !== 'skip') options.onCopied?.(sourcePath, decision, root)
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return
      log('warn', 'archive', 'copy failed, retried on the next change', { sourcePath, error: String(error) })
    }
  }

  const schedule = (root: ArchiveRoot, sourcePath: string, delayMs = debounceMs): void => {
    if (stopped || !acceptsSource(root, sourcePath)) return
    const now = Date.now()
    const existing = pending.get(sourcePath)
    const firstAt = existing?.firstAt ?? now
    if (existing) clearTimeout(existing.timer)
    const delay = Math.max(0, Math.min(delayMs, firstAt + maxWaitMs - now))
    const timer = setTimeout(() => {
      pending.delete(sourcePath)
      void track(copy(root, sourcePath))
    }, delay)
    pending.set(sourcePath, { root, timer, firstAt })
  }

  /** One watcher per source folder: `projects` of a Claude root, `sessions`, `archived_sessions` and `generated_images` of a Codex root. */
  const attach = (root: ArchiveRoot, dir: string): void => {
    // A Codex home has no `generated_images` until a picture is made, a Copilot home no `session-state` until a first session (slice 80a), a Claude
    // config dir no `projects` until a first session: not an error, and tried again on the next rescan.
    if (!existsSync(dir)) return
    try {
      const watcher = watch(dir, { recursive: true, persistent: false }, (_event, filename) => {
        if (!filename) return
        const name = filename.toString()
        if (name.split('/').includes('..')) return
        schedule(root, join(dir, name))
      })
      watcher.on('error', (error) => {
        log('warn', 'archive', 'watcher error, will re-attach on the next rescan', { configDir: root.configDir, error: String(error) })
        watcher.close()
        watchers.delete(resolve(dir))
      })
      watchers.set(resolve(dir), { watcher, root })
    } catch (error) {
      log('warn', 'archive', 'cannot watch the source folder yet', { configDir: root.configDir, error: String(error) })
    }
  }

  const rescan = async (): Promise<void> => {
    if (stopped) return
    const roots = options.roots().filter((root) => {
      if (isInside(root.configDir, archiveRoot)) {
        log('error', 'archive', 'archive root is inside a config dir, root skipped', { profileId: root.profileId })
        return false
      }
      return true
    })
    const wanted = new Set(roots.flatMap((r) => sourceDirsOf(r).map((d) => resolve(d))))
    for (const [key, entry] of watchers) {
      if (!wanted.has(key)) {
        entry.watcher.close()
        watchers.delete(key)
      }
    }
    for (const root of roots) {
      for (const dir of sourceDirsOf(root)) {
        if (!watchers.has(resolve(dir))) attach(root, dir)
        // Sweep: known files that changed, and unknown files written since the watcher started (the import covers the rest).
        for (const file of await walkFiles(dir)) {
          if (stopped) return
          if (!acceptsSource(root, file.path)) continue
          const last = manifest.last(file.path)
          const changed = last
            ? decide(file.size, new Date(file.mtimeMs).toISOString(), last).kind !== 'skip'
            : file.mtimeMs >= startedAt - 2 * rescanMs
          if (changed) schedule(root, file.path, 0)
        }
      }
    }
  }

  const flush = async (): Promise<void> => {
    // Do not rely on fs events having arrived: sweep first, so a session-end flush really copies everything.
    if (!stopped) await rescan().catch((error) => log('warn', 'archive', 'rescan before flush failed', { error: String(error) }))
    const entries = [...pending.entries()]
    pending.clear()
    for (const [sourcePath, p] of entries) {
      clearTimeout(p.timer)
      void track(copy(p.root, sourcePath))
    }
    await Promise.all([...inFlight])
    await manifest.save()
  }

  const ready = rescan().catch((error) => log('warn', 'archive', 'initial rescan failed', { error: String(error) }))
  const interval = setInterval(() => {
    void rescan().catch((error) => log('warn', 'archive', 'rescan failed', { error: String(error) }))
  }, rescanMs)
  interval.unref?.()

  return {
    ready,
    flush,
    copyNow: async (sourcePath) => {
      const key = resolve(sourcePath)
      const known = [...watchers.values()].find((w) => sourceDirsOf(w.root).some((d) => isInside(d, key)))
      const root = known?.root ?? options.roots().find((r) => sourceDirsOf(r).some((d) => isInside(d, key)))
      if (!root) return
      const p = pending.get(sourcePath)
      if (p) {
        clearTimeout(p.timer)
        pending.delete(sourcePath)
      }
      await track(copy(root, sourcePath))
      await manifest.save()
    },
    rescan,
    stop: async () => {
      clearInterval(interval)
      await ready
      await flush()
      stopped = true
      for (const { watcher } of watchers.values()) watcher.close()
      watchers.clear()
      await manifest.save()
    }
  }
}
