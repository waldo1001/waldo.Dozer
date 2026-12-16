import { createHash } from 'node:crypto'
import { constants as fsConstants, promises as fs } from 'node:fs'
import { basename, extname, join, relative, resolve, sep } from 'node:path'
import type { Readable } from 'node:stream'
import { log } from '../../platform/log'
import { codexArchiveDirFor } from './codexLayout'
import { copilotArchiveDirFor } from './copilotLayout'
import type { Manifest, ManifestEntry } from './manifest'

export type CopyKind = 'skip' | 'append' | 'new_version' | 'first'
export interface CopyDecision {
  kind: CopyKind
}

export interface ArchiveRoot {
  profileId: string
  configDir: string
  /** Slice 77a: `codex` is a Codex home (rollouts and pictures only, `codexLayout.ts`); slice 80a: `copilot` is a Copilot home (session folders only, `copilotLayout.ts`); absent is a Claude config dir; slice 186b: `local` (a local model account) is the same as `claude`. */
  layout?: 'claude' | 'codex' | 'copilot' | 'local'
}

/** Open flags that refuse a symlink at the last path segment: the archive never follows a link, for every root. */
const READ_NOFOLLOW = fsConstants.O_RDONLY | fsConstants.O_NOFOLLOW

const WINDOW = 4096
const CHUNK = 1024 * 1024

/**
 * Pure decision from what is known about the source and the last copy. 'append' with an unchanged size means
 * "the mtime moved, verify the content": `copyOne` turns that into skip or new_version.
 */
export function decide(sourceSize: number, sourceMtime: string, last?: ManifestEntry): CopyDecision {
  if (!last) return { kind: 'first' }
  if (sourceSize < last.bytesCopied) return { kind: 'new_version' }
  if (sourceSize === last.bytesCopied && sourceMtime === last.sourceMtime) return { kind: 'skip' }
  return { kind: 'append' }
}

/** `<archive>/<profileId>/projects/<path of the source's folder below <configDir>/projects>`; a Codex root maps to `<archive>/<profileId>/codex/...`, a Copilot root to `<archive>/<profileId>/copilot/...`. */
export function archiveDirFor(archiveRoot: string, root: ArchiveRoot, sourcePath: string): string {
  if (root.layout === 'codex') return codexArchiveDirFor(archiveRoot, root, sourcePath)
  if (root.layout === 'copilot') return copilotArchiveDirFor(archiveRoot, root, sourcePath)
  const projects = join(root.configDir, 'projects')
  const rel = relative(projects, resolve(sourcePath))
  if (rel === '' || rel.startsWith('..') || resolve(sourcePath).split(sep).includes('..')) {
    throw new Error('source is not below the profile projects folder')
  }
  const dirRel = relative(projects, join(resolve(sourcePath), '..'))
  return join(archiveRoot, root.profileId, 'projects', dirRel)
}

export function versionedName(name: string, version: number): string {
  if (version <= 1) return name
  const ext = extname(name)
  return `${name.slice(0, name.length - ext.length)}.v${version}${ext}`
}

// One copy or compression per source at a time, so an append never races a compression of the same file.
const locks = new Map<string, Promise<unknown>>()
export function withSourceLock<T>(sourcePath: string, fn: () => Promise<T>): Promise<T> {
  const previous = locks.get(sourcePath) ?? Promise.resolve()
  const run = previous.then(fn, fn)
  const tail = run.catch(() => undefined)
  locks.set(sourcePath, tail)
  void tail.then(() => {
    if (locks.get(sourcePath) === tail) locks.delete(sourcePath)
  })
  return run
}

async function exists(path: string): Promise<boolean> {
  try {
    await fs.lstat(path)
    return true
  } catch {
    return false
  }
}

async function regularSize(path: string): Promise<number | undefined> {
  try {
    const st = await fs.lstat(path)
    return st.isFile() ? st.size : undefined
  } catch {
    return undefined
  }
}

async function readWindow(path: string, position: number, length: number): Promise<Buffer> {
  const handle = await fs.open(path, READ_NOFOLLOW)
  try {
    const buffer = Buffer.alloc(length)
    const { bytesRead } = await handle.read(buffer, 0, length, position)
    return buffer.subarray(0, bytesRead)
  } finally {
    await handle.close()
  }
}

/** Head and tail windows of the archive copy equal the same bytes of the source. */
async function windowsMatch(archivePath: string, sourcePath: string, archiveSize: number): Promise<boolean> {
  if (archiveSize === 0) return true
  const head = Math.min(WINDOW, archiveSize)
  const tailStart = Math.max(0, archiveSize - WINDOW)
  const checks: Array<[number, number]> = [[0, head]]
  if (tailStart > head) checks.push([tailStart, archiveSize - tailStart])
  for (const [position, length] of checks) {
    const [a, b] = await Promise.all([readWindow(archivePath, position, length), readWindow(sourcePath, position, length)])
    if (a.length !== length || !a.equals(b)) return false
  }
  return true
}

export async function hashStream(stream: Readable): Promise<{ sha256: string; bytes: number }> {
  const hash = createHash('sha256')
  let bytes = 0
  for await (const chunk of stream) {
    hash.update(chunk as Buffer)
    bytes += (chunk as Buffer).length
  }
  return { sha256: hash.digest('hex'), bytes }
}

/** The first `length` bytes of both files are identical. */
async function sameBytes(archivePath: string, sourcePath: string, length: number): Promise<boolean> {
  if (length === 0) return true
  const hashPrefix = async (path: string): Promise<{ sha256: string; bytes: number }> => {
    const handle = await fs.open(path, READ_NOFOLLOW)
    return hashStream(handle.createReadStream({ start: 0, end: length - 1 })) // closes the handle when the stream ends
  }
  const [a, b] = await Promise.all([hashPrefix(archivePath), hashPrefix(sourcePath)])
  return a.bytes === length && a.bytes === b.bytes && a.sha256 === b.sha256
}

