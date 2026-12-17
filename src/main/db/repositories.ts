import type {
  CodexMode,
  CopilotMode,
  IsoDate,
  PermissionMode,
  SessionOrigin,
  SessionStatus,
  SessionSummary,
  SpaceLink,
  TitleSource,
  UsageLimit,
  WaitingKind
} from '../../shared/contracts'
import { sep } from 'node:path'
import type { ClaunesDb } from './database'
import { getDb } from './singleton'

// ---- sessions ---------------------------------------------------------------------------------------------------

interface SessionRow {
  id: string
  profile_id: string | null
  account_id: string | null
  project_path: string
  title: string
  title_source: TitleSource
  origin: SessionOrigin
  status: SessionStatus
  waiting_kind: WaitingKind | null
  unread: number
  needs_me_since: string | null
  model: string | null
  permission_mode: PermissionMode
  started_at: string
  ended_at: string | null
  turns: number
  started: number
  continued_from_id: string | null
  usage_limit: string | null
  parent_session_id: string | null
  codex_thread_id: string | null
  codex_mode: CodexMode | null
  effort: string | null
  copilot_session_id: string | null
  copilot_mode: CopilotMode | null
  schedule_id: string | null
  run_news: number | null
  run_summary: string | null
  trashed_at: string | null
  tokens: number | null
  assistant: number | null
  started_by_assistant_id: string | null
  linked_from_session_id: string | null
}

const SESSION_COLUMNS =
  'id, profile_id, account_id, project_path, title, title_source, origin, status, waiting_kind, unread, needs_me_since, model, permission_mode, started_at, ended_at, turns, started, continued_from_id, usage_limit, parent_session_id, codex_thread_id, codex_mode, effort, copilot_session_id, copilot_mode, schedule_id, run_news, run_summary, trashed_at, tokens, assistant, started_by_assistant_id, linked_from_session_id'

/** Slice 90: `trashed_at` is read only; the INSERT and the ON CONFLICT update of `upsert` never name it, so no upsert can clear it. */
const UPSERT_COLUMNS = SESSION_COLUMNS.replace(', trashed_at', '')

/** Decision 90: the stored JSON of a `UsageLimit`; anything that is not an object with a string `at` reads as no limit. */
function parseUsageLimit(json: string | null): UsageLimit | undefined {
  if (json === null) return undefined
  try {
    const value: unknown = JSON.parse(json)
    if (typeof value !== 'object' || value === null || typeof (value as { at?: unknown }).at !== 'string') return undefined
    const v = value as Record<string, unknown>
    return {
      at: v['at'] as string,
      resetsAt: typeof v['resetsAt'] === 'string' ? v['resetsAt'] : null,
      rateLimitType: typeof v['rateLimitType'] === 'string' ? v['rateLimitType'] : null,
      overageDisabledReason: typeof v['overageDisabledReason'] === 'string' ? v['overageDisabledReason'] : null
    }
  } catch {
    return undefined
  }
}

