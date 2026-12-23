import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { openDatabase, type DozerDb } from '../src/main/db/database'
import { ALL_MIGRATIONS } from '../src/main/db/migrations'
import { migration013 } from '../src/main/db/migrations/013_schedules'
import { makeSessionsRepo } from '../src/main/db/repositories'
import { createScheduleStore, type ScheduleRecord, type ScheduleStore } from '../src/main/schedules/store'
import type { SessionSummary } from '../src/shared/contracts'

let dir: string
let cdb: DozerDb
let store: ScheduleStore

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'dozer-schedules-'))
  cdb = openDatabase(join(dir, 'c.db'))
  store = createScheduleStore(cdb.db)
})
afterEach(() => {
  cdb.close()
  rmSync(dir, { recursive: true, force: true })
})

const record = (id: string, over: Partial<ScheduleRecord> = {}): ScheduleRecord => ({
  id,
  name: `Name ${id}`,
  prompt: 'say hi',
  cron: '0 8 * * *',
  permissionMode: 'default',
  model: null,
  providerMode: null,
  operatorId: null,
  profileId: 'p1',
  projectPath: '/work/a',
  sourceSessionId: 's1',
  paused: false,
  deletedAt: null,
  lastSlotAt: null,
  attention: null,
  createdAt: '2026-11-18T09:00:00.000Z',
  updatedAt: '2026-11-18T09:00:00.000Z',
  ...over
})

const run = (id: string, scheduleId: string, createdAt: string, over: Partial<Parameters<ScheduleStore['addRun']>[0]> = {}): Parameters<ScheduleStore['addRun']>[0] => ({
  id,
  scheduleId,
  slotAt: createdAt,
  kind: 'scheduled',
  outcome: 'started',
  reason: null,
  sessionId: `sess-${id}`,
  createdAt,
  ...over
})

function columns(table: string): string[] {
  return (cdb.db.prepare(`PRAGMA table_info(${table})`).all() as { name: string }[]).map((c) => c.name)
}

describe('migration 013', () => {
  it('is registered and creates the tables and the session columns', () => {
    expect(ALL_MIGRATIONS.find((m) => m.version === 13)).toBe(migration013)
    expect(migration013).toMatchObject({ version: 13, name: 'schedules' })
    expect(columns('schedules')).toEqual(
      expect.arrayContaining(['id', 'name', 'prompt', 'cron', 'permission_mode', 'model', 'profile_id', 'project_path', 'source_session_id', 'paused', 'deleted_at', 'last_slot_at', 'attention', 'created_at', 'updated_at'])
    )
    expect(columns('schedule_runs')).toEqual(expect.arrayContaining(['id', 'schedule_id', 'slot_at', 'kind', 'outcome', 'reason', 'session_id', 'created_at']))
    expect(columns('sessions')).toEqual(expect.arrayContaining(['schedule_id', 'run_news', 'run_summary']))
    const idx = cdb.db.prepare("SELECT name FROM sqlite_master WHERE type = 'index' AND name = 'schedule_runs_by_schedule'").all()
    expect(idx).toHaveLength(1)
  })

  it('running it twice is harmless', () => {
    expect(() => migration013.up(cdb.db)).not.toThrow()
    expect(() => migration013.up(cdb.db)).not.toThrow()
    expect(columns('sessions').filter((c) => c === 'schedule_id')).toHaveLength(1)
  })
})

