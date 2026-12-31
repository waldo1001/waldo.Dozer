import { mkdirSync, mkdtempSync, realpathSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { openDatabase, type DozerDb } from '../src/main/db/database'
import type { HandoverDeps, SessionManager } from '../src/main/sessions/manager'
import { makeLinkGrants } from '../src/main/sessionLinks/grants'
import { createSessionLinks } from '../src/main/sessionLinks/instance'
import { splitMessageNotice } from '../src/main/sessionLinks/messages'
import { createRemoteServe } from '../src/main/sessionLinks/remoteServe'
import type { PermissionRequest, SessionSummary } from '../src/shared/contracts'
import { nestedHeader, parseNestedHeader } from '../src/shared/nestedSessions'
import type { RemoteNotice } from '../src/shared/remoteLinks'
import { assistantText, resultError, resultSuccess } from './fakes/fakeSdk'
import { createHarness, flush, makeAccount, makeProfile } from './fakes/sessionsHarness'

// Slice 258b (B4.2 to B4.5): a message from another computer that has to wait, and what is told back when its turn ends.

let dir: string
let cdb: DozerDb
beforeEach(() => {
  dir = realpathSync(mkdtempSync(join(tmpdir(), 'dozer-remote-receive-')))
  cdb = openDatabase(join(dir, 'dozer.db'))
})
afterEach(() => {
  cdb.close()
  rmSync(dir, { recursive: true, force: true })
})

const SENDER = '0b7c1111-2222-4333-8444-555566667777'

function setup() {
  const accounts = [makeAccount({ id: 'a1', label: 'Test-Alpha' }), makeAccount({ id: 'b1', label: 'Test-Beta', configDir: '/tmp/dozer-test/accounts/b1/claude' })]
  const profiles = [makeProfile({ id: 'p1', name: 'Test-On-Alpha', accountId: 'a1' }), makeProfile({ id: 'pb', name: 'Test-On-Beta', accountId: 'b1' })]
  const holder: { manager?: SessionManager } = {}
  const links = createSessionLinks({ grants: makeLinkGrants(cdb), getSummary: (id) => holder.manager!.list().find((s) => s.id === id), manager: () => holder.manager!, now: () => Date.now() })
  const chat = join(dir, 'chat-cwd')
  mkdirSync(chat, { recursive: true })
  const handover: HandoverDeps = {
    listProfiles: () => profiles,
    listAccounts: () => accounts,
    locate: async () => ({ kind: 'account', files: [{ relPath: 'projects/-tmp-project/x.jsonl', from: '/nowhere/x.jsonl', gz: false, bytes: 10 }], bytes: 10 }),
    copy: async () => ({ from: 'account', files: 1, reused: 0, bytes: 10 })
  }
  const push = vi.fn<(peer: string, notice: RemoteNotice) => void>()
  const h = createHarness(profiles, accounts, { sessionLinks: links, chatFolder: () => chat, handover, remoteNotices: { push, flush: async () => undefined, waiting: () => 0 } })
  holder.manager = h.manager
  const serve = createRemoteServe({ manager: () => h.manager, targets: () => undefined })
  const send = (id: string, message = 'from the laptop', senderTitle = 'Sender') => serve('Laptop', 'send', { id, senderId: SENDER, senderTitle, message }) as Promise<{ text: string; isError: boolean }>
  return { ...h, push, send }
}
type H = ReturnType<typeof setup>

const settle = async (): Promise<void> => {
  for (let i = 0; i < 6; i++) await flush()
}
const runOf = (h: H, id: string) => h.runs.find((r) => r.options.sessionId === id || r.options.resume === id)!
const userMessages = (h: H, id: string) => h.events(id).flatMap((e) => (e.type === 'user_message' ? [e] : []))
const get = (h: H, id: string): SessionSummary => h.manager.list().find((s) => s.id === id)!
const pendingOf = (h: H, id: string): PermissionRequest[] => (h.manager as unknown as { broker: { pending(id: string): PermissionRequest[] } }).broker.pending(id)
const liveOf = (h: H, id: string) =>
  (h.manager as unknown as { sessions: Map<string, { handingOver: boolean; pendingMessages: unknown[]; notifySenders: Set<string>; notifyRemote: Set<string> }> }).sessions.get(id)!
const start = (h: H, title: string): Promise<SessionSummary> => h.manager.start({ profileId: 'p1', projectPath: '/tmp/project', firstMessage: title })
async function finishTurn(h: H, id: string, reply?: string): Promise<void> {
  if (reply !== undefined) runOf(h, id).emit(assistantText(id, reply))
  runOf(h, id).emit(resultSuccess(id))
  await settle()
}
async function idle(h: H, title: string): Promise<SessionSummary> {
  const s = await start(h, title)
  await finishTurn(h, s.id)
  return s
}

describe('a receiver that waits', () => {
  it('answers Queued for, and delivers after the card is answered', async () => {
    const h = setup()
    const receiver = await start(h, 'Receiver')
    void runOf(h, receiver.id).requestPermission('AskUserQuestion', { questions: [{ question: 'Which branch?' }] })
    await settle()
    const before = userMessages(h, receiver.id).length
    const out = await h.send(receiver.id)
    expect(out.isError).toBe(false)
    expect(out.text.startsWith('Queued for "Receiver": it is waiting for the user (')).toBe(true)
    expect(userMessages(h, receiver.id)).toHaveLength(before)

    await h.manager.answer(receiver.id, pendingOf(h, receiver.id)[0]!.id, { kind: 'answer', updatedInput: { answers: {} } })
    await settle()
    const delivered = userMessages(h, receiver.id)
    expect(delivered).toHaveLength(before + 1)
    expect(delivered.at(-1)!.from).toMatchObject({ computer: 'Laptop', sessionId: SENDER })
    expect(delivered.at(-1)!.text.endsWith('\nfrom the laptop')).toBe(true)
  })
})

describe('the end of the turn (B4.4)', () => {
  it('pushes one turn notice for the computer and the sender, and notifySenders stays empty', async () => {
    const h = setup()
    const receiver = await idle(h, 'Receiver')
    await h.send(receiver.id)
    expect(liveOf(h, receiver.id).notifySenders.size).toBe(0)
    expect(h.push).not.toHaveBeenCalled()
    await finishTurn(h, receiver.id, 'All done here.')
    expect(h.push).toHaveBeenCalledTimes(1)
    const [peer, notice] = h.push.mock.calls[0]!
    expect(peer).toBe('Laptop')
    expect(notice).toMatchObject({ senderId: SENDER, kind: 'turn' })
    expect(notice.id).toMatch(/^[0-9a-f-]{36}$/)
    expect(notice.text).toBe(`${nestedHeader({ direction: 'peer', sessionId: receiver.id, title: 'Receiver' })}\nThe turn after your message finished.\nLast reply:\nAll done here.`)
    await h.manager.send(receiver.id, 'typed by the user')
    await finishTurn(h, receiver.id)
    expect(h.push).toHaveBeenCalledTimes(1)
  })

  const secret = `sk-ant-oat01-${'a'.repeat(40)}`
  it.each([
    ['a title that ends in Authorization:', 'fix the header Authorization:', secret],
    ['a title with the start of a private key', '-----BEGIN RSA PRIVATE KEY----- MIIEabc', 'MIIEabc'],
    ['a title with a line separator', 'a\u2028b', secret],
    ['a title with a token', `use ${secret}`, secret]
  ])('the header of the notice still reads with %s, and no secret crosses', async (_what, title, hidden) => {
    const h = setup()
    const receiver = await idle(h, 'Receiver')
    ;(liveOf(h, receiver.id) as unknown as { summary: SessionSummary }).summary.title = title
    await h.send(receiver.id)
    await finishTurn(h, receiver.id, `done with ${secret}`)
    const { text } = h.push.mock.calls[0]![1]
    expect(parseNestedHeader(text)?.from).toMatchObject({ direction: 'peer', sessionId: receiver.id })
    expect(text).toContain('\nThe turn after your message finished.\nLast reply:\ndone with ')
    expect(text).not.toContain(hidden)
    expect(text).not.toContain(secret)
  })

  it('a secret in the error of a failed turn is masked in the outcome, and the header and the reply stay', async () => {
    const h = setup()
    const receiver = await idle(h, 'Receiver')
    await h.send(receiver.id)
    runOf(h, receiver.id).emit(resultError(receiver.id, [`bad key ${secret}`]))
    await settle()
    const { text } = h.push.mock.calls[0]![1]
    expect(parseNestedHeader(text)?.from.sessionId).toBe(receiver.id)
    expect(text).toContain('The turn after your message failed: bad key ')
    expect(text).toContain('\nLast reply:\n')
    expect(text).not.toContain(secret)
  })

  it('a handover takes the computers to tell to the continuation', async () => {
    const h = setup()
    const receiver = await idle(h, 'Receiver')
    liveOf(h, receiver.id).notifyRemote.add(`Laptop\n${SENDER}`)
    const next = await h.manager.continueOnAccount(receiver.id, 'pb')
    await settle()
    expect(get(h, receiver.id).status).toBe('done')
    expect([...liveOf(h, next.id).notifyRemote]).toEqual([`Laptop\n${SENDER}`])
    expect(liveOf(h, receiver.id).notifyRemote.size).toBe(0)
  })
})

describe('a queued message that is dropped (B4.5)', () => {
  it('a receiver marked Done while the message waited pushes one info notice with not delivered', async () => {
    const h = setup()
    const receiver = await idle(h, 'Receiver')
    liveOf(h, receiver.id).handingOver = true
    expect((await h.send(receiver.id)).text.startsWith('Queued for "Receiver"')).toBe(true)
    liveOf(h, receiver.id).handingOver = false
    await h.manager.markDone(receiver.id)
    await settle()
    expect(h.push).toHaveBeenCalledTimes(1)
    expect(h.push.mock.calls[0]![0]).toBe('Laptop')
    expect(h.push.mock.calls[0]![1]).toMatchObject({ senderId: SENDER, kind: 'info', text: 'Message to "Receiver" not delivered: that session is done.' })
  })
})

describe('the title of a sender (decision 2820)', () => {
  it.each([
    ['a long title', 'a'.repeat(500), 'a'.repeat(200)],
    ['an emoji at the cut', `${'a'.repeat(199)}\u{1F600}b`, `${'a'.repeat(199)}\u{1F600}`]
  ])('is cut at 200 characters on arrival: %s', async (_what, title, kept) => {
    const h = setup()
    const receiver = await idle(h, 'Receiver')
    await h.send(receiver.id, 'hello', title)
    expect(userMessages(h, receiver.id).at(-1)!.from!.title).toBe(kept)
  })
})

describe('a notice from another computer', () => {
  it('splitMessageNotice reads a header whose link carries a computer', () => {
    const header = nestedHeader({ direction: 'peer', sessionId: SENDER, title: 'R', computer: 'Mac mini' })
    expect(splitMessageNotice(`${header}\nThe turn after your message finished.\nLast reply:\nx`)).toEqual({ title: 'R', outcome: 'finished' })
  })
})