function toSummary(r: SessionRow): SessionSummary {
  const usageLimit = parseUsageLimit(r.usage_limit)
  return {
    id: r.id,
    // Decision 30: imported transcripts of unknown account have no profile. The contract says `string`, so the
    // unknown account is the empty string in memory and NULL on disk.
    profileId: r.profile_id ?? '',
    ...(r.account_id === null ? {} : { accountId: r.account_id }),
    projectPath: r.project_path,
    title: r.title,
    titleSource: r.title_source,
    origin: r.origin,
    status: r.status,
    waitingKind: r.waiting_kind,
    unread: r.unread === 1,
    needsMeSince: r.needs_me_since,
    model: r.model,
    permissionMode: r.permission_mode,
    startedAt: r.started_at,
    endedAt: r.ended_at,
    turns: r.turns,
    // Decision 76: only an empty, never-run session carries the flag; every other summary stays without it.
    ...(r.started === 0 ? { started: false } : {}),
    ...(r.continued_from_id === null ? {} : { continuedFromId: r.continued_from_id }),
    ...(usageLimit ? { usageLimit } : {}),
    // Slice 62: only a nested session carries the parent.
    ...(r.parent_session_id === null ? {} : { parentSessionId: r.parent_session_id }),
    // Slice 68: only a Codex session carries them.
    ...(r.codex_thread_id === null ? {} : { codexThreadId: r.codex_thread_id }),
    ...(r.codex_mode === null ? {} : { codexMode: r.codex_mode }),
    ...(r.effort === null ? {} : { effort: r.effort }),
    // Slice 74a: only a Copilot session carries them.
    ...(r.copilot_session_id === null ? {} : { copilotSessionId: r.copilot_session_id }),
    ...(r.copilot_mode === null ? {} : { copilotMode: r.copilot_mode }),
    // Slice 88a: only a scheduled run carries them.
    ...(r.schedule_id === null ? {} : { scheduleId: r.schedule_id }),
    ...(r.run_news === null ? {} : { runNews: r.run_news === 1 }),
    ...(r.run_summary === null ? {} : { runSummary: r.run_summary }),
    // Slice 90: only a session of a trashed space carries it; it is read here and never written by `upsert`.
    ...(r.trashed_at === null ? {} : { trashedAt: r.trashed_at }),
    // Slice 97: only a session that reported tokens carries them.
    ...(r.tokens === null ? {} : { tokens: r.tokens }),
    // Slice 152c: only an Assistant chat carries `assistant`; only a session an Assistant started carries the id (NULL or 0 is absent).
    ...(r.assistant === 1 ? { assistant: true } : {}),
    ...(r.started_by_assistant_id === null ? {} : { startedByAssistantId: r.started_by_assistant_id }),
    ...(r.linked_from_session_id === null ? {} : { linkedFromSessionId: r.linked_from_session_id }) // slice 175
  }
}

