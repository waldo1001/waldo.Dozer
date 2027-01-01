import { mkdirSync, mkdtempSync, realpathSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { openDatabase, type DozerDb } from '../src/main/db/database'
import type { SessionManager } from '../src/main/sessions/manager'
import { makeLinkGrants } from '../src/main/sessionLinks/grants'
import { createSessionLinks } from '../src/main/sessionLinks/instance'
import { createRemoteServe } from '../src/main/sessionLinks/remoteServe'
import { LinkService, type LinkServiceDeps } from '../src/main/sessionLinks/service'
import type { ChatEvent, SessionSummary } from '../src/shared/contracts'
import { nestedHeader } from '../src/shared/nestedSessions'
import type { LinkMethod, RemoteLinksPort } from '../src/shared/remoteLinks'
import { sessionLinkOf } from '../src/shared/sessionLinks'
import { resultSuccess } from './fakes/fakeSdk'
import { createHarness, flush, makeAccount, makeProfile } from './fakes/sessionsHarness'

// Slice 258d (B7): read_session on another computer, the grant by a typed link, and the serving side of `links:read`.

const THERE = '0b7c1111-2222-4333-8444-555566667777'
const LOCAL = '0b5c1d2e-3f40-4a51-8b62-73c4d5e6f708'
const LINK = `${sessionLinkOf(THERE)}@Mini`
const NO_ACCESS = "This session has no access to that session. Only links the user typed or pasted into this session's own messages count. Ask the user to paste the link here."
const GONE = 'That session no longer exists in Dozer.'
const COLLIDES = 'That link names a session on another computer, but its id is also a session on this computer, so it cannot be read there.'
const PEEK = { id: THERE, title: 'Receiver', accountLabel: 'Test-Gamma', provider: 'Codex', projectPath: '/Users/x/proj' }

function unit(opts: { granted?: boolean; read?: boolean; answer?: boolean; local?: string[] } = {}) {
  const pairs = new Set(opts.granted ? [`reader>${THERE}`] : [])
  const answers: Partial<Record<LinkMethod, unknown>> = { read: { text: 'the other content', isError: false }, peek: PEEK }
  const call = vi.fn(async (_name: string, method: LinkMethod, _payload: unknown): Promise<unknown> => answers[method])
  const askRead = vi.fn(async (..._args: unknown[]) => opts.answer ?? true)
  const activity = { read: vi.fn(), waitStart: vi.fn(), waitEnd: vi.fn() }
  const local = new Set(opts.local ?? [])
  const deps: LinkServiceDeps = {
    grants: { has: (r: string, t: string) => pairs.has(`${r}>${t}`) } as never,
    subject: () => undefined,
    chain: (id) => [id],
    loadEvents: async () => [],
    readerBusy: () => true,
    now: () => 0,
    sleep: async () => undefined,
    askRead,
    sessionRead: () => opts.read === true,
    activity: activity as never,
    remote: { find: (name) => (name.toLowerCase() === 'mini' ? 'Mini' : null), call, isLocal: (id) => local.has(id) }
  }
  return { service: new LinkService(deps), call, askRead, answers, activity }
}

describe('read of a session on another computer (B7.1, B7.3)', () => {
  it('without a grant answers the no access text and calls nothing', async () => {
    const u = unit()
    expect(await u.service.read('reader', { link: LINK })).toEqual({ text: NO_ACCESS, isError: true })
    expect(u.call).not.toHaveBeenCalled()
    expect(u.askRead).not.toHaveBeenCalled()
  })

  it('with a grant returns the text of the other computer; the Agents view is told nothing', async () => {
    const u = unit({ granted: true })
    expect(await u.service.read('reader', { link: LINK, before: 7 })).toEqual({ text: 'the other content', isError: false })
    expect(u.call).toHaveBeenCalledWith('Mini', 'read', { id: THERE, before: 7 })
    expect(u.activity.read).not.toHaveBeenCalled()
  })

  it('a computer that is not connected is refused by name', async () => {
    const u = unit({ granted: true })
    expect(await u.service.read('reader', { link: `${sessionLinkOf(THERE)}@Nope` })).toEqual({
      text: 'No computer called "Nope" is connected. Call list_sessions to see the connected computers.',
      isError: true
    })
    expect(u.call).not.toHaveBeenCalled()
  })

  it('an id that is also a session here is refused before the access check: no card, no call', async () => {
    const u = unit({ local: [LOCAL], granted: true })
    const link = `${sessionLinkOf(LOCAL)}@Mini`
    expect(await u.service.read('reader', { link }, { readAsk: true })).toEqual({ text: COLLIDES, isError: true })
    expect(await u.service.read('reader', { link })).toEqual({ text: COLLIDES, isError: true })
    expect(u.askRead).not.toHaveBeenCalled()
    expect(u.call).not.toHaveBeenCalled()
  })

  it('a readAsk reader peeks, gets a card that names the computer, then reads', async () => {
    const u = unit()
    expect(await u.service.read('reader', { link: LINK }, { readAsk: true })).toEqual({ text: 'the other content', isError: false })
    expect(u.askRead).toHaveBeenCalledWith('reader', THERE, undefined, { title: 'Receiver', computer: 'Mini', accountLabel: 'Test-Gamma', provider: 'Codex' })
    expect(u.call.mock.calls.map((c) => c[1])).toEqual(['peek', 'read'])
    expect(u.call.mock.calls[0]![2]).toEqual({ id: THERE, read: true })
  })

  it('a session read allowed before counts, without a peek or a card', async () => {
    const u = unit({ read: true })
    expect((await u.service.read('reader', { link: LINK }, { readAsk: true })).isError).toBe(false)
    expect(u.askRead).not.toHaveBeenCalled()
    expect(u.call.mock.calls.map((c) => c[1])).toEqual(['read'])
  })

  it('Deny reads nothing', async () => {
    const u = unit({ answer: false })
    expect(await u.service.read('reader', { link: LINK }, { readAsk: true })).toEqual({ text: 'The user did not allow reading that session.', isError: true })
    expect(u.call.mock.calls.map((c) => c[1])).toEqual(['peek'])
  })

  it('a peek refusal answers that it is gone, an unreadable peek says so, a failed peek gives its error; none raises a card', async () => {
    const u = unit()
    u.answers.peek = { text: 'That session is marked done. Ask the user to reopen it.', isError: true }
    expect(await u.service.read('reader', { link: LINK }, { readAsk: true })).toEqual({ text: GONE, isError: true })
    u.answers.peek = { ...PEEK, accountLabel: 5 }
    expect(await u.service.read('reader', { link: LINK }, { readAsk: true })).toEqual({ text: 'The answer could not be read.', isError: true })
    u.call.mockRejectedValueOnce(new Error('Mini did not answer.'))
    expect(await u.service.read('reader', { link: LINK }, { readAsk: true })).toEqual({ text: 'Mini did not answer.', isError: true })
    expect(u.askRead).not.toHaveBeenCalled()
  })

  it('a peek that answers another id than the one asked cannot be read and raises no card (decision 2823)', async () => {
    const u = unit()
    for (const id of [LOCAL, undefined, 5]) {
      u.answers.peek = { ...PEEK, id }
      expect(await u.service.read('reader', { link: LINK }, { readAsk: true })).toEqual({ text: 'The answer could not be read.', isError: true })
    }
    expect(u.askRead).not.toHaveBeenCalled()
    expect(u.call.mock.calls.map((c) => c[1])).toEqual(['peek', 'peek', 'peek'])
  })

  it('a Stop while the peek runs raises no card; a Stop while the read runs returns nothing of it', async () => {
    const u = unit()
    const peeking = new AbortController()
    u.call.mockImplementationOnce(() => new Promise(() => undefined))
    const first = u.service.read('reader', { link: LINK }, { readAsk: true }, peeking.signal)
    peeking.abort()
    expect(await first).toEqual({ text: 'Read cancelled.', isError: true })
    expect(u.askRead).not.toHaveBeenCalled()

    const g = unit({ granted: true })
    const reading = new AbortController()
    g.call.mockImplementationOnce(() => new Promise(() => undefined))
    const second = g.service.read('reader', { link: LINK }, {}, reading.signal)
    reading.abort()
    expect(await second).toEqual({ text: 'Read cancelled.', isError: true })
  })

  it('two cursors are refused without a call; an error reply, a malformed one and one over the limit are errors', async () => {
    const u = unit({ granted: true })
    expect(await u.service.read('reader', { link: LINK, before: 1, after: 2 })).toEqual({ text: 'Use only one of before, after and entry.', isError: true })
    expect(u.call).not.toHaveBeenCalled()
    u.answers.read = { text: GONE, isError: true }
    expect(await u.service.read('reader', { link: LINK })).toEqual({ text: GONE, isError: true })
    u.answers.read = { text: 9 }
    expect(await u.service.read('reader', { link: LINK })).toEqual({ text: 'The answer could not be read.', isError: true })
    u.answers.read = { text: 'x'.repeat(500_001), isError: false }
    expect(await u.service.read('reader', { link: LINK })).toEqual({ text: 'The answer is too large.', isError: true })
  })
})

let dir: string
let cdb: DozerDb
beforeEach(() => {
  dir = realpathSync(mkdtempSync(join(tmpdir(), 'dozer-remote-read-')))
  cdb = openDatabase(join(dir, 'dozer.db'))
})
afterEach(() => {
  cdb.close()
  rmSync(dir, { recursive: true, force: true })
})

function real() {
  const accounts = [makeAccount({ id: 'a1', label: 'Test-Alpha' }), makeAccount({ id: 'a2', label: 'Test-Beta' })]
  const profiles = [makeProfile({ id: 'p1', name: 'Test-On-Alpha', accountId: 'a1' })]
  const holder: { manager?: SessionManager } = {}
  const grants = makeLinkGrants(cdb)
  const links = createSessionLinks({ grants, getSummary: (id) => holder.manager!.list().find((s) => s.id === id), manager: () => holder.manager!, now: () => Date.now() })
  const call = vi.fn(async (_name: string, _method: LinkMethod, _payload: unknown): Promise<unknown> => ({ text: 'the other content', isError: false }))
  const port: RemoteLinksPort = {
    computers: () => [
      { name: 'Mini', connected: true, note: null },
      { name: 'Old Mac', connected: false, note: null }
    ],
    find: (name) => (name.toLowerCase() === 'mini' ? 'Mini' : null),
    call,
    onUp: () => () => undefined
  }
  const chat = join(dir, 'chat-cwd')
  mkdirSync(chat, { recursive: true })
  const h = createHarness(profiles, accounts, { sessionLinks: links, chatFolder: () => chat, remoteLinks: port, remoteLinksOn: () => false })
  holder.manager = h.manager
  return { ...h, grants, links, call }
}
type H = ReturnType<typeof real>
const settle = async (): Promise<void> => {
  for (let i = 0; i < 6; i++) await flush()
}
const runOf = (h: H, id: string) => h.runs.find((r) => r.options.sessionId === id || r.options.resume === id)!
async function idleSession(h: H, firstMessage: string): Promise<SessionSummary> {
  const s = await h.manager.start({ profileId: 'p1', projectPath: '/tmp/project', firstMessage })
  runOf(h, s.id).emit(resultSuccess(s.id))
  await settle()
  return s
}
const notices = (h: H, id: string): string[] => h.events(id).flatMap((e: ChatEvent) => (e.type === 'notice' ? [e.text] : []))

describe('a typed link with a computer (B7.2)', () => {
  it('adds the grant, without a notice', async () => {
    const h = real()
    const s = await idleSession(h, `look at ${LINK} please`)
    expect(h.grants.has(s.id, THERE)).toBe(true)
    expect(notices(h, s.id)).toEqual([])
    expect(await h.links.service!.read(s.id, { link: LINK })).toEqual({ text: 'the other content', isError: false })
  })

  it('also for a Remote hosts entry that is not connected, and not for a computer nobody knows', async () => {
    const h = real()
    const s = await idleSession(h, `${sessionLinkOf(THERE)}@Old%20Mac and ${sessionLinkOf(LOCAL)}@Nowhere`)
    expect(h.grants.has(s.id, THERE)).toBe(true)
    expect(h.grants.has(s.id, LOCAL)).toBe(false)
  })

  it('never for an id that is a session here', async () => {
    const h = real()
    const target = await idleSession(h, 'Target')
    const s = await idleSession(h, `${sessionLinkOf(target.id)}@Mini`)
    expect(h.grants.has(s.id, target.id)).toBe(false)
  })

  it('counts as the earlier send: with the switch off, the turn notice of that session runs (decision 2822)', async () => {
    const h = real()
    const s = await idleSession(h, `ask ${LINK}`)
    const text = `${nestedHeader({ direction: 'peer', sessionId: THERE, title: 'Receiver', computer: 'Mini' })}\nThe turn after your message finished.`
    const before = h.events(s.id).filter((e) => e.type === 'user_message').length
    h.manager.takeRemoteNotices('Mini', [{ id: 'n1', senderId: s.id, kind: 'turn', text }])
    await settle()
    expect(h.events(s.id).filter((e) => e.type === 'user_message')).toHaveLength(before + 1)
  })
})

describe('the read card for another computer', () => {
  it('names the computer, cleans what the other computer sent, and an Allow is remembered', async () => {
    const h = real()
    const s = await h.manager.start({ profileId: 'p1', projectPath: '/tmp/project', firstMessage: 'Reader' }) // a card needs a running turn
    const token = `sk-ant-oat01-${'a'.repeat(40)}`
    const asked = h.manager.askReadAccess(s.id, THERE, undefined, { title: `T\u202e ${token}\u2028two`, computer: 'Mini', accountLabel: 'Test\u2066-Gamma', provider: 'Codex' })
    await settle()
    const request = h.requests(s.id).at(-1)!
    const input = request.input as { link: string; title: string; computer: string }
    expect(input.link).toBe(LINK)
    expect(input.computer).toBe('Mini')
    expect(input.title).not.toContain(token)
    expect(input.title).not.toMatch(/[\u202e\u2028]/)
    expect(request.decisionReason).toBe(`Reads "${input.title}" on Mini, on Test-Gamma (Codex). What it reads goes to this chat's subscription. Allow lets this chat read that session until the chat is Done.`)
    await h.manager.answer(s.id, request.id, { kind: 'allow_once' })
    expect(await asked).toBe(true)
    expect(h.manager.hasSessionRead(s.id, THERE)).toBe(true)
  })
})

describe('serving links:read', () => {
  const serveOf = (h: H) => createRemoteServe({ manager: () => h.manager, targets: () => undefined })

  it('reads a session of this computer and asks no other one', async () => {
    const h = real()
    const s = await idleSession(h, `Served and ${LINK}`)
    const out = (await serveOf(h)('Laptop', 'read', { id: s.id })) as { text: string; isError: boolean }
    expect(out.isError).toBe(false)
    expect(out.text).toContain(`Link: ${sessionLinkOf(s.id)}`)
    expect(out.text).toContain('Served and')
    expect(h.call).not.toHaveBeenCalled()
  })

  it('an unknown session, one that is not a Dozer session and a payload without an id are gone', async () => {
    const h = real()
    const serve = serveOf(h)
    const gone = { text: GONE, isError: true }
    expect(await serve('Laptop', 'read', { id: THERE })).toEqual(gone)
    expect(await serve('Laptop', 'read', null)).toEqual(gone)
    h.repository.upsert({ ...(await idleSession(h, 'x')), id: LOCAL, origin: 'external' })
    expect(await serve('Laptop', 'read', { id: LOCAL })).toEqual(gone)
  })

  it('passes the cursors that are whole numbers and ignores other types', async () => {
    const h = real()
    const s = await idleSession(h, 'Served')
    const serve = serveOf(h)
    expect(await serve('Laptop', 'read', { id: s.id, entry: 99 })).toEqual({ text: 'There is no entry 99 in that session.', isError: true })
    expect(((await serve('Laptop', 'read', { id: s.id, entry: '99', before: {} })) as { isError: boolean }).isError).toBe(false)
  })
})

// Decision of waldo, 2026-12-31 ("Fix both now"): the peek before a read card names exactly the session that will be read.
describe('the peek for a read (B4.1, B7.1)', () => {
  const serveOf = (h: H) => createRemoteServe({ manager: () => h.manager, targets: () => undefined })
  const CHAIN = 'aaaaaaaa-1111-4222-8333-444455556666'

  async function continued(h: H) {
    const original = await idleSession(h, 'Original work')
    h.repository.upsert({ ...original, id: CHAIN, title: 'The continuation', accountId: 'a2', continuedFromId: original.id })
    return original
  }
  async function doneSession(h: H) {
    const s = await idleSession(h, 'Finished work')
    await h.manager.markDone(s.id)
    return s
  }
  async function chat(h: H) {
    const s = await h.manager.startChat({ accountId: 'a1', firstMessage: 'A plain question' })
    runOf(h, s.id).emit(resultSuccess(s.id))
    await settle()
    return s
  }
  /** An Assistant on the other computer: its link service calls the serving side of this harness. */
  function asker(h: H) {
    const serve = serveOf(h)
    const askRead = vi.fn(async (..._args: unknown[]) => true)
    const service = new LinkService({
      grants: { has: () => false } as never,
      subject: () => undefined,
      chain: (id) => [id],
      loadEvents: async () => [],
      readerBusy: () => true,
      now: () => 0,
      sleep: async () => undefined,
      askRead,
      remote: { find: () => 'Mini', call: (_name, method, payload) => serve('Laptop', method, payload), isLocal: () => false }
    })
    const read = (id: string) => service.read('assistant', { link: `${sessionLinkOf(id)}@Mini` }, { readAsk: true })
    return { read, askRead }
  }

  it('a continued session gives the card and the content of the original', async () => {
    const h = real()
    const original = await continued(h)
    const a = asker(h)
    const out = await a.read(original.id)
    expect(a.askRead.mock.calls[0]![3]).toEqual({ title: 'Original work', computer: 'Mini', accountLabel: 'Test-Alpha', provider: 'Claude' })
    expect(out.text).toContain('Session: "Original work"')
    expect(out.isError).toBe(false)
  })

  it('a Done session and a plain chat get a card and are read after Allow', async () => {
    const h = real()
    for (const s of [await doneSession(h), await chat(h)]) {
      const a = asker(h)
      const out = await a.read(s.id)
      expect(a.askRead).toHaveBeenCalledTimes(1)
      expect(out.isError).toBe(false)
      expect(out.text).toContain(`Link: ${sessionLinkOf(s.id)}`)
    }
  })

  it('a token in the title is masked; an unknown and a not-Dozer session are gone', async () => {
    const h = real()
    const serve = serveOf(h)
    const s = await idleSession(h, 'x')
    const token = `sk-ant-oat01-${'a'.repeat(40)}`
    h.repository.upsert({ ...s, id: CHAIN, title: `key ${token}` })
    const out = (await serve('Laptop', 'peek', { id: CHAIN, read: true })) as { id: string; title: string }
    expect(out.id).toBe(CHAIN)
    expect(out.title).not.toContain(token)
    const gone = { text: GONE, isError: true }
    expect(await serve('Laptop', 'peek', { id: THERE, read: true })).toEqual(gone)
    h.repository.upsert({ ...s, id: LOCAL, origin: 'external' })
    expect(await serve('Laptop', 'peek', { id: LOCAL, read: true })).toEqual(gone)
  })

  it('a peek for a send still follows the continuation and refuses a Done session and a chat, also with a read that is not true', async () => {
    const h = real()
    const original = await continued(h)
    const done = await doneSession(h)
    const plain = await chat(h)
    const serve = serveOf(h)
    for (const read of [undefined, false, 'true', 1]) {
      const peek = (id: string) => serve('Laptop', 'peek', read === undefined ? { id } : { id, read })
      expect(await peek(original.id)).toMatchObject({ id: CHAIN, title: 'The continuation', accountLabel: 'Test-Beta' })
      expect(await peek(done.id)).toEqual({ text: 'That session is marked done. Ask the user to reopen it.', isError: true })
      expect(await peek(plain.id)).toEqual({ text: 'That session is a plain chat. Messages go only to sessions in a folder.', isError: true })
    }
  })
})

// Decision of waldo, 2026-12-31 ("Keep it, no notice"): the prompt of a schedule is approved on its card.
describe('a link with a computer in a scheduled prompt (B7.2)', () => {
  it('gives each run read access, without a notice', async () => {
    const h = real()
    const schedule = { id: 'sch1', name: 'Nightly', cron: '0 3 * * *', profileId: 'p1', projectPath: '/tmp/project', permissionMode: 'default', model: null, prompt: `check ${LINK}` }
    for (const slot of [new Date('2026-11-05T03:00:00Z'), new Date('2026-11-06T03:00:00Z')]) {
      const run = await h.manager.startScheduledRun(schedule as never, null, slot)
      expect(h.grants.has(run.id, THERE)).toBe(true)
      expect(notices(h, run.id)).toEqual([])
    }
  })
})
