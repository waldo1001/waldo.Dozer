import type Database from 'better-sqlite3'
import type { ScheduleRunKind, ScheduleRunMode, ScheduleRunOutcome } from '../../shared/contracts'

/** Slice 88a (B1): one schedule as stored. Never hard-deleted: a deleted schedule has `deletedAt`. */
export interface ScheduleRecord {
  id: string
  name: string
  prompt: string
  cron: string
  permissionMode: ScheduleRunMode
  model: string | null
  /** Slice 213a (B2.1): the run mode of a Codex or Copilot schedule; null (or absent) for any other. */
  providerMode?: string | null
  /** Slice 212 (B5.1): the operator that made the schedule; null (or absent) for any other. */
  operatorId?: string | null
  profileId: string
  projectPath: string
  sourceSessionId: string | null
  paused: boolean
  deletedAt: string | null
  lastSlotAt: string | null
  attention: string | null
  createdAt: string
  updatedAt: string
}

export interface ScheduleRunInsert {
  id: string
  scheduleId: string
  slotAt: string
  kind: ScheduleRunKind
  outcome: ScheduleRunOutcome
  reason: string | null
  sessionId: string | null
  createdAt: string
}

export interface ScheduleStore {
  /** Every schedule, deleted ones included, oldest created first. */
  list(): ScheduleRecord[]
  get(id: string): ScheduleRecord | null
  insert(r: ScheduleRecord): void
  /** Changes the given fields and `updatedAt` (now unless given); returns the new record; throws for an unknown id. */
  patch(id: string, p: Partial<Omit<ScheduleRecord, 'id' | 'createdAt'>>): ScheduleRecord
  /** Schedules not deleted; paused ones count. Slice 212 (B5.2, P12): schedules of an operator are counted by `activeCountOf` instead. */
  activeCount(): number
  /** Slice 212 (B5.2): schedules of this operator that are not deleted; paused ones count. */
  activeCountOf(operatorId: string): number
  addRun(row: ScheduleRunInsert): void
  /** Newest first. */
  runs(scheduleId: string, limit: number): Array<Omit<ScheduleRunInsert, 'scheduleId' | 'createdAt'>>
  /** The session id of the newest run with outcome `started`, or null. */
  latestStartedRun(scheduleId: string): string | null
  /** Decision 1027 (P35): every schedule whose source is `fromId` gets `toId`. */
  repointSource(fromId: string, toId: string): void
}

interface Row {
  id: string
  name: string
  prompt: string
  cron: string
  permission_mode: ScheduleRunMode
  model: string | null
  provider_mode: string | null
  operator_id: string | null
  profile_id: string
  project_path: string
  source_session_id: string | null
  paused: number
  deleted_at: string | null
  last_slot_at: string | null
  attention: string | null
  created_at: string
  updated_at: string
}

const COLUMNS =
  'id, name, prompt, cron, permission_mode, model, provider_mode, operator_id, profile_id, project_path, source_session_id, paused, deleted_at, last_slot_at, attention, created_at, updated_at'

/** Record key -> column, for `patch`. */
const PATCHABLE: Record<string, string> = {
  name: 'name',
  prompt: 'prompt',
  cron: 'cron',
  permissionMode: 'permission_mode',
  model: 'model',
  providerMode: 'provider_mode',
  operatorId: 'operator_id',
  profileId: 'profile_id',
  projectPath: 'project_path',
  sourceSessionId: 'source_session_id',
  paused: 'paused',
  deletedAt: 'deleted_at',
  lastSlotAt: 'last_slot_at',
  attention: 'attention',
  updatedAt: 'updated_at'
}

function toRecord(r: Row): ScheduleRecord {
  return {
    id: r.id,
    name: r.name,
    prompt: r.prompt,
    cron: r.cron,
    permissionMode: r.permission_mode,
    model: r.model,
    providerMode: r.provider_mode,
    operatorId: r.operator_id,
    profileId: r.profile_id,
    projectPath: r.project_path,
    sourceSessionId: r.source_session_id,
    paused: r.paused === 1,
    deletedAt: r.deleted_at,
    lastSlotAt: r.last_slot_at,
    attention: r.attention,
    createdAt: r.created_at,
    updatedAt: r.updated_at
  }
}