export function makeSessionsRepo(cdb: ClaunesDb) {
  const { db } = cdb
  return {
    upsert(s: SessionSummary): void {
      db.prepare(
        `INSERT INTO sessions (${UPSERT_COLUMNS})
         VALUES (@id, @profile_id, @account_id, @project_path, @title, @title_source, @origin, @status, @waiting_kind, @unread,
                 @needs_me_since, @model, @permission_mode, @started_at, @ended_at, @turns, @started, @continued_from_id, @usage_limit, @parent_session_id, @codex_thread_id, @codex_mode, @effort, @copilot_session_id, @copilot_mode, @schedule_id, @run_news, @run_summary, @tokens, @assistant, @started_by_assistant_id, @linked_from_session_id)
         ON CONFLICT(id) DO UPDATE SET
           profile_id = excluded.profile_id, account_id = excluded.account_id, project_path = excluded.project_path, title = excluded.title,
           title_source = excluded.title_source, origin = excluded.origin, status = excluded.status,
           waiting_kind = excluded.waiting_kind, unread = excluded.unread, needs_me_since = excluded.needs_me_since,
           model = excluded.model, permission_mode = excluded.permission_mode, started_at = excluded.started_at,
           ended_at = excluded.ended_at, turns = excluded.turns, started = excluded.started,
           continued_from_id = excluded.continued_from_id, usage_limit = excluded.usage_limit,
           parent_session_id = excluded.parent_session_id, codex_thread_id = excluded.codex_thread_id, codex_mode = excluded.codex_mode,
           effort = excluded.effort, copilot_session_id = excluded.copilot_session_id, copilot_mode = excluded.copilot_mode,
           schedule_id = excluded.schedule_id, run_news = excluded.run_news, run_summary = excluded.run_summary, tokens = excluded.tokens,
           assistant = excluded.assistant, started_by_assistant_id = excluded.started_by_assistant_id, linked_from_session_id = excluded.linked_from_session_id`
      ).run({
        id: s.id,
        profile_id: s.profileId === '' ? null : s.profileId,
        account_id: s.accountId ?? null,
        project_path: s.projectPath,
        title: s.title,
        title_source: s.titleSource,
        origin: s.origin,
        status: s.status,
        waiting_kind: s.waitingKind,
        unread: s.unread ? 1 : 0,
        needs_me_since: s.needsMeSince,
        model: s.model,
        permission_mode: s.permissionMode,
        started_at: s.startedAt,
        ended_at: s.endedAt,
        turns: s.turns,
        started: s.started === false ? 0 : 1,
        continued_from_id: s.continuedFromId ?? null,
        usage_limit: s.usageLimit ? JSON.stringify(s.usageLimit) : null,
        parent_session_id: s.parentSessionId ?? null,
        codex_thread_id: s.codexThreadId ?? null,
        codex_mode: s.codexMode ?? null,
        effort: s.effort ?? null,
        copilot_session_id: s.copilotSessionId ?? null,
        copilot_mode: s.copilotMode ?? null,
        schedule_id: s.scheduleId ?? null,
        run_news: s.runNews === undefined || s.runNews === null ? null : s.runNews ? 1 : 0,
        run_summary: s.runSummary ?? null,
        tokens: s.tokens ?? null,
        assistant: s.assistant === true ? 1 : null,
        started_by_assistant_id: s.startedByAssistantId ?? null,
        linked_from_session_id: s.linkedFromSessionId ?? null
      })
    },

    get(id: string): SessionSummary | undefined {
      const r = db.prepare(`SELECT ${SESSION_COLUMNS} FROM sessions WHERE id = ?`).get(id) as SessionRow | undefined
      return r ? toSummary(r) : undefined
    },

    /** Slice 77a (decision 813): the session that owns a Codex thread; the Claunes session first, then an indexed `codex-<thread id>` row. */
    findByCodexThread(threadId: string): SessionSummary | undefined {
      const r = db
        .prepare(`SELECT ${SESSION_COLUMNS} FROM sessions WHERE codex_thread_id = ? ORDER BY CASE origin WHEN 'claunes' THEN 0 ELSE 1 END, started_at, id LIMIT 1`)
        .get(threadId) as SessionRow | undefined
      return r ? toSummary(r) : undefined
    },

    /** Slice 80a (B2.3): the session that owns a Copilot session id; the Claunes session first, then an indexed `copilot-<id>` row. */
    findByCopilotSession(copilotSessionId: string): SessionSummary | undefined {
      const r = db
        .prepare(`SELECT ${SESSION_COLUMNS} FROM sessions WHERE copilot_session_id = ? ORDER BY CASE origin WHEN 'claunes' THEN 0 ELSE 1 END, started_at, id LIMIT 1`)
        .get(copilotSessionId) as SessionRow | undefined
      return r ? toSummary(r) : undefined
    },

    list(filter: { profileId?: string; status?: SessionStatus } = {}): SessionSummary[] {
      const where: string[] = ['trashed_at IS NULL'] // slice 90: a trashed session is in no list
      const params: string[] = []
      if (filter.profileId !== undefined) {
        where.push('profile_id = ?')
        params.push(filter.profileId)
      }
      if (filter.status !== undefined) {
        where.push('status = ?')
        params.push(filter.status)
      }
      const sql = `SELECT ${SESSION_COLUMNS} FROM sessions${where.length ? ` WHERE ${where.join(' AND ')}` : ''} ORDER BY started_at DESC, id`
      return (db.prepare(sql).all(...params) as SessionRow[]).map(toSummary)
    },

    /** Slice 90 (B2.7): the sessions (a '/' or the platform separator follows the folder; the same on POSIX) in `path` or inside it (never `<path>-other`), not trashed. */
    inFolder(path: string): SessionSummary[] {
      const rows = db
        .prepare(
          `SELECT ${SESSION_COLUMNS} FROM sessions WHERE trashed_at IS NULL AND (project_path = @path OR substr(project_path, 1, length(@path) + 1) = @path || '/' OR substr(project_path, 1, length(@path) + 1) = @path || @sep) ORDER BY started_at DESC, id`
        )
        .all({ path, sep }) as SessionRow[]
      return rows.map(toSummary)
    },

    /** Slice 90 (B2.8): flags sessions as moved to the Trash. Run inside the caller's transaction; no row is deleted. */
    setTrashed(ids: string[], at: IsoDate): void {
      const stmt = db.prepare('UPDATE sessions SET trashed_at = ? WHERE id = ?')
      for (const id of ids) stmt.run(at, id)
    },

    /** Slice 62 (B19): the sessions that were started by `fromParentId` now belong to `toParentId`. */
    reparent(fromParentId: string, toParentId: string): void {
      db.prepare('UPDATE sessions SET parent_session_id = ? WHERE parent_session_id = ?').run(toParentId, fromParentId)
    },

    setStatus(id: string, status: SessionStatus, waitingKind: WaitingKind | null, needsMeSince: IsoDate | null): void {
      db.prepare('UPDATE sessions SET status = ?, waiting_kind = ?, needs_me_since = ? WHERE id = ?').run(
        status,
        waitingKind,
        needsMeSince,
        id
      )
    },

    setTitle(id: string, title: string, source: TitleSource): void {
      db.prepare('UPDATE sessions SET title = ?, title_source = ? WHERE id = ?').run(title, source, id)
    },

    /** Decision 20: opening a finished session removes it from Needs me. */
    markRead(id: string, at: IsoDate = new Date().toISOString()): void {
      db.prepare('UPDATE sessions SET unread = 0, needs_me_since = NULL, last_read_at = ? WHERE id = ?').run(at, id)
    }
  }
}

