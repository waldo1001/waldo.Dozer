import type { McpSdkServerConfigWithInstance } from '@anthropic-ai/claude-agent-sdk'
import { mkdirSync, mkdtempSync, realpathSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { TargetDeps } from '../src/main/assistant/targets'
import { openDatabase, type DozerDb } from '../src/main/db/database'
import { createLinkServer, createRemoteLinks } from '../src/main/remote/linkCalls'
import type { SessionManager } from '../src/main/sessions/manager'
import { makeLinkGrants, type LinkGrants } from '../src/main/sessionLinks/grants'
import { createSessionLinks } from '../src/main/sessionLinks/instance'
import { createRemoteServe } from '../src/main/sessionLinks/remoteServe'
import type { SessionSummary, Space } from '../src/shared/contracts'
import type { RemoteLinksPort } from '../src/shared/remoteLinks'
import { sessionLinkOf } from '../src/shared/sessionLinks'
import { assistantText, resultSuccess } from './fakes/fakeSdk'
import { createHarness, flush, makeAccount, makeProfile } from './fakes/sessionsHarness'

// Slice 258e (B8.2, B8.3, B8.5 to B8.7): what this computer answers when another one lists, starts and marks done.

let dir: string
let cdb: DozerDb
let spaceB: string
beforeEach(() => {
  dir = realpathSync(mkdtempSync(join(tmpdir(), 'dozer-serve-start-')))
  cdb = openDatabase(join(dir, 'dozer.db'))
  spaceB = join(dir, 'space-b')
  mkdirSync(spaceB)
})
afterEach(() => {
  cdb.close()
  rmSync(dir, { recursive: true, force: true })
})

const STARTER = '0b7c1111-2222-4333-8444-555566667777'
const OTHER = '0b7c9999-2222-4333-8444-555566667777'
const NOT_STARTED = 'This session did not start that session. It can mark done only the nested and linked sessions it started.'
const ASSISTANT = { type: 'sdk', name: 'dozer-assistant', instance: {} } as unknown as McpSdkServerConfigWithInstance

const space = (path: string, name: string, hidden = false): Space => ({ path, name, lastActivityAt: '2026-12-15T10:00:00.000Z', lastProfileId: null, defaultProfileId: 'p1', active: [], done: [], historyCount: 0, hidden })

function setup(remoteLinks?: RemoteLinksPort) {
  const accounts = [makeAccount({ id: 'a1', label: 'Test-Alpha' })]
  const profiles = [makeProfile({ id: 'p1', name: 'Test-On-Alpha', accountId: 'a1' })]
  const spaces = [space(spaceB, 'space-b'), space(join(dir, 'gone'), 'hidden-one', true)]
  const targets: TargetDeps = { spaces: () => spaces, profiles: () => profiles, getAccount: (id) => accounts.find((a) => a.id === id), isDirectory: (p) => p === spaceB }
  const holder: { manager?: SessionManager } = {}
  const grants: LinkGrants = makeLinkGrants(cdb)
  const links = createSessionLinks({ grants, getSummary: (id) => holder.manager!.list().find((s) => s.id === id), manager: () => holder.manager!, now: () => Date.now() })
  const chat = join(dir, 'chat-cwd')
  mkdirSync(chat, { recursive: true })
  const h = createHarness(profiles, accounts, { sessionLinks: links, chatFolder: () => chat, assistant: { serverFor: () => ASSISTANT, targets: () => targets }, ...(remoteLinks ? { remoteLinks } : {}) })
  holder.manager = h.manager
  const serve = createRemoteServe({ manager: () => h.manager, targets: () => targets })
  const call = <T = { text: string; isError: boolean; id?: string }>(method: string, payload: unknown): Promise<T> => serve('Laptop', method, payload) as Promise<T>
  return { ...h, grants, serve, call }
}
type H = ReturnType<typeof setup>

const settle = async (): Promise<void> => {
  for (let i = 0; i < 6; i++) await flush()
}
const runOf = (h: H, id: string) => h.runs.find((r) => r.options.sessionId === id || r.options.resume === id)!
const get = (h: H, id: string): SessionSummary => h.manager.list().find((s) => s.id === id)!
const userMessages = (h: H, id: string) => h.events(id).flatMap((e) => (e.type === 'user_message' ? [e] : []))
const notices = (h: H, id: string) => h.events(id).flatMap((e) => (e.type === 'notice' ? [e.text] : []))
const startInput = (over: Record<string, unknown> = {}) => ({ starterId: STARTER, starterTitle: 'Main task', title: 'Remote one', prompt: 'hello there', space: spaceB, profile: 'Test-On-Alpha', accountLabel: 'Test-Alpha', mode: 'default', ...over })
async function finishTurn(h: H, id: string): Promise<void> {
  runOf(h, id).emit(assistantText(id, 'ok'))
  runOf(h, id).emit(resultSuccess(id))
  await settle()
}
async function started(h: H, over: Record<string, unknown> = {}): Promise<string> {
  const out = await h.call('start', startInput(over))
  await settle()
  expect(out.isError).toBe(false)
  return out.id!
}

describe('spaces, profiles, target', () => {
  it('spaces answers the text and the rows of the same spaces; hidden ones are left out', async () => {
    const h = setup()
    expect(await h.call('spaces', {})).toEqual({ text: `1. space-b | ${spaceB} | profile: Test-On-Alpha (Test-Alpha)`, isError: false, rows: [{ name: 'space-b', path: spaceB, profile: 'Test-On-Alpha' }] })
    expect(await h.call('profiles', {})).toEqual({ text: 'Test-On-Alpha | account: Test-Alpha', isError: false })
  })

  it('target resolves space and profile, and refuses with the local texts', async () => {
    const h = setup()
    expect(await h.call('target', { space: spaceB })).toEqual({ ok: true, space: { name: 'space-b', path: spaceB }, profile: 'Test-On-Alpha', accountLabel: 'Test-Alpha' })
    expect(await h.call('target', { space: join(dir, 'gone') })).toEqual({ ok: false, error: "That folder is not one of the user's spaces. Call list_spaces and use a path from it." })
    expect(await h.call('target', { space: spaceB, profile: 'Nobody' })).toEqual({ ok: false, error: 'No Claude profile is named "Nobody". Call list_profiles.' })
  })
})

describe('start (B8.6)', () => {
  it('starts a session with a peer header from that computer, linked to the starter, in default mode', async () => {
    const h = setup()
    const out = await h.call('start', startInput())
    await settle()
    const id = out.id!
    expect(out).toEqual({ text: `Started linked session "Remote one": ${sessionLinkOf(id)}, in space-b. It runs on its own; read it with read_session, or wait for it with wait_for_session if you need its result.`, isError: false, id })
    expect(get(h, id).linkedFromSessionId).toBe(STARTER)
    expect(get(h, id).title).toBe('Remote one')
    const first = userMessages(h, id)[0]!
    expect(first.from).toEqual({ direction: 'peer', sessionId: STARTER, title: 'Main task', computer: 'Laptop' })
    expect(first.text).toBe(`[Dozer] From session "Main task" ${sessionLinkOf(STARTER)}@Laptop\nhello there`)
    expect(runOf(h, id).options.permissionMode).toBe('default')
  })

  it('mode auto only for mode: auto', async () => {
    const h = setup()
    expect(runOf(h, await started(h, { mode: 'auto' })).options.permissionMode).toBe('auto')
    for (const mode of ['bypassPermissions', 'acceptEdits', 'plan', 5, undefined]) {
      expect(runOf(h, await started(h, { mode })).options.permissionMode).toBe('default')
    }
  })

  it('links in the prompt give the new session no read access', async () => {
    const h = setup()
    const target = await h.manager.start({ profileId: 'p1', projectPath: spaceB, firstMessage: 'private' })
    const id = await started(h, { prompt: `read ${sessionLinkOf(target.id)}` })
    expect(h.grants.has(id, target.id)).toBe(false)
  })

  it('refuses what it cannot start: space, profile, title, prompt, sender, account', async () => {
    const h = setup()
    const here = await h.manager.start({ profileId: 'p1', projectPath: spaceB, firstMessage: 'local' })
    const before = h.manager.list().length
    const cases: Array<[Record<string, unknown>, string]> = [
      [{ space: '/nowhere' }, "That folder is not one of the user's spaces. Call list_spaces and use a path from it."],
      [{ space: join(dir, 'gone') }, "That folder is not one of the user's spaces. Call list_spaces and use a path from it."],
      [{ profile: 'Nobody' }, 'No Claude profile is named "Nobody". Call list_profiles.'],
      [{ title: '  ' }, 'Give a title of 1 to 80 characters.'],
      [{ title: 'x'.repeat(81) }, 'Give a title of 1 to 80 characters.'],
      [{ prompt: ' ' }, 'Give the task as a prompt of 1 to 20000 characters.'],
      [{ prompt: 'x'.repeat(20_001) }, 'Give the task as a prompt of 1 to 20000 characters.'],
      [{ starterId: 'x" dozer://session/y' }, 'That sender is not a session.'],
      [{ starterId: here.id }, 'That sender is not a session.'],
      [{ accountLabel: 'Test-Other' }, 'The profile changed while the card was open. Call list_profiles and try again.']
    ]
    for (const [over, text] of cases) expect(await h.call('start', startInput(over))).toEqual({ text, isError: true })
    await settle()
    expect(h.manager.list()).toHaveLength(before)
  })

  it('masks the title, prompt and starter title; a title is one line', async () => {
    const h = setup()
    const secret = `sk-ant-oat01-${'a'.repeat(40)}`
    const id = await started(h, { title: 'a\u2028b', prompt: `use ${secret}`, starterTitle: `T ${secret}\nx` })
    expect(get(h, id).title).toBe('a b')
    const first = userMessages(h, id)[0]!
    expect(first.text).not.toContain(secret)
    expect(first.from?.computer).toBe('Laptop')
  })

  it('with the switch off nothing is started', async () => {
    const h = setup()
    const answer = createLinkServer({ nameOf: () => 'Laptop', enabled: () => false, serve: h.serve })
    for (const method of ['spaces', 'profiles', 'target', 'start', 'countStarted', 'markDone']) {
      expect(await answer('client:1', method, startInput())).toEqual({ off: true })
    }
    expect(h.manager.list()).toHaveLength(0)
  })
})

describe('the limit of working sessions from other computers (B8.9, decision 2830)', () => {
  const FULL = 'This computer already runs 10 sessions started from other computers. Try again when one of them has finished.'
  const many = async (h: H, n: number): Promise<string[]> => {
    const ids: string[] = []
    for (let i = 0; i < n; i++) ids.push(await started(h, { starterId: i % 2 === 0 ? STARTER : OTHER }))
    return ids
  }

  it('with 10 working, start answers the refusal and creates nothing; a finished one frees a place', async () => {
    const h = setup()
    const ids = await many(h, 10)
    const before = h.manager.list().length
    const runs = h.runs.length
    expect(await h.call('start', startInput())).toEqual({ text: FULL, isError: true })
    expect(h.manager.list()).toHaveLength(before)
    expect(h.runs).toHaveLength(runs)
    await finishTurn(h, ids[0]!)
    expect((await h.call('start', startInput())).isError).toBe(false)
  })

  it('two starts at 9 let one through', async () => {
    const h = setup()
    await many(h, 9)
    const both = await Promise.all([h.call('start', startInput()), h.call('start', startInput())])
    expect(both.map((o) => o.isError).sort()).toEqual([false, true])
    expect(both.find((o) => o.isError)!.text).toBe(FULL)
  })

  it('a session waiting for the user and a session linked from one here do not count', async () => {
    const h = setup()
    const ids = await many(h, 10)
    void runOf(h, ids[0]!).options.canUseTool!('Bash', { command: 'ls' }, { signal: new AbortController().signal, suggestions: [] } as never)
    await settle()
    expect(get(h, ids[0]!).status).toBe('waiting')
    const parent = await h.manager.start({ profileId: 'p1', projectPath: spaceB, firstMessage: 'parent' })
    const linked = h.manager.startLinked(parent.id, { title: 'Linked', prompt: 'p', space: spaceB })
    await settle()
    await h.manager.answer(parent.id, h.requests(parent.id).at(-1)!.id, { kind: 'allow_once' })
    expect((await linked).isError).toBe(false)
    await settle()
    expect((await h.call('start', startInput())).isError).toBe(false)
    expect((await h.call('start', startInput())).isError).toBe(true)
  })

  it('a start of a scheduled run counts as any other', async () => {
    const h = setup()
    await many(h, 9)
    // The asking computer leaves its own cap out for a scheduled run; this one cannot tell and counts it.
    await started(h, { starterTitle: 'Nightly run' })
    expect(await h.call('start', startInput())).toEqual({ text: FULL, isError: true })
  })

  it('a start that fails gives its place back', async () => {
    const h = setup()
    await many(h, 9)
    const launch = vi.spyOn(h.client, 'start').mockImplementationOnce(() => {
      throw new Error('boom')
    })
    expect((await h.call('start', startInput())).text).toContain('boom')
    launch.mockRestore()
    expect((await h.call('start', startInput())).isError).toBe(false)
  })

  it('countStarted takes up to 500 starters', async () => {
    const h = setup()
    await started(h)
    const ids = Array.from({ length: 400 }, (_, i) => `0b7c0000-2222-4333-8444-${String(i).padStart(12, '0')}`)
    expect(await h.call('countStarted', { starterIds: [...ids, STARTER] })).toEqual({ count: 1 })
  })
})

describe('countStarted (B8.5)', () => {
  it('counts the sessions of those starters that are not Done', async () => {
    const h = setup()
    const first = await started(h)
    await started(h)
    await started(h, { starterId: OTHER })
    expect(await h.call('countStarted', { starterIds: [STARTER] })).toEqual({ count: 2 })
    await finishTurn(h, first)
    await h.manager.markDone(first)
    expect(await h.call('countStarted', { starterIds: [STARTER] })).toEqual({ count: 1 })
    expect(await h.call('countStarted', { starterIds: [STARTER, OTHER] })).toEqual({ count: 2 })
    expect(await h.call('countStarted', { starterIds: 'x' })).toEqual({ count: 0 })
  })
})

describe('markDone (B8.7)', () => {
  it('marks a session this starter started, with the info line naming the computer', async () => {
    const h = setup()
    const id = await started(h)
    await finishTurn(h, id)
    const out = await h.call('markDone', { id, starterIds: [STARTER], starterTitle: 'Main task' })
    expect(out).toEqual({ text: 'Marked done: "Remote one".', isError: false })
    expect(get(h, id).status).toBe('done')
    expect(notices(h, id)).toContain(`Marked done by "Main task" on Laptop (${sessionLinkOf(STARTER)}@Laptop).`)
  })

  it('a session it did not start answers the did not start text; a working one is refused', async () => {
    const h = setup()
    const id = await started(h)
    expect((await h.call('markDone', { id, starterIds: [STARTER], starterTitle: 'M' })).text).toContain('That session is working.')
    await finishTurn(h, id)
    for (const starterIds of [[OTHER], [], 'x', [5]]) {
      expect(await h.call('markDone', { id, starterIds, starterTitle: 'M' })).toEqual({ text: NOT_STARTED, isError: true })
    }
    expect(get(h, id).status).not.toBe('done')
  })

  it('a starter id that is a session here marks nothing: no local child and no local linked session', async () => {
    const h = setup()
    const parent = await h.manager.start({ profileId: 'p1', projectPath: spaceB, firstMessage: 'parent' })
    const childPromise = h.manager.startNested(parent.id, { title: 'Nested', prompt: 'p' })
    await settle()
    const request = h.requests(parent.id).at(-1)!
    await h.manager.answer(parent.id, request.id, { kind: 'allow_once' })
    await childPromise
    await settle()
    const child = h.manager.list().find((s) => s.parentSessionId === parent.id)!
    await finishTurn(h, child.id)
    const plain = await h.manager.start({ profileId: 'p1', projectPath: spaceB, firstMessage: 'plain' })
    await finishTurn(h, plain.id)
    // A linked session this computer started itself: the one a remote `countStarted` or `markDone` must never reach.
    const linkedPromise = h.manager.startLinked(parent.id, { title: 'Linked', prompt: 'p', space: spaceB })
    await settle()
    await h.manager.answer(parent.id, h.requests(parent.id).at(-1)!.id, { kind: 'allow_once' })
    expect((await linkedPromise).isError).toBe(false)
    await settle()
    const linked = h.manager.list().find((s) => s.linkedFromSessionId === parent.id)!
    await finishTurn(h, linked.id)
    expect(await h.call('countStarted', { starterIds: [parent.id] })).toEqual({ count: 0 })
    expect(await h.call('markDone', { id: linked.id, starterIds: [parent.id], starterTitle: 'M' })).toEqual({ text: NOT_STARTED, isError: true })
    expect(await h.call('markDone', { id: child.id, starterIds: [parent.id], starterTitle: 'M' })).toEqual({ text: NOT_STARTED, isError: true })
    expect((await h.call('markDone', { id: plain.id, starterIds: [STARTER], starterTitle: 'M' })).text).toBe(NOT_STARTED)
    for (const id of [linked.id, child.id, plain.id]) expect(get(h, id).status).not.toBe('done')
  })

  it('an unknown session is gone', async () => {
    const h = setup()
    expect(await h.call('markDone', { id: OTHER, starterIds: [STARTER], starterTitle: 'M' })).toEqual({ text: 'That session no longer exists in Dozer.', isError: true })
  })
})

describe('two computers over the link calls (B3.5, B8)', () => {
  it('a start, its count and its Done cross: each side reads the other by its own name', async () => {
    const mini = setup()
    const serveMini = createLinkServer({ nameOf: () => 'Laptop', enabled: () => true, serve: mini.serve })
    const port = createRemoteLinks({
      sources: () => [{ key: 'entry:m', kind: 'entry', name: 'Mini', announced: 'Mini', since: 1 }],
      entries: () => [{ id: 'm', name: 'Mini' }],
      send: async (key, method, payload) => JSON.parse(JSON.stringify(await serveMini(key, method, payload))) as unknown,
      setTimer: () => () => undefined
    })
    const laptop = setup(port)
    const starter = await laptop.manager.start({ profileId: 'p1', projectPath: '/tmp/project', firstMessage: 'Laptop task' })
    const promise = laptop.manager.startLinkedRemote(starter.id, { title: 'Over there', prompt: `see ${sessionLinkOf(starter.id)}`, space: spaceB, computer: 'Mini' })
    await settle()
    await laptop.manager.answer(starter.id, laptop.requests(starter.id).at(-1)!.id, { kind: 'allow_once' })
    const out = await promise
    await settle()
    const made = mini.manager.list().find((s) => s.linkedFromSessionId === starter.id)!
    expect(out).toEqual({ text: `Started linked session "Over there": ${sessionLinkOf(made.id)}@Mini, in space-b. It runs on its own; read it with read_session, or wait for it with wait_for_session if you need its result. It runs on Mini.`, isError: false })
    expect(userMessages(mini, made.id)[0]!.text).toBe(`[Dozer] From session "Laptop task" ${sessionLinkOf(starter.id)}@Laptop\nsee ${sessionLinkOf(starter.id)}@Laptop`)
    expect(laptop.grants.has(starter.id, made.id)).toBe(true)
    expect(await port.call('Mini', 'countStarted', { starterIds: [starter.id] })).toEqual({ count: 1 })
    await finishTurn(mini, made.id)
    expect(await laptop.manager.markStartedDoneRemote(starter.id, 'Mini', made.id)).toEqual({ text: 'Marked done: "Over there".', isError: false })
    expect(get(mini, made.id).status).toBe('done')
    expect(notices(mini, made.id)).toContain(`Marked done by "Laptop task" on Laptop (${sessionLinkOf(starter.id)}@Laptop).`)
  })
})