export function createScheduleStore(db: Database.Database): ScheduleStore {
  const get = (id: string): ScheduleRecord | null => {
    const r = db.prepare(`SELECT ${COLUMNS} FROM schedules WHERE id = ?`).get(id) as Row | undefined
    return r ? toRecord(r) : null
  }
  return {
    list: () => (db.prepare(`SELECT ${COLUMNS} FROM schedules ORDER BY created_at, rowid`).all() as Row[]).map(toRecord),
    get,
    insert(r) {
      db.prepare(
        `INSERT INTO schedules (${COLUMNS}) VALUES (@id, @name, @prompt, @cron, @permission_mode, @model, @provider_mode, @operator_id, @profile_id, @project_path,
           @source_session_id, @paused, @deleted_at, @last_slot_at, @attention, @created_at, @updated_at)`
      ).run({
        id: r.id,
        name: r.name,
        prompt: r.prompt,
        cron: r.cron,
        permission_mode: r.permissionMode,
        model: r.model,
        provider_mode: r.providerMode ?? null,
        operator_id: r.operatorId ?? null,
        profile_id: r.profileId,
        project_path: r.projectPath,
        source_session_id: r.sourceSessionId,
        paused: r.paused ? 1 : 0,
        deleted_at: r.deletedAt,
        last_slot_at: r.lastSlotAt,
        attention: r.attention,
        created_at: r.createdAt,
        updated_at: r.updatedAt
      })
    },
    patch(id, p) {
      const sets: string[] = []
      const values: Record<string, unknown> = { id }
      const withTime = { updatedAt: new Date().toISOString(), ...p } as Record<string, unknown>
      for (const [key, value] of Object.entries(withTime)) {
        const column = PATCHABLE[key]
        if (column === undefined || value === undefined) continue
        sets.push(`${column} = @${column}`)
        values[column] = key === 'paused' ? (value ? 1 : 0) : value
      }
      const info = db.prepare(`UPDATE schedules SET ${sets.join(', ')} WHERE id = @id`).run(values)
      if (info.changes === 0) throw new Error(`No schedule ${id}`)
      return get(id)!
    },
    activeCount: () => (db.prepare('SELECT COUNT(*) AS n FROM schedules WHERE deleted_at IS NULL AND operator_id IS NULL').get() as { n: number }).n,
    activeCountOf: (operatorId) => (db.prepare('SELECT COUNT(*) AS n FROM schedules WHERE deleted_at IS NULL AND operator_id = ?').get(operatorId) as { n: number }).n,
    addRun(row) {
      db.prepare(
        `INSERT INTO schedule_runs (id, schedule_id, slot_at, kind, outcome, reason, session_id, created_at)
         VALUES (@id, @schedule_id, @slot_at, @kind, @outcome, @reason, @session_id, @created_at)`
      ).run({
        id: row.id,
        schedule_id: row.scheduleId,
        slot_at: row.slotAt,
        kind: row.kind,
        outcome: row.outcome,
        reason: row.reason,
        session_id: row.sessionId,
        created_at: row.createdAt
      })
    },
    runs(scheduleId, limit) {
      const rows = db
        .prepare(
          `SELECT id, slot_at, kind, outcome, reason, session_id FROM schedule_runs WHERE schedule_id = ?
           ORDER BY created_at DESC, rowid DESC LIMIT ?`
        )
        .all(scheduleId, limit) as Array<{ id: string; slot_at: string; kind: ScheduleRunKind; outcome: ScheduleRunOutcome; reason: string | null; session_id: string | null }>
      return rows.map((r) => ({ id: r.id, slotAt: r.slot_at, kind: r.kind, outcome: r.outcome, reason: r.reason, sessionId: r.session_id }))
    },
    latestStartedRun(scheduleId) {
      const r = db
        .prepare(
          `SELECT session_id FROM schedule_runs WHERE schedule_id = ? AND outcome = 'started' AND session_id IS NOT NULL
           ORDER BY created_at DESC, rowid DESC LIMIT 1`
        )
        .get(scheduleId) as { session_id: string } | undefined
      return r ? r.session_id : null
    },
    repointSource(fromId, toId) {
      db.prepare('UPDATE schedules SET source_session_id = ? WHERE source_session_id = ?').run(toId, fromId)
    }
  }
}
