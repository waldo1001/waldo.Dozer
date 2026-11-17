import { promises as fs } from 'node:fs'
import { resolve, sep } from 'node:path'
import { log } from '../../platform/log'
import { acceptsSource, sourceDirsOf } from './codexLayout'
import { archiveDirFor, copyOne, decide, type ArchiveRoot, type CopyDecision } from './copier'
import type { Manifest } from './manifest'
import { walkFiles } from './walk'

export interface ImportProgress {
  done: number
  total: number
  copied: number
  skipped: number
  failed: number
  /** The file just handled; a path only, never content. */
  current?: string
}

export interface ImportResult {
  total: number
  copied: number
  skipped: number
  failed: number
  stopped: boolean
}

export interface ImportOptions {
  roots: () => ArchiveRoot[]
  manifest: Manifest
  archiveRoot: string
  onProgress?: (progress: ImportProgress) => void
  /** Slice 08 can pass "no session is streaming". The import waits while this is false. */
  idle?: () => boolean
  idleCheckMs?: number
  signal?: AbortSignal
  /** Called after a file was copied (first copy, append or new version); slice 10 indexes it. */
  onCopied?: (sourcePath: string, decision: CopyDecision, root: ArchiveRoot) => void
}

/** True when `child` is `parent` or below it. */
export function isInside(parent: string, child: string): boolean {
  const p = resolve(parent)
  const c = resolve(child)
  return c === p || c.startsWith(p.endsWith(sep) ? p : p + sep)
}

const tick = () => new Promise<void>((r) => setImmediate(r))
const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms))

/**
 * Copy everything under every `<configDir>/projects` (a Codex home: its rollouts and pictures) that the manifest does not know, and bring files that
 * changed while the app was off up to date. Lowest priority: yields between files and waits while `idle()` is
 * false. Resumable: the manifest is the checkpoint (saved every 25 files and at the end). Oldest files first.
 */
export async function importExisting(options: ImportOptions): Promise<ImportResult> {
  const { manifest, archiveRoot, signal } = options
  const idle = options.idle ?? (() => true)
  const idleCheckMs = options.idleCheckMs ?? 1000
  const work: Array<{ root: ArchiveRoot; path: string; mtimeMs: number }> = []
  for (const root of options.roots()) {
    // An archive inside a config dir would be copied into itself and means a config dir gets written to.
    if (isInside(root.configDir, archiveRoot)) {
      log('error', 'archive', 'archive root is inside a config dir, root skipped', { profileId: root.profileId })
      continue
    }
    // Slice 77a: a Codex root walks its three folders and takes only rollouts and pictures; a Claude root takes everything below `projects`.
    for (const dir of sourceDirsOf(root)) {
      for (const file of await walkFiles(dir)) if (acceptsSource(root, file.path)) work.push({ root, path: file.path, mtimeMs: file.mtimeMs })
    }
  }
  work.sort((a, b) => a.mtimeMs - b.mtimeMs)

  const result: ImportResult = { total: work.length, copied: 0, skipped: 0, failed: 0, stopped: false }
  let done = 0
  const report = (current?: string): void => {
    options.onProgress?.({ done, total: result.total, copied: result.copied, skipped: result.skipped, failed: result.failed, current })
  }

  for (const item of work) {
    while (!idle()) {
      if (signal?.aborted) break
      await sleep(idleCheckMs)
    }
    if (signal?.aborted) {
      result.stopped = true
      break
    }
    try {
      const st = await fs.stat(item.path)
      const unchanged = decide(st.size, new Date(st.mtimeMs).toISOString(), manifest.last(item.path)).kind === 'skip'
      if (unchanged) {
        result.skipped++
      } else {
        const decision = await copyOne(item.path, archiveDirFor(archiveRoot, item.root, item.path), manifest)
        if (decision.kind === 'skip') result.skipped++
        else {
          result.copied++
          try {
            options.onCopied?.(item.path, decision, item.root)
          } catch (error) {
            log('warn', 'archive', 'onCopied hook failed', { error: String(error) })
          }
        }
      }
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') result.skipped++
      else {
        result.failed++
        log('warn', 'archive', 'import: copy failed, will retry next run', { path: item.path, error: String(error) })
      }
    }
    done++
    report(item.path)
    if (done % 25 === 0) await manifest.save()
    await tick()
  }
  await manifest.save()
  return result
}
