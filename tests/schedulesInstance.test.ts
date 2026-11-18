import { mkdirSync, mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { openDatabase, type ClaunesDb } from '../src/main/db/database'
import { createScheduleApi, createScheduleChecker } from '../src/main/schedules/instance'
import { createScheduleStore, type ScheduleRecord, type ScheduleStore } from '../src/main/schedules/store'
import type { Profile, SessionSummary } from '../src/shared/contracts'
import { summary } from './overviewHelpers'
import { makeProfile } from './fakes/sessionsHarness'

let dir: string
let cdb: ClaunesDb
let store: ScheduleStore
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'claunes-sched-inst-'))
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

describe('check (B8.4)', () => {
  const folder = join(tmpdir(), 'claunes-sched-inst-missing-folder')
  function checker(opts: { profile?: Profile | undefined; state?: string }) {
    return createScheduleChecker({
      getProfile: () => opts.profile,
      getLastStatus: () => (opts.state === undefined ? null : ({ state: opts.state } as never)),
      isDirectory: (path) => path === dir
    })
  }

  it('reports Profile deleted for a missing or deleted profile', () => {
    expect(checker({ profile: undefined })(record())).toBe('Profile deleted')
    expect(checker({ profile: makeProfile({ id: 'p1', deletedAt: '2026-11-17T00:00:00.000Z' }) })(record())).toBe('Profile deleted')
  })

  it('then Account needs login, then Folder not found, then null', () => {
    const profile = makeProfile({ id: 'p1', accountId: 'a1' })
    expect(checker({ profile, state: 'needs_login' })(record({ projectPath: folder }))).toBe('Account needs login')
    expect(checker({ profile, state: 'logged_in' })(record({ projectPath: folder }))).toBe('Folder not found')
    expect(checker({ profile, state: 'logged_in' })(record())).toBeNull()
    expect(checker({ profile })(record())).toBeNull()
  })
})

describe('the schedules API (B8.6, P19)', () => {
  function api(over: { runNow?: () => Promise<{ ok: true; sessionId: string } | { ok: false; reason: string }> } = {}) {
    const sessions: SessionSummary[] = [summary({ id: 'run1', scheduleId: 's-1', status: 'done', runNews: false, runSummary: null })]
    const changes: number[] = []
    return {
      api: createScheduleApi({
        store,
        now: () => NOW,
        summaryOf: (id) => sessions.find((s) => s.id === id),
        runNow: over.runNow ?? (async () => ({ ok: true, sessionId: 'run9' })),
        reopen: async () => undefined,
        onChanged: () => {
          changes.push(1)
        }
      }).api,
      changes
    }
  }

  it('lists a view with the timing text, the next run and no next run while paused or deleted', async () => {
    store.insert(record())
    store.insert(record({ id: 's-2', paused: true }))
    store.insert(record({ id: 's-3', deletedAt: NOW.toISOString() }))
    const { api: a } = api()
    const [one, two, three] = await a.list()
    expect(one).toMatchObject({ id: 's-1', timing: 'Daily at 08:00', paused: false, deleted: false, nextRunAt: new Date(2026, 10, 19, 8, 0).toISOString() })
    expect(two).toMatchObject({ paused: true, nextRunAt: null })
    expect(three).toMatchObject({ deleted: true, nextRunAt: null })
  })

  it('get shows the newest runs with the news of their sessions', async () => {
    store.insert(record())
    store.addRun({ id: 'r1', scheduleId: 's-1', slotAt: '2026-11-18T06:00:00.000Z', kind: 'scheduled', outcome: 'started', reason: null, sessionId: 'run1', createdAt: '2026-11-18T06:00:01.000Z' })
    store.addRun({ id: 'r2', scheduleId: 's-1', slotAt: '2026-11-18T07:00:00.000Z', kind: 'catch_up', outcome: 'failed', reason: 'Folder not found', sessionId: null, createdAt: '2026-11-18T07:00:01.000Z' })
    const detail = await api().api.get('s-1')
    expect(detail.runs.map((r) => r.id)).toEqual(['r2', 'r1'])
    expect(detail.runs[1]).toMatchObject({ sessionId: 'run1', news: false, summary: null, sessionDone: true })
    expect(detail.runs[0]).toMatchObject({ outcome: 'failed', reason: 'Folder not found', news: null, sessionDone: false })
    await expect(api().api.get('nope')).rejects.toThrow('Schedule not found.')
  })

  it('update validates the merged record and reports the B3 text', async () => {
    store.insert(record())
    const { api: a, changes } = api()
    expect(await a.update('s-1', { cron: '*/10 * * * *' })).toEqual({ ok: false, error: 'Schedules run at most every 30 minutes; this timing runs every 10 minutes.' })
    expect(await a.update('s-1', { name: '' })).toEqual({ ok: false, error: 'The name must be 1 to 60 characters.' })
    const ok = await a.update('s-1', { name: 'Build watch', permissionMode: 'dontAsk', model: 'claude-haiku-4-5', cron: '30 9 * * *' })
    expect(ok).toMatchObject({ ok: true, schedule: { name: 'Build watch', permissionMode: 'dontAsk', model: 'claude-haiku-4-5', cron: '30 9 * * *' } })
    expect(store.get('s-1')).toMatchObject({ lastSlotAt: NOW.toISOString() })
    expect(changes.length).toBe(1)
  })

  it('pause, resume, delete and markSeen are plain patches', async () => {
    store.insert(record({ attention: 'Folder not found' }))
    const { api: a } = api()
    expect((await a.setPaused('s-1', true)).paused).toBe(true)
    expect(store.get('s-1')).toMatchObject({ paused: true, lastSlotAt: '2026-11-18T05:00:00.000Z' })
    expect((await a.setPaused('s-1', false)).paused).toBe(false)
    expect(store.get('s-1')!.lastSlotAt).toBe(NOW.toISOString())
    await a.markSeen('s-1')
    expect(store.get('s-1')!.attention).toBeNull()
    await a.remove('s-1')
    expect(store.get('s-1')!.deletedAt).toBe(NOW.toISOString())
  })

  it('runNow passes the answer on', async () => {
    store.insert(record())
    expect(await api().api.runNow('s-1')).toEqual({ ok: true, sessionId: 'run9' })
    expect(await api({ runNow: async () => ({ ok: false, reason: 'The previous run is still busy.' }) }).api.runNow('s-1')).toEqual({ ok: false, reason: 'The previous run is still busy.' })
  })

  it('refuses ids that are not strings', async () => {
    await expect(api().api.get(5 as never)).rejects.toThrow()
  })
})