describe('the schedule store', () => {
  it('inserts and reads back, newest-created last in list()', () => {
    store.insert(record('a', { paused: true, model: 'claude-sonnet-5-5', permissionMode: 'auto' }))
    store.insert(record('b', { createdAt: '2026-11-18T09:05:00.000Z' }))
    expect(store.get('a')).toEqual(record('a', { paused: true, model: 'claude-sonnet-5-5', permissionMode: 'auto' }))
    expect(store.get('nope')).toBeNull()
    expect(store.list().map((r) => r.id)).toEqual(['a', 'b'])
  })

  it('patch changes the given fields, returns the record and bumps updatedAt', () => {
    store.insert(record('a'))
    const patched = store.patch('a', { paused: true, lastSlotAt: '2026-11-18T10:00:00.000Z', attention: 'Folder not found' })
    expect(patched).toMatchObject({ id: 'a', paused: true, lastSlotAt: '2026-11-18T10:00:00.000Z', attention: 'Folder not found', name: 'Name a' })
    expect(patched.updatedAt).not.toBe('2026-11-18T09:00:00.000Z')
    expect(store.get('a')).toEqual(patched)
    expect(store.patch('a', { attention: null }).attention).toBeNull()
    expect(store.patch('a', { deletedAt: '2026-11-18T11:00:00.000Z' }).deletedAt).toBe('2026-11-18T11:00:00.000Z')
    expect(() => store.patch('missing', { name: 'x' })).toThrow()
  })

  it('activeCount counts paused schedules and not deleted ones', () => {
    store.insert(record('a'))
    store.insert(record('b', { paused: true }))
    store.insert(record('c', { deletedAt: '2026-11-18T11:00:00.000Z' }))
    expect(store.activeCount()).toBe(2)
  })

  it('runs() is newest first, capped, per schedule', () => {
    store.insert(record('a'))
    store.insert(record('b'))
    for (let i = 0; i < 25; i++) store.addRun(run(`r${i}`, 'a', `2026-11-18T10:${String(i).padStart(2, '0')}:00.000Z`))
    store.addRun(run('other', 'b', '2026-11-18T12:00:00.000Z'))
    const rows = store.runs('a', 20)
    expect(rows).toHaveLength(20)
    expect(rows[0]).toMatchObject({ id: 'r24', slotAt: '2026-11-18T10:24:00.000Z', kind: 'scheduled', outcome: 'started', reason: null, sessionId: 'sess-r24' })
    expect(rows[19]!.id).toBe('r5')
    expect(store.runs('b', 20).map((r) => r.id)).toEqual(['other'])
  })

  it('latestStartedRun ignores skipped and failed rows', () => {
    store.insert(record('a'))
    expect(store.latestStartedRun('a')).toBeNull()
    store.addRun(run('r1', 'a', '2026-11-18T10:00:00.000Z'))
    store.addRun(run('r2', 'a', '2026-11-18T10:30:00.000Z', { outcome: 'skipped_busy', reason: 'Previous run still busy', sessionId: null }))
    store.addRun(run('r3', 'a', '2026-11-18T11:00:00.000Z', { outcome: 'failed', reason: 'Folder not found', sessionId: null }))
    expect(store.latestStartedRun('a')).toBe('sess-r1')
    store.addRun(run('r4', 'a', '2026-11-18T11:30:00.000Z'))
    expect(store.latestStartedRun('a')).toBe('sess-r4')
  })

  it('repointSource moves only matching rows', () => {
    store.insert(record('a', { sourceSessionId: 'old' }))
    store.insert(record('b', { sourceSessionId: 'other' }))
    store.insert(record('c', { sourceSessionId: null }))
    store.repointSource('old', 'new')
    expect([store.get('a')!.sourceSessionId, store.get('b')!.sourceSessionId, store.get('c')!.sourceSessionId]).toEqual(['new', 'other', null])
  })
})

describe('sessions with a schedule', () => {
  const summary = (over: Partial<SessionSummary> = {}): SessionSummary => ({
    id: 's1',
    profileId: 'p1',
    projectPath: '/work/a',
    title: 'Watch',
    titleSource: 'manual',
    origin: 'dozer',
    status: 'idle',
    waitingKind: null,
    unread: false,
    needsMeSince: null,
    model: null,
    permissionMode: 'default',
    startedAt: '2026-11-18T10:00:00.000Z',
    endedAt: null,
    turns: 1,
    ...over
  })

  it('reads scheduleId, runNews and runSummary back equal', () => {
    const repo = makeSessionsRepo(cdb)
    repo.upsert(summary({ scheduleId: 'sch1', runNews: false, runSummary: 'Nothing new' }))
    expect(repo.get('s1')).toMatchObject({ scheduleId: 'sch1', runNews: false, runSummary: 'Nothing new' })
    repo.upsert(summary({ id: 's2', scheduleId: 'sch1', runNews: true }))
    expect(repo.get('s2')).toMatchObject({ scheduleId: 'sch1', runNews: true })
    expect(repo.get('s2')!.runSummary).toBeUndefined()
  })

  it('a plain session carries none of them; null and undefined both store NULL', () => {
    const repo = makeSessionsRepo(cdb)
    repo.upsert(summary({ scheduleId: null, runNews: null, runSummary: null }))
    const got = repo.get('s1')!
    expect(got).not.toHaveProperty('scheduleId')
    expect(got).not.toHaveProperty('runNews')
    expect(got).not.toHaveProperty('runSummary')
    const raw = cdb.db.prepare('SELECT schedule_id, run_news, run_summary FROM sessions WHERE id = ?').get('s1')
    expect(raw).toEqual({ schedule_id: null, run_news: null, run_summary: null })
  })
})
