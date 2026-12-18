import { createReadStream, promises as fs } from 'node:fs'
import { basename, dirname } from 'node:path'
import { performance } from 'node:perf_hooks'
import { createGunzip } from 'node:zlib'
import type { SessionOrigin, SessionSummary, TitleSource } from '../../../shared/contracts'
import type { ClaunesDb } from '../../db/database'
import { makeSessionsRepo } from '../../db/repositories'
import { mapLegacy, type LegacyOption } from '../../platform/legacyPath'
import { SESSION_DIR } from '../copy/copilotLayout'
import { CodexRolloutParser, rolloutThreadId } from './codexRollout'
import { CopilotEventsParser } from './copilotEvents'
import { TranscriptParser, type ParsedSession } from './parse'
import { redact } from './redact'

/**
 * One archived transcript (plain `.jsonl` or `.jsonl.gz`) of one source file, at one archive version.
 * Not the spec's `(archivePath, profileId, attribution)`: the index also needs the source path (its key in
 * `index_state`), the version (a new version replaces the rows) and the size (to skip an unchanged file).
 */
export interface IndexTarget {
  archivePath: string
  sourcePath: string
  version: number
  profileId: string
  /** Slice 14a: the root id the copy came from (an account id, `claude-home` or a fixture); stored as `account_id`. Defaults to `profileId`. */
  accountId?: string
  /** From `attributionFor(profileId, entry.sourceMtime, manifest.createdAt)`; 'mixed' marks a pre-install import. */
  attribution: 'exact' | 'mixed'
  /** Slice 77a: `codex` marks a Codex rollout (`codexRollout.ts` reads it; its session is found by thread id, B2.3); slice 80a: `copilot` marks the `events.jsonl` of a Copilot session folder (`copilotEvents.ts`; its session is found by Copilot session id). Absent is a Claude transcript; slice 186b: `local` (a local model account) has the Claude layout and is parsed like it. */
  layout?: 'claude' | 'codex' | 'copilot' | 'local'
  /** Uncompressed size of the archive copy (manifest `bytesCopied`). Unknown (omitted) means "run the pass". */
  size?: number
  /** ISO time used as the start of a session whose lines carry no timestamp. */
  sourceMtime: string
}

export interface IndexOptions {
  /** A slice of work ends after this many ms of parsing; the batch is committed and the loop yields. Default 4
   * (the commit costs about as much again, so a slice blocks the main process for roughly 5 to 10 ms). */
  sliceMs?: number
  /** Called between slices; default `setImmediate`. */
  yield?: () => Promise<void>
  /** A line longer than this is skipped without parsing. Default 16 MiB. */
  maxLineBytes?: number
  /** Observed after each slice, for the measurement script. */
  onSlice?: (ms: number) => void
  /** Checked after every committed slice; the pass ends there (progress is saved) when it says true. */
  shouldStop?: () => boolean
  /** Slice 190c (P1): a folder the transcript names under `~/.claunes` is stored as `~/.dozer/...` while `~/.claunes` is the link. Absent: as written. Wired by slice 190e. */
  legacy?: LegacyOption
}

export interface IndexResult {
  status: 'indexed' | 'unchanged'
  /** Uncompressed bytes read in this pass (not counting a skipped prefix of a gzip file). */
  bytesRead: number
  /** Uncompressed bytes scanned in total, including an unfinished last line. */
  scannedBytes: number
  linesParsed: number
  skippedLines: number
  /** Longest stretch of synchronous work between two awaits, in ms. */
  maxSliceMs: number
  slices: number
}

const DEFAULT_SLICE_MS = 4
/** A slice also ends when this much text is waiting to be redacted and inserted (about 4 ms of work). */
const SLICE_CHARS = 100_000
const DEFAULT_MAX_LINE = 16 * 1024 * 1024
const CHUNK = 256 * 1024
const SEQ_RANGE = 4294967296 // 2^32 rowids per file

/** `<uuid>.jsonl`, `<uuid>.jsonl.gz`, `<uuid>.v3.jsonl` and `<uuid>.v3.jsonl.gz` all belong to session `<uuid>`. */
export function sessionIdFor(archivePath: string): string {
  return basename(archivePath).replace(/\.gz$/, '').replace(/\.jsonl$/, '').replace(/\.v\d+$/, '')
}

interface StateRow {
  bytes_indexed: number
  scanned_bytes: number
  version: number
  ord: number
  next_seq: number
}

const locks = new Map<string, Promise<unknown>>()
function withLock<T>(key: string, fn: () => Promise<T>): Promise<T> {
  const previous = locks.get(key) ?? Promise.resolve()
  const run = previous.then(fn, fn)
  const tail = run.catch(() => undefined)
  locks.set(key, tail)
  void tail.then(() => {
    if (locks.get(key) === tail) locks.delete(key)
  })
  return run
}

