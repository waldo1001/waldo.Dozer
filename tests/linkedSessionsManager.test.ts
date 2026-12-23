import { mkdirSync, mkdtempSync, realpathSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { McpSdkServerConfigWithInstance } from '@anthropic-ai/claude-agent-sdk'
import Database from 'better-sqlite3'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { TargetDeps } from '../src/main/assistant/targets'
import { SCHEDULE_TOOL, UPDATE_SCHEDULE_TOOL, createScheduleHandlers } from '../src/main/schedules/tools'
import { createScheduleStore, type ScheduleRecord } from '../src/main/schedules/store'
import { openDatabase, type DozerDb } from '../src/main/db/database'
import { migrate } from '../src/main/db/migrate'
import { ALL_MIGRATIONS } from '../src/main/db/migrations'
import { makeSessionsRepo } from '../src/main/db/repositories'
import { CHAT_TOOLS } from '../src/main/sessions/chat'
import type { SessionManager } from '../src/main/sessions/manager'
import { makeLinkGrants, type LinkGrants } from '../src/main/sessionLinks/grants'
import { createSessionLinks } from '../src/main/sessionLinks/instance'
import { DONE_TOOL, LINK_SERVER, LINK_TOOLS, MESSAGE_TOOLS, NEST_TOOL, SPACE_TOOLS, linkHandlersOf } from '../src/main/sessionLinks/server'
import { ASSISTANT_SERVER } from '../src/shared/assistant'
import type { Account, PermissionRequest, SessionSummary, Space } from '../src/shared/contracts'
import { assistantText, resultSuccess } from './fakes/fakeSdk'
import { createHarness, flush, makeAccount, makeProfile } from './fakes/sessionsHarness'

// Slice 175a (B1 to B4, B7, T1 to T7, T13): linked sessions in the session manager. Fake SDK, temp folders, Test-* names only.

let dir: string
let cdb: DozerDb
let spaceB: string
let spaceC: string
beforeEach(() => {
  dir = realpathSync(mkdtempSync(join(tmpdir(), 'dozer-linked-mgr-')))
  cdb = openDatabase(join(dir, 'dozer.db'))
  spaceB = join(dir, 'space-b')
  spaceC = join(dir, 'space-c')
  mkdirSync(spaceB)
  mkdirSync(spaceC)
})
afterEach(() => {
  cdb.close()
  rmSync(dir, { recursive: true, force: true })
})

const CAP_TEXT = 'This session already has 5 open nested or linked sessions. Ask the user to mark one Done first.'
const DENY_TEXT = 'The user did not allow this linked session.'
const ASSISTANT_CONFIG = { type: 'sdk', name: ASSISTANT_SERVER, instance: {} } as unknown as McpSdkServerConfigWithInstance
const SLOT = new Date(2026, 11, 15, 8, 0)

const space = (path: string, name: string, defaultProfileId: string): Space => ({ path, name, lastActivityAt: '2026-12-15T10:00:00.000Z', lastProfileId: null, defaultProfileId, active: [], done: [], historyCount: 0, hidden: false })

function setup(accountA: Partial<Account> = { nestWithoutAsking: true }) {
  const accounts = [makeAccount({ id: 'a1', label: 'Test-Alpha', ...accountA }), makeAccount({ id: 'b1', label: 'Test-Beta', configDir: '/tmp/dozer-test/accounts/b1/claude' })]
  const profiles = [makeProfile({ id: 'p1', name: 'Test-On-Alpha', accountId: 'a1' }), makeProfile({ id: 'pb', name: 'Test-On-Beta', accountId: 'b1' })]
  const spaces = [space(spaceB, 'space-b', 'p1'), space(spaceC, 'space-c', 'pb')]
  const targets: TargetDeps = { spaces: () => spaces, profiles: () => profiles, getAccount: (id) => accounts.find((a) => a.id === id), isDirectory: () => true }
  const holder: { manager?: SessionManager } = {}
  const grants: LinkGrants = makeLinkGrants(cdb)
  const store = createScheduleStore(cdb.db)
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
  const h = createHarness(profiles, accounts, { sessionLinks: links, chatFolder: () => chat, assistant: { serverFor: () => ASSISTANT_CONFIG, targets: () => targets } })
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
const linkedOf = (h: H, starterId: string): SessionSummary[] => h.manager.list().filter((s) => s.linkedFromSessionId === starterId)
const childrenOf = (h: H, parentId: string): SessionSummary[] => h.manager.list().filter((s) => s.parentSessionId === parentId)
const liveOf = (h: H, id: string) => (h.manager as unknown as { sessions: Map<string, { notifyParent: boolean; notifySenders: Set<string> }> }).sessions.get(id)!
const handlersOf = (h: H, id: string) => linkHandlersOf(runOf(h, id).options.mcpServers?.[LINK_SERVER])!
const starter = (h: H, title = 'Main task'): Promise<SessionSummary> => h.manager.start({ profileId: 'p1', projectPath: '/tmp/project', firstMessage: title })

/** The linked start asked for; `request` is the card that was raised, if any. */
async function link(h: H, starterId: string, over: Record<string, unknown> = {}) {
  const before = h.requests(starterId).length
  const promise = h.manager.startLinked(starterId, { title: 'Smoke linked', prompt: 'hello', space: spaceB, ...over } as never)
  await settle()
  const cards = h.requests(starterId)
  const request: PermissionRequest | undefined = cards.length > before ? cards.at(-1) : undefined
  return { promise, request }
}
async function linkAllowed(h: H, starterId: string, over: Record<string, unknown> = {}) {
  const { promise, request } = await link(h, starterId, over)
  if (request && request.autoAllowed === undefined) await h.manager.answer(starterId, request.id, { kind: 'allow_once' })
  return { out: await promise, request }
}

describe('the launch (B1)', () => {
  it('a folder session, a nested child and a run have start_session and the space tools; a chat and the Assistant have none', async () => {
    const h = setup()
    const parent = await starter(h)
    expect(runOf(h, parent.id).options.allowedTools).toEqual([...LINK_TOOLS, NEST_TOOL, ...SPACE_TOOLS, DONE_TOOL, ...MESSAGE_TOOLS, SCHEDULE_TOOL, UPDATE_SCHEDULE_TOOL])
    const out = await h.manager.startNested(parent.id, { title: 'Nested one', prompt: 'p' })
    expect(out.isError).toBe(false)
    await settle()
    const child = childrenOf(h, parent.id)[0]!
    expect(runOf(h, child.id).options.allowedTools).toEqual([...LINK_TOOLS, NEST_TOOL, ...SPACE_TOOLS, DONE_TOOL, ...MESSAGE_TOOLS, SCHEDULE_TOOL, UPDATE_SCHEDULE_TOOL])
    expect(linkHandlersOf(runOf(h, child.id).options.mcpServers?.[LINK_SERVER])?.listSpaces).toBeTypeOf('function')

    await h.manager.startChat({ accountId: 'a1', firstMessage: 'hi' })
    expect(h.runs.at(-1)!.options.allowedTools).toEqual([...CHAT_TOOLS, ...LINK_TOOLS])
    await h.manager.startChat({ accountId: 'a1', firstMessage: 'hi again' }, { assistant: true })
    const assistantTools = h.runs.at(-1)!.options.allowedTools!
    expect(assistantTools).not.toContain(NEST_TOOL)
    for (const name of SPACE_TOOLS) expect(assistantTools).not.toContain(name)
  })
})

describe('startLinked (B3, T1, T2)', () => {
  it('T1: starts a fresh top-level session in the space, from the starter, in default mode, with a peer header and a read grant', async () => {
    const h = setup()
    const s = await starter(h)
    const { out, request } = await linkAllowed(h, s.id)
    const child = linkedOf(h, s.id)[0]!
    expect(out.isError).toBe(false)
    expect(out.text.startsWith('Started linked session "')).toBe(true)
    expect(out.text).toBe(`Started linked session "Smoke linked": dozer://session/${child.id}, in space-b. It runs on its own; read it with read_session, or wait for it with wait_for_session if you need its result.`)
    expect(request).toMatchObject({ autoAllowed: 'account', toolName: NEST_TOOL })
    expect(child).toMatchObject({ projectPath: spaceB, profileId: 'p1', accountId: 'a1', permissionMode: 'default', title: 'Smoke linked', linkedFromSessionId: s.id, origin: 'dozer' })
    expect(child.parentSessionId).toBeUndefined()
    expect(childrenOf(h, s.id)).toHaveLength(0)
    const first = userMessages(h, child.id)[0]!
    expect(first.from).toMatchObject({ direction: 'peer', sessionId: s.id })
    expect(first.text).toContain('hello')
    expect(h.grants.has(s.id, child.id)).toBe(true)
  })

  it('T2: when the child turn ends the starter gets nothing and nothing is armed', async () => {
    const h = setup()
    const s = await starter(h)
    const { out } = await linkAllowed(h, s.id)
    expect(out.isError).toBe(false)
    const child = linkedOf(h, s.id)[0]!
    const before = userMessages(h, s.id).length
    runOf(h, child.id).emit(assistantText(child.id, 'done'))
    runOf(h, child.id).emit(resultSuccess(child.id))
    await settle()
    expect(get(h, child.id).status).toBe('idle')
    expect(userMessages(h, s.id)).toHaveLength(before)
    expect(liveOf(h, child.id).notifyParent).toBe(false)
    expect(liveOf(h, child.id).notifySenders.size).toBe(0)
    expect(liveOf(h, s.id).notifyParent).toBe(false)
  })

  it('same account, switch off: the card offers a session grant, "Allow for this session" skips the card the next time', async () => {
    const h = setup({})
    const s = await starter(h)
    const { promise, request } = await link(h, s.id)
    expect(request).toMatchObject({ toolName: NEST_TOOL, offersSession: true, hasSuggestions: false, input: { title: 'Smoke linked', space: spaceB, profile: 'Test-On-Alpha', prompt: 'hello' } })
    expect(request!.decisionReason).toBe(`Starts the linked session "Smoke linked" on the profile Test-On-Alpha (Test-Alpha), in ${spaceB}, in default mode. It runs on that subscription, and this session may read it afterwards.`)
    expect(get(h, s.id).status).toBe('waiting')
    await h.manager.answer(s.id, request!.id, { kind: 'allow_session' })
    expect((await promise).isError).toBe(false)
    const second = await link(h, s.id, { title: 'Second' })
    expect(second.request).toMatchObject({ autoAllowed: 'session' })
    expect((await second.promise).isError).toBe(false)
    expect(linkedOf(h, s.id)).toHaveLength(2)
  })
})

describe('another account (B3.6, T3)', () => {
  it('T3: the card is always raised, with no session grant offered; Deny returns the refusal and starts nothing', async () => {
    const h = setup()
    const s = await starter(h)
    const { promise, request } = await link(h, s.id, { space: spaceC })
    expect(request).toBeDefined()
    expect(request!.autoAllowed).toBeUndefined()
    expect(request).toMatchObject({ toolName: NEST_TOOL, hasSuggestions: false, input: { space: spaceC, profile: 'Test-On-Beta' } })
    expect(request!.offersSession).not.toBe(true)
    expect(request!.decisionReason).toContain('on the profile Test-On-Beta (Test-Beta)')
    await h.manager.answer(s.id, request!.id, { kind: 'deny' })
    expect(await promise).toEqual({ text: DENY_TEXT, isError: true })
    expect(linkedOf(h, s.id)).toHaveLength(0)
  })

  it('allowing it starts the session on the other account, and the next start asks again', async () => {
    const h = setup()
    const s = await starter(h)
    const first = await linkAllowed(h, s.id, { space: spaceC })
    expect(first.out.isError).toBe(false)
    expect(linkedOf(h, s.id)[0]).toMatchObject({ profileId: 'pb', accountId: 'b1', projectPath: spaceC })
    const second = await link(h, s.id, { space: spaceC, title: 'Again' })
    expect(second.request?.autoAllowed).toBeUndefined()
    await h.manager.answer(s.id, second.request!.id, { kind: 'deny' })
    expect((await second.promise).isError).toBe(true)
  })

  it('the profile the model names wins over the space default', async () => {
    const h = setup()
    const s = await starter(h)
    const { promise, request } = await link(h, s.id, { space: spaceB, profile: 'Test-On-Beta' })
    expect(request!.input).toMatchObject({ profile: 'Test-On-Beta' })
    await h.manager.answer(s.id, request!.id, { kind: 'allow_once' })
    expect((await promise).isError).toBe(false)
    expect(linkedOf(h, s.id)[0]).toMatchObject({ profileId: 'pb', projectPath: spaceB })
  })
})

describe('the cap (B4, T4, T5)', () => {
  it('T4: three nested and two linked are five; a sixth start of either kind is refused', async () => {
    const h = setup()
    const s = await starter(h)
    for (let i = 1; i <= 3; i++) expect((await h.manager.startNested(s.id, { title: `Nested ${i}`, prompt: 'p' })).isError).toBe(false)
    for (let i = 1; i <= 2; i++) expect((await linkAllowed(h, s.id, { title: `Linked ${i}` })).out.isError).toBe(false)
    await settle()
    expect(childrenOf(h, s.id)).toHaveLength(3)
    expect(linkedOf(h, s.id)).toHaveLength(2)
    expect(await h.manager.startNested(s.id, { title: 'Nested 4', prompt: 'p' })).toEqual({ text: CAP_TEXT, isError: true })
    expect(await h.manager.startLinked(s.id, { title: 'Linked 3', prompt: 'p', space: spaceB })).toEqual({ text: CAP_TEXT, isError: true })
  })

  it('a Done linked session no longer counts', async () => {
    const h = setup()
    const s = await starter(h)
    for (let i = 1; i <= 5; i++) expect((await linkAllowed(h, s.id, { title: `Linked ${i}` })).out.isError).toBe(false)
    expect((await h.manager.startLinked(s.id, { title: 'Linked 6', prompt: 'p', space: spaceB })).text).toBe(CAP_TEXT)
    const one = linkedOf(h, s.id)[0]!
    runOf(h, one.id).emit(resultSuccess(one.id))
    await settle()
    await h.manager.markDone(one.id)
    expect((await linkAllowed(h, s.id, { title: 'Linked 6' })).out.isError).toBe(false)
  })

  it('T5: a run with five working linked sessions still starts a nested one, and its quiet close is not held by them', async () => {
    const h = setup()
    const run = await h.manager.startScheduledRun(schedule(), null, SLOT)
    await settle()
    for (let i = 1; i <= 5; i++) {
      const out = await handlersOf(h, run.id).start!({ title: `Linked ${i}`, prompt: 'p', space: spaceB })
      expect(out.isError, out.text).toBe(false)
    }
    await settle()
    const linked = linkedOf(h, run.id)
    expect(linked).toHaveLength(5)
    for (const l of linked) expect(l.status).toBe('working')
    // P14 (decision 1981): a run's linked sessions are not capped at all, a sixth still starts
    expect((await handlersOf(h, run.id).start!({ title: 'Linked 6', prompt: 'p', space: spaceB })).isError).toBe(false)
    await settle()
    expect(linkedOf(h, run.id)).toHaveLength(6)
    const nested = await handlersOf(h, run.id).start!({ title: 'Nested one', prompt: 'p' })
    expect(nested.isError, nested.text).toBe(false)
    await settle()
    const nestedChild = childrenOf(h, run.id)[0]!
    runOf(h, nestedChild.id).emit(resultSuccess(nestedChild.id))
    await settle()
    await handlersOf(h, run.id).report!({ news: false })
    runOf(h, run.id).emit(resultSuccess(run.id))
    await settle()
    expect(get(h, run.id).status).toBe('done') // five working linked sessions did not hold the quiet close
    expect(get(h, nestedChild.id).status).toBe('done')
    for (const l of linked) expect(get(h, l.id).status).toBe('working')
  })

  it('T5: marking a run Done leaves its idle linked session open and closes its idle nested one', async () => {
    const h = setup()
    const run = await h.manager.startScheduledRun(schedule(), null, SLOT)
    await settle()
    expect((await handlersOf(h, run.id).start!({ title: 'Linked', prompt: 'p', space: spaceB })).isError).toBe(false)
    expect((await handlersOf(h, run.id).start!({ title: 'Nested', prompt: 'p' })).isError).toBe(false)
    await settle()
    const linked = linkedOf(h, run.id)[0]!
    const nested = childrenOf(h, run.id)[0]!
    runOf(h, linked.id).emit(resultSuccess(linked.id))
    runOf(h, nested.id).emit(resultSuccess(nested.id))
    runOf(h, run.id).emit(resultSuccess(run.id))
    await settle()
    expect(get(h, run.id).status).toBe('idle')
    await h.manager.markDone(run.id)
    await settle()
    expect(get(h, run.id).status).toBe('done')
    expect(get(h, nested.id).status).toBe('done')
    expect(get(h, linked.id).status).toBe('idle')
  })
})

describe('start_session through the link server (B2, T6, T7)', () => {
  it('T6: a nested session without a space is refused with the hint; with a space it starts a linked session', async () => {
    const h = setup()
    const s = await starter(h)
    expect((await h.manager.startNested(s.id, { title: 'Nested one', prompt: 'p' })).isError).toBe(false)
    await settle()
    const child = childrenOf(h, s.id)[0]!
    const handlers = handlersOf(h, child.id)
    expect(await handlers.start!({ title: 'T', prompt: 'P' })).toEqual({ text: 'Nested sessions cannot start nested sessions. Give a space from list_spaces to start a linked session.', isError: true })
    expect(await h.manager.startNested(child.id, { title: 'T', prompt: 'P' })).toEqual({ text: 'Nested sessions cannot start nested sessions. Give a space from list_spaces to start a linked session.', isError: true })
    const out = await handlers.start!({ title: 'From nested', prompt: 'P', space: spaceB })
    expect(out.isError, out.text).toBe(false)
    expect(linkedOf(h, child.id)).toHaveLength(1)
    expect(linkedOf(h, child.id)[0]).toMatchObject({ projectPath: spaceB, linkedFromSessionId: child.id })
  })

  it('T7: a profile without a space is refused; an unknown space gives the Assistant text', async () => {
    const h = setup()
    const s = await starter(h)
    const handlers = handlersOf(h, s.id)
    expect(await handlers.start!({ title: 'T', prompt: 'P', profile: 'Test-On-Alpha' })).toEqual({ text: 'Give a space with the profile, or leave both out for a nested session.', isError: true })
    const unknown = await handlers.start!({ title: 'T', prompt: 'P', space: join(dir, 'nowhere') })
    expect(unknown).toEqual({ text: "That folder is not one of the user's spaces. Call list_spaces and use a path from it.", isError: true })
    expect(await h.manager.startLinked(s.id, { title: 'T', prompt: 'P', space: join(dir, 'nowhere') })).toEqual(unknown)
    expect(linkedOf(h, s.id)).toHaveLength(0)
  })

  it('refusals are results: a plain chat, a bad title, an empty prompt, no targets', async () => {
    const h = setup()
    const chat = await h.manager.startChat({ accountId: 'a1', firstMessage: 'hi' })
    expect(await h.manager.startLinked(chat.id, { title: 'T', prompt: 'P', space: spaceB })).toEqual({ text: 'Only a session in a folder can start a linked session.', isError: true })
    expect(await h.manager.startLinked('nope', { title: 'T', prompt: 'P', space: spaceB })).toEqual({ text: 'Only a session in a folder can start a linked session.', isError: true })
    const s = await starter(h)
    expect((await h.manager.startLinked(s.id, { title: ' ', prompt: 'P', space: spaceB })).text).toBe('Give a title of 1 to 80 characters.')
    expect((await h.manager.startLinked(s.id, { title: 'T', prompt: ' ', space: spaceB })).isError).toBe(true)

    const bare = createHarness([makeProfile({ id: 'p1', accountId: 'a1' })], [makeAccount({ id: 'a1' })])
    const lone = await bare.manager.start({ profileId: 'p1', projectPath: '/tmp/project', firstMessage: 'x' })
    expect(await bare.manager.startLinked(lone.id, { title: 'T', prompt: 'P', space: spaceB })).toEqual({ text: 'Linked sessions are not available.', isError: true })
  })

  it('list_spaces and list_profiles give the Assistant lists', async () => {
    const h = setup()
    const s = await starter(h)
    const handlers = handlersOf(h, s.id)
    const spaces = await handlers.listSpaces!()
    expect(spaces.isError).toBe(false)
    expect(spaces.text).toContain(`space-b | ${spaceB} | profile: Test-On-Alpha (Test-Alpha)`)
    expect(spaces.text).toContain(`space-c | ${spaceC} | profile: Test-On-Beta (Test-Beta)`)
    const profiles = await handlers.listProfiles!()
    expect(profiles.text).toBe('Test-On-Alpha | account: Test-Alpha\nTest-On-Beta | account: Test-Beta')
  })
})

describe('storage (B7, T13)', () => {
  it('a database at version 19 migrates to 20 with linked_from_session_id, twice without error', () => {
    const raw = new Database(join(dir, 'old.db'))
    migrate(raw, ALL_MIGRATIONS.filter((m) => m.version <= 19))
    const columns = (): string[] => (raw.prepare('PRAGMA table_info(sessions)').all() as { name: string }[]).map((c) => c.name)
    expect(columns()).not.toContain('linked_from_session_id')
    migrate(raw, ALL_MIGRATIONS)
    expect(columns()).toContain('linked_from_session_id')
    const m = ALL_MIGRATIONS.find((x) => x.version === 20)!
    expect(m.name).toBe('session_linked_from')
    expect(() => m.up(raw)).not.toThrow()
    expect(() => m.up(raw)).not.toThrow()
    raw.close()
  })

  it('a summary round-trips linkedFromSessionId', () => {
    const repo = makeSessionsRepo(cdb)
    const base: SessionSummary = { id: 's1', profileId: 'p1', projectPath: '/work/a', title: 'Hello', titleSource: 'first_message', origin: 'dozer', status: 'idle', waitingKind: null, unread: false, needsMeSince: null, model: null, permissionMode: 'default', startedAt: '2026-12-15T10:00:00.000Z', endedAt: null, turns: 0 }
    repo.upsert({ ...base, linkedFromSessionId: 'starter-1' })
    repo.upsert({ ...base, id: 's2' })
    expect(repo.get('s1')?.linkedFromSessionId).toBe('starter-1')
    expect(repo.get('s2')?.linkedFromSessionId).toBeUndefined()
  })
})

function schedule(): ScheduleRecord {
  return {
    id: 'sch1',
    name: 'Sweep',
    prompt: 'check things',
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
  }
}
