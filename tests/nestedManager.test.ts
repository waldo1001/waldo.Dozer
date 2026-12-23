import { mkdirSync, mkdtempSync, realpathSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { openDatabase, type DozerDb } from '../src/main/db/database'
import { ALL_MIGRATIONS } from '../src/main/db/migrations'
import { migration010 } from '../src/main/db/migrations/010_session_parent'
import { makeSessionsRepo } from '../src/main/db/repositories'
import { CHAT_TOOLS } from '../src/main/sessions/chat'
import type { HandoverDeps, SessionManager } from '../src/main/sessions/manager'
import { makeLinkGrants, type LinkGrants } from '../src/main/sessionLinks/grants'
import { createSessionLinks } from '../src/main/sessionLinks/instance'
import { DONE_TOOL, LINK_TOOLS, MESSAGE_TOOLS, NEST_TOOL, SPACE_TOOLS } from '../src/main/sessionLinks/server'
import type { ChatEvent, PermissionRequest, SessionSummary } from '../src/shared/contracts'
import { nestedHeader, parseNestedHeader } from '../src/shared/nestedSessions'
import { sessionLinkOf } from '../src/shared/sessionLinks'
import { assistantText, resultError, resultSuccess } from './fakes/fakeSdk'
import { createHarness, flush, makeAccount, makeProfile } from './fakes/sessionsHarness'
import { summary } from './overviewHelpers'

let dir: string
let cdb: DozerDb
beforeEach(() => {
  dir = realpathSync(mkdtempSync(join(tmpdir(), 'dozer-nested-mgr-')))
  cdb = openDatabase(join(dir, 'dozer.db'))
})
afterEach(() => {
  cdb.close()
  rmSync(dir, { recursive: true, force: true })
})

const CARD_REASON = (mode: string): string => `Starts a nested session on this profile, in this folder, in ${mode} mode. It runs on this subscription.`
const DENY_TEXT = 'The user did not allow this nested session.'
const CAP_TEXT = 'This session already has 5 open nested or linked sessions. Ask the user to mark one Done first.'

function setup() {
  const accounts = [makeAccount({ id: 'a1', label: 'Test-Alpha' }), makeAccount({ id: 'b1', label: 'Test-Beta', configDir: '/tmp/dozer-test/accounts/b1/claude' })]
  const profiles = [makeProfile({ id: 'p1', name: 'Test-On-Alpha', accountId: 'a1' }), makeProfile({ id: 'pb', name: 'Test-On-Beta', accountId: 'b1' }), makeProfile({ id: 'pgone', name: 'Test-Gone', accountId: 'a1' })]
  const holder: { manager?: SessionManager } = {}
  const grants: LinkGrants = makeLinkGrants(cdb)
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
  return { ...h, grants, links, chat }
}
type H = ReturnType<typeof setup>

const settle = async (): Promise<void> => {
  for (let i = 0; i < 6; i++) await flush()
}
const runOf = (h: H, id: string) => h.runs.find((r) => r.options.sessionId === id || r.options.resume === id)!
const userMessages = (h: H, id: string) => h.events(id).flatMap((e) => (e.type === 'user_message' ? [e] : []))
const fromChild = (h: H, id: string) => userMessages(h, id).filter((m) => m.from?.direction === 'child')
const notices = (events: ChatEvent[]) => events.flatMap((e) => (e.type === 'notice' ? [e] : []))
const get = (h: H, id: string): SessionSummary => h.manager.list().find((s) => s.id === id)!
const childrenOf = (h: H, parentId: string): SessionSummary[] => h.manager.list().filter((s) => s.parentSessionId === parentId)

/** A session whose first turn is still running: the state in which its tools are called. */
async function workingParent(h: H, overrides: { profileId?: string; permissionMode?: 'default' | 'acceptEdits' | 'plan'; model?: string; title?: string } = {}): Promise<SessionSummary> {
  const s = await h.manager.start({ profileId: overrides.profileId ?? 'p1', projectPath: '/tmp/project', firstMessage: overrides.title ?? 'Main task', permissionMode: overrides.permissionMode, model: overrides.model })
  return s
}

/** The nested start asked for; the card is shown (or the refusal came at once). */
async function nest(h: H, parentId: string, title = 'Fix tests', prompt = 'run the tests', signal?: AbortSignal) {
  const before = h.requests(parentId).length
  const promise = h.manager.startNested(parentId, { title, prompt }, signal)
  await settle()
  const cards = h.requests(parentId)
  const request: PermissionRequest | undefined = cards.length > before ? cards.at(-1) : undefined
  return { promise, request }
}

/** Starts one child and allows its card. */
async function startChild(h: H, parentId: string, title = 'Fix tests', prompt = 'run the tests'): Promise<SessionSummary> {
  const { promise, request } = await nest(h, parentId, title, prompt)
  await h.manager.answer(parentId, request!.id, { kind: 'allow_once' })
  const out = await promise
  expect(out.isError).toBe(false)
  return childrenOf(h, parentId).find((c) => c.title === title)!
}

/** The turn of a session ends well, with a reply. */
async function finishTurn(h: H, id: string, reply?: string): Promise<void> {
  if (reply !== undefined) runOf(h, id).emit(assistantText(id, reply))
  runOf(h, id).emit(resultSuccess(id))
  await settle()
}

describe('the launch (B2, B5)', () => {
  it('a folder session has NEST_TOOL in allowedTools and canUseTool allows it without a card; a chat and a child have none', async () => {
    const h = setup()
    const parent = await workingParent(h)
    const options = runOf(h, parent.id).options
    expect(NEST_TOOL).toBe('mcp__dozer-links__start_session')
    expect(options.allowedTools).toEqual([...LINK_TOOLS, NEST_TOOL, ...SPACE_TOOLS, DONE_TOOL, ...MESSAGE_TOOLS])
    const decision = await runOf(h, parent.id).requestPermission(NEST_TOOL, { title: 't', prompt: 'p' })
    expect(decision).toMatchObject({ behavior: 'allow' })
    expect(h.requests(parent.id)).toHaveLength(0)

    await h.manager.startChat({ accountId: 'a1', firstMessage: 'hi' })
    const chatRun = h.runs.at(-1)!
    expect(chatRun.options.allowedTools).toEqual([...CHAT_TOOLS, ...LINK_TOOLS])

    const child = await startChild(h, parent.id)
    const childOptions = runOf(h, child.id).options
    expect(childOptions.allowedTools).toEqual([...LINK_TOOLS, NEST_TOOL, ...SPACE_TOOLS, DONE_TOOL, ...MESSAGE_TOOLS]) // slice 121: nested sessions get the message tools too; slice 175 (B1.1): and start_session, which for them takes a space
    expect(childOptions.allowedTools).toContain(NEST_TOOL)
  })
})

describe('startNested: the card and the child (B6-B10)', () => {
  it('puts one pending request on the parent with the B7 reason and waits; allow_once creates the child with the parent profile, account, folder, model and mode', async () => {
    const h = setup()
    const parent = await workingParent(h, { profileId: 'pb', permissionMode: 'acceptEdits', model: 'claude-haiku-4-5' })
    const { promise, request } = await nest(h, parent.id, '  Fix tests  ', '  run the tests  ')
    expect(h.requests(parent.id)).toHaveLength(1)
    expect(request).toMatchObject({ toolName: NEST_TOOL, decisionReason: CARD_REASON('acceptEdits'), hasSuggestions: false, input: { title: '  Fix tests  ', prompt: '  run the tests  ' } })
    expect(get(h, parent.id).status).toBe('waiting')
    expect(childrenOf(h, parent.id)).toHaveLength(0)

    await h.manager.answer(parent.id, request!.id, { kind: 'allow_once' })
    const out = await promise
    const child = childrenOf(h, parent.id)[0]!
    expect(out).toEqual({
      text: `Started nested session "Fix tests": dozer://session/${child.id}. You get a message when this task ends. Watch it with read_session or wait_for_session.`,
      isError: false
    })
    expect(child).toMatchObject({
      profileId: 'pb',
      accountId: 'b1',
      projectPath: '/tmp/project',
      model: 'claude-haiku-4-5',
      permissionMode: 'acceptEdits',
      parentSessionId: parent.id,
      title: 'Fix tests',
      titleSource: 'manual',
      origin: 'dozer',
      status: 'working'
    })
    expect(h.repository.get(child.id)).toMatchObject({ parentSessionId: parent.id })
    expect(get(h, parent.id).status).toBe('working')
    expect(runOf(h, child.id).options.permissionMode).toBe('acceptEdits')
  })

  it('the first user_message of the child has from.direction parent and starts with the header; a link in the prompt or the header adds no grant', async () => {
    const h = setup()
    const other = await workingParent(h, { title: 'Another one' })
    const parent = await workingParent(h, { title: 'Main task' })
    const child = await startChild(h, parent.id, 'Fix tests', `look at ${sessionLinkOf(other.id)} please`)
    const first = userMessages(h, child.id)[0]!
    const header = nestedHeader({ direction: 'parent', sessionId: parent.id, title: 'Main task' })
    expect(first.from).toEqual({ direction: 'parent', sessionId: parent.id, title: 'Main task' })
    expect(first.text).toBe(`${header}\nlook at ${sessionLinkOf(other.id)} please`)
    expect(parseNestedHeader(first.text)?.from.direction).toBe('parent')
    expect(h.grants.has(child.id, other.id)).toBe(false)
    expect(h.grants.has(child.id, parent.id)).toBe(false)
    expect(JSON.stringify(runOf(h, child.id).sentPrompts)).toContain(JSON.stringify(header).slice(1, -1))
  })

  it('the parent has a grant on the child (read_session works); the child has none on the parent', async () => {
    const h = setup()
    const parent = await workingParent(h)
    const child = await startChild(h, parent.id)
    expect(h.grants.has(parent.id, child.id)).toBe(true)
    const read = await h.links.service.read(parent.id, { link: sessionLinkOf(child.id) })
    expect(read.isError).toBe(false)
    const back = await h.links.service.read(child.id, { link: sessionLinkOf(parent.id) })
    expect(back.isError).toBe(true)
  })

  it('deny gives the B6 text and no child; so does an aborted signal', async () => {
    const h = setup()
    const parent = await workingParent(h)
    const denied = await nest(h, parent.id)
    await h.manager.answer(parent.id, denied.request!.id, { kind: 'deny' })
    expect(await denied.promise).toEqual({ text: DENY_TEXT, isError: true })
    expect(childrenOf(h, parent.id)).toHaveLength(0)
    expect(get(h, parent.id).status).toBe('working')

    const abort = new AbortController()
    const aborted = await nest(h, parent.id, 'Fix tests', 'run the tests', abort.signal)
    expect(aborted.request).toBeDefined()
    abort.abort()
    expect(await aborted.promise).toEqual({ text: DENY_TEXT, isError: true })
    expect(childrenOf(h, parent.id)).toHaveLength(0)
  })

  it('with 5 open children the sixth gives the cap text and no card; with one Done a new start shows the card', async () => {
    const h = setup()
    const parent = await workingParent(h)
    const children: SessionSummary[] = []
    for (let i = 1; i <= 5; i++) children.push(await startChild(h, parent.id, `Task ${i}`))
    const cards = h.requests(parent.id).length
    const sixth = await nest(h, parent.id, 'Task 6')
    expect(sixth.request).toBeUndefined()
    expect(await sixth.promise).toEqual({ text: CAP_TEXT, isError: true })
    expect(h.requests(parent.id)).toHaveLength(cards)

    await finishTurn(h, children[0]!.id, 'done')
    await h.manager.markDone(children[0]!.id)
    const again = await nest(h, parent.id, 'Task 6')
    expect(again.request).toBeDefined()
    await h.manager.answer(parent.id, again.request!.id, { kind: 'allow_once' })
    expect((await again.promise).isError).toBe(false)
  })

  it('the other rows of B6 give their exact text', async () => {
    const h = setup()
    const parent = await workingParent(h)
    const chat = await h.manager.startChat({ accountId: 'a1', firstMessage: 'hi' })
    expect(await h.manager.startNested(chat.id, { title: 'T', prompt: 'P' })).toEqual({ text: 'Nested sessions cannot start nested sessions.', isError: true })
    const child = await startChild(h, parent.id)
    expect(await h.manager.startNested(child.id, { title: 'T', prompt: 'P' })).toEqual({ text: 'Nested sessions cannot start nested sessions. Give a space from list_spaces to start a linked session.', isError: true })

    const cardsBefore = h.requests(parent.id).length
    for (const title of ['', '   ', 'x'.repeat(81)]) {
      expect(await h.manager.startNested(parent.id, { title, prompt: 'P' })).toEqual({ text: 'Give a title of 1 to 80 characters.', isError: true })
    }
    for (const prompt of ['', ' \n ']) {
      expect(await h.manager.startNested(parent.id, { title: 'T', prompt })).toEqual({ text: 'Give the task as a non-empty prompt.', isError: true })
    }
    expect(h.requests(parent.id)).toHaveLength(cardsBefore) // no card for a refusal
    const okTitle = await nest(h, parent.id, 'x'.repeat(80))
    expect(okTitle.request).toBeDefined()
    await h.manager.answer(parent.id, okTitle.request!.id, { kind: 'deny' })
    await okTitle.promise
  })

  it('the open-children check runs again after the card; a throw of start gives the could-not text', async () => {
    const h = setup()
    const parent = await workingParent(h)
    for (let i = 1; i <= 3; i++) await startChild(h, parent.id, `Task ${i}`)
    const a = await nest(h, parent.id, 'Task 4')
    const b = await nest(h, parent.id, 'Task 5')
    const c = await nest(h, parent.id, 'Task 6')
    expect(h.requests(parent.id).length).toBeGreaterThanOrEqual(3)
    // two cards allowed: 5 open; the third is allowed too and finds the cap
    await h.manager.answer(parent.id, a.request!.id, { kind: 'allow_once' })
    await h.manager.answer(parent.id, b.request!.id, { kind: 'allow_once' })
    await h.manager.answer(parent.id, c.request!.id, { kind: 'allow_once' })
    expect((await a.promise).isError).toBe(false)
    expect((await b.promise).isError).toBe(false)
    expect(await c.promise).toEqual({ text: CAP_TEXT, isError: true })
    expect(childrenOf(h, parent.id)).toHaveLength(5)

    const h2 = setup()
    const doomed = await workingParent(h2, { profileId: 'pgone' })
    const card = await nest(h2, doomed.id)
    h2.profiles.splice(h2.profiles.findIndex((p) => p.id === 'pgone'), 1)
    await h2.manager.answer(doomed.id, card.request!.id, { kind: 'allow_once' })
    expect(await card.promise).toEqual({ text: 'Could not start the nested session: Unknown profile pgone', isError: true })
    expect(childrenOf(h2, doomed.id)).toHaveLength(0)
  })
})

describe('the done notice (B11-B18)', () => {
  it('the first turn of the child ends while the parent is idle: the parent gets one user_message from the child and is working', async () => {
    const h = setup()
    const parent = await workingParent(h)
    const child = await startChild(h, parent.id, 'Fix tests')
    await finishTurn(h, parent.id) // the parent's own turn ended: idle
    expect(get(h, parent.id).status).toBe('idle')
    const sent = runOf(h, parent.id).sentPrompts.length

    await finishTurn(h, child.id, 'Tests pass.')
    const got = fromChild(h, parent.id)
    expect(got).toHaveLength(1)
    expect(got[0]!.from).toEqual({ direction: 'child', sessionId: child.id, title: 'Fix tests' })
    expect(got[0]!.text).toBe(`[Dozer] From nested session "Fix tests" dozer://session/${child.id}\nThe task you gave it finished.\nLast reply:\nTests pass.`)
    expect(get(h, parent.id).status).toBe('working')
    expect(runOf(h, parent.id).sentPrompts).toHaveLength(sent + 1)
    // the notice is not a typed link: the parent got no "can now read" notice
    expect(notices(h.events(parent.id)).filter((n) => n.text.startsWith('This session can now read'))).toHaveLength(0)
  })

  it('a second turn you send in the child ends: the parent gets nothing more', async () => {
    const h = setup()
    const parent = await workingParent(h)
    const child = await startChild(h, parent.id)
    await finishTurn(h, parent.id)
    await finishTurn(h, child.id, 'first')
    expect(fromChild(h, parent.id)).toHaveLength(1)
    await finishTurn(h, parent.id) // the turn the notice started ends: idle again
    expect(get(h, parent.id).status).toBe('idle')
    const sent = runOf(h, parent.id).sentPrompts.length

    await h.manager.send(child.id, 'and one more thing')
    await finishTurn(h, child.id, 'second')
    expect(fromChild(h, parent.id)).toHaveLength(1)
    expect(get(h, parent.id).status).toBe('idle')
    expect(runOf(h, parent.id).sentPrompts).toHaveLength(sent)
  })

  it('parent working when the child ends: no new turn; after its turn the notice is sent; the second notice only after the first one is answered', async () => {
    const h = setup()
    const parent = await workingParent(h)
    const one = await startChild(h, parent.id, 'One')
    const two = await startChild(h, parent.id, 'Two')
    const sent = runOf(h, parent.id).sentPrompts.length
    await finishTurn(h, one.id, 'reply one')
    await finishTurn(h, two.id, 'reply two')
    expect(fromChild(h, parent.id)).toHaveLength(0)
    expect(runOf(h, parent.id).sentPrompts).toHaveLength(sent)

    await finishTurn(h, parent.id) // its turn ends: the first notice goes out
    expect(fromChild(h, parent.id).map((m) => m.from?.title)).toEqual(['One'])
    expect(get(h, parent.id).status).toBe('working')
    expect(runOf(h, parent.id).sentPrompts).toHaveLength(sent + 1)

    await finishTurn(h, parent.id) // the turn of the first notice ends: the second goes out
    expect(fromChild(h, parent.id).map((m) => m.from?.title)).toEqual(['One', 'Two'])
    expect(runOf(h, parent.id).sentPrompts).toHaveLength(sent + 2)
    await finishTurn(h, parent.id)
    expect(get(h, parent.id).status).toBe('idle')
    expect(fromChild(h, parent.id)).toHaveLength(2)
  })

  it('parent working, then stopped: the pending notice becomes the info notice with "stopped" and is never sent', async () => {
    const h = setup()
    const parent = await workingParent(h)
    const child = await startChild(h, parent.id, 'Fix tests')
    const sent = runOf(h, parent.id).sentPrompts.length
    await finishTurn(h, child.id, 'ok')
    await h.manager.stop(parent.id)
    await settle()
    expect(get(h, parent.id).status).toBe('idle') // Stop leaves a session idle; the notice rules still read it as stopped
    expect(fromChild(h, parent.id)).toHaveLength(0)
    expect(runOf(h, parent.id).sentPrompts).toHaveLength(sent)
    expect(notices(h.events(parent.id)).map((n) => n.text)).toContain('Nested session "Fix tests" finished. Not sent to Claude: this session is stopped.')
    expect(notices(h.events(parent.id)).find((n) => n.text.startsWith('Nested session'))?.level).toBe('info')
  })

  it('parent working, child fails with a multi-line error, parent stopped: the pending notice still becomes the info notice (B17)', async () => {
    const h = setup()
    const parent = await workingParent(h)
    const child = await startChild(h, parent.id, 'Fix tests')
    const sent = runOf(h, parent.id).sentPrompts.length
    runOf(h, child.id).emit(resultError(child.id, ['boom\nstack line']))
    await settle()
    expect(fromChild(h, parent.id)).toHaveLength(0) // queued: the parent is working
    await h.manager.stop(parent.id)
    await settle()
    expect(runOf(h, parent.id).sentPrompts).toHaveLength(sent)
    expect(notices(h.events(parent.id)).map((n) => n.text)).toContain('Nested session "Fix tests" failed: boom stack line. Not sent to Claude: this session is stopped.')
  })

  it('parent Done when the child ends: one info notice with "done" and no process start for the parent', async () => {
    const h = setup()
    const parent = await workingParent(h)
    const child = await startChild(h, parent.id, 'Fix tests')
    await finishTurn(h, parent.id)
    await h.manager.markDone(parent.id)
    const runs = h.runs.length
    await finishTurn(h, child.id, 'ok')
    const infos = notices(h.events(parent.id)).filter((n) => n.text.startsWith('Nested session'))
    expect(infos.map((n) => n.text)).toEqual(['Nested session "Fix tests" finished. Not sent to Claude: this session is done.'])
    expect(h.runs).toHaveLength(runs)
    expect(fromChild(h, parent.id)).toHaveLength(0)
  })

  it('a failed child: the notice says failed with its errors', async () => {
    const h = setup()
    const parent = await workingParent(h)
    const child = await startChild(h, parent.id, 'Fix tests')
    await finishTurn(h, parent.id)
    runOf(h, child.id).emit(resultError(child.id, ['first', 'second']))
    await settle()
    expect(fromChild(h, parent.id)[0]!.text).toContain('The task you gave it failed: first; second.')
  })

  it('child stopped during its first turn: the notice says "was stopped"; child marked Done after its first turn ended: no second notice', async () => {
    const h = setup()
    const parent = await workingParent(h)
    const stopped = await startChild(h, parent.id, 'Stopped one')
    const ended = await startChild(h, parent.id, 'Ended one')
    await finishTurn(h, parent.id)
    await h.manager.stop(stopped.id)
    await settle()
    expect(fromChild(h, parent.id).map((m) => m.text.split('\n')[1])).toEqual(['The task you gave it was stopped.'])

    await finishTurn(h, parent.id) // the notice turn ends: idle
    await finishTurn(h, ended.id, 'fine')
    expect(fromChild(h, parent.id).map((m) => m.from?.title)).toEqual(['Stopped one', 'Ended one'])
    await finishTurn(h, parent.id)
    await h.manager.markDone(ended.id)
    await settle()
    expect(fromChild(h, parent.id)).toHaveLength(2)
    expect(get(h, parent.id).status).toBe('idle')
  })
})

describe('handovers (B19, B20)', () => {
  it('a parent handed over: the children belong to the continuation (repository and memory), and a later child notice reaches it', async () => {
    const h = setup()
    const parent = await workingParent(h)
    const child = await startChild(h, parent.id, 'Fix tests')
    await finishTurn(h, parent.id)
    const continuation = await h.manager.continueOnAccount(parent.id, 'pb')
    expect(h.repository.get(child.id)?.parentSessionId).toBe(continuation.id)
    expect(get(h, child.id).parentSessionId).toBe(continuation.id)
    expect(h.summaries(child.id).at(-1)?.parentSessionId).toBe(continuation.id)

    // the continuation says something first, so it is a running session
    await h.manager.send(continuation.id, 'carry on')
    await finishTurn(h, continuation.id)
    expect(get(h, continuation.id).status).toBe('idle')
    await finishTurn(h, child.id, 'ok')
    expect(fromChild(h, continuation.id)).toHaveLength(1)
    expect(fromChild(h, continuation.id)[0]!.from?.sessionId).toBe(child.id)
    expect(fromChild(h, parent.id)).toHaveLength(0)
  })

  it('a child handed over after its notice: the continuation stays a child of the parent and notifies nothing for its own turns', async () => {
    const h = setup()
    const parent = await workingParent(h)
    const child = await startChild(h, parent.id, 'Fix tests')
    await finishTurn(h, parent.id)
    await finishTurn(h, child.id, 'ok')
    await finishTurn(h, parent.id)
    const continuation = await h.manager.continueOnAccount(child.id, 'pb')
    expect(continuation.parentSessionId).toBe(parent.id)
    expect(h.repository.get(continuation.id)?.parentSessionId).toBe(parent.id)
    expect(fromChild(h, parent.id)).toHaveLength(1)

    await h.manager.send(continuation.id, 'more')
    await finishTurn(h, continuation.id, 'again')
    expect(fromChild(h, parent.id)).toHaveLength(1)
    expect(get(h, parent.id).status).toBe('idle')
  })

  it('a child handed over while its parent-started turn is still open: the notice says it was continued, with the link', async () => {
    const h = setup()
    const parent = await workingParent(h)
    const child = await startChild(h, parent.id, 'Fix tests')
    await finishTurn(h, parent.id)
    await finishTurn(h, child.id, 'ok')
    // The state B20 describes (the child is not busy, its parent-started turn is not reported yet) is unreachable through the public
    // surface, because every publish of an idle child reports at once; the flag is raised on the live session to put the child there.
    ;(h.manager as unknown as { sessions: Map<string, { notifyParent: boolean }> }).sessions.get(child.id)!.notifyParent = true
    await finishTurn(h, parent.id)
    const continuation = await h.manager.continueOnAccount(child.id, 'pb')
    await settle()
    const texts = fromChild(h, parent.id).map((m) => m.text.split('\n')[1])
    expect(texts.at(-1)).toBe(`The task you gave it was continued as dozer://session/${continuation.id}.`)
  })
})

describe('migration 10 and the repository (B-sql)', () => {
  it('is registered as version 10, adds the column, keeps rows without a parent and runs twice', () => {
    expect(ALL_MIGRATIONS.find((m) => m.version === 10)).toMatchObject({ version: 10, name: 'session_parent' })
    const file = join(dir, 'migrate.db')
    const old = openDatabase(file, ALL_MIGRATIONS.filter((m) => m.version < 10))
    const columns = (c: DozerDb): string[] => (c.db.prepare('PRAGMA table_info(sessions)').all() as { name: string }[]).map((x) => x.name)
    expect(columns(old)).not.toContain('parent_session_id')
    old.db
      .prepare("INSERT INTO sessions (id, project_path, title, title_source, origin, status, permission_mode, started_at) VALUES ('old', '/work/a', 't', 'first_message', 'dozer', 'idle', 'default', '2026-11-05T10:00:00.000Z')")
      .run()
    old.close()
    const migrated = openDatabase(file)
    try {
      expect(columns(migrated)).toContain('parent_session_id')
      const repo = makeSessionsRepo(migrated)
      expect(repo.get('old')).toMatchObject({ id: 'old' })
      expect(repo.get('old')).not.toHaveProperty('parentSessionId')
      migration010.up(migrated.db)
      migration010.up(migrated.db)
      expect(columns(migrated).filter((c) => c === 'parent_session_id')).toHaveLength(1)
    } finally {
      migrated.close()
    }
  })

  it('round-trips parentSessionId and reparent moves the children of one parent to another', () => {
    const repo = makeSessionsRepo(cdb)
    repo.upsert(summary({ id: 'c1', parentSessionId: 'old' }))
    repo.upsert(summary({ id: 'c2', parentSessionId: 'old' }))
    repo.upsert(summary({ id: 'c3', parentSessionId: 'other' }))
    repo.upsert(summary({ id: 'plain' }))
    expect(repo.get('c1')).toMatchObject({ parentSessionId: 'old' })
    expect(repo.get('plain')).not.toHaveProperty('parentSessionId')
    repo.reparent('old', 'new')
    expect(repo.get('c1')?.parentSessionId).toBe('new')
    expect(repo.get('c2')?.parentSessionId).toBe('new')
    expect(repo.get('c3')?.parentSessionId).toBe('other')
  })
})