/** Drops the whole index (a schema or redaction change). The caller re-queues every source. */
export function resetIndex(cdb: ClaunesDb): void {
  cdb.transaction(() => {
    cdb.db.exec('DELETE FROM session_fts; DELETE FROM index_state;')
  })
}

export function indexFile(cdb: ClaunesDb, target: IndexTarget, options: IndexOptions = {}): Promise<IndexResult> {
  return withLock(target.sourcePath, () => run(cdb, target, options))
}

const yieldLoop = (): Promise<void> => new Promise((resolve) => setImmediate(resolve))

/** Yields the bytes of the (decompressed) file from `start`, in chunks. */
async function* readFrom(path: string, start: number, gz: boolean): AsyncGenerator<Buffer> {
  if (!gz) {
    for await (const chunk of createReadStream(path, { start, highWaterMark: CHUNK })) yield chunk as Buffer
    return
  }
  const source = createReadStream(path, { highWaterMark: CHUNK })
  const gunzip = createGunzip({ chunkSize: CHUNK })
  source.on('error', (error) => gunzip.destroy(error))
  source.pipe(gunzip)
  let position = 0
  for await (const chunk of gunzip) {
    const buf = chunk as Buffer
    const end = position + buf.length
    if (end > start) yield position >= start ? buf : buf.subarray(start - position)
    position = end
  }
}

