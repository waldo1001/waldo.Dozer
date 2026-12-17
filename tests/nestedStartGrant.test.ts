import { mkdirSync, mkdtempSync, realpathSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { openDatabase, type ClaunesDb } from '../src/main/db/database'
import { makeLinkGrants } from '../src/main/sessionLinks/grants'
import { createSessionLinks } from '../src/main/sessionLinks/instance'
import { NEST_TOOL } from '../src/main/sessionLinks/server'
import type { HandoverDeps, SessionManager } from '../src/main/sessions/manager'
import type { Account, ChatEvent, PermissionRequest, SessionSummary } from '../src/shared/contracts'
import { createFakeCodex } from './fakes/fakeCodex'
import { scriptThreads, type ThreadsHandle } from './fakes/fakeCodexThreads'
import { createFakeCopilotSessions } from './fakes/fakeCopilotSessions'
import { flush, createHarness, makeAccount, makeProfile } from './fakes/sessionsHarness'

// Slice 100a (B1-B5): "Allow for this session" on the start card and the account switch "Start nested sessions without asking".
// Fake SDK, fake Codex and fake Copilot, temp folders only.

let dir: string
let cdb: ClaunesDb
beforeEach(() => {
  dir = realpathSync(mkdtempSync(join(tmpdir(), 'claunes-nest-grant-')))
  cdb = openDatabase(join(dir, 'claunes.db'))
})
afterEach(() => {
  cdb.close()
  rmSync(dir, { recursive: true, force: true })
})

const settle = async (): Promise<void> => {
  for (let i = 0; i < 6; i++) await flush()
}
async function until(condition: () => boolean, what: string): Promise<void> {
  for (let i = 0; i < 400; i++) {
    if (condition()) return
    await new Promise((resolve) => setTimeout(resolve, 5))
  }
  throw new Error(`Timed out waiting for ${what}`)
}
const CAP_TEXT = 'This session already has 5 open nested or linked sessions. Ask the user to mark one Done first.'

// ---- Claude parents ----

function setup() {
  const accounts: Account[] = [makeAccount({ id: 'a1', label: 'Test-Alpha' }), makeAccount({ id: 'b1', label: 'Test-Beta', configDir: '/tmp/claunes-test/accounts/b1/claude' })]
  const profiles = [makeProfile({ id: 'p1', name: 'Test-On-Alpha', accountId: 'a1' }), makeProfile({ id: 'pb', name: 'Test-On-Beta', accountId: 'b1' })]
  const holder: { manager?: SessionManager } = {}
  const grants = makeLinkGrants(cdb)
  const links = createSessionLinks({ grants, getSummary: (id) => holder.manager!.list().find((s) => s.id === id), manager: () => holder.manager!, now: () => Date.now() })
  const chat = join(dir, 'chat-cwd')
  mkdirSync(chat, { recursive: true })
  const handover: HandoverDeps = {
    listProfiles: () => profiles,
    listAccounts: () => accounts,
    locate: async () => ({ kind: 'account', files: [{ relPath: 'projects/-tmp-project/x.jsonl', from: '/nowhere/x.jsonl', gz: false, bytes: 10 }], bytes: 10 }),
    copy: async () => ({ from: 'account', files: 1, reused: 0, bytes: 10 })
  }
  const h = createHarness(profiles, accounts, { sessionLinks: links, chatFolder: () => chat, handover })
  holder.manager = h.manager
  return { ...h, accounts, grants }
}
type H = ReturnType<typeof setup>

const runOf = (h: H, id: string) => h.runs.find((r) => r.options.sessionId === id || r.options.resume === id)!
const childrenOf = (h: H, parentId: string): SessionSummary[] => h.manager.list().filter((s) => s.parentSessionId === parentId)
const workingParent = (h: H, profileId = 'p1', title = 'Main task'): Promise<SessionSummary> => h.manager.start({ profileId, projectPath: '/tmp/project', firstMessage: title })
const pendingOf = (h: H, id: string): PermissionRequest[] => (h.manager as unknown as { broker: { pending(id: string): PermissionRequest[] } }).broker.pending(id)

/** The nested start asked for; `request` is set when a card was raised. */
async function nest(h: H, parentId: string, title: string) {
  const before = h.requests(parentId).length
  const promise = h.manager.startNested(parentId, { title, prompt: 'say hi' })
  await settle()
  const cards = h.requests(parentId)
  const request: PermissionRequest | undefined = cards.length > before ? cards.at(-1) : undefined
  return { promise, request }
}
/** Starts one child; the card (when there is one) is answered with `kind`. */
async function startChild(h: H, parentId: string, title: string, kind: 'allow_once' | 'allow_session' = 'allow_once'): Promise<{ card: PermissionRequest | undefined; child: SessionSummary }> {
  const { promise, request } = await nest(h, parentId, title)
  if (request && !request.autoAllowed) await h.manager.answer(parentId, request.id, { kind })
  const out = await promise
  expect(out.isError).toBe(false)
  return { card: request, child: childrenOf(h, parentId).find((c) => c.title === title)! }
}
const requestEvents = (events: ChatEvent[]) => events.flatMap((e) => (e.type === 'permission_request' ? [e.request] : []))

describe('Claude parent: the session grant (B1, B3, B4)', () => {
  it('allow_session on the start card: the next start has no pending card, and the parent holds an autoAllowed session request followed by its allow_once resolution', async () => {
    const h = setup()
    const parent = await workingParent(h)
    const first = await startChild(h, parent.id, 'One', 'allow_session')
    expect(first.card).toBeDefined()
    expect(first.child.title).toBe('One')

    const { promise, request } = await nest(h, parent.id, 'Two')
    expect(request).toMatchObject({ toolName: NEST_TOOL, autoAllowed: 'session', hasSuggestions: false, blockedPath: null })
    expect(pendingOf(h, parent.id)).toHaveLength(0)
    expect((await promise).isError).toBe(false)
    expect(childrenOf(h, parent.id).map((c) => c.title).sort()).toEqual(['One', 'Two'])
    expect(h.manager.list().find((s) => s.id === parent.id)!.status).toBe('working')

    const events = h.events(parent.id)
    const at = events.findIndex((e) => e.type === 'permission_request' && e.request.autoAllowed === 'session')
    expect(at).toBeGreaterThan(-1)
    const asked = (events[at] as { request: PermissionRequest }).request
    expect(events[at + 1]).toEqual({ type: 'permission_resolved', requestId: asked.id, answer: { kind: 'allow_once' } })
  })

  it('allow_once on the first card: the second start shows a pending card again', async () => {
    const h = setup()
    const parent = await workingParent(h)
    await startChild(h, parent.id, 'One', 'allow_once')
    const { promise, request } = await nest(h, parent.id, 'Two')
    expect(request).toBeDefined()
    expect(request!.autoAllowed).toBeUndefined()
    expect(pendingOf(h, parent.id)).toHaveLength(1)
    await h.manager.answer(parent.id, request!.id, { kind: 'allow_once' })
    await promise
  })

  it('the first start card has offersSession true; a Bash card of the same session has no offersSession key', async () => {
    const h = setup()
    const parent = await workingParent(h)
    const { promise, request } = await nest(h, parent.id, 'One')
    expect(request!.offersSession).toBe(true)
    await h.manager.answer(parent.id, request!.id, { kind: 'allow_once' })
    await promise

    const bash = runOf(h, parent.id).requestPermission('Bash', { command: 'ls' })
    await settle()
    const card = h.requests(parent.id).at(-1)!
    expect(card.toolName).toBe('Bash')
    expect('offersSession' in card).toBe(false)
    await h.manager.answer(parent.id, card.id, { kind: 'allow_once' })
    await bash
  })

  it('a changed parent permission mode keeps the grant (P4)', async () => {
    const h = setup()
    const parent = await workingParent(h)
    await startChild(h, parent.id, 'One', 'allow_session')
    await h.manager.setPermissionMode(parent.id, 'acceptEdits')
    const { promise, request } = await nest(h, parent.id, 'Two')
    expect(request?.autoAllowed).toBe('session')
    expect((await promise).isError).toBe(false)
  })

  it('a grant on parent A does not skip the card of parent B on the same account', async () => {
    const h = setup()
    const a = await workingParent(h, 'p1', 'Task A')
    const b = await workingParent(h, 'p1', 'Task B')
    await startChild(h, a.id, 'One', 'allow_session')
    const { promise, request } = await nest(h, b.id, 'Three')
    expect(request).toBeDefined()
    expect(request!.autoAllowed).toBeUndefined()
    await h.manager.answer(b.id, request!.id, { kind: 'deny' })
    expect((await promise).isError).toBe(true)
  })

  it('a continuation of a granted parent shows the card on its first start (P7)', async () => {
    const h = setup()
    const parent = await workingParent(h)
    await startChild(h, parent.id, 'One', 'allow_session')
    runOf(h, parent.id).emit({ type: 'result', subtype: 'success', is_error: false, duration_ms: 1, duration_api_ms: 1, num_turns: 1, result: '', session_id: parent.id, total_cost_usd: 0, usage: {}, modelUsage: {}, permission_denials: [], uuid: 'u1' } as never)
    await settle()
    const continuation = await h.manager.continueOnAccount(parent.id, 'pb')
    await h.manager.send(continuation.id, 'carry on')
    await settle()
    const { promise, request } = await nest(h, continuation.id, 'Two')
    expect(request).toBeDefined()
    expect(request!.autoAllowed).toBeUndefined()
    await h.manager.answer(continuation.id, request!.id, { kind: 'deny' })
    await promise
  })

  it('with 5 open children and the grant, the sixth start returns the cap text and appends no permission_request', async () => {
    const h = setup()
    const parent = await workingParent(h)
    await startChild(h, parent.id, 'C1', 'allow_session')
    for (const n of [2, 3, 4, 5]) await startChild(h, parent.id, `C${n}`)
    const before = requestEvents(h.events(parent.id)).length
    const { promise, request } = await nest(h, parent.id, 'C6')
    expect(request).toBeUndefined()
    expect(await promise).toEqual({ text: CAP_TEXT, isError: true })
    expect(requestEvents(h.events(parent.id))).toHaveLength(before)
  })
})

describe('Claude parent: the account switch (B2, B3)', () => {
  it('nestWithoutAsking true: the first start has no pending card and the event says autoAllowed account', async () => {
    const h = setup()
    h.accounts[0]!.nestWithoutAsking = true
    const parent = await workingParent(h)
    const { promise, request } = await nest(h, parent.id, 'One')
    expect(request).toMatchObject({ toolName: NEST_TOOL, autoAllowed: 'account' })
    expect(pendingOf(h, parent.id)).toHaveLength(0)
    expect((await promise).isError).toBe(false)
    expect(childrenOf(h, parent.id)).toHaveLength(1)
  })

  it('both the grant and the switch: autoAllowed is session', async () => {
    const h = setup()
    const parent = await workingParent(h)
    await startChild(h, parent.id, 'One', 'allow_session')
    h.accounts[0]!.nestWithoutAsking = true
    const { promise, request } = await nest(h, parent.id, 'Two')
    expect(request?.autoAllowed).toBe('session')
    await promise
  })

  it('the switch turned off between two starts, no grant: the second start shows a card', async () => {
    const h = setup()
    h.accounts[0]!.nestWithoutAsking = true
    const parent = await workingParent(h)
    const first = await nest(h, parent.id, 'One')
    expect(first.request?.autoAllowed).toBe('account')
    await first.promise
    h.accounts[0]!.nestWithoutAsking = false
    const second = await nest(h, parent.id, 'Two')
    expect(second.request).toBeDefined()
    expect(second.request!.autoAllowed).toBeUndefined()
    await h.manager.answer(parent.id, second.request!.id, { kind: 'allow_once' })
    await second.promise
  })
})

// ---- Codex and Copilot parents ----

describe('Codex parent', () => {
  const codex = makeAccount({ id: 'x1', label: 'Test-Codex', configDir: '/tmp/claunes-test/accounts/x1/codex', provider: 'codex' })
  const profiles = [makeProfile({ id: 'px', name: 'Test-On-Codex', accountId: 'x1' })]

  it('CodexStartSession answered allow_session: the second start has no card and autoAllowed session', async () => {
    const holder: { manager?: SessionManager } = {}
    const links = createSessionLinks({ grants: makeLinkGrants(cdb), getSummary: (id) => holder.manager!.list().find((s) => s.id === id), manager: () => holder.manager!, now: () => Date.now() })
    const fakes: Array<{ threads: ThreadsHandle }> = []
    const h = createHarness(profiles.map((p) => ({ ...p })), [codex], {
      sessionLinks: links,
      archiveRoot: () => join(dir, 'archive'),
      connectCodex: () => {
        const fake = createFakeCodex()
        const threads = scriptThreads(fake, { hold: true })
        fakes.push({ threads })
        return { transport: fake.transport, stop: async () => void fake.end('exit 0') }
      }
    })
    holder.manager = h.manager
    const parent = await h.manager.start({ profileId: 'px', projectPath: '/tmp/project', firstMessage: 'main task' })
    await until(() => fakes[0]?.threads.activeTurnId() !== null && fakes[0] !== undefined, 'the parent turn')
    const first = fakes[0]!.threads.toolCall('start_session', { title: 'One', prompt: 'p' })
    await until(() => h.requests(parent.id).length === 1, 'the start card')
    const card = h.requests(parent.id)[0]!
    expect(card.toolName).toBe('CodexStartSession')
    expect(card.offersSession).toBe(true)
    await h.manager.answer(parent.id, card.id, { kind: 'allow_session' })
    expect(((await first) as { success: boolean }).success).toBe(true)

    const second = (await fakes[0]!.threads.toolCall('start_session', { title: 'Two', prompt: 'p' })) as { success: boolean }
    expect(second.success).toBe(true)
    const cards = h.requests(parent.id)
    expect(cards).toHaveLength(2)
    expect(cards[1]).toMatchObject({ toolName: 'CodexStartSession', autoAllowed: 'session' })
    expect(h.manager.list().filter((s) => s.parentSessionId === parent.id)).toHaveLength(2)
    expect((h.manager as unknown as { codexAnswers: Map<string, unknown> }).codexAnswers.size).toBe(0)
  })
})

describe('Copilot parent', () => {
  const copilot = makeAccount({ id: 'k1', label: 'Test-Copilot', configDir: '/tmp/claunes-test/accounts/k1/copilot', provider: 'copilot', lastAuthState: 'logged_in' })
  const profiles = [makeProfile({ id: 'pk', name: 'Test-On-Copilot', accountId: 'k1' })]

  it('CopilotStartSession answered allow_session: the second start has no card and autoAllowed session', async () => {
    const holder: { manager?: SessionManager } = {}
    const links = createSessionLinks({ grants: makeLinkGrants(cdb), getSummary: (id) => holder.manager!.list().find((s) => s.id === id), manager: () => holder.manager!, now: () => Date.now() })
    const fake = createFakeCopilotSessions({ hold: true })
    const h = createHarness(profiles.map((p) => ({ ...p })), [copilot], { sessionLinks: links, archiveRoot: () => join(dir, 'archive'), chatFolder: () => '/tmp/claunes-test/chat-cwd', openCopilot: fake.open })
    holder.manager = h.manager
    const parent = await h.manager.start({ profileId: 'pk', projectPath: '/tmp/project', firstMessage: 'main task' })
    await until(() => fake.sessions.length === 1, 'the parent session')
    const first = fake.sessions[0]!.callTool('start_session', { title: 'One', prompt: 'p' })
    await until(() => h.requests(parent.id).length === 1, 'the start card')
    const card = h.requests(parent.id)[0]!
    expect(card.toolName).toBe('CopilotStartSession')
    expect(card.offersSession).toBe(true)
    await h.manager.answer(parent.id, card.id, { kind: 'allow_session' })
    expect(await first).toMatchObject({ resultType: 'success' })

    const second = await fake.sessions[0]!.callTool('start_session', { title: 'Two', prompt: 'p' })
    expect(second).toMatchObject({ resultType: 'success' })
    const cards = h.requests(parent.id)
    expect(cards).toHaveLength(2)
    expect(cards[1]).toMatchObject({ toolName: 'CopilotStartSession', autoAllowed: 'session' })
    expect(h.manager.list().filter((s) => s.parentSessionId === parent.id)).toHaveLength(2)
    expect((h.manager as unknown as { codexAnswers: Map<string, unknown> }).codexAnswers.size).toBe(0)
  })
})
