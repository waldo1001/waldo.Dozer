import { promises as fs } from 'node:fs'
import { join, relative, sep } from 'node:path'
import type { ClaunesDb } from '../../db/database'
import { makeArchiveFilesRepo, makeSessionsRepo } from '../../db/repositories'
import { log } from '../../platform/log'
import { attributionFor } from '../copy/attribution'
import type { Manifest, ManifestEntry } from '../copy/manifest'
import type { ArchiveCopiedEvent } from '../copy/service'
import { rolloutThreadId } from './codexRollout'
import { EVENTS_FILE } from './copilotEvents'
import { SESSION_DIR } from '../copy/copilotLayout'
import { indexFile, resetIndex, sessionIdFor, type IndexOptions } from './indexer'

export interface ArchiveStatus {
  importedFiles: number
  pendingFiles: number
  /** Slice 11 (add-only): the background import (files done of files found) and the transcripts left to index. */
  copy?: { done: number; total: number }
  indexing?: number
  archiveBytes: number
  indexBytes: number
}

export interface ArchiveIndexOptions {
  db: () => ClaunesDb
  archiveRoot: string
  /** Receives `archive:progress` payloads, throttled by `emitEveryMs`. */
  emit?: (progress: { importedFiles: number; pendingFiles: number; copy?: { done: number; total: number }; indexing?: number }) => void
  emitEveryMs?: number
  /** Slice length, yield function and the like; see IndexOptions. */
  index?: IndexOptions
  /** Slice 14a: every account id ever stored (deleted ones too). A copy from one of their config dirs is attributed `exact` (decision 62). */
  accountIds?: () => Iterable<string>
}

export interface ArchiveIndex {
  /** Pass to `startArchiveCopy({ onCopied })`. */
  onCopied: (event: ArchiveCopiedEvent) => void
  /** Pass to `startArchiveCopy({ onProgress })`. */
  onImportProgress: (progress: { done: number; total: number }) => void
  /** Pass to `startArchiveCopy({ onPass })`: mirrors the whole manifest and queues what is not indexed yet. */
  onPass: (manifest: Manifest) => void
  /** Drops the index and queues every archived transcript again. */
  reindexAll: () => void
  /** Resolves when nothing is queued or running. */
  idle: () => Promise<void>
  pending: () => number
  status: () => Promise<ArchiveStatus>
  stop: () => Promise<void>
}

interface Located {
  profileId: string
  /** A top-level transcript `<profile>/projects/<slug>/<file>.jsonl[.gz]`, the only kind that is indexed. */
  main: boolean
  sessionId: string
  /** Slice 77a: set for a copy of a Codex home (`<account>/codex/...`); the thread of a rollout or of a picture folder. */
  codex?: true
  codexThreadId?: string
  /** Slice 80a: set for a copy of a Copilot home (`<account>/copilot/session-state/<id>/...`); the session id of the folder. */
  copilot?: true
  copilotSessionId?: string
}

const CODEX_UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

/** Slice 77a (B2.1): `<account>/codex/(sessions|archived_sessions)/.../rollout-*.jsonl[.gz]` is a main file; `.zst` files and pictures are located, not indexed (decision 810). */
function locateCodex(parts: string[]): Located | undefined {
  const dir = parts[2]
  if (parts.length < 4 || (dir !== 'sessions' && dir !== 'archived_sessions' && dir !== 'generated_images')) return undefined
  const name = parts[parts.length - 1]!
  let threadId: string | null = null
  if (dir === 'generated_images') threadId = CODEX_UUID.test(parts[3]!) && parts.length >= 5 ? parts[3]! : null
  else threadId = rolloutThreadId(name.replace(/(?:\.v\d+)?\.zst$/, ''))
  const main = dir !== 'generated_images' && /^rollout-.*\.jsonl(\.gz)?$/.test(name) && threadId !== null
  return { profileId: parts[0]!, main, sessionId: threadId ? `codex-${threadId}` : `codex-file-${name}`, codex: true, ...(threadId ? { codexThreadId: threadId } : {}) }
}

/** Slice 80a (B2.1): `<account>/copilot/session-state/<id>/<name>`; `events[.v<n>].jsonl[.gz]` directly in the folder is the main file, every other file of the folder is located (it belongs to the session) and not indexed. */
function locateCopilot(parts: string[]): Located | undefined {
  if (parts.length < 5 || parts[2] !== 'session-state' || !SESSION_DIR.test(parts[3]!)) return undefined
  const id = parts[3]!
  return { profileId: parts[0]!, main: parts.length === 5 && EVENTS_FILE.test(parts[4]!), sessionId: `copilot-${id}`, copilot: true, copilotSessionId: id }
}

