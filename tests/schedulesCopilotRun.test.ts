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
import { createFakeCopilotSessions, type FakeCopilotSessions } from './fakes/fakeCopilotSessions'
import { createHarness, makeAccount, makeProfile } from './fakes/sessionsHarness'

// Slice 213a (B2.3, B2.4, B3.1 to B3.4): schedules on Copilot. Fake Copilot sessions, a temp database and Test-* names only.
const copilot = makeAccount({ id: 'k1', label: 'Test-Copilot', configDir: '/tmp/dozer-test/accounts/k1/copilot', provider: 'copilot', lastAuthState: 'logged_in' })
const profiles = [makeProfile({ id: 'pk', name: 'Test-On-Copilot', accountId: 'k1' })]
const SLOT = new Date(2026, 11, 15, 8, 0)

let dir: string
let cdb: DozerDb
let store: ScheduleStore
beforeEach(() => {
  dir = realpathSync(mkdtempSync(join(tmpdir(), 'dozer-sched-copilot-')))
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
  const fake: FakeCopilotSessions = createFakeCopilotSessions({ hold: true })
  const holder: { manager?: SessionManager } = {}
  const summaryOf = (id: string): SessionSummary | undefined => holder.manager!.list().find((s) => s.id === id)
  const handlers = createScheduleHandlers({
    store,
    now: () => new Date(2026, 11, 15, 7, 0),
    summaryOf,
    ask: (sessionId, toolName, input, opts) => holder.manager!.askCard(sessionId, toolName, input, opts),
    setRunReport: (id, news, text) => holder.manager!.setRunReport(id, news, text),
    onChanged: () => undefined,
    providerOf: (id) => providerOf([copilot].find((a) => a.id === summaryOf(id)?.accountId))
  })
  const links = createSessionLinks({ grants: makeLinkGrants(cdb), getSummary: summaryOf, manager: () => holder.manager!, now: () => Date.now(), scheduleHandlers: () => handlers })
  const h = createHarness(profiles.map((p) => ({ ...p })), [copilot], { sessionLinks: links, openCopilot: fake.open })
  holder.manager = h.manager
  const current = (id: string): SessionSummary => h.manager.list().find((s) => s.id === id)!
  return { ...h, fake, current }
}
type H = ReturnType<typeof setup>

const toolNames = (config: Record<string, unknown>): string[] => ((config['tools'] as Array<{ name: string }> | undefined) ?? []).map((t) => t.name)
const text = (answer: unknown): string => (answer as { textResultForLlm: string }).textResultForLlm
const cardOf = (h: H, id: string): PermissionRequest | undefined => h.requests(id).at(-1)
const record = (over: Partial<ScheduleRecord> = {}): ScheduleRecord => ({
  id: 'sch-pk',
  name: 'Sweep',
  prompt: 'check the build',
  cron: '0 8 * * *',
  permissionMode: 'default',
  model: null,
  providerMode: null,
  profileId: 'pk',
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

describe('a Copilot project session', () => {
  it('has schedule_prompt and update_schedule as tools, and the instruction names schedule_prompt', async () => {
    const h = setup()
    await h.manager.start({ profileId: 'pk', projectPath: '/tmp/project', firstMessage: 'go' })
    await until(() => h.fake.sessions.length === 1, 'the Copilot session')
    const names = toolNames(h.fake.sessions[0]!.config)
    expect(names).toContain('schedule_prompt')
    expect(names).toContain('update_schedule')
    expect(names).not.toContain('report_run')
    expect(JSON.stringify(h.fake.sessions[0]!.config)).toContain('Use schedule_prompt when the user asks to run a prompt on a schedule')
  })

  it('schedule_prompt raises the card and stores the wanted provider mode', async () => {
    const h = setup()
    const s = await h.manager.start({ profileId: 'pk', projectPath: '/tmp/project', firstMessage: 'go' })
    await until(() => h.fake.sessions.length === 1, 'the Copilot session')
    const call = h.fake.sessions[0]!.callTool('schedule_prompt', { name: 'Daily', prompt: 'Say hi', cron: '0 9 * * *', mode: 'autopilot' })
    await until(() => cardOf(h, s.id) !== undefined, 'the schedule card')
    expect(cardOf(h, s.id)!.toolName).toBe(SCHEDULE_TOOL)
    await h.manager.answer(s.id, cardOf(h, s.id)!.id, { kind: 'allow_once' })
    expect(text(await call)).toContain('Scheduled "Daily"')
    expect(store.list()[0]).toMatchObject({ permissionMode: 'default', providerMode: 'autopilot', profileId: 'pk' })
  })
})

describe('a Copilot scheduled run', () => {
  it('has report_run; a report with news and the end of the turn leave the run open, unread, with its summary', async () => {
    const h = setup()
    const run = await h.manager.startScheduledRun(record(), null, SLOT)
    await until(() => h.fake.sessions.length === 1, 'the Copilot run session')
    expect(toolNames(h.fake.sessions[0]!.config)).toContain('report_run')
    expect(toolNames(h.fake.sessions[0]!.config)).not.toContain('schedule_prompt')
    const answer = await h.fake.sessions[0]!.callTool('report_run', { news: true, summary: 'x' })
    expect((answer as { resultType: string }).resultType).toBe('success')
    h.fake.sessions[0]!.idle()
    await until(() => h.current(run.id).turns === 1, 'the turn to end')
    expect(h.current(run.id)).toMatchObject({ status: 'idle', unread: true, runNews: true, runSummary: 'x' })
  })

  it('a startScheduledRun with providerMode autopilot starts in autopilot', async () => {
    const h = setup()
    const run = await h.manager.startScheduledRun(record({ providerMode: 'autopilot' }), null, SLOT)
    expect(run.copilotMode).toBe('autopilot')
    const plain = await h.manager.startScheduledRun(record({ id: 'sch-2' }), null, SLOT)
    expect(plain.copilotMode).toBe('ask')
  })
})
