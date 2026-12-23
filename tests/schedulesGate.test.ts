import { mkdirSync, mkdtempSync, realpathSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { openDatabase, type DozerDb } from '../src/main/db/database'
import { CHAT_TOOLS } from '../src/main/sessions/chat'
import type { SessionManager } from '../src/main/sessions/manager'
import { makeLinkGrants } from '../src/main/sessionLinks/grants'
import { createSessionLinks } from '../src/main/sessionLinks/instance'
import { DONE_TOOL, LINK_SERVER, LINK_TOOLS, MESSAGE_TOOLS, NEST_TOOL, SPACE_TOOLS, linkHandlersOf } from '../src/main/sessionLinks/server'
import { REPORT_RUN_TOOL, SCHEDULE_TOOL, UPDATE_SCHEDULE_TOOL, type ScheduleHandlers } from '../src/main/schedules/tools'
import { createHarness, flush, makeAccount, makeProfile } from './fakes/sessionsHarness'

let dir: string
let cdb: DozerDb
beforeEach(() => {
  dir = realpathSync(mkdtempSync(join(tmpdir(), 'dozer-sched-gate-')))
  cdb = openDatabase(join(dir, 'dozer.db'))
})
afterEach(() => {
  cdb.close()
  rmSync(dir, { recursive: true, force: true })
})

const STUB: ScheduleHandlers = {
  schedule: async () => ({ text: 'scheduled', isError: false }),
  update: async () => ({ text: 'updated', isError: false }),
  report: async () => ({ text: 'reported', isError: false })
}

function setup(withHandlers = true) {
  const holder: { manager?: SessionManager } = {}
  const links = createSessionLinks({
    grants: makeLinkGrants(cdb),
    getSummary: (id) => holder.manager!.list().find((s) => s.id === id),
    manager: () => holder.manager!,
    now: () => Date.now(),
    ...(withHandlers ? { scheduleHandlers: () => STUB } : {})
  })
  const chat = join(dir, 'chat-cwd')
  mkdirSync(chat, { recursive: true })
  const h = createHarness([makeProfile({ id: 'p1', accountId: 'a1' })], [makeAccount({ id: 'a1' })], { sessionLinks: links, chatFolder: () => chat })
  holder.manager = h.manager
  return h
}

const settle = async (): Promise<void> => {
  for (let i = 0; i < 6; i++) await flush()
}

describe('the launch gate for the schedule tools (B4.2, B4.4)', () => {
  it('a project session gets schedule_prompt and update_schedule, not report_run', async () => {
    const h = setup()
    const s = await h.manager.start({ profileId: 'p1', projectPath: '/tmp/project', firstMessage: 'hello' })
    const options = h.runs.find((r) => r.options.sessionId === s.id)!.options
    expect(options.allowedTools).toEqual([...LINK_TOOLS, NEST_TOOL, ...SPACE_TOOLS, DONE_TOOL, ...MESSAGE_TOOLS, SCHEDULE_TOOL, UPDATE_SCHEDULE_TOOL])
    expect(options.allowedTools).not.toContain(REPORT_RUN_TOOL)
    const handlers = linkHandlersOf(options.mcpServers?.[LINK_SERVER])
    expect(handlers?.schedule).toBeTypeOf('function')
    expect(handlers?.update).toBeTypeOf('function')
    expect(handlers?.report).toBeUndefined()
  })

  it('canUseTool allows the three tools without a card', async () => {
    const h = setup()
    const s = await h.manager.start({ profileId: 'p1', projectPath: '/tmp/project', firstMessage: 'hello' })
    const run = h.runs.find((r) => r.options.sessionId === s.id)!
    const decision = await run.requestPermission('mcp__dozer-links__schedule_prompt', { name: 'x' })
    expect(decision).toMatchObject({ behavior: 'allow' })
    expect(h.requests(s.id)).toHaveLength(0)
  })

  it('a run gets start_session (slice 167a), the message tools (slice 175), update_schedule and report_run, not schedule_prompt', async () => {
    const h = setup()
    const run = await h.manager.startScheduledRun(
      { id: 'sch1', name: 'Watch', prompt: 'say hi', cron: '0 8 * * *', permissionMode: 'default', model: null, profileId: 'p1', projectPath: '/tmp/project', sourceSessionId: null, paused: false, deletedAt: null, lastSlotAt: null, attention: null, createdAt: '2026-11-18T00:00:00.000Z', updatedAt: '2026-11-18T00:00:00.000Z' },
      null,
      new Date(2026, 10, 18, 10, 7)
    )
    await settle()
    const options = h.runs.find((r) => r.options.sessionId === run.id)!.options
    expect(options.allowedTools).toEqual([...LINK_TOOLS, NEST_TOOL, ...SPACE_TOOLS, DONE_TOOL, ...MESSAGE_TOOLS, UPDATE_SCHEDULE_TOOL, REPORT_RUN_TOOL])
    expect(options.allowedTools).not.toContain(SCHEDULE_TOOL)
    for (const tool of MESSAGE_TOOLS) expect(options.allowedTools).toContain(tool) // slice 175 (B6.1, decision 1971)
    expect(linkHandlersOf(options.mcpServers?.[LINK_SERVER])?.start).toBeTypeOf('function')
  })

  it('a chat holds none of them', async () => {
    const h = setup()
    await h.manager.startChat({ accountId: 'a1', firstMessage: 'hi' })
    const options = h.runs.at(-1)!.options
    expect(options.allowedTools).toEqual([...CHAT_TOOLS, ...LINK_TOOLS])
  })

  it('a nested child holds schedule_prompt (P18), update_schedule and start_session (slice 175: for a space only)', async () => {
    const h = setup()
    const parent = await h.manager.start({ profileId: 'p1', projectPath: '/tmp/project', firstMessage: 'main' })
    const run = h.runs.find((r) => r.options.sessionId === parent.id)!
    const handlers = linkHandlersOf(run.options.mcpServers?.[LINK_SERVER])!
    const pending = handlers.start!({ title: 'Child', prompt: 'do it' })
    await settle()
    const card = h.requests(parent.id).at(-1)!
    await h.manager.answer(parent.id, card.id, { kind: 'allow_once' })
    await pending
    const child = h.manager.list().find((s) => s.parentSessionId === parent.id)!
    const options = h.runs.find((r) => r.options.sessionId === child.id)!.options
    expect(options.allowedTools).toEqual([...LINK_TOOLS, NEST_TOOL, ...SPACE_TOOLS, DONE_TOOL, ...MESSAGE_TOOLS, SCHEDULE_TOOL, UPDATE_SCHEDULE_TOOL])
  })

  it('without schedule handlers wired nothing of this is offered', async () => {
    const h = setup(false)
    const s = await h.manager.start({ profileId: 'p1', projectPath: '/tmp/project', firstMessage: 'hello' })
    const options = h.runs.find((r) => r.options.sessionId === s.id)!.options
    expect(options.allowedTools).toEqual([...LINK_TOOLS, NEST_TOOL, ...SPACE_TOOLS, DONE_TOOL, ...MESSAGE_TOOLS])
  })
})
