import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { openDatabase, type DozerDb } from '../src/main/db/database'
import { createScheduleStore, type ScheduleRecord, type ScheduleStore } from '../src/main/schedules/store'
import { REPORT_RUN_TOOL, SCHEDULE_TOOL, UPDATE_SCHEDULE_TOOL, createScheduleHandlers, scheduleToolNames, type ScheduleToolDeps } from '../src/main/schedules/tools'
import type { SessionSummary } from '../src/shared/contracts'
import { summary } from './overviewHelpers'

let dir: string
let cdb: DozerDb
let store: ScheduleStore
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'dozer-schedules-tools-'))
  cdb = openDatabase(join(dir, 'c.db'))
  store = createScheduleStore(cdb.db)
})
afterEach(() => {
  cdb.close()
  rmSync(dir, { recursive: true, force: true })
})

const NOW = new Date(2026, 10, 18, 10, 7, 0)

interface Ask {
  sessionId: string
  toolName: string
  input: Record<string, unknown>
  decisionReason?: string
}

function setup(sessions: SessionSummary[] = [summary({ id: 'src', profileId: 'p9', projectPath: '/work/proj', permissionMode: 'acceptEdits', model: 'claude-sonnet-5-5' })]) {
  const asked: Ask[] = []
  const reports: Array<{ id: string; news: boolean; summary: string | null }> = []
  const state = { answer: { behavior: 'allow' } as { behavior: string; message?: string }, changed: 0, reportOpen: true, whileAsking: undefined as (() => void) | undefined }
  const deps: ScheduleToolDeps = {
    store,
    now: () => NOW,
    summaryOf: (id) => sessions.find((s) => s.id === id),
    ask: async (sessionId, toolName, input, opts) => {
      asked.push({ sessionId, toolName, input, decisionReason: opts.decisionReason })
      state.whileAsking?.()
      return state.answer
    },
    setRunReport: (id, news, text) => {
      if (!state.reportOpen) return false
      reports.push({ id, news, summary: text })
      return true
    },
    onChanged: () => {
      state.changed++
    },
    newId: () => 'sched-1'
  }
  return { handlers: createScheduleHandlers(deps), asked, reports, state }
}

const record = (over: Partial<ScheduleRecord> = {}): ScheduleRecord => ({
  id: 's-1',
  name: 'Watch',
  prompt: 'check the build',
  cron: '0 8 * * *',
  permissionMode: 'default',
  model: null,
  profileId: 'p9',
  projectPath: '/work/proj',
  sourceSessionId: 'src',
  paused: false,
  deletedAt: null,
  lastSlotAt: '2026-11-18T05:00:00.000Z',
  attention: null,
  createdAt: '2026-11-17T09:00:00.000Z',
  updatedAt: '2026-11-17T09:00:00.000Z',
  ...over
})

describe('tool names', () => {
  it('has the three names and offers them by flag', () => {
    expect(SCHEDULE_TOOL).toBe('mcp__dozer-links__schedule_prompt')
    expect(UPDATE_SCHEDULE_TOOL).toBe('mcp__dozer-links__update_schedule')
    expect(REPORT_RUN_TOOL).toBe('mcp__dozer-links__report_run')
    expect(scheduleToolNames({ create: true, update: true, report: false })).toEqual([SCHEDULE_TOOL, UPDATE_SCHEDULE_TOOL])
    expect(scheduleToolNames({ create: false, update: true, report: true })).toEqual([UPDATE_SCHEDULE_TOOL, REPORT_RUN_TOOL])
    expect(scheduleToolNames({ create: false, update: false, report: false })).toEqual([])
  })
})

