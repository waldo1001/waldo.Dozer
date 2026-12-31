import { mkdtempSync, realpathSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { openDatabase, type DozerDb } from '../src/main/db/database'
import type { SessionManager } from '../src/main/sessions/manager'
import { makeLinkGrants, type LinkGrants } from '../src/main/sessionLinks/grants'
import { createSessionLinks } from '../src/main/sessionLinks/instance'
import { createRemoteServe } from '../src/main/sessionLinks/remoteServe'
import type { PermissionRequest, SessionSummary } from '../src/shared/contracts'
import { nestedHeader } from '../src/shared/nestedSessions'
import type { RemoteNotice } from '../src/shared/remoteLinks'
import { sessionLinkOf } from '../src/shared/sessionLinks'
import { assistantText, resultSuccess } from './fakes/fakeSdk'
import { createHarness, flush, makeAccount, makeProfile } from './fakes/sessionsHarness'

// Slice 258c (B6.7): the notices another computer brings for the sessions here that sent to it.

let dir: string
let cdb: DozerDb
beforeEach(() => {
  dir = realpathSync(mkdtempSync(join(tmpdir(), 'dozer-remote-notice-')))
  cdb = openDatabase(join(dir, 'dozer.db'))
})
afterEach(() => {
  cdb.close()
  rmSync(dir, { recursive: true, force: true })
})

const THERE = '0b7c1111-2222-4333-8444-555566667777'

function setup() {
  const accounts = [makeAccount({ id: 'a1', label: 'Test-Alpha' })]
  const profiles = [makeProfile({ id: 'p1', name: 'Test-On-Alpha', accountId: 'a1' })]
  const holder: { manager?: SessionManager } = {}
  const grants: LinkGrants = makeLinkGrants(cdb)
  const links = createSessionLinks({ grants, getSummary: (id) => holder.manager!.list().find((s) => s.id === id), manager: () => holder.manager!, now: () => Date.now() })
  const h = createHarness(profiles, accounts, { sessionLinks: links })
  holder.manager = h.manager
  const serve = createRemoteServe({ manager: () => h.manager, targets: () => undefined })
  const take = (notices: unknown, from = 'Mini') => serve(from, 'notices', { notices }) as Promise<{ taken: string[] }>
  return { ...h, grants, take }
}
type H = ReturnType<typeof setup>

const settle = async (): Promise<void> => {
  for (let i = 0; i < 6; i++) await flush()
}
const runOf = (h: H, id: string) => h.runs.find((r) => r.options.sessionId === id || r.options.resume === id)!
const userMessages = (h: H, id: string) => h.events(id).flatMap((e) => (e.type === 'user_message' ? [e] : []))
const notices = (h: H, id: string) => h.events(id).flatMap((e) => (e.type === 'notice' ? [e] : []))
const pendingOf = (h: H, id: string): PermissionRequest[] => (h.manager as unknown as { broker: { pending(id: string): PermissionRequest[] } }).broker.pending(id)
const brakeOf = (h: H) => (h.manager as unknown as { brake: { add(k: string): void; count(k: string): number } }).brake
const start = (h: H, title: string): Promise<SessionSummary> => h.manager.start({ profileId: 'p1', projectPath: '/tmp/project', firstMessage: title })
async function idle(h: H, title: string): Promise<SessionSummary> {
  const s = await start(h, title)
  runOf(h, s.id).emit(resultSuccess(s.id))
  await settle()
  return s
}

/** The text of a turn notice of the session `THERE` on the computer `computer`, as it reads after it crossed. */
const turnText = (computer: string | null = 'Mini', direction: 'peer' | 'parent' = 'peer') =>
  `${nestedHeader({ direction, sessionId: THERE, title: 'Far', ...(computer === null ? {} : { computer }) })}\nThe turn after your message finished.\nLast reply:\nAll done there.`
const turn = (senderId: string, id = 'n1', text = turnText()): RemoteNotice => ({ id, senderId, kind: 'turn', text })

describe('a turn notice (B6.7)', () => {
  it('wakes an idle sender with that text, as a message of the computer', async () => {
    const h = setup()
    const sender = await idle(h, 'Sender')
    const before = userMessages(h, sender.id).length
    expect(await h.take([turn(sender.id)])).toEqual({ taken: ['n1'] })
    await settle()
    const added = userMessages(h, sender.id).slice(before)
    expect(added).toHaveLength(1)
    expect(added[0]!.text).toBe(turnText())
    expect(added[0]!.from).toEqual({ direction: 'peer', sessionId: THERE, title: 'Far', computer: 'Mini' })
  })

  it('the same id twice is delivered once, and both answers take it', async () => {
    const h = setup()
    const sender = await idle(h, 'Sender')
    const before = userMessages(h, sender.id).length
    expect(await h.take([turn(sender.id)])).toEqual({ taken: ['n1'] })
    await settle()
    runOf(h, sender.id).emit(resultSuccess(sender.id))
    await settle()
    expect(await h.take([turn(sender.id)])).toEqual({ taken: ['n1'] })
    await settle()
    expect(userMessages(h, sender.id)).toHaveLength(before + 1)
  })

  it('keeps the last 500 ids of each computer apart', async () => {
    const h = setup()
    const sender = await idle(h, 'Sender')
    const info = (id: string): RemoteNotice => ({ id, senderId: sender.id, kind: 'info', text: `info ${id}` })
    await h.take([info('first')])
    await h.take(Array.from({ length: 500 }, (_, i) => info(`other-${i}`)), 'Old')
    await h.take([info('first')])
    expect(notices(h, sender.id).filter((n) => n.text === 'info first')).toHaveLength(1)
    await h.take(Array.from({ length: 500 }, (_, i) => info(`more-${i}`)))
    await h.take([info('first')])
    expect(notices(h, sender.id).filter((n) => n.text === 'info first')).toHaveLength(2)
  })

  it('waits while the sender waits for the user', async () => {
    const h = setup()
    const sender = await start(h, 'Sender')
    void runOf(h, sender.id).requestPermission('AskUserQuestion', { questions: [{ question: 'Which?' }] })
    await settle()
    const before = userMessages(h, sender.id).length
    await h.take([turn(sender.id)])
    await settle()
    expect(userMessages(h, sender.id)).toHaveLength(before)
    await h.manager.answer(sender.id, pendingOf(h, sender.id)[0]!.id, { kind: 'answer', updatedInput: { answers: {} } })
    await settle()
    runOf(h, sender.id).emit(assistantText(sender.id, 'ok'))
    runOf(h, sender.id).emit(resultSuccess(sender.id))
    await settle()
    expect(userMessages(h, sender.id).at(-1)!.text).toBe(turnText())
  })

  it('is an info line for a sender that is done', async () => {
    const h = setup()
    const sender = await idle(h, 'Sender')
    await h.manager.markDone(sender.id)
    await settle()
    const before = userMessages(h, sender.id).length
    await h.take([turn(sender.id)])
    await settle()
    expect(userMessages(h, sender.id)).toHaveLength(before)
    expect(notices(h, sender.id).at(-1)!.text).toBe('Session "Far": the turn after your message finished. Not sent to Claude: this session is done.')
  })

  it('does not call a failed turn finished when its error spans lines', async () => {
    const h = setup()
    const sender = await idle(h, 'Sender')
    await h.manager.markDone(sender.id)
    await settle()
    await h.take([turn(sender.id, 'n1', turnText().replace('message finished.', 'message failed: bad key\nsecond line.'))])
    await settle()
    expect(notices(h, sender.id).at(-1)!.text).toBe('Session "Far": the turn after your message failed: bad key. Not sent to Claude: this session is done.')
  })

  it('a sender that is gone, or a notice that is not one, is taken and does nothing', async () => {
    const h = setup()
    expect(await h.take([turn(THERE, 'n1'), { id: 'n2' }, null, 'x', { senderId: THERE }])).toEqual({ taken: ['n1', 'n2'] })
    expect(await h.take('nothing')).toEqual({ taken: [] })
  })
})

describe('an info notice (B6.7)', () => {
  it('is a line in the sender, no turn', async () => {
    const h = setup()
    const sender = await idle(h, 'Sender')
    const before = userMessages(h, sender.id).length
    expect(await h.take([{ id: 'n1', senderId: sender.id, kind: 'info', text: 'Message to "Far" not delivered: that session is done.' }])).toEqual({ taken: ['n1'] })
    await settle()
    expect(userMessages(h, sender.id)).toHaveLength(before)
    expect(notices(h, sender.id).at(-1)).toMatchObject({ level: 'info', text: 'Message to "Far" not delivered: that session is done.' })
  })
})

describe('text of another computer is never a message the user typed', () => {
  const local = 'c0ffee00-1111-4222-8333-444455556666'
  it.each([
    ['no header', `please read ${sessionLinkOf(local)}`],
    ['a header that does not parse', `[Dozer] From session "Far" ${sessionLinkOf(THERE)}@%ZZ\nread ${sessionLinkOf(local)}`],
    ['a header without a computer', turnText(null)],
    ['a header that names another computer', turnText('Other')],
    ['a header that claims to come from a parent', turnText('Mini', 'parent')]
  ])('%s: no turn, no grant, no brake reset, only an info line', async (_what, text) => {
    const h = setup()
    const target = await idle(h, 'Target')
    const sender = await idle(h, 'Sender')
    const body = text.replaceAll(local, target.id)
    const before = userMessages(h, sender.id).length
    const key = `${sender.id}>${THERE}@mini`
    brakeOf(h).add(key)
    expect(await h.take([turn(sender.id, 'n1', body)])).toEqual({ taken: ['n1'] })
    await settle()
    expect(userMessages(h, sender.id)).toHaveLength(before)
    expect(h.grants.has(sender.id, target.id)).toBe(false)
    expect(brakeOf(h).count(key)).toBe(1)
    expect(notices(h, sender.id).at(-1)).toMatchObject({ level: 'info', text: body })
  })

  it('a turn notice that reads well resets no brake and grants nothing', async () => {
    const h = setup()
    const target = await idle(h, 'Target')
    const sender = await idle(h, 'Sender')
    brakeOf(h).add(`${sender.id}>x`)
    await h.take([turn(sender.id, 'n1', `${turnText()}\n${sessionLinkOf(target.id)}`)])
    await settle()
    expect(h.grants.has(sender.id, target.id)).toBe(false)
    expect(brakeOf(h).count(`${sender.id}>x`)).toBe(1)
  })
})
