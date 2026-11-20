import { statSync } from 'node:fs'
import type { ArchiveHit, ArchiveSearchQuery } from '../../../shared/contracts'
import type { ClaunesDb } from '../../db/database'

const DEFAULT_LIMIT = 50
/** Rows of the ranked match list that are looked at to find `limit` distinct sessions. */
const MAX_ROWS_SCANNED = 20_000

/** User text as one quoted prefix term per word: `foo bar` -> `"foo"* "bar"*`. Quotes inside a word are doubled. */
export function buildMatch(text: string): string {
  return text
    .split(/\s+/)
    .filter((term) => term.length > 0)
    .map((term) => `"${term.replace(/"/g, '""')}"*`)
    .join(' ')
}

interface RankedRow {
  rid: number
  sid: string
}

interface SessionRow {
  id: string
  profile_id: string | null
  account_id: string | null
  project_path: string
  title: string
  started_at: string
  ended_at: string | null
  turns: number
  attribution: 'exact' | 'mixed'
  source_path: string | null
}

function isPlainFile(path: string): boolean {
  try {
    return statSync(path).isFile()
  } catch {
    return false
  }
}

/**
 * Full-text search over the archive. One hit per session (its best match), ordered by rank and then by start time,
 * newest first. `resumable` means a plain source file still exists at the session's `source_path`.
 */
export function search(cdb: ClaunesDb, query: ArchiveSearchQuery): ArchiveHit[] {
  const match = buildMatch(query.text ?? '')
  const listing = match === ''
  // Without text the query lists sessions (newest first), but only when a folder or ids narrow it: the sidebar's "Show all in Archive".
  if (listing && !query.projectPath && !(query.sessionIds && query.sessionIds.length > 0)) return []
  const limit = Math.max(1, Math.min(query.limit ?? DEFAULT_LIMIT, 500))
  const offset = Math.max(0, query.offset ?? 0)
  const { db } = cdb

  const where: string[] = listing ? [] : ['session_fts MATCH ?']
  const params: unknown[] = listing ? [] : [match]
  where.push('s.trashed_at IS NULL') // slice 90 (B9.2): the sessions of a trashed space are in no search and no listing
  if (query.sessionIds && query.sessionIds.length > 0) {
    where.push(`s.id IN (${query.sessionIds.map(() => '?').join(', ')})`)
    params.push(...query.sessionIds)
  }
  if (query.profileIds && query.profileIds.length > 0) {
    const named = query.profileIds.filter((id) => id !== '')
    const parts: string[] = []
    if (named.length > 0) {
      parts.push(`s.profile_id IN (${named.map(() => '?').join(', ')})`)
      params.push(...named)
    }
    if (named.length < query.profileIds.length) parts.push('s.profile_id IS NULL')
    where.push(`(${parts.join(' OR ')})`)
  }
  if (query.accountIds && query.accountIds.length > 0) {
    where.push(`s.account_id IN (${query.accountIds.map(() => '?').join(', ')})`)
    params.push(...query.accountIds)
  }
  if (query.projectPath) {
    // Slice 30: a space's "Show all in Archive" also lists its rolled-up Claude worktrees.
    const folders = [query.projectPath, ...(query.alsoProjectPaths ?? [])]
    where.push(`s.project_path IN (${folders.map(() => '?').join(', ')})`)
    params.push(...folders)
  }
  if (query.from) {
    where.push('s.started_at >= ?')
    params.push(query.from)
  }
  if (query.to) {
    where.push('s.started_at <= ?')
    params.push(query.to)
  }

  if (listing) {
    const rows = db
      .prepare(`SELECT s.id AS sid FROM sessions s WHERE ${where.join(' AND ')} ORDER BY s.started_at DESC, s.id LIMIT ? OFFSET ?`)
      .all(...params, limit, offset) as { sid: string }[]
    return hitsFor(rows.map((r) => ({ rid: 0, sid: r.sid })), '')
  }

  const sql = `SELECT session_fts.rowid AS rid, session_fts.session_id AS sid
               FROM session_fts JOIN sessions s ON s.id = session_fts.session_id
               WHERE ${where.join(' AND ')}
               ORDER BY session_fts.rank, s.started_at DESC LIMIT ? OFFSET ?`
  const pageSize = Math.max(200, (offset + limit) * 4)
  const wanted = offset + limit

  const best: RankedRow[] = []
  const seen = new Set<string>()
  try {
    const stmt = db.prepare(sql)
    for (let scanned = 0; best.length < wanted && scanned < MAX_ROWS_SCANNED; scanned += pageSize) {
      const rows = stmt.all(...params, pageSize, scanned) as RankedRow[]
      for (const row of rows) {
        if (seen.has(row.sid)) continue
        seen.add(row.sid)
        best.push(row)
      }
      if (rows.length < pageSize) break
    }
  } catch {
    return [] // an FTS5 syntax problem in odd user input is "no results", not an error dialog
  }

  return hitsFor(best.slice(offset, wanted), match)

  function hitsFor(page: RankedRow[], matchText: string): ArchiveHit[] {
    if (page.length === 0) return []
    const snippetStmt = matchText === '' ? undefined : db.prepare(`SELECT snippet(session_fts, 2, '[[', ']]', '…', 12) AS snip FROM session_fts WHERE session_fts MATCH ? AND rowid = ?`)
    const sessionStmt = db.prepare(
      `SELECT s.id, s.profile_id, s.account_id, s.project_path, s.title, s.started_at, s.ended_at, s.turns, s.attribution,
              (SELECT i.source_path FROM index_state i WHERE i.session_id = s.id ORDER BY i.ord LIMIT 1) AS source_path
       FROM sessions s WHERE s.id = ?`
    )
    const hits: ArchiveHit[] = []
    for (const row of page) {
      const s = sessionStmt.get(row.sid) as SessionRow | undefined
      if (!s) continue
      const snip = (snippetStmt?.get(matchText, row.rid) as { snip: string } | undefined)?.snip ?? ''
      hits.push({
        sessionId: s.id,
        profileId: s.profile_id,
        accountId: s.account_id,
        projectPath: s.project_path,
        title: s.title,
        startedAt: s.started_at,
        endedAt: s.ended_at,
        turns: s.turns,
        snippet: snip,
        attribution: s.attribution,
        resumable: s.source_path !== null && s.source_path.endsWith('.jsonl') && isPlainFile(s.source_path)
      })
    }
    return hits
  }
}
