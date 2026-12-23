import { mkdirSync, mkdtempSync, realpathSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { openDatabase, type DozerDb } from '../src/main/db/database'
import type { SessionManager } from '../src/main/sessions/manager'
import { makeLinkGrants } from '../src/main/sessionLinks/grants'
import { createSessionLinks } from '../src/main/sessionLinks/instance'
import { DONE_TOOL, LINK_SERVER, LINK_TOOLS, MESSAGE_TOOLS, NEST_TOOL, SPACE_TOOLS, linkHandlersOf, linkInstructions } from '../src/main/sessionLinks/server'
import { REPORT_RUN_TOOL, UPDATE_SCHEDULE_TOOL, type ScheduleHandlers } from '../src/main/schedules/tools'
import type { ScheduleRecord } from '../src/main/schedules/store'
import { createHarness, flush, makeAccount, makeProfile } from './fakes/sessionsHarness'

// Slice 167a (B1.1, B1.2, B1.5): a scheduled run gets start_session; its instruction sentence tells it to wait for its children.

let dir: string
let cdb: DozerDb
beforeEach(() => {
  dir = realpathSync(mkdtempSync(join(tmpdir(), 'dozer-runs-nest-gate-')))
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

const SCHEDULE: ScheduleRecord = {
  id: 'sch1',
  name: 'Sweep',
  prompt: 'say hi',
  cron: '0 8 * * *',
  permissionMode: 'default',
  model: null,
  profileId: 'p1',
  projectPath: '/tmp/project',
  sourceSessionId: null,
  paused: false,
  deletedAt: null,
  lastSlotAt: null,
  attention: null,
  createdAt: '2026-12-14T00:00:00.000Z',
  updatedAt: '2026-12-14T00:00:00.000Z'
}

function setup() {
  const holder: { manager?: SessionManager } = {}
  const links = createSessionLinks({
    grants: makeLinkGrants(cdb),
    getSummary: (id) => holder.manager!.list().find((s) => s.id === id),
    manager: () => holder.manager!,
    now: () => Date.now(),
    scheduleHandlers: () => STUB
  })
  const chat = join(dir, 'chat-cwd')
  mkdirSync(chat, { recursive: true })
  const h = createHarness([makeProfile({ id: 'p1', accountId: 'a1' })], [makeAccount({ id: 'a1', nestWithoutAsking: true })], { sessionLinks: links, chatFolder: () => chat })
  holder.manager = h.manager
  return h
}

const settle = async (): Promise<void> => {
  for (let i = 0; i < 6; i++) await flush()
}

describe('linkInstructions for a run (B1.2)', () => {
  const schedule = { create: false, update: true, report: true }

  it('a run with start_session is told to wait for its nested sessions before report_run', () => {
    const text = linkInstructions({ nest: true, schedule })
    expect(text).toContain(' This is a scheduled run: wait for your nested sessions with wait_for_session, then call report_run before you finish.')
    expect(text).not.toContain(' This is a scheduled run: call report_run before you finish.')
  })

  it('a run without start_session keeps the short sentence', () => {
    const text = linkInstructions({ nest: false, schedule })
    expect(text).toContain(' This is a scheduled run: call report_run before you finish.')
    expect(text).not.toContain('wait for your nested sessions')
  })
})

describe('the launch of a run and of its child (B1.1, B1.5)', () => {
  it('a run gets start_session and its handler, and the message tools (slice 175)', async () => {
    const h = setup()
    const run = await h.manager.startScheduledRun(SCHEDULE, null, new Date(2026, 11, 14, 8, 0))
    await settle()
    const options = h.runs.find((r) => r.options.sessionId === run.id)!.options
    expect(options.allowedTools).toEqual([...LINK_TOOLS, NEST_TOOL, ...SPACE_TOOLS, DONE_TOOL, ...MESSAGE_TOOLS, UPDATE_SCHEDULE_TOOL, REPORT_RUN_TOOL])
    for (const tool of MESSAGE_TOOLS) expect(options.allowedTools).toContain(tool) // slice 175 (B6.1, decision 1971)
    expect(linkHandlersOf(options.mcpServers?.[LINK_SERVER])?.start).toBeTypeOf('function')
  })

  it('a child of a run has the message tools, and start_session for a space (slice 175)', async () => {
    const h = setup()
    const run = await h.manager.startScheduledRun(SCHEDULE, null, new Date(2026, 11, 14, 8, 0))
    await settle()
    const handlers = linkHandlersOf(h.runs.find((r) => r.options.sessionId === run.id)!.options.mcpServers?.[LINK_SERVER])!
    const out = await handlers.start!({ title: 'Check A', prompt: 'say done' })
    expect(out.isError).toBe(false)
    await settle()
    const child = h.manager.list().find((s) => s.parentSessionId === run.id)!
    const options = h.runs.find((r) => r.options.sessionId === child.id)!.options
    expect(options.allowedTools).toContain(NEST_TOOL)
    for (const tool of MESSAGE_TOOLS) expect(options.allowedTools).toContain(tool)
  })
})