/** Where an archive copy lives tells which profile it belongs to (decision 19: it stays searchable after the profile is gone). */
export function locate(archiveRoot: string, archivePath: string): Located | undefined {
  const rel = relative(archiveRoot, archivePath)
  if (rel === '' || rel.startsWith('..')) return undefined
  const parts = rel.split(sep)
  if (parts[1] === 'codex') return locateCodex(parts)
  if (parts[1] === 'copilot') return locateCopilot(parts)
  if (parts.length < 4 || parts[1] !== 'projects') return undefined
  const main = parts.length === 4 && /\.jsonl(\.gz)?$/.test(parts[3]!)
  // Sub-agent and tool-result files belong to the session folder they sit in.
  const sessionId = parts.length >= 5 ? parts[3]! : sessionIdFor(archivePath)
  return { profileId: parts[0]!, main, sessionId }
}

const yieldLoop = (): Promise<void> => new Promise((resolve) => setImmediate(resolve))

/**
 * Glue between the copier (slice 09) and the index: mirrors `manifest.json` into `archive_files`, keeps a queue of
 * transcripts to index (live appends first), runs them one at a time with the sliced indexer, and reports progress.
 */
export function createArchiveIndex(options: ArchiveIndexOptions): ArchiveIndex {
  const emitEveryMs = options.emitEveryMs ?? 500
  let manifest: Manifest | undefined
  let stopped = false
  let running = false
  const live: string[] = []
  const backlog: string[] = []
  const queued = new Set<string>()
  const waiters: Array<() => void> = []
  const mirrored = new Map<string, string>()
  const importProgress = { done: 0, total: 0 }
  let lastEmit = 0
  let sizeCache: { at: number; bytes: number } | undefined

  const pending = (): number => queued.size + (running ? 1 : 0) + Math.max(0, importProgress.total - importProgress.done)

  const importedFiles = (): number => {
    try {
      return (options.db().db.prepare('SELECT COUNT(DISTINCT source_path) AS n FROM archive_files').get() as { n: number }).n
    } catch {
      return 0
    }
  }

  const extras = (): { copy?: { done: number; total: number }; indexing: number } => ({
    ...(importProgress.total > 0 ? { copy: { done: importProgress.done, total: importProgress.total } } : {}),
    indexing: queued.size + (running ? 1 : 0)
  })

  const emit = (force = false): void => {
    if (!options.emit) return
    const now = Date.now()
    if (!force && now - lastEmit < emitEveryMs) return
    lastEmit = now
    options.emit({ importedFiles: importedFiles(), pendingFiles: pending(), ...extras() })
  }

  const signature = (e: ManifestEntry, profileId: string, sessionId: string): string =>
    [profileId, sessionId, e.archivePath, e.bytesCopied, e.sourceSize, e.sourceMtime, e.compressed, e.copiedAt].join('\0')

  /** Mirror the entries of the given sources into `archive_files`; unchanged entries are skipped. */
  const mirror = (sources: Iterable<string>): void => {
    if (!manifest) return
    const cdb = options.db()
    const repo = makeArchiveFilesRepo(cdb)
    try {
      cdb.transaction(() => {
        for (const sourcePath of sources) {
          for (const entry of manifest!.entries(sourcePath)) {
            const where = locate(options.archiveRoot, entry.archivePath)
            if (!where) continue
            const key = `${sourcePath}\0${entry.version}`
            // Slice 77a: a copy of a thread Claunes started is filed under that Claunes session, any other under `codex-<thread id>`.
            // Slice 80a: the same for a Copilot session folder (`copilot-<id>` when Claunes has no session for it).
            const sessionId = where.codexThreadId
              ? (makeSessionsRepo(cdb).findByCodexThread(where.codexThreadId)?.id ?? where.sessionId)
              : where.copilotSessionId
                ? (makeSessionsRepo(cdb).findByCopilotSession(where.copilotSessionId)?.id ?? where.sessionId)
                : where.sessionId
            const sig = signature(entry, where.profileId, sessionId)
            if (mirrored.get(key) === sig) continue
            repo.upsert({
              sessionId, profileId: where.profileId, accountId: where.profileId, sourcePath, archivePath: entry.archivePath, version: entry.version,
              bytesCopied: entry.bytesCopied, sourceSize: entry.sourceSize, sourceMtime: entry.sourceMtime, compressed: entry.compressed,
              copiedAt: entry.copiedAt
            })
            mirrored.set(key, sig)
          }
        }
      })
    } catch (error) {
      log('warn', 'archive', 'could not mirror the manifest into the database', { error: String(error) })
    }
  }

  const enqueue = (sourcePath: string, priority: 'live' | 'backlog'): void => {
    if (stopped || queued.has(sourcePath)) return
    queued.add(sourcePath)
    ;(priority === 'live' ? live : backlog).push(sourcePath)
    void drain()
  }

  const dequeue = (): string | undefined => {
    const next = live.shift() ?? backlog.shift()
    if (next !== undefined) queued.delete(next)
    return next
  }

  const indexOne = async (sourcePath: string): Promise<void> => {
    for (let attempt = 0; attempt < 2; attempt++) {
      const entry = manifest?.last(sourcePath)
      if (!entry) return
      const where = locate(options.archiveRoot, entry.archivePath)
      if (!where?.main) return
      try {
        await indexFile(
          options.db(),
          {
            archivePath: entry.archivePath, sourcePath, version: entry.version, profileId: where.profileId, accountId: where.profileId, ...(where.codex ? { layout: 'codex' as const } : where.copilot ? { layout: 'copilot' as const } : {}),
            attribution: attributionFor(where.profileId, entry.sourceMtime, manifest!.createdAt, options.accountIds ? new Set(options.accountIds()) : undefined), size: entry.bytesCopied, sourceMtime: entry.sourceMtime
          },
          { ...options.index, shouldStop: () => stopped }
        )
        return
      } catch (error) {
        // The compressor may have swapped the plain copy for a .gz between the lookup and the open: look again.
        if ((error as NodeJS.ErrnoException).code === 'ENOENT' && attempt === 0) continue
        throw error
      }
    }
  }

  async function drain(): Promise<void> {
    if (running) return
    running = true
    try {
      for (let next = dequeue(); next !== undefined && !stopped; next = dequeue()) {
        try {
          await indexOne(next)
        } catch (error) {
          log('warn', 'archive', 'indexing failed, retried at the next pass', { sourcePath: next, error: String(error) })
        }
        emit()
        await (options.index?.yield ?? yieldLoop)()
      }
    } finally {
      running = false
      emit(true)
      if (queued.size === 0 || stopped) for (const resolve of waiters.splice(0)) resolve()
    }
  }

  const needsIndexing = (indexState: Map<string, { version: number; scanned: number }>, sourcePath: string): boolean => {
    const entry = manifest?.last(sourcePath)
    if (!entry) return false
    const where = locate(options.archiveRoot, entry.archivePath)
    if (!where?.main) return false
    const state = indexState.get(sourcePath)
    return !state || state.version !== entry.version || state.scanned < entry.bytesCopied
  }

  const enqueueUnindexed = (): void => {
    if (!manifest) return
    const rows = options.db().db.prepare('SELECT source_path, version, scanned_bytes FROM index_state').all() as Array<{ source_path: string; version: number; scanned_bytes: number }>
    const indexState = new Map(rows.map((r) => [r.source_path, { version: r.version, scanned: r.scanned_bytes }]))
    for (const sourcePath of manifest.sources()) if (needsIndexing(indexState, sourcePath)) enqueue(sourcePath, 'backlog')
  }

  const dirSize = async (dir: string): Promise<number> => {
    let total = 0
    let entries
    try {
      entries = await fs.readdir(dir, { withFileTypes: true })
    } catch {
      return 0
    }
    for (const entry of entries) {
      const full = join(dir, entry.name)
      if (entry.isDirectory()) total += await dirSize(full)
      else if (entry.isFile()) total += (await fs.stat(full).catch(() => undefined))?.size ?? 0
    }
    return total
  }

  return {
    onCopied: (event) => {
      manifest = event.manifest
      mirror([event.sourcePath])
      enqueue(event.sourcePath, event.decision.kind === 'first' ? 'backlog' : 'live')
      emit()
    },
    onImportProgress: (progress) => {
      importProgress.done = progress.done
      importProgress.total = progress.total
      emit()
    },
    onPass: (m) => {
      manifest = m
      mirror(m.sources())
      enqueueUnindexed()
      emit(true)
    },
    reindexAll: () => {
      resetIndex(options.db())
      if (!manifest) return
      for (const sourcePath of manifest.sources()) {
        const entry = manifest.last(sourcePath)
        if (entry && locate(options.archiveRoot, entry.archivePath)?.main) enqueue(sourcePath, 'backlog')
      }
    },
    idle: () => (queued.size === 0 && !running ? Promise.resolve() : new Promise<void>((resolve) => waiters.push(resolve))),
    pending,
    status: async () => {
      const now = Date.now()
      if (!sizeCache || now - sizeCache.at > 10_000) sizeCache = { at: now, bytes: await dirSize(options.archiveRoot) }
      const dbFile = options.db().db.name
      let indexBytes = 0
      for (const suffix of ['', '-wal', '-shm']) indexBytes += (await fs.stat(dbFile + suffix).catch(() => undefined))?.size ?? 0
      return { importedFiles: importedFiles(), pendingFiles: pending(), ...extras(), archiveBytes: sizeCache.bytes, indexBytes }
    },
    stop: async () => {
      stopped = true
      if (running) await new Promise<void>((resolve) => waiters.push(resolve))
    }
  }
}
