import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { createAssistantActions } from '../src/main/assistant/actions'
import type { TargetDeps } from '../src/main/assistant/targets'
import { openDatabase, type ClaunesDb } from '../src/main/db/database'
import { createScheduleStore, type ScheduleRecord, type ScheduleStore } from '../src/main/schedules/store'
import { createScheduleHandlers } from '../src/main/schedules/tools'
import type { Space } from '../src/shared/contracts'
import { makeAccount, makeProfile } from './fakes/sessionsHarness'
import { summary } from './overviewHelpers'

// Slice 152d (D4 to D7): the Assistant's schedule actions, on a temp schedule store and a fake `ask`.

let dir: string
let cdb: ClaunesDb
let store: ScheduleStore
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'claunes-assistant-actions-'))
  cdb = openDatabase(join(dir, 'c.db'))
  store = createScheduleStore(cdb.db)
})
afterEach(() => {
  cdb.close()
  rmSync(dir, { recursive: true, force: true })
})

const NOW = new Date(2026, 10, 18, 10, 7, 0)
const ASSISTANT = summary({ id: 'asst', profileId: '', projectPath: '/chat', assistant: true })
const space = (path: string): Space => ({ path, name: path.split('/').pop() ?? '', lastActivityAt: '2026-11-05T10:00:00.000Z', lastProfileId: null, defaultProfileId: 'p1', active: [], done: [], historyCount: 0, hidden: false })

interface Asked {
  sessionId: string
  toolName: string
  input: Record<string, unknown>
  decisionReason?: string
}

function setup(over: { sessions?: ReturnType<typeof summary>[] } = {}) {
  const asked: Asked[] = []
  const state = { answer: { behavior: 'allow' } as { behavior: string; message?: string }, changed: 0, started: [] as unknown[] }
  const accounts = [makeAccount({ id: 'a1', label: 'Test-Acct' })]
  const targets: TargetDeps = {
    spaces: () => [space('/work/proj'), space('/work/other')],
    profiles: () => [makeProfile({ id: 'p1', name: 'Test-One', accountId: 'a1' }), makeProfile({ id: 'p2', name: 'Test-Two', accountId: 'a1' })],
    getAccount: (id) => accounts.find((a) => a.id === id),
    isDirectory: () => true
  }
  const sessions = over.sessions ?? [ASSISTANT, summary({ id: 'plain', profileId: 'p1', projectPath: '/work/proj' })]
  const deps = {
    targets,
    store,
    now: () => NOW,
    summaryOf: (id: string) => sessions.find((s) => s.id === id),
    ask: async (sessionId: string, toolName: string, input: Record<string, unknown>, opts: { decisionReason?: string }) => {
      asked.push({ sessionId, toolName, input, decisionReason: opts.decisionReason })
      return state.answer
    },
    onChanged: () => {
      state.changed++
    },
    startFromAssistant: async (assistantId: string, input: unknown) => {
      state.started.push({ assistantId, input })
      return { text: 'started', isError: false }
    },
    newId: () => 'sched-1'
  }
  return { actions: createAssistantActions(deps), deps, asked, state }
}

const record = (over: Partial<ScheduleRecord> = {}): ScheduleRecord => ({
  id: 's-1',
  name: 'Watch',
  prompt: 'check the build',
  cron: '0 8 * * *',
  permissionMode: 'default',
  model: null,
  profileId: 'p1',
  projectPath: '/work/proj',
  sourceSessionId: 'plain',
  paused: false,
  deletedAt: null,
  lastSlotAt: '2026-11-18T05:00:00.000Z',
  attention: null,
  createdAt: '2026-11-17T09:00:00.000Z',
  updatedAt: '2026-11-17T09:00:00.000Z',
  ...over
})