// ---- projects ---------------------------------------------------------------------------------------------------

export interface ProjectRow {
  path: string
  lastUsedAt: IsoDate
}

/** Decisions 77, 78: a project row with the remembered profile and the hidden flag of its space. */
export interface ProjectRecord extends ProjectRow {
  /** The profile last used to start a session in this folder (a profile id; may point at a deleted profile). */
  lastProfileId: string | null
  hiddenAt: IsoDate | null
  /** Decision 88: the pinned default profile (may point at a deleted profile; `buildSpaces` filters). */
  defaultProfileId: string | null
  /** Slice 90: set by Remove and Trash; `buildSpaces` skips the space; `touch` (a session started from Claunes) clears it. */
  removedAt: IsoDate | null
  /** Slice 102: when the space was made a favorite; null when it is none. */
  favoriteAt: IsoDate | null
}

export function makeProjectsRepo(cdb: ClaunesDb) {
  const { db } = cdb
  return {
    /**
     * Records a start in `path`. `profileId` (when given) becomes the remembered profile of the space; without it the stored
     * one stays. Starting a session shows a hidden space again (an active session must not vanish from the sidebar).
     */
    touch(path: string, at: IsoDate = new Date().toISOString(), profileId?: string): void {
      db.prepare(
        `INSERT INTO projects (path, last_used_at, last_profile_id) VALUES (@path, @at, @profile)
         ON CONFLICT(path) DO UPDATE SET last_used_at = excluded.last_used_at, hidden_at = NULL, removed_at = NULL,
           last_profile_id = COALESCE(excluded.last_profile_id, projects.last_profile_id)`
      ).run({ path, at, profile: profileId ?? null })
    },
    /** Folders that were used to start a session, newest first. A row that only holds a hide flag (`last_used_at` empty) is not a recent project. */
    recent(limit: number): ProjectRow[] {
      const rows = db
        .prepare("SELECT path, last_used_at FROM projects WHERE last_used_at <> '' ORDER BY last_used_at DESC, id DESC LIMIT ?")
        .all(limit) as { path: string; last_used_at: string }[]
      return rows.map((r) => ({ path: r.path, lastUsedAt: r.last_used_at }))
    },
    list(): ProjectRecord[] {
      const rows = db.prepare('SELECT path, last_used_at, last_profile_id, hidden_at, default_profile_id, removed_at, favorite_at FROM projects ORDER BY id').all() as {
        path: string
        last_used_at: string
        last_profile_id: string | null
        hidden_at: string | null
        default_profile_id: string | null
        removed_at: string | null
        favorite_at: string | null
      }[]
      return rows.map((r) => ({
        path: r.path,
        lastUsedAt: r.last_used_at,
        lastProfileId: r.last_profile_id,
        hiddenAt: r.hidden_at,
        defaultProfileId: r.default_profile_id,
        removedAt: r.removed_at,
        favoriteAt: r.favorite_at
      }))
    },
    /** Hides (`at` = a timestamp) or shows (`null`) a space. A folder with no row yet gets one that is not a recent project. */
    setHidden(path: string, at: IsoDate | null): void {
      db.prepare(
        `INSERT INTO projects (path, last_used_at, hidden_at) VALUES (@path, '', @at)
         ON CONFLICT(path) DO UPDATE SET hidden_at = excluded.hidden_at`
      ).run({ path, at })
    },
    /** Slice 90 (B2.3): takes a space out of Claunes (`at` = a timestamp). A folder with no row yet gets one that is not a recent project. */
    setRemoved(path: string, at: IsoDate | null): void {
      db.prepare(
        `INSERT INTO projects (path, last_used_at, removed_at) VALUES (@path, '', @at)
         ON CONFLICT(path) DO UPDATE SET removed_at = excluded.removed_at`
      ).run({ path, at })
    },
    /** Slice 90 (B2.4): flags the folder and every project row inside it (never `<path>-other`). */
    setRemovedInside(path: string, at: IsoDate | null): void {
      db.prepare("UPDATE projects SET removed_at = @at WHERE path = @path OR substr(path, 1, length(@path) + 1) = @path || '/' OR substr(path, 1, length(@path) + 1) = @path || @sep").run({ path, at, sep })
    },
    /** Decision 88: pins (`profileId`) or clears (`null`) the default profile of a space. A folder with no row yet gets one that is not a recent project. */
    setDefaultProfile(path: string, profileId: string | null): void {
      db.prepare(
        `INSERT INTO projects (path, last_used_at, default_profile_id) VALUES (@path, '', @profile)
         ON CONFLICT(path) DO UPDATE SET default_profile_id = excluded.default_profile_id`
      ).run({ path, profile: profileId })
    },
    /** Slice 102: marks (`at` = a timestamp) or unmarks (`null`) a space as a favorite. A folder with no row yet gets one that is not a recent project. */
    setFavorite(path: string, at: IsoDate | null): void {
      db.prepare(
        `INSERT INTO projects (path, last_used_at, favorite_at) VALUES (@path, '', @at)
         ON CONFLICT(path) DO UPDATE SET favorite_at = excluded.favorite_at`
      ).run({ path, at })
    }
  }
}

