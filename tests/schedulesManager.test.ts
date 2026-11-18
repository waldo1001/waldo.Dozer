import { mkdirSync, mkdtempSync, realpathSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { openDatabase, type ClaunesDb } from '../src/main/db/database'
import { planNotification, DEFAULT_NOTIFICATION_PREFS } from '../src/main/overview/notifications'
import { createScheduleHandlers } from '../src/main/schedules/tools'
import { createScheduleStore, type ScheduleRecord, type ScheduleStore } from '../src/main/schedules/store'
import type { HandoverDeps, SessionManager } from '../src/main/sessions/manager'
import { makeLinkGrants, type LinkGrants } from '../src/main/sessionLinks/grants'
import { createSessionLinks } from '../src/main/sessionLinks/instance'
import { LINK_SERVER, linkHandlersOf } from '../src/main/sessionLinks/server'
import type { SessionSummary } from '../src/shared/contracts'
import { resultSuccess } from './fakes/fakeSdk'
import { createHarness, flush, makeAccount, makeProfile } from './fakes/sessionsHarness'

let dir: string
let cdb: ClaunesDb
let store: ScheduleStore
beforeEach(() => {
  dir = realpathSync(mkdtempSync(join(tmpdir(), 'claunes-sched-mgr-')))
  cdb = openDatabase(join(dir, 'claunes.db'))
  store = createScheduleStore(cdb.db)
})
afterEach(() => {
  cdb.close()
  rmSync(dir, { recursive: true, force: true })
})

const SLOT = new Date(2026, 10, 18, 10, 7)

const schedule = (over: Partial<ScheduleRecord> = {}): ScheduleRecord => ({
  id: 'sch1',
  name: 'Watch',
  prompt: 'check the build',
  cron: '0 */2 * * *',
  permissionMode: 'acceptEdits',
  model: 'claude-haiku-4-5',
  profileId: 'p1',
  projectPath: '/tmp/project',
  sourceSessionId: null,
  paused: false,
  deletedAt: null,
  lastSlotAt: null,
  attention: null,
  createdAt: '2026-11-18T00:00:00.000Z',
  updatedAt: '2026-11-18T00:00:00.000Z',
  ...over
})

function setup() {
  const accounts = [makeAccount({ id: 'a1', label: 'Test-Alpha' }), makeAccount({ id: 'b1', label: 'Test-Beta', configDir: '/tmp/claunes-test/accounts/b1/claude' })]
  const profiles = [makeProfile({ id: 'p1', name: 'Test-On-Alpha', accountId: 'a1' }), makeProfile({ id: 'pb', name: 'Test-On-Beta', accountId: 'b1' })]
  const holder: { manager?: SessionManager } = {}
  const grants: LinkGrants = makeLinkGrants(cdb)
  const links = createSessionLinks({
    grants,
    getSummary: (id) => holder.manager!.list().find((s) => s.id === id),
    manager: () => holder.manager!,
    now: () => Date.now(),
    scheduleHandlers: () =>
      createScheduleHandlers({
        store,
        now: () => SLOT,
        summaryOf: (id) => holder.manager!.list().find((s) => s.id === id),
        ask: (sessionId, toolName, input, opts) => holder.manager!.askCard(sessionId, toolName, input, opts),
        setRunReport: (id, news, text) => holder.manager!.setRunReport(id, news, text),
        onChanged: () => undefined
      })
  })
  const chat = join(dir, 'chat-cwd')
  mkdirSync(chat, { recursive: true })
  const handover: HandoverDeps = {
    listProfiles: () => profiles,
    listAccounts: () => accounts,
    locate: async () => ({ kind: 'account', files: [{ relPath: 'projects/-tmp-project/x.jsonl', from: '/nowhere/x.jsonl', gz: false, bytes: 10 }], bytes: 10 }),
    copy: async () => ({ from: 'account', files: 1, reused: 0, bytes: 10 })
  }
  const h = createHarness(profiles, accounts, { sessionLinks: links, chatFolder: () => chat, handover, schedules: { repointSource: (from, to) => store.repointSource(from, to) } })
  holder.manager = h.manager
  return { ...h, grants }
}
type H = ReturnType<typeof setup>

const settle = async (): Promise<void> => {
  for (let i = 0; i < 6; i++) await flush()
}
const runOf = (h: H, id: string) => h.runs.find((r) => r.options.sessionId === id || r.options.resume === id)!
const get = (h: H, id: string): SessionSummary => h.manager.list().find((s) => s.id === id)!
const userMessages = (h: H, id: string) => h.events(id).flatMap((e) => (e.type === 'user_message' ? [e] : []))
const handlersOf = (h: H, id: string) => linkHandlersOf(runOf(h, id).options.mcpServers?.[LINK_SERVER])!

async function startRun(h: H, previous: string | null = null, over: Partial<ScheduleRecord> = {}): Promise<SessionSummary> {
  const run = await h.manager.startScheduledRun(schedule(over), previous, SLOT)
  await settle()
  return run
}
async function finishTurn(h: H, id: string): Promise<void> {
  runOf(h, id).emit(resultSuccess(id))
  await settle()
}

describe('startScheduledRun (B6.1, B6.2)', () => {
  it('makes a run session with the fixed title, the three header lines and the previous link, and grants the read', async () => {
    const h = setup()
    const previous = await h.manager.start({ profileId: 'p1', projectPath: '/tmp/project', firstMessage: 'earlier' })
    const run = await startRun(h, previous.id)
    expect(run).toMatchObject({ scheduleId: 'sch1', title: 'Watch · 18 Nov 2026 10:07', titleSource: 'manual', runNews: null, runSummary: null, profileId: 'p1', projectPath: '/tmp/project', permissionMode: 'acceptEdits', model: 'claude-haiku-4-5', origin: 'claunes' })
    const first = userMessages(h, run.id)[0]!.text
    expect(first).toBe(
      [
        '[Claunes] Scheduled run of "Watch" (Every 2 hours at :00), 18 Nov 2026 10:07',
        `Previous run: claunes://session/${previous.id}`,
        'When you are done, call report_run: news false when nothing changed since the previous run, otherwise news true with a one-line summary.',
        '',
        'check the build'
      ].join('\n')
    )
    expect(h.grants.has(run.id, previous.id)).toBe(true)
  })

  it('the first run says so', async () => {
    const h = setup()
    const run = await startRun(h)
    expect(userMessages(h, run.id)[0]!.text.split('\n')[1]).toBe('This is the first run.')
  })
})

describe('the first turn of a run (B6.3, B5c)', () => {
  it('report quiet: the run closes by itself, not unread, not in Needs me, no finished banner', async () => {
    const h = setup()
    const run = await startRun(h)
    expect(await handlersOf(h, run.id).report!({ news: false })).toEqual({ text: 'Reported.', isError: false })
    const before = get(h, run.id)
    await finishTurn(h, run.id)
    const after = get(h, run.id)
    expect(after).toMatchObject({ status: 'done', unread: false, needsMeSince: null, runNews: false })
    expect(after.endedAt).not.toBeNull()
    expect(planNotification({ ...before, status: 'working' }, after, null, DEFAULT_NOTIFICATION_PREFS)).toBeNull()
  })

  it('report news: idle, unread, the summary kept, and the banner body is the summary', async () => {
    const h = setup()
    const run = await startRun(h)
    await handlersOf(h, run.id).report!({ news: true, summary: 'Edge build moved' })
    await finishTurn(h, run.id)
    const after = get(h, run.id)
    expect(after).toMatchObject({ status: 'idle', unread: true, runNews: true, runSummary: 'Edge build moved' })
    expect(after.needsMeSince).not.toBeNull()
    expect(planNotification({ ...after, status: 'working', unread: false }, after, null, DEFAULT_NOTIFICATION_PREFS)).toMatchObject({ kind: 'finished', body: 'Edge build moved', silent: true })
  })

  it('no report at all: as today (idle, unread)', async () => {
    const h = setup()
    const run = await startRun(h)
    await finishTurn(h, run.id)
    expect(get(h, run.id)).toMatchObject({ status: 'idle', unread: true })
  })

  it('report_run in the second turn does not count and the run stays open', async () => {
    const h = setup()
    const run = await startRun(h)
    await finishTurn(h, run.id)
    await h.manager.send(run.id, 'and again')
    await settle()
    expect(await handlersOf(h, run.id).report!({ news: false })).toEqual({ text: 'report_run only counts in the scheduled turn of a run.', isError: true })
    await finishTurn(h, run.id)
    expect(get(h, run.id)).toMatchObject({ status: 'idle', unread: true })
    expect(get(h, run.id).runNews ?? null).toBeNull()
  })
})

describe('reopenRun (B6.7)', () => {
  it('sets a closed run back to idle with no end time', async () => {
    const h = setup()
    const run = await startRun(h)
    await handlersOf(h, run.id).report!({ news: false })
    await finishTurn(h, run.id)
    expect(get(h, run.id).status).toBe('done')
    await h.manager.reopenRun(run.id)
    expect(get(h, run.id)).toMatchObject({ status: 'idle', endedAt: null, unread: false })
  })

  it('refuses a session that is not a closed run', async () => {
    const h = setup()
    const normal = await h.manager.start({ profileId: 'p1', projectPath: '/tmp/project', firstMessage: 'x' })
    await finishTurn(h, normal.id)
    await expect(h.manager.reopenRun(normal.id)).rejects.toThrow('Only a closed scheduled run can be reopened.')
    const run = await startRun(h)
    await expect(h.manager.reopenRun(run.id)).rejects.toThrow('Only a closed scheduled run can be reopened.')
  })
})

describe('handover (B6.6, P35)', () => {
  it('re-points the schedules whose source was handed over', async () => {
    const h = setup()
    const source = await h.manager.start({ profileId: 'p1', projectPath: '/tmp/project', firstMessage: 'main' })
    store.insert(schedule({ sourceSessionId: source.id }))
    store.insert(schedule({ id: 'sch2', sourceSessionId: 'someone-else' }))
    await finishTurn(h, source.id)
    const continuation = await h.manager.continueOnAccount(source.id, 'pb')
    expect(store.get('sch1')!.sourceSessionId).toBe(continuation.id)
    expect(store.get('sch2')!.sourceSessionId).toBe('someone-else')
  })
})
