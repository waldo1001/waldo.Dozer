import { mkdirSync, mkdtempSync, realpathSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { TargetDeps } from '../src/main/assistant/targets'
import { openDatabase, type DozerDb } from '../src/main/db/database'
import { createScheduleHandlers } from '../src/main/schedules/tools'
import { createScheduleStore, type ScheduleRecord, type ScheduleStore } from '../src/main/schedules/store'
import { makeLinkGrants } from '../src/main/sessionLinks/grants'
import { createSessionLinks } from '../src/main/sessionLinks/instance'
import { NEST_TOOL } from '../src/main/sessionLinks/server'
import type { SessionManager } from '../src/main/sessions/manager'
import type { Account, PermissionRequest, SessionSummary } from '../src/shared/contracts'
import { createFakeCodex } from './fakes/fakeCodex'
import { scriptThreads } from './fakes/fakeCodexThreads'
import { createFakeCopilotSessions } from './fakes/fakeCopilotSessions'
import { assistantText, resultSuccess } from './fakes/fakeSdk'
import { createHarness, flush, makeAccount, makeProfile } from './fakes/sessionsHarness'

// Slice 262b (B5, T10 to T18): `start_session` with a profile and no space starts a nested session on that profile. Fake SDK, temp folders, Test-* names only.

let dir: string
let cdb: DozerDb
let store: ScheduleStore
beforeEach(() => {
  dir = realpathSync(mkdtempSync(join(tmpdir(), 'dozer-nest-profile-')))
  cdb = openDatabase(join(dir, 'dozer.db'))
  store = createScheduleStore(cdb.db)
})
afterEach(() => {
  cdb.close()
  rmSync(dir, { recursive: true, force: true })
})

const SLOT = new Date(2026, 11, 14, 8, 0)
const GONE_TEXT = 'That account no longer lets this account start sessions without asking. Try again.'
const CHANGED_TEXT = 'The profile changed while the card was open. Call list_profiles and try again.'
const NESTED_REFUSAL = 'Nested sessions cannot start nested sessions. Give a space from list_spaces to start a linked session.'
const CROSS_REASON = 'Starts a nested session on the profile Test-PB (Test-Paid), in this folder, in acceptEdits mode. It runs on that subscription.'
const LOCAL = { baseUrl: 'http://127.0.0.1:11500', model: 'test-tools:1b', token: 'ollama', contextWindow: 65536 }

const localAccount = (id: string, label: string, over: Partial<Account> = {}): Account =>
  makeAccount({ id, label, configDir: `/tmp/dozer-test/accounts/${id}/claude`, provider: 'local', local: LOCAL, ...over })

interface Over {
  /** The parent's account is a local model account (default true). */
  localParent?: boolean
  a?: Partial<Account>
  b?: Partial<Account>
  /** `allowedFromAccounts` of the local target account `l`. */
  l?: Partial<Account>
}

/** Account a (the parent's; profiles Test-PA and Test-PB2), account b (Test-PB), a local account l (Test-PL). */
function setup(over: Over = {}) {
  const accounts = [
    over.localParent === false ? makeAccount({ id: 'a1', label: 'Test-Local', ...over.a }) : localAccount('a1', 'Test-Local', over.a),
    makeAccount({ id: 'b1', label: 'Test-Paid', configDir: '/tmp/dozer-test/accounts/b1/claude', ...over.b }),
    localAccount('l1', 'Test-Other-Local', over.l),
    makeAccount({ id: 'c1', label: 'Test-Third', configDir: '/tmp/dozer-test/accounts/c1/claude' })
  ]
  const profiles = [
    makeProfile({ id: 'pa', name: 'Test-PA', accountId: 'a1' }),
    makeProfile({ id: 'pa2', name: 'Test-PB2', accountId: 'a1', defaultModel: 'haiku' }),
    makeProfile({ id: 'pb', name: 'Test-PB', accountId: 'b1', defaultModel: 'sonnet' }),
    makeProfile({ id: 'pl', name: 'Test-PL', accountId: 'l1', defaultModel: 'sonnet' })
  ]
  const targets: TargetDeps = { spaces: () => [], profiles: () => profiles, getAccount: (id) => accounts.find((a) => a.id === id), isDirectory: () => true }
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
  const h = createHarness(profiles, accounts, { sessionLinks: links, chatFolder: () => chat, assistant: { serverFor: () => ({ type: 'sdk', name: 'x', instance: {} }) as never, targets: () => targets } })
  holder.manager = h.manager
  return { ...h, accounts }
}
type H = ReturnType<typeof setup>

const settle = async (): Promise<void> => {
  for (let i = 0; i < 6; i++) await flush()
}
const runOf = (h: H, id: string) => h.runs.find((r) => r.options.sessionId === id || r.options.resume === id)!
const childrenOf = (h: H, parentId: string): SessionSummary[] => h.manager.list().filter((s) => s.parentSessionId === parentId)
const pendingOf = (h: H, id: string): PermissionRequest[] => (h.manager as unknown as { broker: { pending(id: string): PermissionRequest[] } }).broker.pending(id)
const fromChild = (h: H, id: string) => h.events(id).flatMap((e) => (e.type === 'user_message' && e.from?.direction === 'child' ? [e] : []))
const finishTurn = async (h: H, id: string, reply?: string): Promise<void> => {
  if (reply !== undefined) runOf(h, id).emit(assistantText(id, reply))
  runOf(h, id).emit(resultSuccess(id))
  await settle()
}
const parentOf = (h: H): Promise<SessionSummary> => h.manager.start({ profileId: 'pa', projectPath: '/tmp/project', firstMessage: 'Main task', permissionMode: 'acceptEdits' })

/** The nested start on `profile`; `request` is the card that was raised or left, if any. */
async function nest(h: H, parentId: string, profile: string | undefined, title = 'Fix tests') {
  const before = h.requests(parentId).length
  const promise = h.manager.startNested(parentId, { title, prompt: 'run the tests', ...(profile !== undefined ? { profile } : {}) })
  await settle()
  const cards = h.requests(parentId)
  const request: PermissionRequest | undefined = cards.length > before ? cards.at(-1) : undefined
  return { promise, request }
}

/** Holds the second cap count, so something can change after the card was skipped and before the start. */
function holdSecondCount(h: H): { release: () => void; counts: () => number } {
  let release = (): void => undefined
  const held = new Promise<void>((resolve) => (release = resolve))
  let counts = 0
  const inner = h.manager as unknown as { othersConnected: () => boolean; capElsewhere: () => Promise<{ no: null; seen: null }> }
  inner.othersConnected = () => true
  inner.capElsewhere = async () => {
    if (++counts === 2) await held
    return { no: null, seen: null }
  }
  return { release: () => release(), counts: () => counts }
}

describe('a nested session on a profile of another account (B5)', () => {
  it('T10: the target account lists the parent: no card, the child runs on that profile in the parent folder and mode', async () => {
    const h = setup({ b: { allowedFromAccounts: ['a1'] } })
    const parent = await parentOf(h)
    const { promise, request } = await nest(h, parent.id, 'Test-PB')
    expect(request).toMatchObject({ toolName: NEST_TOOL, autoAllowed: 'otherAccount', decisionReason: CROSS_REASON })
    expect(pendingOf(h, parent.id)).toHaveLength(0)
    const out = await promise
    const child = childrenOf(h, parent.id)[0]!
    expect(out).toEqual({
      text: `Started nested session "Fix tests" on the profile Test-PB (Test-Paid): dozer://session/${child.id}. You get a message when this task ends. Watch it with read_session or wait_for_session.`,
      isError: false
    })
    expect(child).toMatchObject({ profileId: 'pb', accountId: 'b1', parentSessionId: parent.id, projectPath: parent.projectPath, permissionMode: 'acceptEdits', model: 'sonnet' })
  })

  it('T11: the child turn ends: the parent gets the done notice as for a same-profile child', async () => {
    const h = setup({ b: { allowedFromAccounts: ['a1'] } })
    const parent = await parentOf(h)
    await (await nest(h, parent.id, 'Test-PB')).promise
    const child = childrenOf(h, parent.id)[0]!
    await finishTurn(h, parent.id)
    await finishTurn(h, child.id, 'Tests pass.')
    const got = fromChild(h, parent.id)
    expect(got).toHaveLength(1)
    expect(got[0]!.text).toBe(`[Dozer] From nested session "Fix tests" dozer://session/${child.id}\nThe task you gave it finished.\nLast reply:\nTests pass.`)
  })

  it('T12: without the entry the card names the profile and account, offers no session grant, and Deny refuses', async () => {
    const h = setup()
    const parent = await parentOf(h)
    const { promise, request } = await nest(h, parent.id, 'Test-PB')
    expect(request).toMatchObject({ toolName: NEST_TOOL, input: { title: 'Fix tests', prompt: 'run the tests', profile: 'Test-PB' }, decisionReason: CROSS_REASON })
    expect(request!.autoAllowed).toBeUndefined()
    expect(request!.offersSession).not.toBe(true)
    await h.manager.answer(parent.id, request!.id, { kind: 'deny' })
    expect(await promise).toEqual({ text: 'The user did not allow this nested session.', isError: true })
    expect(childrenOf(h, parent.id)).toHaveLength(0)
  })

  it('the account switch of the parent does not count across accounts, and Allow for this session adds no grant (P7, P11)', async () => {
    const h = setup({ a: { nestWithoutAsking: true } })
    const parent = await parentOf(h)
    const first = await nest(h, parent.id, 'Test-PB')
    expect(pendingOf(h, parent.id)).toHaveLength(1)
    await h.manager.answer(parent.id, first.request!.id, { kind: 'allow_session' })
    await first.promise
    const second = await nest(h, parent.id, 'Test-PB', 'Again')
    expect(pendingOf(h, parent.id)).toHaveLength(1)
    await h.manager.answer(parent.id, second.request!.id, { kind: 'deny' })
    await second.promise
    expect((h.manager as unknown as { nestGrants: Set<string> }).nestGrants.size).toBe(0)
  })

  it('the entry is removed while the start waits: it is refused and nothing starts (B2.3)', async () => {
    const h = setup({ b: { allowedFromAccounts: ['a1'] } })
    const parent = await parentOf(h)
    const hold = holdSecondCount(h)
    const { promise, request } = await nest(h, parent.id, 'Test-PB')
    expect(hold.counts()).toBe(2)
    expect(request).toMatchObject({ autoAllowed: 'otherAccount' })
    h.accounts[1]!.allowedFromAccounts = []
    hold.release()
    expect(await promise).toEqual({ text: GONE_TEXT, isError: true })
    expect(childrenOf(h, parent.id)).toHaveLength(0)
  })

  it('T16: the profile moves to another account while the card is open: nothing starts', async () => {
    const h = setup()
    const parent = await parentOf(h)
    const { promise, request } = await nest(h, parent.id, 'Test-PB')
    h.profiles.find((p) => p.id === 'pb')!.accountId = 'c1'
    await h.manager.answer(parent.id, request!.id, { kind: 'allow_once' })
    expect(await promise).toEqual({ text: CHANGED_TEXT, isError: true })
    expect(childrenOf(h, parent.id)).toHaveLength(0)
  })

  it('T17: a scheduled run gets the run text, and the child counts as a working child', async () => {
    const h = setup({ localParent: false, b: { allowedFromAccounts: ['a1'] } })
    const schedule: ScheduleRecord = { id: 'sch1', name: 'Sweep', prompt: 'check', cron: '0 8 * * *', permissionMode: 'acceptEdits', model: null, profileId: 'pa', projectPath: '/tmp/project', sourceSessionId: null, paused: false, deletedAt: null, lastSlotAt: null, attention: null, createdAt: '2026-12-14T00:00:00.000Z', updatedAt: '2026-12-14T00:00:00.000Z' }
    const run = await h.manager.startScheduledRun(schedule, null, SLOT)
    await settle()
    const out = await h.manager.startNested(run.id, { title: 'Check A', prompt: 'say done', profile: 'Test-PB' })
    await settle()
    const child = childrenOf(h, run.id)[0]!
    expect(out).toEqual({ text: `Started nested session "Check A" on the profile Test-PB (Test-Paid): dozer://session/${child.id}. Wait for it with wait_for_session before report_run.`, isError: false })
    const busy = (h.manager as unknown as { busyChildren(id: string): SessionSummary[] }).busyChildren(run.id)
    expect(busy.map((s) => s.id)).toEqual([child.id])
  })

  it('T18: a target on a local account runs the account model, whatever the profile default', async () => {
    const h = setup({ localParent: false, l: { allowedFromAccounts: ['a1'] } })
    const parent = await parentOf(h)
    await (await nest(h, parent.id, 'Test-PL')).promise
    expect(childrenOf(h, parent.id)[0]).toMatchObject({ profileId: 'pl', accountId: 'l1', model: LOCAL.model })
  })
})

describe('a named profile inside one account, and the refusals (B5.3, P15)', () => {
  it('T13: another profile on the same account follows the account switch and runs that profile', async () => {
    const h = setup({ localParent: false, a: { nestWithoutAsking: true } })
    const parent = await parentOf(h)
    const { promise, request } = await nest(h, parent.id, 'Test-PB2')
    expect(request).toMatchObject({ autoAllowed: 'account' })
    expect(request!.decisionReason).toBe('Starts a nested session on the profile Test-PB2 (Test-Local), in this folder, in acceptEdits mode. It runs on this subscription.')
    expect((await promise).isError).toBe(false)
    expect(childrenOf(h, parent.id)[0]).toMatchObject({ profileId: 'pa2', accountId: 'a1', model: 'haiku' })
  })

  it('T14: naming the parent own profile is a plain nested start', async () => {
    const h = setup({ localParent: false })
    const parent = await h.manager.start({ profileId: 'pa', projectPath: '/tmp/project', firstMessage: 'Main task', model: 'claude-haiku-4-5' })
    const { promise, request } = await nest(h, parent.id, '  test-pa ')
    expect(request!.input).toEqual({ title: 'Fix tests', prompt: 'run the tests' })
    expect(request!.decisionReason).toBe('Starts a nested session on this profile, in this folder, in default mode. It runs on this subscription.')
    expect(request!.offersSession).toBe(true)
    await h.manager.answer(parent.id, request!.id, { kind: 'allow_once' })
    const out = await promise
    const child = childrenOf(h, parent.id)[0]!
    expect(out.text).toBe(`Started nested session "Fix tests": dozer://session/${child.id}. You get a message when this task ends. Watch it with read_session or wait_for_session.`)
    expect(child).toMatchObject({ profileId: 'pa', model: 'claude-haiku-4-5' })
  })

  it('T15: an unknown name and a nested parent are refused', async () => {
    const h = setup({ b: { allowedFromAccounts: ['a1'] } })
    const parent = await parentOf(h)
    const unknown = await nest(h, parent.id, 'X')
    expect(unknown.request).toBeUndefined()
    expect(await unknown.promise).toEqual({ text: 'No Claude profile is named "X". Call list_profiles.', isError: true })
    await (await nest(h, parent.id, 'Test-PB')).promise
    const child = childrenOf(h, parent.id)[0]!
    expect(await h.manager.startNested(child.id, { title: 'T', prompt: 'P', profile: 'Test-PB' })).toEqual({ text: NESTED_REFUSAL, isError: true })
  })

  it('T15: a Codex parent that names a profile is refused', async () => {
    const codex = makeAccount({ id: 'x1', label: 'Test-Codex', configDir: '/tmp/dozer-test/accounts/x1/codex', provider: 'codex' })
    const holder: { manager?: SessionManager } = {}
    const links = createSessionLinks({ grants: makeLinkGrants(cdb), getSummary: (id) => holder.manager!.list().find((s) => s.id === id), manager: () => holder.manager!, now: () => Date.now() })
    const h = createHarness([makeProfile({ id: 'px', name: 'Test-On-Codex', accountId: 'x1' })], [codex], {
      sessionLinks: links,
      archiveRoot: () => join(dir, 'archive'),
      connectCodex: () => {
        const fake = createFakeCodex()
        scriptThreads(fake, { hold: true })
        return { transport: fake.transport, stop: async () => void fake.end('exit 0') }
      }
    })
    holder.manager = h.manager
    const parent = await h.manager.start({ profileId: 'px', projectPath: '/tmp/project', firstMessage: 'main task' })
    expect(await h.manager.startNested(parent.id, { title: 'T', prompt: 'P', profile: 'Test-PB' })).toEqual({ text: 'Give a space with the profile, or leave both out for a nested session.', isError: true })
  })

  it('T15: a Copilot parent that names a profile is refused', async () => {
    const copilot = makeAccount({ id: 'k1', label: 'Test-Copilot', configDir: '/tmp/dozer-test/accounts/k1/copilot', provider: 'copilot', lastAuthState: 'logged_in' })
    const holder: { manager?: SessionManager } = {}
    const links = createSessionLinks({ grants: makeLinkGrants(cdb), getSummary: (id) => holder.manager!.list().find((s) => s.id === id), manager: () => holder.manager!, now: () => Date.now() })
    const fake = createFakeCopilotSessions({ hold: true })
    const h = createHarness([makeProfile({ id: 'pk', name: 'Test-On-Copilot', accountId: 'k1' })], [copilot], { sessionLinks: links, archiveRoot: () => join(dir, 'archive'), chatFolder: () => '/tmp/dozer-test/chat-cwd', openCopilot: fake.open })
    holder.manager = h.manager
    const parent = await h.manager.start({ profileId: 'pk', projectPath: '/tmp/project', firstMessage: 'main task' })
    expect(await h.manager.startNested(parent.id, { title: 'T', prompt: 'P', profile: 'Test-PB' })).toEqual({ text: 'Give a space with the profile, or leave both out for a nested session.', isError: true })
  })
})
