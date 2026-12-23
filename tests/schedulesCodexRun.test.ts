import { mkdtempSync, realpathSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { openDatabase, type DozerDb } from '../src/main/db/database'
import { createScheduleStore, type ScheduleRecord, type ScheduleStore } from '../src/main/schedules/store'
import { SCHEDULE_TOOL, createScheduleHandlers } from '../src/main/schedules/tools'
import { makeLinkGrants } from '../src/main/sessionLinks/grants'
import { createSessionLinks } from '../src/main/sessionLinks/instance'
import type { SessionManager } from '../src/main/sessions/manager'
import type { PermissionRequest, SessionSummary } from '../src/shared/contracts'
import { providerOf } from '../src/shared/provider'
import { createFakeCodex } from './fakes/fakeCodex'
import { scriptThreads, type ThreadsHandle } from './fakes/fakeCodexThreads'
import { createHarness, makeAccount, makeProfile } from './fakes/sessionsHarness'

// Slice 213a (B2.3, B2.4, B3.1 to B3.3): schedules on Codex. Fake Codex, a temp database and Test-* names only.
const codex = makeAccount({ id: 'x1', label: 'Test-Codex', configDir: '/tmp/dozer-test/accounts/x1/codex', provider: 'codex' })
const profiles = [makeProfile({ id: 'px', name: 'Test-On-Codex', accountId: 'x1' })]
const SLOT = new Date(2026, 11, 15, 8, 0)

let dir: string
let cdb: DozerDb
let store: ScheduleStore
beforeEach(() => {
  dir = realpathSync(mkdtempSync(join(tmpdir(), 'dozer-sched-codex-')))
  cdb = openDatabase(join(dir, 'dozer.db'))
  store = createScheduleStore(cdb.db)
})
afterEach(() => {
  cdb.close()
  rmSync(dir, { recursive: true, force: true })
})

async function until(condition: () => boolean, what: string): Promise<void> {
  for (let i = 0; i < 400; i++) {
    if (condition()) return
    await new Promise((resolve) => setTimeout(resolve, 5))
  }
  throw new Error(`Timed out waiting for ${what}`)
}

function setup() {
  const fakes: Array<{ threads: ThreadsHandle }> = []
  const holder: { manager?: SessionManager } = {}
  const summaryOf = (id: string): SessionSummary | undefined => holder.manager!.list().find((s) => s.id === id)
  const handlers = createScheduleHandlers({
    store,
    now: () => new Date(2026, 11, 15, 7, 0),
    summaryOf,
    ask: (sessionId, toolName, input, opts) => holder.manager!.askCard(sessionId, toolName, input, opts),
    setRunReport: (id, news, text) => holder.manager!.setRunReport(id, news, text),
    onChanged: () => undefined,
    providerOf: (id) => providerOf([codex].find((a) => a.id === summaryOf(id)?.accountId))
  })
  const links = createSessionLinks({ grants: makeLinkGrants(cdb), getSummary: summaryOf, manager: () => holder.manager!, now: () => Date.now(), scheduleHandlers: () => handlers })
  const h = createHarness(profiles.map((p) => ({ ...p })), [codex], {
    sessionLinks: links,
    connectCodex: () => {
      const f = createFakeCodex()
      const threads = scriptThreads(f, { hold: true })
      fakes.push({ threads })
      return { transport: f.transport, stop: async () => void f.end('exit 0') }
    }
  })
  holder.manager = h.manager
  const current = (id: string): SessionSummary => h.manager.list().find((s) => s.id === id)!
  return { ...h, fakes, current }
}
type H = ReturnType<typeof setup>

const names = (params: Record<string, unknown> | undefined): string[] => ((params?.['dynamicTools'] as Array<{ name: string }> | undefined) ?? []).map((t) => t.name)
const cardOf = (h: H, id: string): PermissionRequest | undefined => h.requests(id).at(-1)
const record = (over: Partial<ScheduleRecord> = {}): ScheduleRecord => ({
  id: 'sch-px',
  name: 'Sweep',
  prompt: 'check the build',
  cron: '0 8 * * *',
  permissionMode: 'default',
  model: null,
  providerMode: null,
  profileId: 'px',
  projectPath: '/tmp/project',
  sourceSessionId: null,
  paused: false,
  deletedAt: null,
  lastSlotAt: null,
  attention: null,
  createdAt: '2026-12-15T00:00:00.000Z',
  updatedAt: '2026-12-15T00:00:00.000Z',
  ...over
})

describe('a Codex project session', () => {
  it('thread/start carries schedule_prompt and update_schedule, no report_run, and the schedule sentence', async () => {
    const h = setup()
    await h.manager.start({ profileId: 'px', projectPath: '/tmp/project', firstMessage: 'go' })
    await until(() => h.fakes[0]?.threads.threadStarts.length === 1, 'thread/start')
    const start = h.fakes[0]!.threads.threadStarts[0]!
    expect(names(start)).toContain('schedule_prompt')
    expect(names(start)).toContain('update_schedule')
    expect(names(start)).not.toContain('report_run')
    expect(String(start['developerInstructions'])).toContain('Use schedule_prompt when the user asks to run a prompt on a schedule')
  })

  it('schedule_prompt raises a card under the schedule tool; Allow inserts a schedule with the provider mode', async () => {
    const h = setup()
    const s = await h.manager.start({ profileId: 'px', projectPath: '/tmp/project', firstMessage: 'go' })
    await until(() => h.fakes[0]?.threads.activeTurnId() !== null && h.fakes[0]?.threads.activeTurnId() !== undefined, 'the Codex turn')
    const call = h.fakes[0]!.threads.toolCall('schedule_prompt', { name: 'Daily', prompt: 'Say hi', cron: '0 9 * * *' })
    await until(() => cardOf(h, s.id) !== undefined, 'the schedule card')
    const card = cardOf(h, s.id)!
    expect(card.toolName).toBe(SCHEDULE_TOOL)
    expect(card.input).toMatchObject({ name: 'Daily', cron: '0 9 * * *', mode: 'workspace' })
    expect(card.decisionReason).toContain('in workspace mode')
    await h.manager.answer(s.id, card.id, { kind: 'allow_once' })
    const answer = (await call) as { success: boolean; contentItems: Array<{ text: string }> }
    expect(answer.success).toBe(true)
    expect(answer.contentItems[0]!.text).toContain('Scheduled "Daily"')
    expect(store.list()).toHaveLength(1)
    expect(store.list()[0]).toMatchObject({ name: 'Daily', permissionMode: 'default', providerMode: 'workspace', profileId: 'px', sourceSessionId: s.id })
  })

  it('a wanted mode outside the list is refused before any card', async () => {
    const h = setup()
    const s = await h.manager.start({ profileId: 'px', projectPath: '/tmp/project', firstMessage: 'go' })
    await until(() => h.fakes[0]?.threads.activeTurnId() !== null && h.fakes[0]?.threads.activeTurnId() !== undefined, 'the Codex turn')
    const answer = (await h.fakes[0]!.threads.toolCall('schedule_prompt', { name: 'Daily', prompt: 'Say hi', cron: '0 9 * * *', mode: 'plan' })) as { success: boolean; contentItems: Array<{ text: string }> }
    expect(answer.success).toBe(false)
    expect(answer.contentItems[0]!.text).toBe('The mode must be one of workspace, readOnly.')
    expect(cardOf(h, s.id)).toBeUndefined()
  })
})

describe('a Codex scheduled run', () => {
  it('starts in the provider mode of the schedule and gets report_run but not schedule_prompt', async () => {
    const h = setup()
    const run = await h.manager.startScheduledRun(record({ providerMode: 'readOnly' }), null, SLOT)
    expect(run.codexMode).toBe('readOnly')
    await until(() => h.fakes[0]?.threads.threadStarts.length === 1, 'the run thread/start')
    expect(names(h.fakes[0]!.threads.threadStarts[0])).toContain('report_run')
    expect(names(h.fakes[0]!.threads.threadStarts[0])).not.toContain('schedule_prompt')
  })

  it('keeps the profile default for a mode that is not a Codex run mode', async () => {
    const h = setup()
    const run = await h.manager.startScheduledRun(record({ providerMode: 'plan' }), null, SLOT)
    expect(run.codexMode).toBe('workspace')
  })

  it('report_run with news false in the first turn, then the turn completes: the run is Done and not unread', async () => {
    const h = setup()
    const run = await h.manager.startScheduledRun(record({ providerMode: 'workspace' }), null, SLOT)
    await until(() => h.fakes[0]?.threads.activeTurnId() !== null && h.fakes[0]?.threads.activeTurnId() !== undefined, 'the Codex turn')
    const answer = (await h.fakes[0]!.threads.toolCall('report_run', { news: false })) as { success: boolean }
    expect(answer.success).toBe(true)
    h.fakes[0]!.threads.finishTurn()
    await until(() => h.current(run.id).status === 'done', 'the run to close')
    expect(h.current(run.id)).toMatchObject({ unread: false, runNews: false })
  })
})