describe('schedule_prompt (D4)', () => {
  const input = { space: '/work/proj', name: 'Daily', prompt: 'say hi', cron: '0 8 * * *' }

  it('allowed inserts a record with the target profile and folder, the Assistant as source, model null, mode default', async () => {
    const { actions, asked, state } = setup()
    const out = await actions.schedule('asst', input)
    expect(out.isError).toBe(false)
    expect(out.text).toMatch(/^Scheduled "Daily" \(id sched-1\): Daily at 08:00\. Next run .+\. Each run starts a new session in the Scheduled section\.$/)
    expect(store.get('sched-1')).toMatchObject({ name: 'Daily', prompt: 'say hi', cron: '0 8 * * *', profileId: 'p1', projectPath: '/work/proj', sourceSessionId: 'asst', model: null, permissionMode: 'default', paused: false, deletedAt: null })
    expect(state.changed).toBe(1)
    expect(asked).toHaveLength(1)
    expect(asked[0]).toMatchObject({ sessionId: 'asst', toolName: 'mcp__claunes-assistant__schedule_prompt', input: { name: 'Daily', cron: '0 8 * * *', prompt: 'say hi', mode: 'default', space: '/work/proj', profile: 'Test-One' } })
    expect(asked[0]!.decisionReason).toMatch(
      /^Creates the schedule "Daily": .+ \(next run .+\), in default mode on the profile's model\. Each run is a new session on the profile Test-One \(Test-Acct\), in \/work\/proj, while Claunes is running\.$/
    )
  })

  it('a named profile and an explicit mode are used and shown on the card', async () => {
    const { actions, asked } = setup()
    await actions.schedule('asst', { ...input, profile: 'test-two', mode: 'acceptEdits' })
    expect(store.get('sched-1')).toMatchObject({ profileId: 'p2', permissionMode: 'acceptEdits' })
    expect(asked[0]!.input).toMatchObject({ mode: 'acceptEdits', profile: 'Test-Two' })
    expect(asked[0]!.decisionReason).toContain('in acceptEdits mode')
  })

  it('denied returns the refusal with the note and inserts nothing', async () => {
    const { actions, state } = setup()
    state.answer = { behavior: 'deny', message: 'not now' }
    const out = await actions.schedule('asst', input)
    expect(out).toEqual({ text: 'The user did not allow this schedule. Note: not now', isError: true })
    expect(store.list()).toHaveLength(0)
    state.answer = { behavior: 'deny', message: 'Denied by the user' }
    expect((await actions.schedule('asst', input)).text).toBe('The user did not allow this schedule.')
  })

  it('an invalid cron returns the validator text and raises no card', async () => {
    const { actions, asked } = setup()
    const out = await actions.schedule('asst', { ...input, cron: '* * * * *' })
    expect(out.isError).toBe(true)
    expect(out.text).toMatch(/^Schedules run at most every 30 minutes/)
    expect(asked).toHaveLength(0)
    expect(store.list()).toHaveLength(0)
  })

  it('a folder that is not a space is refused before a card; a caller that is not the Assistant is refused', async () => {
    const { actions, asked } = setup()
    expect((await actions.schedule('asst', { ...input, space: '/etc' })).text).toMatch(/^That folder is not one of the user's spaces/)
    expect(await actions.schedule('plain', input)).toEqual({ text: 'Only the Claunes Assistant can use this tool.', isError: true })
    expect(asked).toHaveLength(0)
  })
})

describe('list_schedules (D5)', () => {
  it('says so when there are none, and ignores deleted ones', async () => {
    const { actions } = setup()
    expect(await actions.listSchedules()).toEqual({ text: 'There are no schedules.', isError: false })
    store.insert(record({ id: 'gone', deletedAt: '2026-11-18T00:00:00.000Z' }))
    expect((await actions.listSchedules()).text).toBe('There are no schedules.')
  })

  it('lists two sorted by name, one paused, with folder name and profile', async () => {
    const { actions } = setup()
    store.insert(record({ id: 'b-1', name: 'beta', paused: true, profileId: 'p2', projectPath: '/work/other' }))
    store.insert(record({ id: 'a-1', name: 'Alpha', profileId: 'gone' }))
    const lines = (await actions.listSchedules()).text.split('\n')
    expect(lines).toHaveLength(2)
    expect(lines[0]).toMatch(/^1\. Alpha \| id a-1 \| Daily at 08:00 \| next run .+ \| proj \| profile: \(deleted\)$/)
    expect(lines[1]).toBe('2. beta | id b-1 | Daily at 08:00 | paused | other | profile: Test-Two')
  })
})

describe('update_schedule (D6)', () => {
  it('pauses a schedule another session created, behind a card of the Assistant server', async () => {
    const { actions, asked } = setup()
    store.insert(record())
    const out = await actions.update('asst', { id: 's-1', paused: true })
    expect(out).toEqual({ text: 'Paused "Watch".', isError: false })
    expect(store.get('s-1')?.paused).toBe(true)
    expect(asked[0]).toMatchObject({ sessionId: 'asst', toolName: 'mcp__claunes-assistant__update_schedule', input: { id: 's-1', paused: true } })
  })

  it('an unknown or deleted id returns the pointer to list_schedules; a missing id the usual text', async () => {
    const { actions } = setup()
    store.insert(record({ id: 'del', deletedAt: '2026-11-18T00:00:00.000Z' }))
    expect(await actions.update('asst', { id: 'nope', paused: true })).toEqual({ text: 'No schedule has that id. Call list_schedules.', isError: true })
    expect((await actions.update('asst', { id: 'del', paused: true })).text).toBe('No schedule has that id. Call list_schedules.')
    expect((await actions.update('asst', { paused: true })).text).toBe('Give the id of the schedule to change.')
  })
})

describe('the existing update handler (the extraction changed nothing)', () => {
  it('still refuses a foreign schedule with NOT_YOURS', async () => {
    store.insert(record({ sourceSessionId: 'someone-else' }))
    const sessions = [summary({ id: 'src', profileId: 'p1', projectPath: '/work/proj' })]
    const handlers = createScheduleHandlers({
      store,
      now: () => NOW,
      summaryOf: (id) => sessions.find((s) => s.id === id),
      ask: async () => ({ behavior: 'allow' }),
      setRunReport: () => true,
      onChanged: () => undefined
    })
    expect(await handlers.update('src', { id: 's-1', paused: true })).toEqual({ text: 'You can only change a schedule this session created, or the schedule of this run.', isError: true })
  })
})

describe('start_session (D3, through the manager)', () => {
  it('hands the input to startFromAssistant with the Assistant id', async () => {
    const { actions, state } = setup()
    const out = await actions.start('asst', { space: '/work/proj', title: 'T', prompt: 'p' })
    expect(out.text).toBe('started')
    expect(state.started).toEqual([{ assistantId: 'asst', input: { space: '/work/proj', title: 'T', prompt: 'p' } }])
  })
})

describe('list_spaces and list_profiles (D7)', () => {
  it('answer with the texts of D2', async () => {
    const { actions } = setup()
    expect((await actions.listSpaces()).text).toBe('1. other | /work/other | profile: Test-One (Test-Acct)\n2. proj | /work/proj | profile: Test-One (Test-Acct)')
    expect((await actions.listProfiles()).text).toBe('Test-One | account: Test-Acct\nTest-Two | account: Test-Acct')
  })
})
