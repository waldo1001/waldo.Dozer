import { promises as fs } from 'node:fs'
import { basename, dirname, join } from 'node:path'
import type { Account, AccountId, SessionId, SessionSummary } from '../../shared/contracts'
import { walkFiles } from '../archive/copy/walk'
import { findTranscript } from '../archive/sessionEnd'
import type { ClaunesDb } from '../db/database'

/**
 * Decision 90 (slice 22): where the transcript of a session can be read from for a handover. Read-only: nothing here
 * writes, and only one source is used per handover (P7).
 */
export interface HandoverFile {
  /** `projects/<slug>/<id>.jsonl` or `projects/<slug>/<id>/<rest>`: the path below the config dir, never absolute. */
  relPath: string
  /** Where the bytes are read from (the live file or the archive copy). */
  from: string
  /** The archive copy is gzipped: the target gets the gunzipped bytes. */
  gz: boolean
  /** On-disk size of `from`. */
  bytes: number
}

export interface HandoverSource {
  kind: 'account' | 'archive'
  files: HandoverFile[]
  bytes: number
}

export interface ArchiveFileForHandover {
  sourcePath: string
  archivePath: string
  version: number
  compressed: boolean
  /** `archive_files.copied_at`: when this version was copied. `version` only orders rows of ONE `source_path`. */
  copiedAt: string
}

/** The archived files of one session under one account (`archive_files.account_id` = the account id, decision 62). */
export function archiveFilesForSession(cdb: ClaunesDb, sessionId: SessionId, accountId: AccountId): ArchiveFileForHandover[] {
  const rows = cdb.db
    .prepare('SELECT source_path, archive_path, version, compressed, copied_at FROM archive_files WHERE session_id = ? AND account_id = ?')
    .all(sessionId, accountId) as { source_path: string; archive_path: string; version: number; compressed: number; copied_at: string }[]
  return rows.map((r) => ({ sourcePath: r.source_path, archivePath: r.archive_path, version: r.version, compressed: r.compressed === 1, copiedAt: r.copied_at }))
}

async function size(path: string): Promise<number | undefined> {
  try {
    const st = await fs.stat(path)
    return st.isFile() ? st.size : undefined
  } catch {
    return undefined
  }
}

async function fromAccount(configDir: string, summary: Pick<SessionSummary, 'id' | 'projectPath'>): Promise<HandoverSource | undefined> {
  const main = await findTranscript(configDir, summary.projectPath, summary.id)
  if (!main) return undefined
  const slug = basename(dirname(main))
  const files: HandoverFile[] = []
  const mainBytes = await size(main)
  if (mainBytes === undefined) return undefined
  files.push({ relPath: `projects/${slug}/${summary.id}.jsonl`, from: main, gz: false, bytes: mainBytes })
  const folder = join(dirname(main), summary.id)
  for (const file of await walkFiles(folder)) {
    const rest = file.path.slice(folder.length + 1).split(/[\\/]/).join('/')
    files.push({ relPath: `projects/${slug}/${summary.id}/${rest}`, from: file.path, gz: false, bytes: file.size })
  }
  return { kind: 'account', files, bytes: files.reduce((sum, f) => sum + f.bytes, 0) }
}

/** `projects/<slug>/<id>.jsonl` or `projects/<slug>/<id>/<rest>` out of a source path, wherever the config dir was. */
function relPathOf(sourcePath: string, id: SessionId): string | undefined {
  const segments = sourcePath.split(/[\\/]/).filter((s) => s.length > 0)
  for (let i = 0; i + 2 < segments.length; i++) {
    if (segments[i] !== 'projects') continue
    const third = segments[i + 2]
    if (third === `${id}.jsonl` && i + 3 === segments.length) return segments.slice(i).join('/')
    if (third === id && i + 3 < segments.length) return segments.slice(i).join('/')
  }
  return undefined
}

async function fromArchive(id: SessionId, rows: ArchiveFileForHandover[]): Promise<HandoverSource | undefined> {
  // One entry per TARGET path: a moved CLAUNES_HOME gives the same file two source paths, and two writes to one target
  // must never be planned. `version` counts per source_path (UNIQUE(source_path, version)), so versions are only compared
  // inside one source path; between source paths the newest `copied_at` wins.
  const latestPerSource = new Map<string, ArchiveFileForHandover>() // key: relPath + source path
  for (const row of rows) {
    const relPath = relPathOf(row.sourcePath, id)
    if (!relPath) continue
    const key = `${relPath}\0${row.sourcePath}`
    const known = latestPerSource.get(key)
    if (!known || row.version > known.version) latestPerSource.set(key, row)
  }
  const newest = new Map<string, ArchiveFileForHandover>()
  for (const [key, row] of latestPerSource) {
    const relPath = key.slice(0, key.indexOf('\0'))
    const known = newest.get(relPath)
    if (!known || row.copiedAt > known.copiedAt || (row.copiedAt === known.copiedAt && row.sourcePath < known.sourcePath)) newest.set(relPath, row)
  }
  const files: HandoverFile[] = []
  for (const [relPath, row] of newest) {
    const bytes = await size(row.archivePath)
    if (bytes === undefined) continue
    files.push({ relPath, from: row.archivePath, gz: row.compressed || row.archivePath.endsWith('.gz'), bytes })
  }
  if (!files.some((f) => f.relPath.endsWith(`/${id}.jsonl`) && f.relPath.split('/').length === 3)) return undefined
  files.sort((a, b) => (a.relPath < b.relPath ? -1 : a.relPath > b.relPath ? 1 : 0))
  return { kind: 'archive', files, bytes: files.reduce((sum, f) => sum + f.bytes, 0) }
}

/**
 * B10. The live account first (the newest bytes); the archive only when the live `<id>.jsonl` is missing or the account is
 * gone (P7). `undefined` when neither has the main transcript.
 */
export async function locateHandoverSource(args: {
  summary: Pick<SessionSummary, 'id' | 'projectPath'>
  sourceAccount: Pick<Account, 'configDir'> | undefined
  archiveFiles: (sessionId: SessionId, accountId: AccountId) => ArchiveFileForHandover[]
  sourceAccountId: AccountId | null | undefined
}): Promise<HandoverSource | undefined> {
  if (args.sourceAccount) {
    const live = await fromAccount(args.sourceAccount.configDir, args.summary)
    if (live) return live
  }
  if (!args.sourceAccountId) return undefined
  return fromArchive(args.summary.id, args.archiveFiles(args.summary.id, args.sourceAccountId))
}
