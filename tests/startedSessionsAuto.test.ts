import { mkdirSync, mkdtempSync, realpathSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { McpSdkServerConfigWithInstance } from '@anthropic-ai/claude-agent-sdk'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { TargetDeps } from '../src/main/assistant/targets'
import { openDatabase, type DozerDb } from '../src/main/db/database'
import { createOperatorReachPort } from '../src/main/operators/reach/port'
import type { ScheduleRecord } from '../src/main/schedules/store'
import type { SessionManager } from '../src/main/sessions/manager'
import { makeLinkGrants } from '../src/main/sessionLinks/grants'
import { createSessionLinks } from '../src/main/sessionLinks/instance'
import { ASSISTANT_SERVER } from '../src/shared/assistant'
import type { LocalEndpoint, PermissionMode, PermissionRequest, SessionSummary, Space } from '../src/shared/contracts'
import { operatorOfPath } from '../src/shared/operators'
import { createHarness, flush, makeAccount, makeProfile } from './fakes/sessionsHarness'
import { makeWorld, type World } from './reachHelpers'

// Slice 243 (B1 to B3, T1 to T12): a linked session and a session an operator starts open in Auto when the session that starts them is in Auto,
// else in default mode. Fake SDK, temp folders, Test-* names only.

const ASSISTANT_CONFIG = { type: 'sdk', name: ASSISTANT_SERVER, instance: {} } as unknown as McpSdkServerConfigWithInstance
const SLOT = new Date(2026, 11, 15, 8, 0)
const LOCAL: LocalEndpoint = { baseUrl: 'http://127.0.0.1:11500', model: 'test-tools:1b', token: 'tok-local-1', contextWindow: 65536 }

const settle = async (): Promise<void> => {
  for (let i = 0; i < 6; i++) await flush()
}

let dir: string
let cdb: DozerDb
let spaceB: string
let spaceC: string
let world: World | undefined
beforeEach(() => {
  dir = realpathSync(mkdtempSync(join(tmpdir(), 'dozer-started-auto-')))
  cdb = openDatabase(join(dir, 'dozer.db'))
  spaceB = join(dir, 'space-b')
  spaceC = join(dir, 'space-c')
  mkdirSync(spaceB)
  mkdirSync(spaceC)
})
afterEach(() => {
  cdb.close()
  rmSync(dir, { recursive: true, force: true })
  world?.close()
  world = undefined
})

// ---- Linked sessions (copied from linkedSessionsManager.test.ts) ----

const space = (path: string, name: string, defaultProfileId: string): Space => ({ path, name, lastActivityAt: '2026-12-15T10:00:00.000Z', lastProfileId: null, defaultProfileId, active: [], done: [], historyCount: 0, hidden: false })

/** `nestWithoutAsking` is the switch of the starter's account. */
function linkedSetup(options: { nestWithoutAsking?: boolean } = {}) {
  const accounts = [
    makeAccount({ id: 'a1', label: 'Test-Alpha', nestWithoutAsking: options.nestWithoutAsking ?? true }),
    makeAccount({ id: 'b1', label: 'Test-Beta', configDir: '/tmp/dozer-test/accounts/b1/claude' }),
    makeAccount({ id: 'l1', label: 'Test-Local', provider: 'local', local: LOCAL, configDir: join(dir, 'accounts', 'l1', 'claude') })
  ]
  const profiles = [
    makeProfile({ id: 'p1', name: 'Test-On-Alpha', accountId: 'a1' }),
    makeProfile({ id: 'pt', name: 'Test-Accepting', accountId: 'a1', defaultPermissionMode: 'acceptEdits' }),
    makeProfile({ id: 'pb', name: 'Test-On-Beta', accountId: 'b1' }),
    makeProfile({ id: 'pl', name: 'Test-Local-Profile', accountId: 'l1', autoWithoutAsking: true })
  ]
  const spaces = [space(spaceB, 'space-b', 'p1'), space(spaceC, 'space-c', 'pb')]
  const targets: TargetDeps = { spaces: () => spaces, profiles: () => profiles, getAccount: (id) => accounts.find((a) => a.id === id), isDirectory: () => true }
  const holder: { manager?: SessionManager } = {}
  const links = createSessionLinks({ grants: makeLinkGrants(cdb), getSummary: (id) => holder.manager!.list().find((s) => s.id === id), manager: () => holder.manager!, now: () => Date.now() })
  const chat = join(dir, 'chat-cwd')
  mkdirSync(chat, { recursive: true })
  const h = createHarness(profiles, accounts, { sessionLinks: links, chatFolder: () => chat, assistant: { serverFor: () => ASSISTANT_CONFIG, targets: () => targets } })
  holder.manager = h.manager
  return h
}
type H = ReturnType<typeof linkedSetup>

const runOf = (h: { runs: H['runs'] }, id: string) => h.runs.find((r) => r.options.sessionId === id || r.options.resume === id)!
const get = (h: { manager: SessionManager }, id: string): SessionSummary => h.manager.list().find((s) => s.id === id)!
const linkedOf = (h: { manager: SessionManager }, starterId: string): SessionSummary[] => h.manager.list().filter((s) => s.linkedFromSessionId === starterId)
const childrenOf = (h: { manager: SessionManager }, parentId: string): SessionSummary[] => h.manager.list().filter((s) => s.parentSessionId === parentId)
const starterIn = (h: H, permissionMode: PermissionMode): Promise<SessionSummary> => h.manager.start({ profileId: 'p1', projectPath: '/tmp/project', permissionMode, firstMessage: 'Main task' })

/** The linked start asked for; `request` is the card (or the auto-allowed line) that was raised, if any. */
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
  const out = await promise
  await settle()
  return { out, request }
}