describe('schedule_prompt (B5)', () => {
  it('an invalid cron returns isError with the B3 text and raises no card', async () => {
    const { handlers, asked } = setup()
    const out = await handlers.schedule('src', { name: 'Watch', prompt: 'x', cron: '* * *' })
    expect(out).toEqual({ text: 'The timing is not a valid cron expression: expected 5 fields, got 3.', isError: true })
    expect(asked).toHaveLength(0)
    expect(store.list()).toHaveLength(0)
  })

  it('a source in plan mode gives the default mode; the card reason is the B5.3 text', async () => {
    const { handlers, asked } = setup([summary({ id: 'src', profileId: 'p9', projectPath: '/work/proj', permissionMode: 'plan', model: null })])
    await handlers.schedule('src', { name: ' Watch ', prompt: ' say hi ', cron: '0 8 * * *' })
    expect(asked).toHaveLength(1)
    expect(asked[0]).toMatchObject({
      sessionId: 'src',
      toolName: SCHEDULE_TOOL,
      input: { name: 'Watch', cron: '0 8 * * *', prompt: 'say hi', mode: 'default', model: null },
      decisionReason:
        'Creates the schedule "Watch": Daily at 08:00 (next run 19 Nov 2026 08:00), in default mode on the default model. Each run is a new session on this profile, in this folder, while Dozer is running.'
    })
  })

  it('takes the mode and model of the source when none are given, and names a model in the card', async () => {
    const { handlers, asked } = setup()
    await handlers.schedule('src', { name: 'Watch', prompt: 'x', cron: '0 8 * * *' })
    expect(asked[0]!.input).toMatchObject({ mode: 'acceptEdits', model: 'claude-sonnet-5-5' })
    expect(asked[0]!.decisionReason).toContain('in acceptEdits mode on claude-sonnet-5-5.')
  })

  it('a denied card gives the refusal and no row; a note is appended', async () => {
    const { handlers, state } = setup()
    state.answer = { behavior: 'deny', message: 'Denied by the user' }
    expect(await handlers.schedule('src', { name: 'Watch', prompt: 'x', cron: '0 8 * * *' })).toEqual({ text: 'The user did not allow this schedule.', isError: true })
    state.answer = { behavior: 'deny', message: 'later' }
    expect(await handlers.schedule('src', { name: 'Watch', prompt: 'x', cron: '0 8 * * *' })).toEqual({ text: 'The user did not allow this schedule. Note: later', isError: true })
    expect(store.list()).toHaveLength(0)
    expect(state.changed).toBe(0)
  })

  it('an allowed card inserts the row with the profile and folder of the source, and says so', async () => {
    const { handlers, state } = setup()
    const out = await handlers.schedule('src', { name: 'Watch', prompt: 'say hi', cron: '0 8 * * *', mode: 'dontAsk', model: 'claude-haiku-4-5' })
    expect(out).toEqual({
      text: 'Scheduled "Watch" (id sched-1): Daily at 08:00. Next run 19 Nov 2026 08:00. Each run starts a new session in the Scheduled section.',
      isError: false
    })
    expect(store.get('sched-1')).toMatchObject({
      name: 'Watch',
      prompt: 'say hi',
      cron: '0 8 * * *',
      permissionMode: 'dontAsk',
      model: 'claude-haiku-4-5',
      profileId: 'p9',
      projectPath: '/work/proj',
      sourceSessionId: 'src',
      paused: false,
      lastSlotAt: null,
      deletedAt: null
    })
    expect(state.changed).toBe(1)
  })

  it('checks the count again after the card (the limit may be reached while it waited)', async () => {
    const { handlers, state } = setup()
    for (let i = 0; i < 19; i++) store.insert(record({ id: `x${i}` }))
    state.whileAsking = () => store.insert(record({ id: 'x-late' }))
    expect(await handlers.schedule('src', { name: 'Watch', prompt: 'x', cron: '0 8 * * *' })).toEqual({ text: 'There are already 20 schedules. Delete one first.', isError: true })
  })
})

