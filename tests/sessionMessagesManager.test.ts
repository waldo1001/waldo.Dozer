import { mkdirSync, mkdtempSync, realpathSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { openDatabase, type DozerDb } from '../src/main/db/database'
import { redact } from '../src/main/archive/index/redact'
import { CHAT_TOOLS } from '../src/main/sessions/chat'
import type { HandoverDeps, SessionManager } from '../src/main/sessions/manager'
import { makeLinkGrants, type LinkGrants } from '../src/main/sessionLinks/grants'
import { createSessionLinks } from '../src/main/sessionLinks/instance'
import { DONE_TOOL, LINK_TOOLS, MESSAGE_TOOLS, NEST_TOOL, SPACE_TOOLS } from '../src/main/sessionLinks/server'
import type { Account, ChatEvent, PermissionRequest, SessionSummary } from '../src/shared/contracts'
import { nestedHeader } from '../src/shared/nestedSessions'
import { sessionLinkOf } from '../src/shared/sessionLinks'
import { assistantText, resultSuccess } from './fakes/fakeSdk'
import { createHarness, flush, makeAccount, makeProfile } from './fakes/sessionsHarness'

// Slice 121a (B2, B4-B9): the manager half of messages between sessions. Fake SDK, temp folders, Test-* names only.

let dir: string
let cdb: DozerDb
beforeEach(() => {
  dir = realpathSync(mkdtempSync(join(tmpdir(), 'dozer-session-messages-')))
  cdb = openDatabase(join(dir, 'dozer.db'))
})
afterEach(() => {
  cdb.close()
  rmSync(dir, { recursive: true, force: true })
})

const SEND = 'mcp__dozer-links__send_to_session'
const DENY_TEXT = 'The user did not allow this message.'

function setup(accountOverrides: { a1?: Partial<Account>; b1?: Partial<Account> } = {}) {
  const accounts = [
    makeAccount({ id: 'a1', label: 'Test-Alpha', ...accountOverrides.a1 }),
    makeAccount({ id: 'b1', label: 'Test-Beta', configDir: '/tmp/dozer-test/accounts/b1/claude', ...accountOverrides.b1 })
  ]
  const profiles = [makeProfile({ id: 'p1', name: 'Test-On-Alpha', accountId: 'a1' }), makeProfile({ id: 'pb', name: 'Test-On-Beta', accountId: 'b1' })]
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
  return { ...h, accounts, grants, links, chat }
}
type H = ReturnType<typeof setup>

const settle = async (): Promise<void> => {
  for (let i = 0; i < 6; i++) await flush()
}
const runOf = (h: H, id: string) => h.runs.find((r) => r.options.sessionId === id || r.options.resume === id)!
const userMessages = (h: H, id: string) => h.events(id).flatMap((e) => (e.type === 'user_message' ? [e] : []))
const notices = (events: ChatEvent[]) => events.flatMap((e) => (e.type === 'notice' ? [e] : []))
const get = (h: H, id: string): SessionSummary => h.manager.list().find((s) => s.id === id)!
const pendingOf = (h: H, id: string): PermissionRequest[] => (h.manager as unknown as { broker: { pending(id: string): PermissionRequest[] } }).broker.pending(id)
const liveOf = (h: H, id: string) => (h.manager as unknown as { sessions: Map<string, { notifyParent: boolean; pendingMessages: Array<{ senderId: string; text: string }>; notifySenders: Set<string> }> }).sessions.get(id)!
const childrenOf = (h: H, parentId: string): SessionSummary[] => h.manager.list().filter((s) => s.parentSessionId === parentId)

/** A session whose first turn is still running (status working). */
const startSession = (h: H, title: string, profileId = 'p1'): Promise<SessionSummary> => h.manager.start({ profileId, projectPath: '/tmp/project', firstMessage: title })

async function finishTurn(h: H, id: string, reply?: string): Promise<void> {
  if (reply !== undefined) runOf(h, id).emit(assistantText(id, reply))
  runOf(h, id).emit(resultSuccess(id))
  await settle()
}
/** A session that finished its first turn: idle. */
async function idleSession(h: H, title: string, profileId = 'p1'): Promise<SessionSummary> {
  const s = await startSession(h, title, profileId)
  await finishTurn(h, s.id)
  expect(get(h, s.id).status).toBe('idle')
  return s
}

/** The send asked for; `request` is set when a card was raised. */
async function send(h: H, senderId: string, receiverId: string, message = 'please say hello', signal?: AbortSignal) {
  const before = h.requests(senderId).length
  const promise = h.manager.sendToSession(senderId, { link: sessionLinkOf(receiverId), message }, signal)
  await settle()
  const cards = h.requests(senderId)
  const request: PermissionRequest | undefined = cards.length > before ? cards.at(-1) : undefined
  return { promise, request }
}
/** Sends and allows a card when there is one; returns the result. */
async function sendAllowed(h: H, senderId: string, receiverId: string, message = 'please say hello', kind: 'allow_once' | 'allow_session' = 'allow_once') {
  const { promise, request } = await send(h, senderId, receiverId, message)
  if (request && !request.autoAllowed) await h.manager.answer(senderId, request.id, { kind })
  return { out: await promise, request }
}
async function startChild(h: H, parentId: string, title = 'Fix tests'): Promise<SessionSummary> {
  const before = h.requests(parentId).length
  const promise = h.manager.startNested(parentId, { title, prompt: 'run the tests' })
  await settle()
  const request = h.requests(parentId).slice(before).at(-1)!
  await h.manager.answer(parentId, request.id, { kind: 'allow_once' })
  expect((await promise).isError).toBe(false)
  return childrenOf(h, parentId).find((c) => c.title === title)!
}

describe('who gets the tools (B2)', () => {
  it('T8: a folder session, a nested child and a scheduled run have MESSAGE_TOOLS; a chat has none', async () => {
    const h = setup()
    const parent = await startSession(h, 'Main task')
    expect(runOf(h, parent.id).options.allowedTools).toEqual([...LINK_TOOLS, NEST_TOOL, ...SPACE_TOOLS, DONE_TOOL, ...MESSAGE_TOOLS])
    const child = await startChild(h, parent.id)
    expect(runOf(h, child.id).options.allowedTools).toEqual([...LINK_TOOLS, NEST_TOOL, ...SPACE_TOOLS, DONE_TOOL, ...MESSAGE_TOOLS])
    // canUseTool lets the tools through without a card
    const cards = h.requests(parent.id).length
    const decision = await runOf(h, parent.id).requestPermission(SEND, { link: 'x', message: 'y' })
    expect(decision).toMatchObject({ behavior: 'allow' })
    expect(h.requests(parent.id)).toHaveLength(cards)

    await h.manager.startChat({ accountId: 'a1', firstMessage: 'hi' })
    expect(h.runs.at(-1)!.options.allowedTools).toEqual([...CHAT_TOOLS, ...LINK_TOOLS])

    const run = await h.manager.startScheduledRun(
      { id: 'sch1', name: 'Watch', prompt: 'say hi', cron: '0 8 * * *', permissionMode: 'default', model: null, profileId: 'p1', projectPath: '/tmp/project', sourceSessionId: null, paused: false, deletedAt: null, lastSlotAt: null, attention: null, createdAt: '2026-11-18T00:00:00.000Z', updatedAt: '2026-11-18T00:00:00.000Z' },
      null,
      new Date(2026, 10, 18, 10, 7)
    )
    await settle()
    const options = runOf(h, run.id).options
    for (const name of MESSAGE_TOOLS) expect(options.allowedTools ?? []).toContain(name) // slice 175 (B6.1, decision 1971): a run has them now
  })
})

describe('the refusals (B4)', () => {
  it('T9: every row gives its text, and no card is raised', async () => {
    const h = setup()
    const sender = await startSession(h, 'Sender')
    const idle = await idleSession(h, 'Idle one')
    const chat = await h.manager.startChat({ accountId: 'a1', firstMessage: 'hi' })
    const done = await idleSession(h, 'Done one')
    await h.manager.markDone(done.id)
    const call = (link: string, message: unknown = 'hi') => h.manager.sendToSession(sender.id, { link, message: message as string })
    const refuse = (text: string) => ({ text, isError: true })

    expect(await h.manager.sendToSession('nope', { link: sessionLinkOf(idle.id), message: 'hi' })).toEqual(refuse('Could not send the message: Unknown session nope'))
    expect(await call('not a link')).toEqual(refuse('That is not a session link. A link looks like dozer://session/<id>, or dozer://session/<id>@<computer> for another computer.'))
    expect(await call(sessionLinkOf(sender.id))).toEqual(refuse('That link is this session itself.'))
    expect(await call(sessionLinkOf('12345678-1111-4222-8333-444455556666'))).toEqual(refuse('That session no longer exists in Dozer.'))
    expect(await call(sessionLinkOf(chat.id))).toEqual(refuse('That session is a plain chat. Messages go only to sessions in a folder.'))
    expect(await call(sessionLinkOf(done.id))).toEqual(refuse('That session is marked done. Ask the user to reopen it.'))
    for (const message of ['', '   \n ', 'x'.repeat(20_001), null, 5]) {
      expect(await call(sessionLinkOf(idle.id), message)).toEqual(refuse('Give a message of 1 to 20000 characters.'))
    }
    expect(h.requests(sender.id)).toHaveLength(0)
    expect(userMessages(h, idle.id)).toHaveLength(1)
  })
})

describe('the card and the delivery (B5, B6)', () => {
  it('T10: one pending request with the B5.3 reason; allow_once starts a turn in the idle receiver, from peer, header first', async () => {
    const h = setup()
    const sender = await startSession(h, 'Sender task')
    const receiver = await idleSession(h, 'Receiver task')
    const { promise, request } = await send(h, sender.id, receiver.id, 'please say hello')
    expect(pendingOf(h, sender.id)).toHaveLength(1)
    expect(request).toMatchObject({
      toolName: SEND,
      input: { link: sessionLinkOf(receiver.id), title: 'Receiver task', message: 'please say hello' },
      decisionReason: 'Sends this message to "Receiver task" on Test-Alpha (Claude), in /tmp/project. It runs on that subscription, and this session may read that session afterwards.',
      offersSession: true,
      hasSuggestions: false
    })
    expect(get(h, sender.id).status).toBe('waiting')
    expect(userMessages(h, receiver.id)).toHaveLength(1)

    await h.manager.answer(sender.id, request!.id, { kind: 'allow_once' })
    expect(await promise).toEqual({
      text: `Sent to "Receiver task": ${sessionLinkOf(receiver.id)}. It was idle and started a turn. You get a message when that turn ends. You can read it with read_session.`,
      isError: false
    })
    const last = userMessages(h, receiver.id).at(-1)!
    const header = nestedHeader({ direction: 'peer', sessionId: sender.id, title: 'Sender task' })
    expect(last.from).toEqual({ direction: 'peer', sessionId: sender.id, title: 'Sender task' })
    expect(last.text).toBe(`${header}\nplease say hello`)
    expect(get(h, receiver.id).status).toBe('working')
    expect(get(h, sender.id).status).toBe('working')
  })

  it('T11: an allowed send gives the sender a read grant; list_sessions alone gives none', async () => {
    const h = setup()
    const sender = await startSession(h, 'Sender')
    const receiver = await idleSession(h, 'Receiver')
    const other = await idleSession(h, 'Other')
    expect((await h.manager.listSessions(sender.id)).isError).toBe(false)
    expect(h.grants.has(sender.id, receiver.id)).toBe(false)
    expect(h.grants.has(sender.id, other.id)).toBe(false)
    expect((await h.links.service.read(sender.id, { link: sessionLinkOf(receiver.id) })).isError).toBe(true)

    const { out } = await sendAllowed(h, sender.id, receiver.id)
    expect(out.isError).toBe(false)
    expect(h.grants.has(sender.id, receiver.id)).toBe(true)
    expect(h.grants.has(sender.id, other.id)).toBe(false)
    expect((await h.links.service.read(sender.id, { link: sessionLinkOf(receiver.id) })).isError).toBe(false)
    expect(h.grants.has(receiver.id, sender.id)).toBe(false) // the receiver gets nothing back (decision 590)
  })

  it('T12: deny gives the refusal text and the receiver has no new event', async () => {
    const h = setup()
    const sender = await startSession(h, 'Sender')
    const receiver = await idleSession(h, 'Receiver')
    const events = h.events(receiver.id).length
    const { promise, request } = await send(h, sender.id, receiver.id)
    await h.manager.answer(sender.id, request!.id, { kind: 'deny' })
    expect(await promise).toEqual({ text: DENY_TEXT, isError: true })
    expect(h.events(receiver.id)).toHaveLength(events)
    expect(h.grants.has(sender.id, receiver.id)).toBe(false)

    const abort = new AbortController()
    const aborted = await send(h, sender.id, receiver.id, 'again', abort.signal)
    expect(aborted.request).toBeDefined()
    abort.abort()
    expect(await aborted.promise).toEqual({ text: DENY_TEXT, isError: true })
    expect(h.events(receiver.id)).toHaveLength(events)
  })

  it('T13: a working receiver gets the message in its running turn and stays working', async () => {
    const h = setup()
    const sender = await startSession(h, 'Sender')
    const receiver = await startSession(h, 'Receiver')
    const sent = runOf(h, receiver.id).sentPrompts.length
    const { out } = await sendAllowed(h, sender.id, receiver.id)
    expect(out).toEqual({
      text: `Sent to "Receiver": ${sessionLinkOf(receiver.id)}. It was working and got the message in its running turn. You get a message when that turn ends. You can read it with read_session.`,
      isError: false
    })
    expect(runOf(h, receiver.id).sentPrompts).toHaveLength(sent + 1)
    expect(get(h, receiver.id).status).toBe('working')
    expect(userMessages(h, receiver.id).at(-1)!.from?.direction).toBe('peer')
  })
})

describe('a receiver that waits (B6, B7)', () => {
  async function waitingReceiver(h: H) {
    const receiver = await startSession(h, 'Receiver')
    const asked = runOf(h, receiver.id).requestPermission('AskUserQuestion', { questions: [{ question: 'Which branch?' }] })
    void asked
    await settle()
    expect(get(h, receiver.id).status).toBe('waiting')
    return receiver
  }

  it('T14: the message is queued, the question stays, and it is delivered after the answer', async () => {
    const h = setup()
    const sender = await startSession(h, 'Sender')
    const receiver = await waitingReceiver(h)
    const before = userMessages(h, receiver.id).length
    const { out } = await sendAllowed(h, sender.id, receiver.id, 'while you wait')
    expect(out.isError).toBe(false)
    expect(out.text.startsWith('Queued for "Receiver": it is waiting for the user (')).toBe(true)
    expect(out.text).toContain('Question: Which branch?')
    expect(out.text.endsWith('). It is delivered when the user has answered. Tell the user.')).toBe(true)
    expect(userMessages(h, receiver.id)).toHaveLength(before)
    expect(pendingOf(h, receiver.id)).toHaveLength(1)
    expect(get(h, receiver.id).status).toBe('waiting')

    await h.manager.answer(receiver.id, pendingOf(h, receiver.id)[0]!.id, { kind: 'answer', updatedInput: { answers: {} } })
    await settle()
    const delivered = userMessages(h, receiver.id)
    expect(delivered).toHaveLength(before + 1)
    expect(delivered.at(-1)!.text.endsWith('\nwhile you wait')).toBe(true)
    expect(delivered.at(-1)!.from?.direction).toBe('peer')
  })

  it('T15: Stop on the receiver drops the queue and the sender is told; so does Done', async () => {
    const h = setup()
    const sender = await startSession(h, 'Sender')
    const receiver = await waitingReceiver(h)
    const before = userMessages(h, receiver.id).length
    await sendAllowed(h, sender.id, receiver.id, 'queued one')
    await h.manager.stop(receiver.id)
    await settle()
    expect(userMessages(h, receiver.id)).toHaveLength(before)
    expect(notices(h.events(sender.id)).find((n) => n.text.startsWith('Message to'))).toMatchObject({ level: 'info', text: 'Message to "Receiver" not delivered: that session was stopped.' })
    expect(liveOf(h, receiver.id).pendingMessages).toHaveLength(0)

    // Done: a waiting session cannot be marked done, so the entry is put on an idle receiver, which settles when it becomes done.
    const second = await idleSession(h, 'Second')
    liveOf(h, second.id).pendingMessages.push({ senderId: sender.id, text: `${nestedHeader({ direction: 'peer', sessionId: sender.id, title: 'Sender' })}\nlate` })
    await h.manager.markDone(second.id)
    await settle()
    expect(notices(h.events(sender.id)).map((n) => n.text)).toContain('Message to "Second" not delivered: that session is done.')
    expect(userMessages(h, second.id)).toHaveLength(1)
  })
})

describe('a receiver that raises a card while the delivery awaits (121a review, finding 1)', () => {
  it('F1: the message is queued, not refused, and delivered after the card is answered', async () => {
    const h = setup()
    const sender = await startSession(h, 'Sender')
    const receiver = await startSession(h, 'Receiver')
    expect(get(h, receiver.id).status).toBe('working')
    // The delivery awaits the history of the receiver; hold it, and let the receiver ask the user meanwhile.
    let release!: () => void
    const gate = new Promise<void>((resolve) => (release = resolve))
    ;(liveOf(h, receiver.id) as unknown as { history?: Promise<void> }).history = gate
    const before = userMessages(h, receiver.id).length
    const { promise, request } = await send(h, sender.id, receiver.id, 'while you ask')
    await h.manager.answer(sender.id, request!.id, { kind: 'allow_once' })
    await settle()
    void runOf(h, receiver.id).requestPermission('AskUserQuestion', { questions: [{ question: 'Which branch?' }] })
    await settle()
    expect(get(h, receiver.id).status).toBe('waiting')
    release()
    const out = await promise
    expect(out.isError).toBe(false)
    expect(out.text.startsWith('Queued for "Receiver": it is waiting for the user (')).toBe(true)
    expect(out.text).toContain('Question: Which branch?')
    expect(userMessages(h, receiver.id)).toHaveLength(before)
    expect(liveOf(h, receiver.id).pendingMessages).toHaveLength(1)
    expect(get(h, receiver.id).status).toBe('waiting')

    await h.manager.answer(receiver.id, pendingOf(h, receiver.id)[0]!.id, { kind: 'answer', updatedInput: { answers: {} } })
    await settle()
    const delivered = userMessages(h, receiver.id)
    expect(delivered).toHaveLength(before + 1)
    expect(delivered.at(-1)!.text.endsWith('\nwhile you ask')).toBe(true)
    expect(delivered.at(-1)!.from?.direction).toBe('peer')
    expect(liveOf(h, receiver.id).pendingMessages).toHaveLength(0)
  })
})

describe('the queue goes back in order when the receiver asks again (121b review, deliverQueued)', () => {
  it('F1b: two queued messages, a new card during the first delivery, a third message: they wait as 1, 2, 3 and arrive in that order, none lost', async () => {
    const h = setup()
    const sender = await startSession(h, 'Sender')
    const receiver = await startSession(h, 'Receiver')
    void runOf(h, receiver.id).requestPermission('AskUserQuestion', { questions: [{ question: 'First question?' }] })
    await settle()
    expect(get(h, receiver.id).status).toBe('waiting')
    const before = userMessages(h, receiver.id).length
    for (const m of ['one', 'two']) expect((await sendAllowed(h, sender.id, receiver.id, m)).out.text.startsWith('Queued for "Receiver"')).toBe(true)
    expect(liveOf(h, receiver.id).pendingMessages).toHaveLength(2)

    // The first delivery awaits the history; the receiver asks again meanwhile, and a third message arrives.
    let release!: () => void
    const gate = new Promise<void>((resolve) => (release = resolve))
    ;(liveOf(h, receiver.id) as unknown as { history?: Promise<void> }).history = gate
    await h.manager.answer(receiver.id, pendingOf(h, receiver.id)[0]!.id, { kind: 'answer', updatedInput: { answers: {} } })
    await settle()
    expect(liveOf(h, receiver.id).pendingMessages).toHaveLength(0) // both entries are in the delivery that waits for the history
    void runOf(h, receiver.id).requestPermission('AskUserQuestion', { questions: [{ question: 'Second question?' }] })
    await settle()
    expect(get(h, receiver.id).status).toBe('waiting')
    expect((await sendAllowed(h, sender.id, receiver.id, 'three')).out.text.startsWith('Queued for "Receiver"')).toBe(true)
    release()
    await settle()
    const order = (): string[] => liveOf(h, receiver.id).pendingMessages.map((m) => m.text.split('\n').at(-1)!)
    expect(order()).toEqual(['one', 'two', 'three'])
    expect(userMessages(h, receiver.id)).toHaveLength(before)

    await h.manager.answer(receiver.id, pendingOf(h, receiver.id)[0]!.id, { kind: 'answer', updatedInput: { answers: {} } })
    await settle()
    const delivered = userMessages(h, receiver.id).slice(before).map((m) => m.text.split('\n').at(-1))
    expect(delivered).toEqual(['one', 'two', 'three'])
    expect(liveOf(h, receiver.id).pendingMessages).toHaveLength(0)
  })
})

describe('the grants and the brake (B5)', () => {
  it('T16: allow_session skips the next card with autoAllowed session; another receiver still shows the card', async () => {
    const h = setup()
    const sender = await startSession(h, 'Sender')
    const one = await startSession(h, 'One')
    const two = await startSession(h, 'Two')
    const first = await sendAllowed(h, sender.id, one.id, 'first', 'allow_session')
    expect(first.out.isError).toBe(false)

    const again = await send(h, sender.id, one.id, 'second')
    expect(again.request).toMatchObject({ autoAllowed: 'session', toolName: SEND })
    expect(pendingOf(h, sender.id)).toHaveLength(0)
    expect((await again.promise).isError).toBe(false)
    const events = h.events(sender.id)
    const at = events.findIndex((e) => e.type === 'permission_request' && e.request.id === again.request!.id)
    expect(events[at + 1]).toMatchObject({ type: 'permission_resolved', requestId: again.request!.id, answer: { kind: 'allow_once' } })

    const other = await send(h, sender.id, two.id, 'third')
    expect(other.request?.autoAllowed).toBeUndefined()
    expect(pendingOf(h, sender.id)).toHaveLength(1)
    await h.manager.answer(sender.id, other.request!.id, { kind: 'deny' })
    await other.promise
  })

  it('T17: the account switch skips five cards, the sixth shows one; a typed message in the receiver restarts the count', async () => {
    const h = setup({ a1: { nestWithoutAsking: true } })
    const sender = await startSession(h, 'Sender')
    const receiver = await startSession(h, 'Receiver')
    for (let i = 1; i <= 5; i++) {
      const r = await send(h, sender.id, receiver.id, `message ${i}`)
      expect(r.request).toMatchObject({ autoAllowed: 'account' })
      expect((await r.promise).isError).toBe(false)
    }
    const sixth = await send(h, sender.id, receiver.id, 'message 6')
    expect(sixth.request?.autoAllowed).toBeUndefined()
    expect(pendingOf(h, sender.id)).toHaveLength(1)
    await h.manager.answer(sender.id, sixth.request!.id, { kind: 'deny' })
    await sixth.promise

    await h.manager.send(receiver.id, 'typed by the user')
    const next = await send(h, sender.id, receiver.id, 'message 7')
    expect(next.request).toMatchObject({ autoAllowed: 'account' })
    expect((await next.promise).isError).toBe(false)
  })

  it('T17b: an allowed card restarts the count', async () => {
    const h = setup({ a1: { nestWithoutAsking: true } })
    const sender = await startSession(h, 'Sender')
    const receiver = await startSession(h, 'Receiver')
    for (let i = 1; i <= 5; i++) await (await send(h, sender.id, receiver.id, `m${i}`)).promise
    const sixth = await send(h, sender.id, receiver.id, 'm6')
    await h.manager.answer(sender.id, sixth.request!.id, { kind: 'allow_once' })
    await sixth.promise
    const next = await send(h, sender.id, receiver.id, 'm7')
    expect(next.request).toMatchObject({ autoAllowed: 'account' })
    await next.promise
  })

  it('T18: across accounts the card always shows, offers no session, and the read notice comes once', async () => {
    const h = setup({ a1: { nestWithoutAsking: true } })
    const sender = await startSession(h, 'Sender', 'p1')
    const receiver = await startSession(h, 'Receiver', 'pb')
    const first = await send(h, sender.id, receiver.id, 'one')
    expect(first.request?.autoAllowed).toBeUndefined()
    expect(first.request?.offersSession).toBeUndefined() // the broker leaves the flag out when no session grant is offered (permissions.ts:75); the renderer reads === true
    expect(first.request?.decisionReason).toContain('on Test-Beta (Claude)')
    await h.manager.answer(sender.id, first.request!.id, { kind: 'allow_session' })
    expect((await first.promise).isError).toBe(false)

    const second = await send(h, sender.id, receiver.id, 'two')
    expect(second.request?.autoAllowed).toBeUndefined()
    expect(pendingOf(h, sender.id)).toHaveLength(1)
    await h.manager.answer(sender.id, second.request!.id, { kind: 'allow_once' })
    await second.promise
    const readNotices = notices(h.events(sender.id)).filter((n) => n.text.startsWith('This session can now read'))
    expect(readNotices.map((n) => n.text)).toEqual(['This session can now read "Receiver" on Test-Beta (Claude). What it reads goes to this session\'s subscription.'])
  })
})

describe('the sender is told (B8)', () => {
  it('T19: a working sender gets the notice after its own turn', async () => {
    const h = setup()
    const sender = await startSession(h, 'Sender')
    const receiver = await startSession(h, 'Receiver')
    await sendAllowed(h, sender.id, receiver.id, 'work please')
    // working sender: the notice waits for its own turn
    await finishTurn(h, receiver.id, 'All done here.')
    const header = nestedHeader({ direction: 'peer', sessionId: receiver.id, title: 'Receiver' })
    const own = userMessages(h, sender.id).filter((m) => m.text.startsWith(header))
    expect(own).toHaveLength(0)
    await finishTurn(h, sender.id) // its own turn ends: the notice is sent
    const got = userMessages(h, sender.id).filter((m) => m.text.startsWith(header))
    expect(got).toHaveLength(1)
    expect(got[0]!.text).toBe(`${header}\nThe turn after your message finished.\nLast reply:\nAll done here.`)
    expect(got[0]!.from).toEqual({ direction: 'peer', sessionId: receiver.id, title: 'Receiver' })
    expect(get(h, sender.id).status).toBe('working')
  })

  it('T19b: an idle sender gets a new turn when the receiver ends', async () => {
    const h = setup()
    const sender = await startSession(h, 'Sender')
    const receiver = await idleSession(h, 'Receiver')
    await sendAllowed(h, sender.id, receiver.id, 'work please')
    await finishTurn(h, sender.id) // sender idle
    const sent = runOf(h, sender.id).sentPrompts.length
    await finishTurn(h, receiver.id, 'Finished.')
    const header = nestedHeader({ direction: 'peer', sessionId: receiver.id, title: 'Receiver' })
    const got = userMessages(h, sender.id).filter((m) => m.text.startsWith(header))
    expect(got).toHaveLength(1)
    expect(got[0]!.text.split('\n')[1]).toBe('The turn after your message finished.')
    expect(get(h, sender.id).status).toBe('working')
    expect(runOf(h, sender.id).sentPrompts).toHaveLength(sent + 1)
  })

  it('T19c: a done sender gets the info notice and no turn', async () => {
    const h = setup()
    const sender = await startSession(h, 'Sender')
    const receiver = await startSession(h, 'Receiver')
    await sendAllowed(h, sender.id, receiver.id, 'work please')
    await finishTurn(h, sender.id)
    await h.manager.markDone(sender.id)
    const runs = h.runs.length
    const messages = userMessages(h, sender.id).length
    await finishTurn(h, receiver.id, 'ok')
    expect(notices(h.events(sender.id)).map((n) => n.text)).toContain('Session "Receiver": the turn after your message finished. Not sent to Claude: this session is done.')
    expect(userMessages(h, sender.id)).toHaveLength(messages)
    expect(h.runs).toHaveLength(runs)
  })

  it('T20: a parent sends to its child during the task turn: direction parent, and the parent gets exactly one notice', async () => {
    const h = setup()
    const parent = await startSession(h, 'Parent')
    const child = await startChild(h, parent.id, 'Child')
    const { out } = await sendAllowed(h, parent.id, child.id, 'one more thing')
    expect(out.isError).toBe(false)
    const last = userMessages(h, child.id).at(-1)!
    expect(last.from).toEqual({ direction: 'parent', sessionId: parent.id, title: 'Parent' })
    expect(last.text).toBe(`${nestedHeader({ direction: 'parent', sessionId: parent.id, title: 'Parent' })}\none more thing`)
    expect(liveOf(h, child.id).notifySenders.has(parent.id)).toBe(false) // the task notice covers this turn
    expect(liveOf(h, child.id).notifyParent).toBe(true)

    await finishTurn(h, child.id, 'done it')
    await finishTurn(h, parent.id)
    await finishTurn(h, parent.id)
    const notes = userMessages(h, parent.id).filter((m) => m.from && m.from.sessionId === child.id)
    expect(notes).toHaveLength(1)
    expect(notes[0]!.text).toContain('The task you gave it finished.')
    expect(get(h, parent.id).status).toBe('idle')
  })

  it('T21: a child sends to its parent: the notice back has direction parent and arms nothing', async () => {
    const h = setup()
    const parent = await startSession(h, 'Parent')
    const child = await startChild(h, parent.id, 'Child')
    await finishTurn(h, parent.id)
    await finishTurn(h, child.id, 'first') // the task notice goes to the parent
    await finishTurn(h, parent.id)
    expect(get(h, parent.id).status).toBe('idle')
    await h.manager.send(child.id, 'ask the parent something')
    const { out } = await sendAllowed(h, child.id, parent.id, 'a question for you')
    expect(out.isError).toBe(false)
    const asked = userMessages(h, parent.id).at(-1)!
    expect(asked.from?.direction).toBe('child')
    await finishTurn(h, child.id) // the child's typed turn ends: nothing goes to the parent
    await finishTurn(h, parent.id, 'my answer') // the parent's turn ends: the child hears of it

    const back = userMessages(h, child.id).at(-1)!
    expect(back.text.split('\n')[1]).toBe('The turn after your message finished.')
    expect(back.from).toEqual({ direction: 'parent', sessionId: parent.id, title: 'Parent' })
    expect(liveOf(h, child.id).notifyParent).toBe(false)

    const taskNotices = (): number => userMessages(h, parent.id).filter((m) => m.text.includes('The task you gave it')).length
    const before = taskNotices()
    await finishTurn(h, child.id, 'thanks') // the turn of the notice ends
    await finishTurn(h, parent.id)
    expect(taskNotices()).toBe(before)
  })

  it('T22: a secret in the message is masked on the card and at the receiver', async () => {
    const h = setup()
    const sender = await startSession(h, 'Sender')
    const receiver = await idleSession(h, 'Receiver')
    const secret = 'sk-ant-api03-ABCDEFGHIJKLMNOPQRSTUVWX'
    const message = `token ${secret} end`
    expect(redact(message)).not.toContain(secret)
    const { promise, request } = await send(h, sender.id, receiver.id, message)
    expect((request!.input as { message: string }).message).toBe(redact(message))
    await h.manager.answer(sender.id, request!.id, { kind: 'allow_once' })
    await promise
    const last = userMessages(h, receiver.id).at(-1)!
    expect(last.text).toBe(`${nestedHeader({ direction: 'peer', sessionId: sender.id, title: 'Sender' })}\n${redact(message)}`)
    expect(JSON.stringify(runOf(h, receiver.id).sentPrompts)).not.toContain(secret)
  })

  it('T23: a send to the link of a continued session goes to its continuation', async () => {
    const h = setup()
    const sender = await startSession(h, 'Sender')
    const old = await idleSession(h, 'Old one')
    const continuation = await h.manager.continueOnAccount(old.id, 'pb')
    const { promise, request } = await send(h, sender.id, old.id, 'hello there')
    expect(request).toMatchObject({ input: { link: sessionLinkOf(continuation.id) } })
    expect(request?.autoAllowed).toBeUndefined() // another account
    await h.manager.answer(sender.id, request!.id, { kind: 'allow_once' })
    const out = await promise
    expect(out.isError).toBe(false)
    expect(out.text).toContain(sessionLinkOf(continuation.id))
    expect(userMessages(h, continuation.id).at(-1)).toMatchObject({ from: { direction: 'peer', sessionId: sender.id } })
    expect(userMessages(h, old.id).filter((m) => m.from)).toHaveLength(0)
  })
})

describe('list_sessions (B9)', () => {
  it('T24: leaves out the reader, Done sessions and chats; newest first; marks a child', async () => {
    const h = setup()
    const reader = await startSession(h, 'Reader')
    const older = await idleSession(h, 'Older')
    const doneOne = await idleSession(h, 'Done one')
    await h.manager.markDone(doneOne.id)
    const newer = await startSession(h, 'Newer')
    await h.manager.startChat({ accountId: 'a1', firstMessage: 'a chat' })
    const child = await startChild(h, reader.id, 'Reader child')

    const out = await h.manager.listSessions(reader.id)
    expect(out.isError).toBe(false)
    const lines = out.text.split('\n')
    expect(lines[0]).toBe('Open Dozer sessions (3). Listing them gives no access to read them.')
    const rows = lines.slice(1)
    expect(rows).toEqual([
      `- "Reader child" ${sessionLinkOf(child.id)} | working | Test-Alpha (Claude) | /tmp/project | nested under this session`,
      `- "Newer" ${sessionLinkOf(newer.id)} | working | Test-Alpha (Claude) | /tmp/project`,
      `- "Older" ${sessionLinkOf(older.id)} | idle | Test-Alpha (Claude) | /tmp/project`
    ])
    expect(out.text).not.toContain('Done one')
    expect(out.text).not.toContain('a chat')
    expect(out.text).not.toContain(sessionLinkOf(reader.id))

    const fromChild = (await h.manager.listSessions(child.id)).text
    expect(fromChild).toContain(`- "Reader" ${sessionLinkOf(reader.id)} | working | Test-Alpha (Claude) | /tmp/project | parent of this session`)
  })

  it('F2: a row without a subject is dropped before counting: no "more not shown" line for 10 open sessions of which one has none', async () => {
    const h = setup()
    const reader = await startSession(h, 'Reader')
    const others: SessionSummary[] = []
    for (let i = 1; i <= 10; i++) others.push(await idleSession(h, `Other ${i}`))
    const lost = others[3]!.id
    const original = h.manager.linkSubject.bind(h.manager)
    const spy = vi.spyOn(h.manager, 'linkSubject').mockImplementation((id: string) => (id === lost ? undefined : original(id)))
    const out = await h.manager.listSessions(reader.id)
    spy.mockRestore()
    expect(out.isError).toBe(false)
    const lines = out.text.split('\n')
    expect(lines[0]).toBe('Open Dozer sessions (9). Listing them gives no access to read them.')
    expect(lines).toHaveLength(10)
    expect(out.text).not.toContain('more not shown')
    expect(out.text).not.toContain(sessionLinkOf(lost))
  })

  it('with nothing else open the text is the empty one', async () => {
    const h = setup()
    const only = await startSession(h, 'Only one')
    expect(await h.manager.listSessions(only.id)).toEqual({ text: 'No other open Dozer sessions.', isError: false })
  })
})