/** The one linked session of a starter, with the mode it was stored and launched with. */
function onlyLinked(h: H, starterId: string): { child: SessionSummary; launched: unknown } {
  const all = linkedOf(h, starterId)
  expect(all).toHaveLength(1)
  return { child: all[0]!, launched: runOf(h, all[0]!.id).options.permissionMode }
}

describe('linked sessions (B1, B2)', () => {
  it('T1: switch on, starter in auto: no waiting card, the line says auto mode, and the linked session runs in auto', async () => {
    const h = linkedSetup()
    const s = await starterIn(h, 'auto')
    const { out, request } = await linkAllowed(h, s.id)
    expect(out.isError, out.text).toBe(false)
    expect(request).toMatchObject({ autoAllowed: 'account' })
    expect(request!.decisionReason).toContain(', in auto mode. ')
    const { child, launched } = onlyLinked(h, s.id)
    expect(child.permissionMode).toBe('auto')
    expect(launched).toBe('auto')
  })

  it('T2: starter in auto, a space on another account: the card has the B2.2 text in auto mode and the linked session runs in auto on that account', async () => {
    const h = linkedSetup()
    const s = await starterIn(h, 'auto')
    const { promise, request } = await link(h, s.id, { space: spaceC })
    expect(request!.autoAllowed).toBeUndefined()
    expect(request!.decisionReason).toBe(`Starts the linked session "Smoke linked" on the profile Test-On-Beta (Test-Beta), in ${spaceC}, in auto mode. It runs on that subscription, and this session may read it afterwards.`)
    await h.manager.answer(s.id, request!.id, { kind: 'allow_once' })
    expect((await promise).isError).toBe(false)
    await settle()
    const { child, launched } = onlyLinked(h, s.id)
    expect(child).toMatchObject({ accountId: 'b1', permissionMode: 'auto' })
    expect(launched).toBe('auto')
  })

  it.each(['default', 'acceptEdits', 'plan', 'dontAsk'] as const)('T3: a starter in %s opens the linked session in default mode', async (mode) => {
    const h = linkedSetup()
    const s = await starterIn(h, mode)
    const { out, request } = await linkAllowed(h, s.id)
    expect(out.isError, out.text).toBe(false)
    expect(request!.decisionReason).toContain(', in default mode. ')
    const { child, launched } = onlyLinked(h, s.id)
    expect(child.permissionMode).toBe('default')
    expect(launched).toBe('default')
  })

  it('T4: the card said auto mode, the starter left Auto while it was open: the linked session is in default mode', async () => {
    const h = linkedSetup({ nestWithoutAsking: false })
    const s = await starterIn(h, 'auto')
    const { promise, request } = await link(h, s.id)
    expect(request!.decisionReason).toContain(', in auto mode. ')
    await h.manager.setPermissionMode(s.id, 'default')
    await h.manager.answer(s.id, request!.id, { kind: 'allow_once' })
    expect((await promise).isError).toBe(false)
    await settle()
    const { child, launched } = onlyLinked(h, s.id)
    expect(child.permissionMode).toBe('default')
    expect(launched).toBe('default')
  })

  it('T5: the card said default mode, the starter went to Auto while it was open: the linked session stays in default mode', async () => {
    const h = linkedSetup({ nestWithoutAsking: false })
    const s = await starterIn(h, 'default')
    const { promise, request } = await link(h, s.id)
    expect(request!.decisionReason).toContain(', in default mode. ')
    await h.manager.setPermissionMode(s.id, 'auto')
    await h.manager.answer(s.id, request!.id, { kind: 'allow_once' })
    expect((await promise).isError).toBe(false)
    await settle()
    const { child, launched } = onlyLinked(h, s.id)
    expect(child.permissionMode).toBe('default')
    expect(launched).toBe('default')
  })

  it.each([
    ['auto', 'auto'],
    ['default', 'default']
  ] as const)('T6: the target profile defaults to acceptEdits, the starter is in %s: the linked session is in %s', async (mode, expected) => {
    const h = linkedSetup()
    const s = await starterIn(h, mode)
    const { out } = await linkAllowed(h, s.id, { profile: 'Test-Accepting' })
    expect(out.isError, out.text).toBe(false)
    const { child, launched } = onlyLinked(h, s.id)
    expect(child).toMatchObject({ profileId: 'pt', permissionMode: expected })
    expect(launched).toBe(expected)
  })

  it('T7: a scheduled run in Auto starts a linked session in Auto', async () => {
    const h = linkedSetup()
    const schedule: ScheduleRecord = {
      id: 'sch1',
      name: 'Sweep',
      prompt: 'check things',
      cron: '0 8 * * *',
      permissionMode: 'auto',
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
    const run = await h.manager.startScheduledRun(schedule, null, SLOT)
    await settle()
    expect(get(h, run.id).permissionMode).toBe('auto')
    const { out } = await linkAllowed(h, run.id)
    expect(out.isError, out.text).toBe(false)
    const { child, launched } = onlyLinked(h, run.id)
    expect(child.permissionMode).toBe('auto')
    expect(launched).toBe('auto')
  })

  it('T8: a nested session of an Auto starter starts a linked session in Auto', async () => {
    const h = linkedSetup()
    const s = await starterIn(h, 'auto')
    expect((await h.manager.startNested(s.id, { title: 'Nested one', prompt: 'p' })).isError).toBe(false)
    await settle()
    const nested = childrenOf(h, s.id)[0]!
    const { out } = await linkAllowed(h, nested.id)
    expect(out.isError, out.text).toBe(false)
    const { child, launched } = onlyLinked(h, nested.id)
    expect(child.permissionMode).toBe('auto')
    expect(launched).toBe('auto')
  })

  it('T9: a Local model target whose profile runs without asking in Auto is started in Auto as well', async () => {
    const h = linkedSetup()
    const s = await starterIn(h, 'auto')
    const { out } = await linkAllowed(h, s.id, { profile: 'Test-Local-Profile' })
    expect(out.isError, out.text).toBe(false)
    const { child, launched } = onlyLinked(h, s.id)
    expect(child).toMatchObject({ accountId: 'l1', profileId: 'pl', permissionMode: 'auto' })
    expect(launched).toBe('auto')
    expect(runOf(h, child.id).options.env?.['ANTHROPIC_BASE_URL']).toBe(LOCAL.baseUrl)
  })
})

// ---- Sessions an operator starts (copied from reachStart.test.ts) ----

async function operatorSetup(permissionMode: PermissionMode) {
  const w = await makeWorld()
  world = w
  const added = await w.service.addSpace('op1', w.alpha)
  if (!added.ok) throw new Error(added.error)
  const port = createOperatorReachPort({
    operators: () => w.store.list(),
    actions: () => w.actions,
    setAlwaysAllow: (id, path, on) => void w.service.setAlwaysAllow(id, path, on),
    settings: () => w.settings
  })
  const h = createHarness(w.profiles, w.accounts, {
    operatorReach: port,
    operatorOf: (path) => operatorOfPath(w.store.list(), path),
    assistant: { serverFor: () => ASSISTANT_CONFIG, targets: () => w.targets }
  })
  const starter = await h.manager.start({ profileId: 'p1', projectPath: w.work, permissionMode, firstMessage: 'hi' })
  await settle()
  return { w, h, starter }
}
type Op = Awaited<ReturnType<typeof operatorSetup>>

async function startInSpace({ w, h, starter }: Op) {
  const before = h.requests(starter.id).length
  const promise = h.manager.startFromOperator(starter.id, 'op1', { space: w.alpha, title: 'Check', prompt: 'Say hi' })
  await settle()
  const cards = h.requests(starter.id)
  const request: PermissionRequest | undefined = cards.length > before ? cards.at(-1) : undefined
  return { promise, request }
}

function onlyStarted({ h, starter }: Op): { child: SessionSummary; launched: unknown } {
  const all = linkedOf(h, starter.id)
  expect(all).toHaveLength(1)
  return { child: all[0]!, launched: runOf(h, all[0]!.id).options.permissionMode }
}

describe('sessions an operator starts (B3)', () => {
  it('T10: an operator conversation in Auto: the card has the B3.1 text in auto mode and the session runs in auto', async () => {
    const op = await operatorSetup('auto')
    const { promise, request } = await startInSpace(op)
    expect(request!.autoAllowed).toBeUndefined()
    expect(request!.decisionReason).toBe(`Starts the session "Check" for Tank on the profile Test-Alpha-Profile (Test-Other), in ${op.w.alpha}, in auto mode. It runs on that subscription, and Tank may read it afterwards.`)
    await op.h.manager.answer(op.starter.id, request!.id, { kind: 'allow_once' })
    expect((await promise).isError).toBe(false)
    await settle()
    const { child, launched } = onlyStarted(op)
    expect(child.permissionMode).toBe('auto')
    expect(launched).toBe('auto')
  })

  it('T11: with Always allow on the space there is no waiting card, the line says auto mode and the session runs in auto', async () => {
    const op = await operatorSetup('auto')
    await op.w.service.setAlwaysAllow('op1', op.w.alpha, true)
    const { promise, request } = await startInSpace(op)
    expect(request).toMatchObject({ autoAllowed: 'space' })
    expect(request!.decisionReason).toContain(', in auto mode. ')
    expect((await promise).isError).toBe(false)
    await settle()
    const { child, launched } = onlyStarted(op)
    expect(child.permissionMode).toBe('auto')
    expect(launched).toBe('auto')
  })

  it('T12: the conversation left Auto while the card was open: the session is in default mode', async () => {
    const op = await operatorSetup('auto')
    const { promise, request } = await startInSpace(op)
    expect(request!.decisionReason).toContain(', in auto mode. ')
    await op.h.manager.setPermissionMode(op.starter.id, 'default')
    await op.h.manager.answer(op.starter.id, request!.id, { kind: 'allow_once' })
    expect((await promise).isError).toBe(false)
    await settle()
    const { child, launched } = onlyStarted(op)
    expect(child.permissionMode).toBe('default')
    expect(launched).toBe('default')
  })

  it('the conversation went to Auto while a card in default mode was open: the session stays in default mode (B1.3)', async () => {
    const op = await operatorSetup('default')
    const { promise, request } = await startInSpace(op)
    expect(request!.decisionReason).toContain(', in default mode. ')
    await op.h.manager.setPermissionMode(op.starter.id, 'auto')
    await op.h.manager.answer(op.starter.id, request!.id, { kind: 'allow_once' })
    expect((await promise).isError).toBe(false)
    await settle()
    const { child, launched } = onlyStarted(op)
    expect(child.permissionMode).toBe('default')
    expect(launched).toBe('default')
  })
})
