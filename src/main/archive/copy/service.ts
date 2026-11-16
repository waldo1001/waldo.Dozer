import { join } from 'node:path'
import { log } from '../../platform/log'
import { paths } from '../../platform/paths'
import { compressFinished, DAY_MS } from './compress'
import type { ArchiveRoot, CopyDecision } from './copier'
import { importExisting, type ImportProgress, type ImportResult } from './importer'
import { Manifest } from './manifest'
import { startArchiveWatcher, type ArchiveWatcher } from './watcher'

export interface ArchiveCopyOptions {
  /** Injected: where transcripts live, per profile. Called again on every rescan, so new profiles are picked up. */
  roots: () => ArchiveRoot[]
  /** Slice 08 can pass "no session is streaming"; the import and compression wait while false. */
  idle?: () => boolean
  archiveRoot?: string
  debounceMs?: number
  rescanMs?: number
  onProgress?: (progress: ImportProgress) => void
  /** A source file was copied or appended to (import or live watcher). Slice 10 mirrors it into the database and indexes it. */
  onCopied?: (event: ArchiveCopiedEvent) => void
  /** After every import pass and every compression pass: the manifest is complete or has changed on disk. */
  onPass?: (manifest: Manifest) => void
}

export interface ArchiveCopiedEvent {
  sourcePath: string
  decision: CopyDecision
  root: ArchiveRoot
  manifest: Manifest
}

export interface ArchiveCopyHandle {
  manifest: Manifest
  watcher: ArchiveWatcher
  /** Resolves when the background import and the first compression pass are done (or stopped). */
  background: Promise<void>
  /** Session end: copy everything pending right now. */
  flush: () => Promise<void>
  copyNow: (sourcePath: string) => Promise<void>
  stop: () => Promise<void>
}

/**
 * The archive copier as one unit: manifest, live watcher, a one-off background import (repeated when the set of
 * roots changes) and gzip of finished files after the import and daily. Does nothing while `roots()` is empty.
 */
export async function startArchiveCopy(options: ArchiveCopyOptions): Promise<ArchiveCopyHandle> {
  const archiveRoot = options.archiveRoot ?? paths.archive()
  const manifest = await Manifest.load(join(archiveRoot, 'manifest.json'))
  if (manifest.isNew && options.roots().length > 0) await manifest.save(true) // records the install time
  const abort = new AbortController()
  const notifyCopied = (sourcePath: string, decision: CopyDecision, root: ArchiveRoot): void => {
    try {
      options.onCopied?.({ sourcePath, decision, root, manifest })
    } catch (error) {
      log('warn', 'archive', 'onCopied hook failed', { error: String(error) })
    }
  }
  const notifyPass = (): void => {
    try {
      options.onPass?.(manifest)
    } catch (error) {
      log('warn', 'archive', 'onPass hook failed', { error: String(error) })
    }
  }
  const watcher = startArchiveWatcher({
    roots: options.roots, manifest, archiveRoot, debounceMs: options.debounceMs, rescanMs: options.rescanMs, onCopied: notifyCopied
  })

  const rootsKey = (): string => options.roots().map((r) => `${r.profileId}\0${r.configDir}\0${r.layout ?? ''}`).sort().join('\n')
  const runImport = async (): Promise<ImportResult | undefined> => {
    if (options.roots().length === 0) return undefined
    return importExisting({
      roots: options.roots, manifest, archiveRoot, onProgress: options.onProgress, idle: options.idle, signal: abort.signal,
      onCopied: notifyCopied
    })
  }
  const runCompress = async (): Promise<void> => {
    if (abort.signal.aborted) return
    const result = await compressFinished(manifest, DAY_MS, { idle: options.idle, signal: abort.signal })
    if (result.compressed > 0 || result.failed > 0) log('info', 'archive', 'compression pass', { ...result })
    notifyPass()
  }

  let importedKey = rootsKey()
  const cycle = async (): Promise<void> => {
    try {
      const result = await runImport()
      if (result) log('info', 'archive', 'import pass', { ...result })
      notifyPass()
      await runCompress()
    } catch (error) {
      log('warn', 'archive', 'background pass failed', { error: String(error) })
    }
  }
  let background = cycle()

  const timer = setInterval(() => {
    const key = rootsKey()
    if (key !== importedKey) {
      importedKey = key
      background = background.then(cycle)
    }
  }, options.rescanMs ?? 60_000)
  timer.unref?.()
  const daily = setInterval(() => {
    background = background.then(() => runCompress().catch((error) => log('warn', 'archive', 'daily compression failed', { error: String(error) })))
  }, DAY_MS)
  daily.unref?.()

  return {
    manifest,
    watcher,
    get background() {
      return background
    },
    flush: () => watcher.flush(),
    copyNow: (sourcePath) => watcher.copyNow(sourcePath),
    stop: async () => {
      clearInterval(timer)
      clearInterval(daily)
      abort.abort()
      await background
      await watcher.stop()
    }
  } as ArchiveCopyHandle
}
