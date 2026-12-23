import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { openDatabase, type DozerDb } from '../src/main/db/database'
import { createScheduleApi } from '../src/main/schedules/instance'
import { createScheduleStore, type ScheduleRecord, type ScheduleStore } from '../src/main/schedules/store'

// Slice 209 (B1): ScheduleView.lastRun is the newest run row of the schedule.

let dir: string
let cdb: DozerDb
let store: ScheduleStore
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'dozer-sched-last-'))
  cdb = openDatabase(join(dir, 'c.db'))
  store = createScheduleStore(cdb.db)
})
afterEach(() => {
  cdb.close()
  rmSync(dir, { recursive: true, force: true })
})

const NOW = new Date(2026, 10, 18, 10, 7, 0)

const record = (over: Partial<ScheduleRecord> = {}): ScheduleRecord => ({
  id: 's-1',
  name: 'Watch',
  prompt: 'check the build',
  cron: '0 8 * * *',
  permissionMode: 'default',
  model: null,
  profileId: 'p1',
  projectPath: dir,
  sourceSessionId: 'src',
  paused: false,
  deletedAt: null,
  lastSlotAt: '2026-11-18T05:00:00.000Z',
  attention: null,
  createdAt: '2026-11-17T09:00:00.000Z',
  updatedAt: '2026-11-17T09:00:00.000Z',
  ...over
})

const api = () =>
  createScheduleApi({
    store,
    now: () => NOW,
    summaryOf: () => undefined,
    runNow: async () => ({ ok: true, sessionId: 'run9' }),
    reopen: async () => undefined,
    onChanged: () => undefined
  }).api

describe('ScheduleView.lastRun (slice 209, B1)', () => {
  it('is null for a schedule without a run row', async () => {
    store.insert(record())
    const [one] = await api().list()
    expect(one!.lastRun).toBeNull()
  })

  it('is the newest of two run rows, mapped to the five fields', async () => {
    store.insert(record())
    store.addRun({ id: 'r1', scheduleId: 's-1', slotAt: '2026-11-18T05:00:00.000Z', kind: 'scheduled', outcome: 'started', reason: null, sessionId: 'run1', createdAt: '2026-11-18T05:00:01.000Z' })
    store.addRun({ id: 'r2', scheduleId: 's-1', slotAt: '2026-11-18T06:00:00.000Z', kind: 'scheduled', outcome: 'skipped_busy', reason: 'Previous run still busy', sessionId: null, createdAt: '2026-11-18T06:00:01.000Z' })
    const [one] = await api().list()
    expect(one!.lastRun).toEqual({ slotAt: '2026-11-18T06:00:00.000Z', kind: 'scheduled', outcome: 'skipped_busy', reason: 'Previous run still busy', sessionId: null })
  })

  it('a deleted schedule keeps its last run', async () => {
    store.insert(record({ deletedAt: NOW.toISOString() }))
    store.addRun({ id: 'r1', scheduleId: 's-1', slotAt: '2026-11-18T05:00:00.000Z', kind: 'manual', outcome: 'started', reason: null, sessionId: 'run1', createdAt: '2026-11-18T05:00:01.000Z' })
    const [one] = await api().list()
    expect(one).toMatchObject({ deleted: true, lastRun: { kind: 'manual', outcome: 'started', sessionId: 'run1' } })
  })
})