/** Slice 135 (P4): the folder on another Mac remembered for a local space. Upsert only; no row is deleted. */
export function makeSpaceLinksRepo(cdb: ClaunesDb) {
  const { db } = cdb
  return {
    list(): SpaceLink[] {
      const rows = db.prepare('SELECT space_path, host_id, remote_path, updated_at FROM space_remote_folders ORDER BY space_path, host_id').all() as {
        space_path: string
        host_id: string
        remote_path: string
        updated_at: string
      }[]
      return rows.map((r) => ({ spacePath: r.space_path, hostId: r.host_id, remotePath: r.remote_path, updatedAt: r.updated_at }))
    },
    set(spacePath: string, hostId: string, remotePath: string, at: IsoDate = new Date().toISOString()): void {
      db.prepare(
        `INSERT INTO space_remote_folders (space_path, host_id, remote_path, updated_at) VALUES (@spacePath, @hostId, @remotePath, @at)
         ON CONFLICT(space_path, host_id) DO UPDATE SET remote_path = excluded.remote_path, updated_at = excluded.updated_at`
      ).run({ spacePath, hostId, remotePath, at })
    }
  }
}

// ---- archive files ----------------------------------------------------------------------------------------------

export interface ArchiveFileRow {
  sessionId: string
  /** NULL for imported transcripts of unknown account (decision 30). */
  profileId: string | null
  /** Slice 14a: the account (or `claude-home`) whose config dir the transcript came from. */
  accountId?: string | null
  sourcePath: string
  archivePath: string
  version: number
  bytesCopied: number
  sourceSize: number
  sourceMtime: IsoDate
  compressed: boolean
  copiedAt: IsoDate
}

interface ArchiveFileDbRow {
  session_id: string
  profile_id: string | null
  account_id: string | null
  source_path: string
  archive_path: string
  version: number
  bytes_copied: number
  source_size: number
  source_mtime: string
  compressed: number
  copied_at: string
}

