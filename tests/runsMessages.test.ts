import { mkdirSync, mkdtempSync, realpathSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { openDatabase, type ClaunesDb } from '../src/main/db/database'
import type { ScheduleRecord } from '../src/main/schedules/store'
import { createDevFakeSdk } from '../src/main/sessions/devFakeSdk'
import type { SessionManager } from '../src/main/sessions/manager'
import { makeLinkGrants } from '../src/main/sessionLinks/grants'
import { createSessionLinks } from '../src/main/sessionLinks/instance'
import { MESSAGE_TOOLS } from '../src/main/sessionLinks/server'
import type { Account, SessionSummary } from '../src/shared/contracts'
import { sessionLinkOf } from '../src/shared/sessionLinks'
import { resultSuccess } from './fakes/fakeSdk'
import { createHarness, flush, makeAccount, makeProfile } from './fakes/sessionsHarness'

// Slice 175a (B6, T8, T9): a scheduled run has list_sessions and send_to_session. Fake SDK, temp folders, Test-* names only.

let dir: string
let cdb: ClaunesDb
beforeEach(() => {
  dir = realpathSync(mkdtempSync(join(tmpdir(), 'claunes-runs-messages-')))
  cdb = openDatabase(join(dir, 'claunes.db'))
})
afterEach(() => {
  cdb.close()
  rmSync(dir, { recursive: true, force: true })
})

const SLOT = new Date(2026, 11, 15, 8, 0)
const schedule = (): ScheduleRecord => ({
  id: 'sch1',
  name: 'Sweep',
  prompt: 'continue in the other session',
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
  createdAt: '2026-12-15T00:00:00.000Z',
  updatedAt: '2026-12-15T00:00:00.000Z'
})

function setup(account: Partial<Account> = { nestWithoutAsking: true }, devFake = false) {
  const accounts = [makeAccount({ id: 'a1', label: 'Test-Alpha', ...account })]
  const profiles = [makeProfile({ id: 'p1', name: 'Test-On-Alpha', accountId: 'a1' })]
  const holder: { manager?: SessionManager } = {}
  const links = createSessionLinks({ grants: makeLinkGrants(cdb), getSummary: (id) => holder.manager!.list().find((s) => s.id === id), manager: () => holder.manager!, now: () => Date.now() })
  const chat = join(dir, 'chat-cwd')
  mkdirSync(chat, { recursive: true })
  const h = createHarness(profiles, accounts, { sessionLinks: links, chatFolder: () => chat, ...(devFake ? { sdk: createDevFakeSdk({ stepMs: 1 }) } : {}) })
  holder.manager = h.manager
  return h
}
type H = ReturnType<typeof setup>

const settle = async (): Promise<void> => {
  for (let i = 0; i < 6; i++) await flush()
}
const runOf = (h: H, id: string) => h.runs.find((r) => r.options.sessionId === id || r.options.resume === id)!
const get = (h: H, id: string): SessionSummary => h.manager.list().find((s) => s.id === id)!
const userMessages = (h: H, id: string) => h.events(id).flatMap((e) => (e.type === 'user_message' ? [e] : []))

async function startRun(h: H): Promise<SessionSummary> {
  const run = await h.manager.startScheduledRun(schedule(), null, SLOT)
  await settle()
  return run
}
async function idleSession(h: H, title: string): Promise<SessionSummary> {
  const s = await h.manager.start({ profileId: 'p1', projectPath: '/tmp/other', firstMessage: title })
  runOf(h, s.id).emit(resultSuccess(s.id))
  await settle()
  expect(get(h, s.id).status).toBe('idle')
  return s
}

describe('a run gets the message tools (B6.1, T8)', () => {
  it('its launch options include send_to_session and list_sessions, and canUseTool lets them through without a card', async () => {
    const h = setup()
    const run = await startRun(h)
    const options = runOf(h, run.id).options
    for (const name of MESSAGE_TOOLS) expect(options.allowedTools, name).toContain(name)
    expect(options.allowedTools).toContain('mcp__claunes-links__send_to_session')
    expect(options.allowedTools).toContain('mcp__claunes-links__list_sessions')
    const before = h.requests(run.id).length
    expect(await runOf(h, run.id).requestPermission('mcp__claunes-links__send_to_session', { link: 'x', message: 'y' })).toMatchObject({ behavior: 'allow' })
    expect(h.requests(run.id)).toHaveLength(before)
  })

  it('a send within one account with the switch on is delivered and the receiver starts a turn', async () => {
    const h = setup()
    const target = await idleSession(h, 'Existing session')
    const run = await startRun(h)
    const out = await h.manager.sendToSession(run.id, { link: sessionLinkOf(target.id), message: 'continue with the report' })
    await settle()
    expect(out.isError).toBe(false)
    expect(out.text.startsWith('Sent to "Existing session"')).toBe(true)
    expect(h.requests(run.id).at(-1)).toMatchObject({ autoAllowed: 'account' })
    expect(get(h, target.id).status).toBe('working')
    const received = userMessages(h, target.id).at(-1)!
    expect(received.text).toContain('continue with the report')
    expect(received.from).toMatchObject({ direction: 'peer', sessionId: run.id })
  })

  it('with the switch off the card waits in Needs me, as for any session', async () => {
    const h = setup({})
    const target = await idleSession(h, 'Existing session')
    const run = await startRun(h)
    const before = h.requests(run.id).length
    const pending = h.manager.sendToSession(run.id, { link: sessionLinkOf(target.id), message: 'continue' })
    await settle()
    expect(h.requests(run.id)).toHaveLength(before + 1)
    expect(get(h, run.id).status).toBe('waiting')
    await h.manager.answer(run.id, h.requests(run.id).at(-1)!.id, { kind: 'allow_once' })
    expect((await pending).isError).toBe(false)
  })

  it('list_sessions works from a run', async () => {
    const h = setup()
    const target = await idleSession(h, 'Existing session')
    const run = await startRun(h)
    const out = await h.manager.listSessions(run.id)
    expect(out.isError).toBe(false)
    expect(out.text).toContain(sessionLinkOf(target.id))
  })
})

describe('a run sends to a session that has not started (T9)', () => {
  it('it is delivered and that session starts its first turn', async () => {
    const h = setup()
    const empty = await h.manager.start({ profileId: 'p1', projectPath: '/tmp/other' })
    expect(get(h, empty.id).started).toBe(false)
    const run = await startRun(h)
    const out = await h.manager.sendToSession(run.id, { link: sessionLinkOf(empty.id), message: 'first words' })
    await settle()
    expect(out.isError).toBe(false)
    expect(out.text.startsWith('Sent to ')).toBe(true)
    expect(userMessages(h, empty.id).at(-1)!.text).toContain('first words')
    expect(get(h, empty.id).status).toBe('working')
    expect(runOf(h, empty.id)).toBeDefined()
  })
})

describe('a run that tells another session, end to end through the dev fake SDK (the smoke of slice 175a)', () => {
  it('a run whose prompt holds `tell claunes://session/<id>|ping` delivers the message and the receiver starts a turn', async () => {
    const h = setup({ nestWithoutAsking: true }, true)
    const target = await h.manager.start({ profileId: 'p1', projectPath: '/tmp/other', firstMessage: 'Existing session' })
    await vi.waitFor(() => expect(get(h, target.id).status).toBe('idle'), { timeout: 20_000 })
    const run = await h.manager.startScheduledRun({ ...schedule(), prompt: `tell ${sessionLinkOf(target.id)}|ping from the run` }, null, SLOT)
    await vi.waitFor(() => expect(userMessages(h, target.id).some((m) => m.text.includes('ping from the run'))).toBe(true), { timeout: 20_000 })
    const received = userMessages(h, target.id).at(-1)!
    expect(received.from).toMatchObject({ direction: 'peer', sessionId: run.id })
    expect(h.requests(run.id).at(-1)).toMatchObject({ toolName: 'mcp__claunes-links__send_to_session', autoAllowed: 'account' })
    await vi.waitFor(() => expect(get(h, run.id).status).not.toBe('working'), { timeout: 20_000 })
  })
})
