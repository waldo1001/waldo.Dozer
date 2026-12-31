import { mkdirSync, mkdtempSync, realpathSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { openDatabase, type DozerDb } from '../src/main/db/database'
import type { SessionManager } from '../src/main/sessions/manager'
import { makeLinkGrants } from '../src/main/sessionLinks/grants'
import { createSessionLinks } from '../src/main/sessionLinks/instance'
import { createRemoteServe } from '../src/main/sessionLinks/remoteServe'
import type { SessionSummary } from '../src/shared/contracts'
import { nestedHeader } from '../src/shared/nestedSessions'
import { sessionLinkOf } from '../src/shared/sessionLinks'
import { resultSuccess } from './fakes/fakeSdk'
import { createHarness, flush, makeAccount, makeProfile } from './fakes/sessionsHarness'

// Slice 258b (B4.1, B4.2, B4.7): the serving side of list, peek and send. Fake SDK, temp folders, Test-* names only.

let dir: string
let cdb: DozerDb
beforeEach(() => {
  dir = realpathSync(mkdtempSync(join(tmpdir(), 'dozer-remote-serve-')))
  cdb = openDatabase(join(dir, 'dozer.db'))
})
afterEach(() => {
  cdb.close()
  rmSync(dir, { recursive: true, force: true })
})

const SENDER = '0b7c1111-2222-4333-8444-555566667777'

function setup() {
  const accounts = [makeAccount({ id: 'a1', label: 'Test-Alpha' })]
  const profiles = [makeProfile({ id: 'p1', name: 'Test-On-Alpha', accountId: 'a1' })]
  const holder: { manager?: SessionManager } = {}
  const links = createSessionLinks({ grants: makeLinkGrants(cdb), getSummary: (id) => holder.manager!.list().find((s) => s.id === id), manager: () => holder.manager!, now: () => Date.now() })
  const chat = join(dir, 'chat-cwd')
  mkdirSync(chat, { recursive: true })
  const h = createHarness(profiles, accounts, { sessionLinks: links, chatFolder: () => chat })
  holder.manager = h.manager
  const serve = createRemoteServe({ manager: () => h.manager, targets: () => undefined })
  return { ...h, serve }
}
type H = ReturnType<typeof setup>

const settle = async (): Promise<void> => {
  for (let i = 0; i < 6; i++) await flush()
}
const runOf = (h: H, id: string) => h.runs.find((r) => r.options.sessionId === id || r.options.resume === id)!
const userMessages = (h: H, id: string) => h.events(id).flatMap((e) => (e.type === 'user_message' ? [e] : []))
async function idleSession(h: H, title: string): Promise<SessionSummary> {
  const s = await h.manager.start({ profileId: 'p1', projectPath: '/tmp/project', firstMessage: title })
  runOf(h, s.id).emit(resultSuccess(s.id))
  await settle()
  return s
}
const sendPayload = (id: string, message: unknown = 'hello there') => ({ id, senderId: SENDER, senderTitle: 'Sender', message })

describe('peek', () => {
  it('a Done session answers that it is marked done', async () => {
    const h = setup()
    const s = await idleSession(h, 'Done one')
    await h.manager.markDone(s.id)
    expect(await h.serve('Laptop', 'peek', { id: s.id })).toEqual({ text: 'That session is marked done. Ask the user to reopen it.', isError: true })
  })

  it('an idle folder session gives its title and folder', async () => {
    const h = setup()
    const s = await idleSession(h, 'Receiver')
    expect(await h.serve('Laptop', 'peek', { id: s.id })).toEqual({ id: s.id, title: 'Receiver', accountLabel: 'Test-Alpha', provider: 'Claude', projectPath: '/tmp/project' })
  })

  it('an unknown session and a payload without an id answer that it no longer exists', async () => {
    const h = setup()
    const gone = { text: 'That session no longer exists in Dozer.', isError: true }
    expect(await h.serve('Laptop', 'peek', { id: SENDER })).toEqual(gone)
    expect(await h.serve('Laptop', 'peek', null)).toEqual(gone)
  })
})

describe('send', () => {
  it('an idle session starts a turn with the computer in the header, and answers Sent to', async () => {
    const h = setup()
    const s = await idleSession(h, 'Receiver')
    expect(await h.serve('Laptop', 'send', sendPayload(s.id))).toEqual({
      text: `Sent to "Receiver": ${sessionLinkOf(s.id)}. It was idle and started a turn. You get a message when that turn ends. You can read it with read_session.`,
      isError: false
    })
    const last = userMessages(h, s.id).at(-1)!
    expect(last.from).toEqual({ direction: 'peer', sessionId: SENDER, title: 'Sender', computer: 'Laptop' })
    expect(last.text).toBe(`${nestedHeader({ direction: 'peer', sessionId: SENDER, title: 'Sender', computer: 'Laptop' })}\nhello there`)
    expect(h.requests(s.id)).toHaveLength(0) // no card here: the card was the sender's
  })

  it('a token in the message and in the sender title is masked again here', async () => {
    const h = setup()
    const s = await idleSession(h, 'Receiver')
    const secret = `sk-ant-oat01-${'a'.repeat(40)}`
    await h.serve('Laptop', 'send', { ...sendPayload(s.id, `use ${secret}`), senderTitle: `T ${secret}` })
    expect(userMessages(h, s.id).at(-1)!.text).not.toContain(secret)
  })

  it('a message out of bounds and a sender id that is no session id are refused', async () => {
    const h = setup()
    const s = await idleSession(h, 'Receiver')
    for (const message of ['', '  ', 'x'.repeat(20_001), 5]) {
      expect(await h.serve('Laptop', 'send', sendPayload(s.id, message))).toEqual({ text: 'Give a message of 1 to 20000 characters.', isError: true })
    }
    expect(await h.serve('Laptop', 'send', { ...sendPayload(s.id), senderId: 'x" dozer://session/y' })).toEqual({ text: 'That sender is not a session.', isError: true })
    expect(userMessages(h, s.id)).toHaveLength(1)
  })
})

describe('list', () => {
  it('lists every open folder session, with no relation', async () => {
    const h = setup()
    const s = await idleSession(h, 'Receiver')
    const out = (await h.serve('Laptop', 'list', {})) as { text: string; isError: boolean }
    expect(out.isError).toBe(false)
    expect(out.text).toContain(`"Receiver" ${sessionLinkOf(s.id)}`)
    expect(out.text).not.toContain('nested under')
  })

  it('a method of a later part answers Not available yet.', async () => {
    const h = setup()
    expect(await h.serve('Laptop', 'spaces', {})).toEqual({ text: 'Not available yet.', isError: true })
  })
})