async function run(cdb: ClaunesDb, target: IndexTarget, options: IndexOptions): Promise<IndexResult> {
  const { db } = cdb
  const sliceMs = options.sliceMs ?? DEFAULT_SLICE_MS
  const yieldFn = options.yield ?? yieldLoop
  const maxLine = options.maxLineBytes ?? DEFAULT_MAX_LINE
  const sessions = makeSessionsRepo(cdb)
  // Slice 77a (B2.3): a rollout of a thread Claunes knows indexes into that session; an unknown thread is `codex-<thread id>`.
  const threadId = target.layout === 'codex' ? rolloutThreadId(basename(target.archivePath)) : null
  // Slice 80a (B2.3): the same for the events.jsonl of a Copilot session folder (the folder name is the Copilot session id).
  const folder = target.layout === 'copilot' ? basename(dirname(target.archivePath)) : ''
  const copilotId = folder !== '' && SESSION_DIR.test(folder) ? folder : null
  const sessionId =
    threadId !== null
      ? (sessions.findByCodexThread(threadId)?.id ?? `codex-${threadId}`)
      : copilotId !== null
        ? (sessions.findByCopilotSession(copilotId)?.id ?? `copilot-${copilotId}`)
        : sessionIdFor(target.archivePath)

  // Slice 90 (B9.1, P16): the history of a space that was moved to the Trash is not indexed again, also after a full rebuild.
  if (sessions.get(sessionId)?.trashedAt) return { status: 'unchanged', bytesRead: 0, scannedBytes: 0, linesParsed: 0, skippedLines: 0, maxSliceMs: 0, slices: 0 }

  const state = db.prepare('SELECT bytes_indexed, scanned_bytes, version, ord, next_seq FROM index_state WHERE source_path = ?').get(target.sourcePath) as StateRow | undefined
  if (state && state.version === target.version && target.size !== undefined && state.scanned_bytes >= target.size) {
    return { status: 'unchanged', bytesRead: 0, scannedBytes: state.scanned_bytes, linesParsed: 0, skippedLines: 0, maxSliceMs: 0, slices: 0 }
  }

  const fresh = !state || state.version !== target.version
  let ord: number
  let seq: number
  let offset: number
  if (state && !fresh) {
    ord = state.ord
    seq = state.next_seq
    offset = state.bytes_indexed
  } else {
    ord = state?.ord ?? (db.prepare('SELECT COALESCE(MAX(ord), 0) + 1 AS n FROM index_state').get() as { n: number }).n
    seq = 1
    offset = 0
    // A new version (or a pass after resetIndex) starts from zero: the session's old derived rows go first.
    cdb.transaction(() => {
      db.prepare('DELETE FROM session_fts WHERE rowid >= ? AND rowid < ?').run(ord * SEQ_RANGE, (ord + 1) * SEQ_RANGE)
      db.prepare('DELETE FROM session_tools WHERE session_id = ?').run(sessionId)
      db.prepare('DELETE FROM session_files WHERE session_id = ?').run(sessionId)
    })
  }

  const insertFts = db.prepare('INSERT INTO session_fts (rowid, session_id, kind, text) VALUES (?, ?, ?, ?)')
  const deleteFts = db.prepare('DELETE FROM session_fts WHERE rowid = ?')
  const upsertTool = db.prepare('INSERT INTO session_tools (session_id, tool, count) VALUES (?, ?, ?) ON CONFLICT(session_id, tool) DO UPDATE SET count = count + excluded.count')
  const upsertFile = db.prepare('INSERT INTO session_files (session_id, path, count) VALUES (?, ?, ?) ON CONFLICT(session_id, path) DO UPDATE SET count = count + excluded.count')
  const setAttribution = db.prepare('UPDATE sessions SET attribution = ? WHERE id = ?')
  const saveState = db.prepare(
    `INSERT INTO index_state (source_path, bytes_indexed, indexed_at, session_id, version, scanned_bytes, ord, next_seq)
     VALUES (@source_path, @bytes_indexed, @indexed_at, @session_id, @version, @scanned_bytes, @ord, @next_seq)
     ON CONFLICT(source_path) DO UPDATE SET bytes_indexed = excluded.bytes_indexed, indexed_at = excluded.indexed_at,
       session_id = excluded.session_id, version = excluded.version, scanned_bytes = excluded.scanned_bytes,
       ord = excluded.ord, next_seq = excluded.next_seq`
  )

  // The first commit of a fresh pass ignores the session row it finds (it describes the old content).
  let mergeExisting = !fresh
  let titleStored = !fresh // is the title row (seq 0) present in the index?
  let storedTitle = ''
  const parser = target.layout === 'codex' ? new CodexRolloutParser() : target.layout === 'copilot' ? new CopilotEventsParser() : new TranscriptParser()
  const result: IndexResult = { status: 'indexed', bytesRead: 0, scannedBytes: offset, linesParsed: 0, skippedLines: 0, maxSliceMs: 0, slices: 0 }

  const commit = (consumed: number, scanned: number): void => {
    const delta = parser.take()
    cdb.transaction(() => {
      const existing = sessions.get(sessionId)
      const liveRow = existing?.origin === 'claunes' ? existing : undefined
      const base = mergeExisting ? existing : undefined
      let title = ''
      if (liveRow) {
        title = liveRow.title // the live manager owns this row: only its derived index data is written
      } else {
        const next = composeSession(sessionId, target, base, delta, threadId, copilotId, options.legacy)
        sessions.upsert(next)
        setAttribution.run(target.attribution, sessionId)
        title = next.title
      }
      mergeExisting = true

      for (const [tool, count] of Object.entries(delta.tools)) upsertTool.run(sessionId, tool, count)
      for (const [path, count] of Object.entries(delta.files)) upsertFile.run(sessionId, path, count)

      const maskedTitle = redact(title)
      if (maskedTitle !== storedTitle || !titleStored) {
        deleteFts.run(ord * SEQ_RANGE)
        if (maskedTitle.trim()) insertFts.run(ord * SEQ_RANGE, sessionId, 'title', maskedTitle)
        storedTitle = maskedTitle
        titleStored = true
      }
      for (const entry of delta.texts) {
        const text = redact(entry.text)
        if (text.trim().length === 0) continue
        insertFts.run(ord * SEQ_RANGE + seq++, sessionId, entry.kind, text)
      }
      saveState.run({
        source_path: target.sourcePath, bytes_indexed: consumed, indexed_at: new Date().toISOString(), session_id: sessionId,
        version: target.version, scanned_bytes: scanned, ord, next_seq: seq
      })
    })
  }

  // ---- stream the file line by line, in slices --------------------------------------------------------------------
  const gz = target.archivePath.endsWith('.gz')
  let consumed = offset // end of the last complete line that was handed to the parser
  let scanned = offset
  let sliceStart = performance.now()
  let blockStart = sliceStart
  let carry: Buffer[] = []
  let carryLen = 0
  let discarding = false

  const note = (): void => {
    const ms = performance.now() - blockStart
    if (ms > result.maxSliceMs) result.maxSliceMs = ms
    result.slices++
    options.onSlice?.(ms)
  }
  const endSlice = async (): Promise<void> => {
    commit(consumed, scanned)
    note()
    await yieldFn()
    sliceStart = blockStart = performance.now()
  }
  const handleLine = (bytes: Buffer): void => {
    if (bytes.length === 0) return
    if (bytes.length > maxLine) {
      result.skippedLines++
      return
    }
    if (parser.push(bytes.toString('utf8'))) result.linesParsed++
  }

  let stopped = false
  try {
    outer: for await (const chunk of readFrom(target.archivePath, offset, gz)) {
      blockStart = performance.now()
      const chunkStart = scanned
      scanned += chunk.length
      result.bytesRead += chunk.length
      let from = 0
      for (;;) {
        const nl = chunk.indexOf(10, from)
        if (nl === -1) {
          const rest = chunk.subarray(from)
          if (rest.length > 0) {
            if (discarding) {
              // keep counting nothing: the line is already known to be too long
            } else if (carryLen + rest.length > maxLine) {
              carry = []
              carryLen = 0
              discarding = true
            } else {
              carry.push(rest)
              carryLen += rest.length
            }
          }
          break
        }
        const head = chunk.subarray(from, nl)
        if (discarding) {
          result.skippedLines++
          discarding = false
        } else if (carryLen > 0) {
          carry.push(head)
          handleLine(Buffer.concat(carry))
        } else {
          handleLine(head)
        }
        carry = []
        carryLen = 0
        from = nl + 1
        consumed = chunkStart + from
        if (performance.now() - sliceStart >= sliceMs || parser.pendingTextChars >= SLICE_CHARS) {
          await endSlice()
          if (options.shouldStop?.()) {
            stopped = true
            break outer
          }
        }
      }
      if (performance.now() - sliceStart >= sliceMs || parser.pendingTextChars >= SLICE_CHARS) {
        await endSlice()
        if (options.shouldStop?.()) {
          stopped = true
          break
        }
      } else note()
      blockStart = performance.now()
    }
    // A last line without a newline: accepted when it is complete JSON (a finished file), left alone otherwise.
    if (!stopped && !discarding && carryLen > 0) {
      const tail = Buffer.concat(carry)
      if (tail.length <= maxLine && parser.push(tail.toString('utf8'))) {
        result.linesParsed++
        consumed = scanned
      }
    }
  } finally {
    blockStart = performance.now()
  }
  if (!stopped) {
    commit(consumed, scanned)
    note()
  }
  result.scannedBytes = scanned
  return result
}