/**
 * Copy source bytes [start, end) into `dest`. `flag` 'wx' creates (never overwrites), 'a' appends. Returns the
 * number of bytes written. Data is flushed to disk before the caller records it in the manifest.
 */
async function copyRange(sourcePath: string, dest: string, start: number, end: number, flag: 'wx' | 'a'): Promise<number> {
  const src = await fs.open(sourcePath, READ_NOFOLLOW)
  try {
    const out = await fs.open(dest, flag)
    try {
      const buffer = Buffer.allocUnsafe(Math.min(CHUNK, Math.max(1, end - start)))
      let position = start
      let written = 0
      while (position < end) {
        const { bytesRead } = await src.read(buffer, 0, Math.min(buffer.length, end - position), position)
        if (bytesRead === 0) break
        await out.write(buffer, 0, bytesRead)
        position += bytesRead
        written += bytesRead
      }
      await out.sync()
      return written
    } finally {
      await out.close()
    }
  } finally {
    await src.close()
  }
}

export interface CopyOptions {
  now?: () => Date
}

/**
 * Bring the archive copy of one source file up to date. Opens the source read-only, never truncates or
 * deletes anything, never overwrites an existing archive file. Throws on I/O errors (callers log and retry).
 */
export function copyOne(sourcePath: string, archiveDir: string, manifest: Manifest, options: CopyOptions = {}): Promise<CopyDecision> {
  return withSourceLock(sourcePath, () => copyLocked(sourcePath, archiveDir, manifest, options))
}

async function copyLocked(sourcePath: string, archiveDir: string, manifest: Manifest, options: CopyOptions): Promise<CopyDecision> {
  const now = options.now ?? (() => new Date())
  const st = await fs.lstat(sourcePath) // a symlink is never copied (it could point at a login file)
  if (!st.isFile()) return { kind: 'skip' }
  const name = basename(sourcePath)
  const mtime = new Date(st.mtimeMs).toISOString()
  if (resolve(archiveDir, name) === resolve(sourcePath)) throw new Error('refusing to copy a file onto itself')
  await fs.mkdir(archiveDir, { recursive: true })

  const record = (version: number, archivePath: string, bytes: number): void => {
    manifest.add(sourcePath, {
      archivePath, version, bytesCopied: bytes, sourceSize: st.size, sourceMtime: mtime, compressed: false,
      copiedAt: now().toISOString()
    })
  }
  /** Full copy under the first free `<name>.v<n>` (never overwrites, never reuses a name that has a .gz). */
  const newVersion = async (startAt: number): Promise<CopyDecision> => {
    let version = Math.max(2, startAt)
    let dest = join(archiveDir, versionedName(name, version))
    while ((await exists(dest)) || (await exists(dest + '.gz'))) {
      version++
      dest = join(archiveDir, versionedName(name, version))
    }
    const written = await copyRange(sourcePath, dest, 0, st.size, 'wx')
    record(version, dest, written)
    manifest.scheduleSave()
    log('info', 'archive', 'new version archived', { sourcePath, version })
    return { kind: 'new_version' }
  }

  const last = manifest.last(sourcePath)
  const decision = decide(st.size, mtime, last)

  if (decision.kind === 'skip') return decision

  if (decision.kind === 'first') {
    const dest = join(archiveDir, name)
    const plainSize = await regularSize(dest)
    if (plainSize === undefined && !(await exists(dest)) && !(await exists(dest + '.gz'))) {
      const written = await copyRange(sourcePath, dest, 0, st.size, 'wx')
      record(1, dest, written)
      manifest.scheduleSave()
      return decision
    }
    // The archive already holds a file with this name but the manifest does not know it: an interrupted first
    // copy (a prefix of the source) is adopted and continued; anything else is left alone.
    if (plainSize !== undefined && plainSize <= st.size && (await sameBytes(dest, sourcePath, plainSize))) {
      const written = await copyRange(sourcePath, dest, plainSize, st.size, 'a')
      record(1, dest, plainSize + written)
      manifest.scheduleSave()
      return decision
    }
    return newVersion(2)
  }

  if (!last) throw new Error('unreachable: no previous copy')
  if (decision.kind === 'new_version') return newVersion(last.version + 1)

  // append (or "mtime moved, verify"): only onto a plain, readable, matching archive file.
  if (last.compressed) return newVersion(last.version + 1)
  const archiveSize = await regularSize(last.archivePath)
  if (archiveSize === undefined || archiveSize > st.size) return newVersion(last.version + 1)
  // Start from the real archive size: a crash may have left bytes the manifest never recorded.
  const verified =
    archiveSize === st.size
      ? await sameBytes(last.archivePath, sourcePath, archiveSize)
      : await windowsMatch(last.archivePath, sourcePath, archiveSize)
  if (!verified) return newVersion(last.version + 1)
  if (archiveSize === st.size) {
    last.sourceSize = st.size
    last.sourceMtime = mtime
    last.bytesCopied = archiveSize
    manifest.scheduleSave()
    return { kind: 'skip' }
  }
  const written = await copyRange(sourcePath, last.archivePath, archiveSize, st.size, 'a')
  last.bytesCopied = archiveSize + written
  last.sourceSize = st.size
  last.sourceMtime = mtime
  last.copiedAt = now().toISOString()
  manifest.scheduleSave()
  return decision
}