export function makeArchiveFilesRepo(cdb: ClaunesDb) {
  const { db } = cdb
  return {
    /** Same (source_path, version) replaces the row; a new version adds one (archive copies are never overwritten). */
    upsert(row: ArchiveFileRow): void {
      db.prepare(
        `INSERT INTO archive_files (session_id, profile_id, account_id, source_path, archive_path, version, bytes_copied, source_size, source_mtime, compressed, copied_at)
         VALUES (@session_id, @profile_id, @account_id, @source_path, @archive_path, @version, @bytes_copied, @source_size, @source_mtime, @compressed, @copied_at)
         ON CONFLICT(source_path, version) DO UPDATE SET
           session_id = excluded.session_id, profile_id = excluded.profile_id, account_id = excluded.account_id, archive_path = excluded.archive_path,
           bytes_copied = excluded.bytes_copied, source_size = excluded.source_size, source_mtime = excluded.source_mtime,
           compressed = excluded.compressed, copied_at = excluded.copied_at`
      ).run({
        session_id: row.sessionId,
        profile_id: row.profileId,
        account_id: row.accountId ?? null,
        source_path: row.sourcePath,
        archive_path: row.archivePath,
        version: row.version,
        bytes_copied: row.bytesCopied,
        source_size: row.sourceSize,
        source_mtime: row.sourceMtime,
        compressed: row.compressed ? 1 : 0,
        copied_at: row.copiedAt
      })
    },

    /** All versions of one source file, oldest version first. */
    bySource(sourcePath: string): ArchiveFileRow[] {
      const rows = db
        .prepare('SELECT * FROM archive_files WHERE source_path = ? ORDER BY version')
        .all(sourcePath) as ArchiveFileDbRow[]
      return rows.map((r) => ({
        sessionId: r.session_id,
        profileId: r.profile_id,
        accountId: r.account_id,
        sourcePath: r.source_path,
        archivePath: r.archive_path,
        version: r.version,
        bytesCopied: r.bytes_copied,
        sourceSize: r.source_size,
        sourceMtime: r.source_mtime,
        compressed: r.compressed === 1,
        copiedAt: r.copied_at
      }))
    }
  }
}

// ---- default repositories on the singleton ----------------------------------------------------------------------
// Other slices call `sessionsRepo.upsert(summary)` etc. The repo binds to `getDb()` on every call, so it follows
// `closeDb()` and `CLAUNES_HOME`. Tests build their own with `make*Repo(openDatabase(tempFile))`.

export const sessionsRepo: ReturnType<typeof makeSessionsRepo> = {
  upsert: (...a) => makeSessionsRepo(getDb()).upsert(...a),
  get: (...a) => makeSessionsRepo(getDb()).get(...a),
  findByCodexThread: (...a) => makeSessionsRepo(getDb()).findByCodexThread(...a),
  findByCopilotSession: (...a) => makeSessionsRepo(getDb()).findByCopilotSession(...a),
  list: (...a) => makeSessionsRepo(getDb()).list(...a),
  inFolder: (...a) => makeSessionsRepo(getDb()).inFolder(...a),
  setTrashed: (...a) => makeSessionsRepo(getDb()).setTrashed(...a),
  reparent: (...a) => makeSessionsRepo(getDb()).reparent(...a),
  setStatus: (...a) => makeSessionsRepo(getDb()).setStatus(...a),
  setTitle: (...a) => makeSessionsRepo(getDb()).setTitle(...a),
  markRead: (...a) => makeSessionsRepo(getDb()).markRead(...a)
}

export const projectsRepo: ReturnType<typeof makeProjectsRepo> = {
  touch: (...a) => makeProjectsRepo(getDb()).touch(...a),
  recent: (...a) => makeProjectsRepo(getDb()).recent(...a),
  list: (...a) => makeProjectsRepo(getDb()).list(...a),
  setHidden: (...a) => makeProjectsRepo(getDb()).setHidden(...a),
  setDefaultProfile: (...a) => makeProjectsRepo(getDb()).setDefaultProfile(...a),
  setRemoved: (...a) => makeProjectsRepo(getDb()).setRemoved(...a),
  setRemovedInside: (...a) => makeProjectsRepo(getDb()).setRemovedInside(...a),
  setFavorite: (...a) => makeProjectsRepo(getDb()).setFavorite(...a)
}

export const spaceLinksRepo: ReturnType<typeof makeSpaceLinksRepo> = {
  list: (...a) => makeSpaceLinksRepo(getDb()).list(...a),
  set: (...a) => makeSpaceLinksRepo(getDb()).set(...a)
}

export const archiveFilesRepo: ReturnType<typeof makeArchiveFilesRepo> = {
  upsert: (...a) => makeArchiveFilesRepo(getDb()).upsert(...a),
  bySource: (...a) => makeArchiveFilesRepo(getDb()).bySource(...a)
}