function composeSession(sessionId: string, target: IndexTarget, base: SessionSummary | undefined, d: ParsedSession, threadId: string | null = null, copilotId: string | null = null, legacy?: LegacyOption): SessionSummary {
  let title = base?.title ?? ''
  let titleSource: TitleSource = base?.titleSource ?? 'first_message'
  if (d.customTitle) {
    title = d.customTitle
    titleSource = 'manual'
  } else if (d.aiTitle && titleSource !== 'manual') {
    title = d.aiTitle
    titleSource = 'generated'
  } else if (!title && d.firstPrompt) {
    title = d.firstPrompt.replace(/\s+/g, ' ').trim().slice(0, threadId !== null || copilotId !== null ? 60 : 80)
    titleSource = 'first_message'
  }
  title = redact(title)
  const startedAt = [base?.startedAt, d.startedAt].filter((v): v is string => !!v).sort()[0] ?? target.sourceMtime
  const endedAt = [base?.endedAt, d.endedAt].filter((v): v is string => !!v).sort().pop() ?? null
  const origin: SessionOrigin = base?.origin ?? (target.attribution === 'mixed' ? 'import' : 'external')
  return {
    id: sessionId,
    // A session Claunes started keeps its profile; a transcript from outside has only the root it was found in.
    profileId: base?.profileId || target.profileId,
    accountId: base?.accountId ?? target.accountId ?? target.profileId,
    projectPath: base?.projectPath || mapLegacy(d.cwd, legacy) || '',
    title,
    titleSource,
    origin,
    // Decisions 27/28: sessions from outside Claunes are archive-only; 'done' keeps them out of the live tree and Needs me.
    status: base?.status ?? 'done',
    waitingKind: base?.waitingKind ?? null,
    unread: base?.unread ?? false,
    needsMeSince: base?.needsMeSince ?? null,
    model: d.model || base?.model || null,
    permissionMode: base?.permissionMode ?? 'default',
    startedAt,
    endedAt,
    turns: (base?.turns ?? 0) + d.turns,
    // Slice 77a (decision 813): an external Codex row carries its thread, so it can be resumed on its account.
    ...(base?.codexThreadId || threadId ? { codexThreadId: base?.codexThreadId ?? threadId! } : {}),
    // Slice 80a (P6): an external Copilot row carries its session id, so it can be resumed on its account.
    ...(base?.copilotSessionId || copilotId ? { copilotSessionId: base?.copilotSessionId ?? copilotId! } : {})
  }
}

/** True when `path` exists and is a regular file (used to decide `resumable`). */
export async function isFile(path: string): Promise<boolean> {
  try {
    return (await fs.stat(path)).isFile()
  } catch {
    return false
  }
}
