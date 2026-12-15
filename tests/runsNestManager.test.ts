import { mkdirSync, mkdtempSync, realpathSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { openDatabase, type ClaunesDb } from '../src/main/db/database'
import { renderRunNotSent } from '../src/main/nested/notice'
import { DEFAULT_NOTIFICATION_PREFS, planNotification } from '../src/main/overview/notifications'
import { createScheduleHandlers } from '../src/main/schedules/tools'
import { createScheduleStore, type ScheduleRecord, type ScheduleStore } from '../src/main/schedules/store'
import { makeLinkGrants } from '../src/main/sessionLinks/grants'
import { createSessionLinks } from '../src/main/sessionLinks/instance'
import { LINK_SERVER, linkHandlersOf } from '../src/main/sessionLinks/server'
import type { SessionManager } from '../src/main/sessions/manager'
import type { Account, ChatEvent, PermissionRequest, SessionSummary } from '../src/shared/contracts'
import { resultError, resultSuccess } from './fakes/fakeSdk'
import { createHarness, flush, makeAccount, makeProfile } from './fakes/sessionsHarness'

// Slice 167a (B1.3, B1.4, B2, B3, B4, B5): a scheduled run starts nested sessions. Fake SDK, temp folders only.

let dir: string
let cdb: ClaunesDb
let store: ScheduleStore
beforeEach(() => {
  dir = realpathSync(mkdtempSync(join(tmpdir(), 'claunes-runs-nest-mgr-')))
  cdb = openDatabase(join(dir, 'claunes.db'))
  store = createScheduleStore(cdb.db)
})
afterEach(() => {
  cdb.close()
  rmSync(dir, { recursive: true, force: true })
})

const SLOT = new Date(2026, 11, 14, 8, 0)
const RUN_CAP_TEXT = 'This run already has 5 nested sessions working. Wait for one with wait_for_session, then start the next.'
const PROJECT_CAP_TEXT = 'This session already has 5 open nested or linked sessions. Ask the user to mark one Done first.'

const schedule = (over: Partial<ScheduleRecord> = {}): ScheduleRecord => ({
  id: 'sch1',
  name: 'Sweep',
  prompt: 'check the pull requests',
  cron: '0 8 * * *',
  permissionMode: 'acceptEdits',
  model: null,
  profileId: 'p1',
  projectPath: '/tmp/project',
  sourceSessionId: null,
  paused: false,
  deletedAt: null,
  lastSlotAt: null,
  attention: null,
  createdAt: '2026-12-14T00:00:00.000Z',
  updatedAt: '2026-12-14T00:00:00.000Z',
  ...over
})

function setup(account: Partial<Account> = { nestWithoutAsking: true }) {
  const accounts = [makeAccount({ id: 'a1', label: 'Test-Alpha', ...account })]
  const profiles = [makeProfile({ id: 'p1', name: 'Test-On-Alpha', accountId: 'a1' })]
  const holder: { manager?: SessionManager } = {}
  const links = createSessionLinks({
    grants: makeLinkGrants(cdb),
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
  const h = createHarness(profiles, accounts, { sessionLinks: links, chatFolder: () => chat })
  holder.manager = h.manager
  return h
}
type H = ReturnType<typeof setup>

const settle = async (): Promise<void> => {
  for (let i = 0; i < 6; i++) await flush()
}
const runOf = (h: H, id: string) => h.runs.find((r) => r.options.sessionId === id || r.options.resume === id)!
const get = (h: H, id: string): SessionSummary => h.manager.list().find((s) => s.id === id)!
const childrenOf = (h: H, parentId: string): SessionSummary[] => h.manager.list().filter((s) => s.parentSessionId === parentId)
const userMessages = (h: H, id: string) => h.events(id).flatMap((e) => (e.type === 'user_message' ? [e] : []))
const notices = (events: ChatEvent[]) => events.flatMap((e) => (e.type === 'notice' ? [e] : []))
const handlersOf = (h: H, id: string) => linkHandlersOf(runOf(h, id).options.mcpServers?.[LINK_SERVER])!
const pendingNoticesOf = (h: H, id: string): string[] => (h.manager as unknown as { sessions: Map<string, { pendingNotices: string[] }> }).sessions.get(id)!.pendingNotices

async function startRun(h: H, over: Partial<ScheduleRecord> = {}): Promise<SessionSummary> {
  const run = await h.manager.startScheduledRun(schedule(over), null, SLOT)
  await settle()
  return run
}
/** One child of a run, started through the run's own tool (the switch is on, so there is no card). */
async function startChild(h: H, runId: string, title: string): Promise<SessionSummary> {
  const out = await handlersOf(h, runId).start!({ title, prompt: 'say done' })
  expect(out.isError).toBe(false)
  await settle()
  return childrenOf(h, runId).find((c) => c.title === title)!
}
async function finishTurn(h: H, id: string): Promise<void> {
  runOf(h, id).emit(resultSuccess(id))
  await settle()
}

describe('the start of a nested session by a run (B1.3, B1.4)', () => {
  it('the account switch on: no card, a resolved line, the run text, a child with the run mode', async () => {
    const h = setup()
    const run = await startRun(h)
    const out = await handlersOf(h, run.id).start!({ title: 'Check A', prompt: 'say done' })
    await settle()
    const child = childrenOf(h, run.id)[0]!
    expect(out).toEqual({ text: `Started nested session "Check A": claunes://session/${child.id}. Wait for it with wait_for_session before report_run.`, isError: false })
    expect(h.requests(run.id).filter((r) => r.autoAllowed === undefined)).toHaveLength(0)
    expect(h.requests(run.id).at(-1)).toMatchObject({ autoAllowed: 'account' })
    expect(child).toMatchObject({ parentSessionId: run.id, permissionMode: 'acceptEdits', profileId: 'p1', projectPath: '/tmp/project' })
    expect(get(h, run.id).status).toBe('working')
  })

  it('the switch off: one pending card on the run, which is waiting', async () => {
    const h = setup({})
    const run = await startRun(h)
    const before = h.requests(run.id).length
    const pending = h.manager.startNested(run.id, { title: 'Check A', prompt: 'say done' })
    await settle()
    const cards: PermissionRequest[] = h.requests(run.id)
    expect(cards).toHaveLength(before + 1)
    expect(cards.at(-1)).toMatchObject({ decisionReason: 'Starts a nested session on this profile, in this folder, in acceptEdits mode. It runs on this subscription.' })
    expect(get(h, run.id).status).toBe('waiting')
    await h.manager.answer(run.id, cards.at(-1)!.id, { kind: 'deny' })
    expect((await pending).isError).toBe(true)
  })
})

describe('the cap (B2)', () => {
  it('a run counts working children only: the sixth is refused, and starts once one child is idle', async () => {
    const h = setup()
    const run = await startRun(h)
    const children: SessionSummary[] = []
    for (let i = 1; i <= 5; i++) children.push(await startChild(h, run.id, `Check ${i}`))
    expect(await handlersOf(h, run.id).start!({ title: 'Check 6', prompt: 'say done' })).toEqual({ text: RUN_CAP_TEXT, isError: true })
    await finishTurn(h, children[0]!.id)
    expect(get(h, children[0]!.id).status).toBe('idle')
    expect((await handlersOf(h, run.id).start!({ title: 'Check 6', prompt: 'say done' })).isError).toBe(false)
  })

  it('a project session still counts open children, idle ones too', async () => {
    const h = setup()
    const parent = await h.manager.start({ profileId: 'p1', projectPath: '/tmp/project', firstMessage: 'main' })
    for (let i = 1; i <= 5; i++) {
      const out = await h.manager.startNested(parent.id, { title: `Task ${i}`, prompt: 'say done' })
      expect(out.isError).toBe(false)
      await settle()
      await finishTurn(h, childrenOf(h, parent.id).find((c) => c.title === `Task ${i}`)!.id)
    }
    expect(await h.manager.startNested(parent.id, { title: 'Task 6', prompt: 'say done' })).toEqual({ text: PROJECT_CAP_TEXT, isError: true })
  })
})

describe('what a run child does when its turn ends (B3, B4)', () => {
  it('a finished first turn is quiet and the run gets the info line, never a turn', async () => {
    const h = setup()
    const run = await startRun(h)
    const child = await startChild(h, run.id, 'Check A')
    await finishTurn(h, child.id)
    expect(get(h, child.id)).toMatchObject({ status: 'idle', unread: false, needsMeSince: null })
    expect(notices(h.events(run.id)).some((n) => n.level === 'info' && n.text === renderRunNotSent('Check A', 'finished'))).toBe(true)
    expect(pendingNoticesOf(h, run.id)).toEqual([])
    await finishTurn(h, run.id)
    expect(userMessages(h, run.id)).toHaveLength(1) // no turn for the child's notice
    expect(get(h, run.id).status).toBe('idle')
  })

  it('renderRunNotSent has the exact words', () => {
    expect(renderRunNotSent('Check A', 'finished')).toBe('Nested session "Check A" finished. Not sent to Claude: this is a scheduled run.')
  })

  it('a failed first turn keeps the error banner', async () => {
    const h = setup()
    const run = await startRun(h)
    const child = await startChild(h, run.id, 'Check A')
    const before = get(h, child.id)
    runOf(h, child.id).emit(resultError(child.id, ['boom']))
    await settle()
    const after = get(h, child.id)
    expect(after.status).toBe('error')
    expect(planNotification({ ...before, status: 'working' }, after, null, DEFAULT_NOTIFICATION_PREFS)).toMatchObject({ kind: 'error' })
  })

  it('a second turn the user sends in the child is unread as ever', async () => {
    const h = setup()
    const run = await startRun(h)
    const child = await startChild(h, run.id, 'Check A')
    await finishTurn(h, child.id)
    await h.manager.send(child.id, 'and one more thing')
    await settle()
    await finishTurn(h, child.id)
    expect(get(h, child.id)).toMatchObject({ status: 'idle', unread: true })
  })

  it('a child of a run that is already done finishes as any session (P8)', async () => {
    const h = setup()
    const run = await startRun(h)
    const child = await startChild(h, run.id, 'Check A')
    await finishTurn(h, run.id)
    await h.manager.markDone(run.id)
    expect(get(h, run.id).status).toBe('done')
    expect(get(h, child.id).status).toBe('working') // a busy child stays open
    await finishTurn(h, child.id)
    const after = get(h, child.id)
    expect(after.unread).toBe(true)
    expect(after.needsMeSince).not.toBeNull()
  })
})

describe('closing a run (B5)', () => {
  it('report news false with a working child: the run goes idle and unread, not done', async () => {
    const h = setup()
    const run = await startRun(h)
    await startChild(h, run.id, 'Check A')
    await handlersOf(h, run.id).report!({ news: false })
    await finishTurn(h, run.id)
    expect(get(h, run.id)).toMatchObject({ status: 'idle', unread: true })
    expect(get(h, run.id).needsMeSince).not.toBeNull()
  })

  it('report news false with no busy child: the run closes by itself', async () => {
    const h = setup()
    const run = await startRun(h)
    const child = await startChild(h, run.id, 'Check A')
    await finishTurn(h, child.id)
    await handlersOf(h, run.id).report!({ news: false })
    await finishTurn(h, run.id)
    expect(get(h, run.id)).toMatchObject({ status: 'done', unread: false, needsMeSince: null })
  })

  it('markDone on a run closes its idle and failed children and leaves a working one', async () => {
    const h = setup()
    const run = await startRun(h)
    const idle = await startChild(h, run.id, 'Idle')
    const failed = await startChild(h, run.id, 'Failed')
    const working = await startChild(h, run.id, 'Working')
    await finishTurn(h, idle.id)
    runOf(h, failed.id).emit(resultError(failed.id, ['boom']))
    await settle()
    await finishTurn(h, run.id)
    await h.manager.markDone(run.id)
    expect(get(h, run.id).status).toBe('done')
    expect(get(h, idle.id).status).toBe('done')
    expect(get(h, failed.id).status).toBe('done')
    expect(get(h, working.id).status).toBe('working')
  })

  it('a quiet close does the same', async () => {
    const h = setup()
    const run = await startRun(h)
    const idle = await startChild(h, run.id, 'Idle')
    const failed = await startChild(h, run.id, 'Failed')
    await finishTurn(h, idle.id)
    runOf(h, failed.id).emit(resultError(failed.id, ['boom']))
    await settle()
    await handlersOf(h, run.id).report!({ news: false })
    await finishTurn(h, run.id)
    expect(get(h, run.id).status).toBe('done')
    expect(get(h, idle.id).status).toBe('done')
    expect(get(h, failed.id).status).toBe('done')
  })
})