describe('update_schedule (B5b)', () => {
  it('from an unrelated session: the not-yours text', async () => {
    const { handlers, asked } = setup([summary({ id: 'src' }), summary({ id: 'other' })])
    store.insert(record())
    const out = await handlers.update('other', { id: 's-1', paused: true })
    expect(out).toEqual({ text: 'You can only change a schedule this session created, or the schedule of this run.', isError: true })
    expect(asked).toHaveLength(0)
  })

  it('outside a run, no id: asks for it; nothing given: nothing to change', async () => {
    const { handlers } = setup()
    store.insert(record())
    expect(await handlers.update('src', { paused: true })).toEqual({ text: 'Give the id of the schedule to change.', isError: true })
    expect(await handlers.update('src', { id: 's-1' })).toEqual({ text: 'Nothing to change.', isError: true })
  })

  it('a run without an id changes its own schedule; a cron change sets last_slot_at to now; the card names the change', async () => {
    const { handlers, asked, state } = setup([summary({ id: 'run1', scheduleId: 's-1' })])
    store.insert(record({ sourceSessionId: 'gone' }))
    const out = await handlers.update('run1', { cron: '30 9 * * *' })
    expect(asked[0]).toMatchObject({ toolName: UPDATE_SCHEDULE_TOOL, decisionReason: 'Changes the schedule "Watch": timing Daily at 08:00 to Daily at 09:30' })
    expect(out).toEqual({ text: 'Updated "Watch". Next run 19 Nov 2026 09:30.', isError: false })
    expect(store.get('s-1')).toMatchObject({ cron: '30 9 * * *', lastSlotAt: NOW.toISOString() })
    expect(state.changed).toBe(1)
  })

  it('pause and resume: texts, last_slot_at on resume only', async () => {
    const { handlers, asked } = setup()
    store.insert(record())
    expect(await handlers.update('src', { id: 's-1', paused: true })).toEqual({ text: 'Paused "Watch".', isError: false })
    expect(asked[0]!.decisionReason).toBe('Changes the schedule "Watch": paused')
    expect(store.get('s-1')).toMatchObject({ paused: true, lastSlotAt: '2026-11-18T05:00:00.000Z' })
    await handlers.update('src', { id: 's-1', paused: false })
    expect(asked[1]!.decisionReason).toBe('Changes the schedule "Watch": resumed')
    expect(store.get('s-1')).toMatchObject({ paused: false, lastSlotAt: NOW.toISOString() })
  })

  it('name and prompt changes show in the card; a deny gives the refusal text with a note', async () => {
    const { handlers, asked, state } = setup()
    store.insert(record())
    state.answer = { behavior: 'deny', message: 'not now' }
    const out = await handlers.update('src', { id: 's-1', name: 'Build watch', prompt: 'new prompt' })
    expect(asked[0]!.decisionReason).toBe('Changes the schedule "Watch": name "Watch" to "Build watch"; prompt changed (see Details)')
    expect(out).toEqual({ text: 'The user did not allow this change. Note: not now', isError: true })
    expect(store.get('s-1')!.name).toBe('Watch')
  })

  it('a bad merged record is refused with the B3 text, and a deleted schedule is not changeable', async () => {
    const { handlers } = setup()
    store.insert(record())
    expect(await handlers.update('src', { id: 's-1', cron: '*/10 * * * *' })).toEqual({
      text: 'Schedules run at most every 30 minutes; this timing runs every 10 minutes.',
      isError: true
    })
    store.patch('s-1', { deletedAt: NOW.toISOString() })
    expect((await handlers.update('src', { id: 's-1', paused: true })).text).toBe('You can only change a schedule this session created, or the schedule of this run.')
  })
})

describe('report_run (B5c)', () => {
  it('news true without a summary is refused', async () => {
    const { handlers, reports } = setup()
    expect(await handlers.report('run1', { news: true })).toEqual({ text: 'Give a one-line summary when there is news.', isError: true })
    expect(reports).toHaveLength(0)
  })

  it('a summary of 250 characters is stored as 200; quiet needs none', async () => {
    const { handlers, reports } = setup()
    expect(await handlers.report('run1', { news: true, summary: `  ${'a'.repeat(250)}  ` })).toEqual({ text: 'Reported.', isError: false })
    expect(reports[0]).toEqual({ id: 'run1', news: true, summary: 'a'.repeat(200) })
    await handlers.report('run1', { news: false })
    expect(reports[1]).toEqual({ id: 'run1', news: false, summary: null })
  })

  it('outside the scheduled turn it says so', async () => {
    const { handlers, state } = setup()
    state.reportOpen = false
    expect(await handlers.report('run1', { news: false })).toEqual({ text: 'report_run only counts in the scheduled turn of a run.', isError: true })
  })
})

describe('schedule_prompt on a Claude reader (slice 213a, B2.3)', () => {
  it('still stores its own mode and no provider mode', async () => {
    const { handlers } = setup()
    const out = await handlers.schedule('src', { name: 'Daily', prompt: 'Say hi', cron: '0 9 * * *' })
    expect(out.isError).toBe(false)
    expect(store.get('sched-1')).toMatchObject({ permissionMode: 'acceptEdits', providerMode: null })
  })
})
