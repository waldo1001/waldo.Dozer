import { createReadStream, createWriteStream, promises as fs } from 'node:fs'
import { pipeline } from 'node:stream/promises'
import type { Transform } from 'node:stream'
import { createGunzip, createGzip } from 'node:zlib'
import { log } from '../../platform/log'
import { hashStream, withSourceLock } from './copier'
import type { Manifest, ManifestEntry } from './manifest'

export interface CompressOptions {
  /** Epoch ms; tests pass a fixed clock. */
  now?: number
  /** Called between files; the work pauses (returns early) when it says false. */
  idle?: () => boolean
  /** Test seam: replace the compressor to prove a bad gzip never deletes the plain copy. */
  gzip?: () => Transform
  signal?: AbortSignal
}

export interface CompressResult {
  compressed: number
  skipped: number
  failed: number
}

/** An archive copy `<archive>/<account>/codex/generated_images/.../<name>.png|jpg|jpeg|webp` (also `.v<n>.`): a gzipped picture saves nothing and the replay reads plain files. */
const CODEX_PICTURE = /[\\/]codex[\\/]generated_images[\\/].*\.(?:png|jpe?g|webp)$/i

/** Slice 80a (P3): a copy of a Copilot session folder; only the folder's own `events.jsonl` (also `events.v<n>.jsonl`) is gzipped, every other Copilot copy (also a file named so below `files/`) stays plain. */
const COPILOT_COPY = /[\\/]copilot[\\/]session-state[\\/]/
const COPILOT_EVENTS = /[\\/]copilot[\\/]session-state[\\/][^\\/]+[\\/]events(?:\.v\d+)?\.jsonl$/

export const DAY_MS = 24 * 60 * 60 * 1000

/**
 * Gzip archive copies whose source mtime is older than `olderThanMs`. The only delete in the archive lives
 * here: the plain copy, after the `.gz` was decompressed and found byte-identical (sha-256 and size), after
 * the manifest already points at the `.gz`, and only if it is still a regular, unchanged file.
 * (The half-written `.gz.tmp` of a failed attempt is also removed; it is our own temp file, never a copy.)
 */
export async function compressFinished(manifest: Manifest, olderThanMs: number = DAY_MS, options: CompressOptions = {}): Promise<CompressResult> {
  const result: CompressResult = { compressed: 0, skipped: 0, failed: 0 }
  const now = options.now ?? Date.now()
  for (const sourcePath of manifest.sources()) {
    for (const entry of [...manifest.entries(sourcePath)]) {
      if (entry.compressed) continue
      if (options.signal?.aborted) return result
      if (options.idle && !options.idle()) return result
      const mtime = Date.parse(entry.sourceMtime)
      if (Number.isNaN(mtime) || now - mtime < olderThanMs) {
        result.skipped++
        continue
      }
      try {
        const done = await withSourceLock(sourcePath, () => compressEntry(manifest, sourcePath, entry, options))
        if (done) result.compressed++
        else result.skipped++
      } catch (error) {
        result.failed++
        log('warn', 'archive', 'compress failed, plain copy kept', { archivePath: entry.archivePath, error: String(error) })
      }
      await new Promise((resolve) => setImmediate(resolve))
    }
  }
  return result
}

async function compressEntry(manifest: Manifest, sourcePath: string, entry: ManifestEntry, options: CompressOptions): Promise<boolean> {
  const plain = entry.archivePath
  // Slice 77a (decision 810): a Codex `.zst` rollout is already compressed; it stays as it was copied. Review round: so does a Codex picture.
  if (entry.compressed || plain.endsWith('.gz') || plain.endsWith('.zst') || CODEX_PICTURE.test(plain)) return false
  if (COPILOT_COPY.test(plain) && !COPILOT_EVENTS.test(plain)) return false
  const before = await fs.lstat(plain).catch(() => undefined)
  if (!before || !before.isFile()) return false

  // A source that changed since its last copy is not finished: the watcher will append first.
  const source = await fs.stat(sourcePath).catch(() => undefined)
  if (source && new Date(source.mtimeMs).toISOString() !== entry.sourceMtime && manifest.last(sourcePath) === entry) return false

  const gz = `${plain}.gz`
  const tmp = `${gz}.tmp`
  try {
    await pipeline(createReadStream(plain), options.gzip ? options.gzip() : createGzip(), createWriteStream(tmp, { flags: 'w' }))
    const [original, roundTrip] = await Promise.all([
      hashStream(createReadStream(plain)),
      hashStream(createReadStream(tmp).pipe(createGunzip()))
    ])
    if (original.bytes !== before.size || roundTrip.bytes !== original.bytes || roundTrip.sha256 !== original.sha256) {
      throw new Error('gzip does not round-trip to the plain copy')
    }
    const after = await fs.lstat(plain)
    if (!after.isFile() || after.size !== before.size || after.mtimeMs !== before.mtimeMs) return false
    await fs.rename(tmp, gz)
  } catch (error) {
    await fs.rm(tmp, { force: true })
    throw error
  }

  // The manifest points at the .gz on disk before the plain copy goes away.
  entry.archivePath = gz
  entry.compressed = true
  manifest.touch()
  await manifest.save()
  await fs.unlink(plain)
  return true
}
