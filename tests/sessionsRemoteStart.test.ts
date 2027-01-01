import type { McpSdkServerConfigWithInstance } from '@anthropic-ai/claude-agent-sdk'
import { mkdirSync, mkdtempSync, realpathSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { TargetDeps } from '../src/main/assistant/targets'
import { openDatabase, type DozerDb } from '../src/main/db/database'
import { LOCAL_COUNT_WAIT_MS, type SessionManager } from '../src/main/sessions/manager'
import { switchOffText } from '../src/main/remote/linkCalls'
import { makeLinkGrants, type LinkGrants } from '../src/main/sessionLinks/grants'
import { createSessionLinks } from '../src/main/sessionLinks/instance'
import { LINK_SERVER, linkHandlersOf } from '../src/main/sessionLinks/server'
import type { Account, PermissionRequest, SessionSummary, Space } from '../src/shared/contracts'
import type { LinkMethod, RemoteLinksPort } from '../src/shared/remoteLinks'
import { sessionLinkOf } from '../src/shared/sessionLinks'
import { createHarness, flush, makeAccount, makeProfile } from './fakes/sessionsHarness'

// Slice 258e (B8): start_session, list_spaces, list_profiles and mark_session_done towards another computer, over a fake RemoteLinksPort.

let dir: string
let cdb: DozerDb
let spaceB: string
beforeEach(() => {
  dir = realpathSync(mkdtempSync(join(tmpdir(), 'dozer-remote-start-')))
  cdb = openDatabase(join(dir, 'dozer.db'))
  spaceB = join(dir, 'space-b')
  mkdirSync(spaceB)
})
afterEach(() => {
  cdb.close()
  rmSync(dir, { recursive: true, force: true })
})

const THERE = '0b7c1111-2222-4333-8444-555566667777'
const CAP_TEXT = 'This session already has 5 open nested or linked sessions. Ask the user to mark one Done first.'
const STOPPED_TEXT = 'The session was not started: it was stopped.'
const TARGET = { ok: true, space: { name: 'web', path: '/Users/x/web' }, profile: 'Test-On-Gamma', accountLabel: 'Test-Gamma' }
const STARTED = { text: `Started linked session "Remote one": ${sessionLinkOf(THERE)}@Mini, in web. It runs on its own; read it with read_session, or wait for it with wait_for_session if you need its result.`, isError: false, id: THERE }
const ASSISTANT = { type: 'sdk', name: 'dozer-assistant', instance: {} } as unknown as McpSdkServerConfigWithInstance

const space = (path: string, name: string): Space => ({ path, name, lastActivityAt: '2026-12-15T10:00:00.000Z', lastProfileId: null, defaultProfileId: 'p1', active: [], done: [], historyCount: 0, hidden: false })

function setup(account: Partial<Account> = {}) {
  const accounts = [makeAccount({ id: 'a1', label: 'Test-Alpha', ...account })]
  const profiles = [makeProfile({ id: 'p1', name: 'Test-On-Alpha', accountId: 'a1' })]
  const targets: TargetDeps = { spaces: () => [space(spaceB, 'space-b')], profiles: () => profiles, getAccount: (id) => accounts.find((a) => a.id === id), isDirectory: () => true }
  const holder: { manager?: SessionManager } = {}
  const grants: LinkGrants = makeLinkGrants(cdb)
  const links = createSessionLinks({ grants, getSummary: (id) => holder.manager!.list().find((s) => s.id === id), manager: () => holder.manager!, now: () => Date.now() })
  const answers: Partial<Record<LinkMethod, unknown>> = { target: TARGET, countStarted: { count: 0 }, start: STARTED }
  const call = vi.fn(async (_name: string, method: LinkMethod, _payload: unknown): Promise<unknown> => answers[method])
  const computers = [{ name: 'Mini', connected: true, note: null }, { name: 'Old', connected: false, note: null }]
  const port: RemoteLinksPort = {
    computers: () => computers,
    find: (name) => (name.toLowerCase() === 'mini' ? 'Mini' : null),
    call,
    onUp: () => () => undefined
  }
  const chat = join(dir, 'chat-cwd')
  mkdirSync(chat, { recursive: true })
  const h = createHarness(profiles, accounts, { sessionLinks: links, chatFolder: () => chat, remoteLinks: port, assistant: { serverFor: () => ASSISTANT, targets: () => targets } })
  holder.manager = h.manager
  return { ...h, grants, call, answers, computers }
}
type H = ReturnType<typeof setup>

const settle = async (): Promise<void> => {
  for (let i = 0; i < 8; i++) await flush()
}
const runOf = (h: H, id: string) => h.runs.find((r) => r.options.sessionId === id || r.options.resume === id)!
const handlersOf = (h: H, id: string) => linkHandlersOf(runOf(h, id).options.mcpServers?.[LINK_SERVER])!
const methods = (h: H): LinkMethod[] => h.call.mock.calls.map((c) => c[1])
const starter = (h: H, title = 'Main task'): Promise<SessionSummary> => h.manager.start({ profileId: 'p1', projectPath: '/tmp/project', firstMessage: title })
const resolved = (h: H, id: string) => h.events(id).filter((e) => e.type === 'permission_resolved')

const INPUT = { title: 'Remote one', prompt: 'hello there', space: '/Users/x/web', computer: 'Mini' }
async function ask(h: H, starterId: string, over: Record<string, unknown> = {}, signal?: AbortSignal) {
  const before = h.requests(starterId).length
  const promise = handlersOf(h, starterId).start!({ ...INPUT, ...over }, signal)
  await settle()
  const cards = h.requests(starterId)
  const request: PermissionRequest | undefined = cards.length > before ? cards.at(-1) : undefined
  return { promise, request }
}
async function allowed(h: H, starterId: string, over: Record<string, unknown> = {}, kind: 'allow_once' | 'allow_session' = 'allow_once') {
  const { promise, request } = await ask(h, starterId, over)
  if (request && !request.autoAllowed) await h.manager.answer(starterId, request.id, { kind })
  return { out: await promise, request }
}

describe('start_session with a computer (B8.1, B8.3, B8.4)', () => {
  it('without a space answers the text of B8.1 and calls nothing', async () => {
    const h = setup()
    const s = await starter(h)
    const out = await handlersOf(h, s.id).start!({ title: 'T', prompt: 'p', computer: 'Mini' })
    expect(out).toEqual({ text: 'Give a space with the computer. Call list_spaces with that computer.', isError: true })
    expect(methods(h)).toEqual([])
  })

  it('shows a card naming computer, profile, account, folder and mode; Allow calls target, countStarted, start and grants read', async () => {
    const h = setup()
    const s = await starter(h)
    const { promise, request } = await ask(h, s.id, { profile: 'Test-On-Gamma' })
    expect(request!.toolName).toBe('mcp__dozer-links__start_session')
    expect(request!.input).toEqual({ title: 'Remote one', space: '/Users/x/web', profile: 'Test-On-Gamma', prompt: 'hello there', computer: 'Mini' })
    expect(request!.decisionReason).toBe('Starts the linked session "Remote one" on Mini, on the profile Test-On-Gamma (Test-Gamma), in /Users/x/web, in default mode. It runs on that computer and that subscription, and this session may read it afterwards.')
    expect(request!.offersSession).toBe(true)
    expect(methods(h)).toEqual(['target', 'countStarted'])
    await h.manager.answer(s.id, request!.id, { kind: 'allow_once' })
    const out = await promise
    expect(methods(h)).toEqual(['target', 'countStarted', 'countStarted', 'start'])
    expect(h.call.mock.calls[0]![2]).toEqual({ space: '/Users/x/web', profile: 'Test-On-Gamma' })
    expect(h.call.mock.calls[1]![2]).toEqual({ starterIds: [s.id] })
    expect(h.call.mock.calls.at(-1)![2]).toEqual({ starterId: s.id, starterTitle: 'Main task', title: 'Remote one', prompt: 'hello there', space: '/Users/x/web', profile: 'Test-On-Gamma', accountLabel: 'Test-Gamma', mode: 'default' })
    expect(out).toEqual({ text: `${STARTED.text} It runs on Mini.`, isError: false })
    expect(h.grants.has(s.id, THERE)).toBe(true)
  })

  it('a computer that is not connected refuses with the text of B3.9', async () => {
    const h = setup()
    const s = await starter(h)
    const out = await handlersOf(h, s.id).start!({ ...INPUT, computer: 'Nope' })
    expect(out).toEqual({ text: 'No computer called "Nope" is connected. Call list_sessions to see the connected computers.', isError: true })
    expect(methods(h)).toEqual([])
  })

  it('a refusal of the target is the result and shows no card', async () => {
    const h = setup()
    const s = await starter(h)
    h.answers.target = { ok: false, error: 'That folder no longer exists.' }
    const { promise, request } = await ask(h, s.id)
    expect(request).toBeUndefined()
    expect(await promise).toEqual({ text: 'That folder no longer exists.', isError: true })
    expect(methods(h)).toEqual(['target'])
  })

  it('an answer whose folder or profile cannot be shown as it is, is refused', async () => {
    const h = setup()
    const s = await starter(h)
    for (const bad of [
      { ...TARGET, space: { name: 'web', path: '/a\u202eweb' } },
      { ...TARGET, space: { name: 'web', path: '/a\nweb' } },
      { ...TARGET, space: { name: 'web', path: `/${'a'.repeat(1001)}` } },
      { ...TARGET, profile: 'Test\u2028Two' },
      { ...TARGET, profile: 5 },
      { ok: true }
    ]) {
      h.answers.target = bad
      const { promise, request } = await ask(h, s.id)
      expect(request).toBeUndefined()
      expect(await promise).toEqual({ text: 'The answer could not be read.', isError: true })
    }
  })

  it('Deny starts nothing', async () => {
    const h = setup()
    const s = await starter(h)
    const { promise, request } = await ask(h, s.id)
    await h.manager.answer(s.id, request!.id, { kind: 'deny' })
    expect(await promise).toEqual({ text: 'The user did not allow this linked session.', isError: true })
    expect(methods(h)).not.toContain('start')
  })

  it('the account switch skips the card whatever the account there; the session grant does too', async () => {
    const h = setup({ nestWithoutAsking: true })
    const s = await starter(h)
    const { out, request } = await allowed(h, s.id)
    expect(request!.autoAllowed).toBe('account')
    expect(out.isError).toBe(false)

    const g = setup()
    const t = await starter(g)
    const first = await allowed(g, t.id, {}, 'allow_session')
    expect(first.request!.autoAllowed).toBeUndefined()
    const second = await allowed(g, t.id)
    expect(second.request!.autoAllowed).toBe('session')
  })

  it('an Auto starter passes Auto on, read again after the card', async () => {
    const h = setup()
    const s = await h.manager.start({ profileId: 'p1', projectPath: '/tmp/project', firstMessage: 'Main task', permissionMode: 'auto' })
    const { promise, request } = await ask(h, s.id)
    expect(request!.decisionReason).toContain('in auto mode')
    await h.manager.answer(s.id, request!.id, { kind: 'allow_once' })
    await promise
    expect((h.call.mock.calls.at(-1)![2] as { mode: string }).mode).toBe('auto')
  })

  it('a starter that never got Auto starts in default', async () => {
    const h = setup()
    const s = await starter(h)
    await allowed(h, s.id)
    expect((h.call.mock.calls.at(-1)![2] as { mode: string }).mode).toBe('default')
  })

  it('a token in the prompt is masked on the card and on the wire', async () => {
    const h = setup()
    const s = await starter(h)
    const token = `sk-ant-oat01-${'a'.repeat(40)}`
    const { request } = await allowed(h, s.id, { prompt: `use ${token}` })
    expect(JSON.stringify(request!.input)).not.toContain(token)
    expect(JSON.stringify(h.call.mock.calls.at(-1)![2])).not.toContain(token)
  })

  it('an id of a session here is never granted; the result is still told', async () => {
    const h = setup()
    const s = await starter(h)
    const other = await starter(h, 'Other')
    h.answers.start = { ...STARTED, id: other.id }
    const { out } = await allowed(h, s.id)
    expect(out.isError).toBe(false)
    expect(h.grants.has(s.id, other.id)).toBe(false)
  })

  it('a refusal or a failed start there grants nothing', async () => {
    const h = setup()
    const s = await starter(h)
    h.answers.start = { text: 'That folder no longer exists.', isError: true }
    expect((await allowed(h, s.id)).out).toEqual({ text: 'That folder no longer exists.', isError: true })
    expect(h.grants.has(s.id, THERE)).toBe(false)
  })

  const MAYBE = 'It may still have started there: call list_sessions before you try again.'
  const failingStart = (h: H, error: string): void => {
    h.call.mockImplementation(async (_n, method) => {
      if (method === 'start') throw new Error(error)
      return h.answers[method]
    })
  }

  it('says it may have started only when the outcome is unknown: no answer, a connection lost after the call left', async () => {
    for (const error of ['Mini did not answer.', 'The connection to Mini was lost.', 'Not connected to Mini.', 'The answer is too large.']) {
      const h = setup({ nestWithoutAsking: true })
      const s = await starter(h)
      failingStart(h, error)
      expect((await allowed(h, s.id)).out).toEqual({ text: `${error} ${MAYBE}`, isError: true })
      expect(h.grants.has(s.id, THERE)).toBe(false)
    }
    const h = setup({ nestWithoutAsking: true })
    const s = await starter(h)
    h.answers.start = { nothing: 'readable' }
    expect((await allowed(h, s.id)).out).toEqual({ text: `The answer could not be read. ${MAYBE}`, isError: true })
  })

  it('says nothing of that where nothing can have started: switch off, not connected, a refusal there', async () => {
    for (const error of [
      'No computer called "Mini" is connected. Call list_sessions to see the connected computers.',
      switchOffText('Mini'),
      'The connection was lost.',
      'The request is too large.',
      'Not available from another computer.'
    ]) {
      const h = setup({ nestWithoutAsking: true })
      const s = await starter(h)
      failingStart(h, error)
      expect((await allowed(h, s.id)).out).toEqual({ text: error, isError: true })
    }
  })

  it('a Stop while links:start runs does not take the start back: it is told and granted', async () => {
    const h = setup({ nestWithoutAsking: true })
    const s = await starter(h)
    const stop = new AbortController()
    h.call.mockImplementation(async (_n, m) => {
      if (m === 'start') stop.abort()
      return h.answers[m]
    })
    const { promise } = await ask(h, s.id, {}, stop.signal)
    expect(await promise).toEqual({ text: `${STARTED.text} It runs on Mini.`, isError: false })
    expect(h.grants.has(s.id, THERE)).toBe(true)
  })
})

describe('Stop (B8.3)', () => {
  for (const [when, method] of [
    ['the target', 'target'],
    ['the count', 'countStarted']
  ] as const) {
    it(`while ${when} runs: nothing is started, logged or shown`, async () => {
      const h = setup({ nestWithoutAsking: true })
      const s = await starter(h)
      const stop = new AbortController()
      h.call.mockImplementation(async (_n, m) => {
        if (m === method) stop.abort()
        return h.answers[m]
      })
      const { promise, request } = await ask(h, s.id, {}, stop.signal)
      expect(request).toBeUndefined()
      expect(await promise).toEqual({ text: STOPPED_TEXT, isError: true })
      expect(resolved(h, s.id)).toHaveLength(0)
      expect(methods(h)).not.toContain('start')
    })
  }

  it('while the second count runs after the card: no start', async () => {
    const h = setup()
    const s = await starter(h)
    const stop = new AbortController()
    let counts = 0
    h.call.mockImplementation(async (_n, m) => {
      if (m === 'countStarted' && ++counts === 2) stop.abort()
      return h.answers[m]
    })
    const { promise, request } = await ask(h, s.id, {}, stop.signal)
    await h.manager.answer(s.id, request!.id, { kind: 'allow_once' })
    expect(await promise).toEqual({ text: STOPPED_TEXT, isError: true })
    expect(methods(h)).not.toContain('start')
  })
})

describe('the cap of 5 (B8.5)', () => {
  it('countStarted answering 5 refuses with the cap text and shows no card', async () => {
    const h = setup()
    const s = await starter(h)
    h.answers.countStarted = { count: 5 }
    const { promise, request } = await ask(h, s.id)
    expect(request).toBeUndefined()
    expect(await promise).toEqual({ text: CAP_TEXT, isError: true })
    expect(methods(h)).not.toContain('start')
  })

  it('sums every connected computer; a failed call or a strange count is 0', async () => {
    const h = setup({ nestWithoutAsking: true })
    h.computers.push({ name: 'Third', connected: true, note: null })
    const s = await starter(h)
    h.call.mockImplementation(async (name, method) => {
      if (method !== 'countStarted') return h.answers[method]
      return { count: name === 'Mini' ? 3 : 2 }
    })
    expect((await allowed(h, s.id)).out).toEqual({ text: CAP_TEXT, isError: true })
    for (const strange of [async () => { throw new Error('x') }, async () => ({ count: -9 }), async () => ({ count: '9' }), async () => null]) {
      h.call.mockImplementation(async (_name, method) => (method === 'countStarted' ? strange() : h.answers[method]))
      expect((await allowed(h, s.id)).out.isError).toBe(false)
    }
  })

  it('a session started on another computer counts for a local linked and nested start too', async () => {
    const h = setup({ nestWithoutAsking: true })
    const s = await starter(h)
    h.answers.countStarted = { count: 5 }
    expect(await h.manager.startLinked(s.id, { title: 'Local', prompt: 'p', space: spaceB })).toEqual({ text: CAP_TEXT, isError: true })
    expect(await h.manager.startNested(s.id, { title: 'Nested', prompt: 'p' })).toEqual({ text: CAP_TEXT, isError: true })
    expect(h.manager.list().filter((x) => x.linkedFromSessionId === s.id || x.parentSessionId === s.id)).toHaveLength(0)
  })

  it('a start on its way counts: a second one at 4 is refused', async () => {
    const h = setup({ nestWithoutAsking: true })
    const s = await starter(h)
    h.answers.countStarted = { count: 4 }
    let finish: (v: unknown) => void = () => undefined
    h.call.mockImplementation(async (_n, method) => (method === 'start' ? new Promise((done) => (finish = done)) : h.answers[method]))
    const first = await ask(h, s.id)
    const second = await ask(h, s.id)
    expect(await second.promise).toEqual({ text: CAP_TEXT, isError: true })
    finish(STARTED)
    expect((await first.promise).isError).toBe(false)
  })
})

describe('a computer that does not answer the count', () => {
  afterEach(() => {
    vi.useRealTimers()
  })
  const never = (h: H, late?: { answer?: (v: unknown) => void }): void => {
    h.call.mockImplementation(async (_n, method) =>
      method === 'countStarted'
        ? new Promise((done) => {
            if (late) late.answer = done
          })
        : h.answers[method]
    )
  }
  const counts = (h: H): number => methods(h).filter((m) => m === 'countStarted').length
  /** The three local starts: the nested one, the linked one, and their tool results. */
  const localStarts = [
    ['nested', (h: H, id: string, signal?: AbortSignal) => h.manager.startNested(id, { title: 'Nested', prompt: 'p' }, signal)],
    ['linked', (h: H, id: string, signal?: AbortSignal) => h.manager.startLinked(id, { title: 'Local', prompt: 'p', space: spaceB }, signal)]
  ] as const

  for (const [kind, begin] of localStarts) {
    it(`a ${kind} start shows its card after ${LOCAL_COUNT_WAIT_MS} ms, asks once, and a late answer changes nothing`, async () => {
      const h = setup()
      const s = await starter(h)
      const late: { answer?: (v: unknown) => void } = {}
      never(h, late)
      vi.useFakeTimers()
      const promise = begin(h, s.id)
      await vi.advanceTimersByTimeAsync(LOCAL_COUNT_WAIT_MS - 1)
      expect(h.requests(s.id)).toHaveLength(0)
      await vi.advanceTimersByTimeAsync(1)
      expect(h.requests(s.id)).toHaveLength(1)
      late.answer!({ count: 5 })
      await h.manager.answer(s.id, h.requests(s.id)[0]!.id, { kind: 'allow_once' })
      await vi.advanceTimersByTimeAsync(0)
      expect((await promise).isError).toBe(false)
      expect(counts(h)).toBe(1)
    })

    it(`Stop ends the wait of a ${kind} start at once`, async () => {
      const h = setup()
      const s = await starter(h)
      never(h)
      const stop = new AbortController()
      vi.useFakeTimers()
      const promise = begin(h, s.id, stop.signal)
      await vi.advanceTimersByTimeAsync(0)
      stop.abort()
      await vi.advanceTimersByTimeAsync(0)
      expect(await promise).toEqual({ text: STOPPED_TEXT, isError: true })
      expect(h.requests(s.id)).toHaveLength(0)
    })
  }

  it('the computers that do answer still count', async () => {
    const h = setup()
    h.computers.push({ name: 'Third', connected: true, note: null })
    const s = await starter(h)
    h.call.mockImplementation(async (name, method) => (name === 'Third' ? new Promise(() => undefined) : method === 'countStarted' ? { count: 5 } : h.answers[method]))
    vi.useFakeTimers()
    const promise = h.manager.startLinked(s.id, { title: 'Local', prompt: 'p', space: spaceB })
    await vi.advanceTimersByTimeAsync(LOCAL_COUNT_WAIT_MS)
    expect(await promise).toEqual({ text: CAP_TEXT, isError: true })
  })

  for (const method of ['target', 'countStarted'] as const) {
    it(`Stop ends a remote start that waits for ${method} at once; it has no short limit`, async () => {
      const h = setup()
      const s = await starter(h)
      h.call.mockImplementation(async (_n, m) => (m === method ? new Promise(() => undefined) : h.answers[m]))
      const stop = new AbortController()
      vi.useFakeTimers()
      let settled = false
      const promise = h.manager.startLinkedRemote(s.id, INPUT, stop.signal).finally(() => (settled = true))
      await vi.advanceTimersByTimeAsync(LOCAL_COUNT_WAIT_MS * 3)
      expect(settled).toBe(false)
      stop.abort()
      await vi.advanceTimersByTimeAsync(0)
      expect(await promise).toEqual({ text: STOPPED_TEXT, isError: true })
      expect(h.requests(s.id)).toHaveLength(0)
    })
  }
})

describe('three remote starts at once (B8.5)', () => {
  it('with 4 counted there and no card, one starts and two are refused', async () => {
    const h = setup({ nestWithoutAsking: true })
    const s = await starter(h)
    h.answers.countStarted = { count: 4 }
    const out = await Promise.all([1, 2, 3].map(() => h.manager.startLinkedRemote(s.id, INPUT)))
    expect(out.filter((o) => !o.isError)).toHaveLength(1)
    expect(out.filter((o) => o.text === CAP_TEXT)).toHaveLength(2)
    expect(methods(h).filter((m) => m === 'start')).toHaveLength(1)
  })

  it('with 2 counted there all three start, and no slot stays taken after a refusal, a Stop or a failure', async () => {
    const h = setup({ nestWithoutAsking: true })
    const s = await starter(h)
    h.answers.countStarted = { count: 2 }
    expect((await Promise.all([1, 2, 3].map(() => h.manager.startLinkedRemote(s.id, INPUT)))).filter((o) => !o.isError)).toHaveLength(3)

    h.answers.countStarted = { count: 4 }
    for (const ending of [
      async () => ({ text: 'No.', isError: true }),
      async () => {
        throw new Error('Mini did not answer.')
      },
      async () => null
    ]) {
      h.call.mockImplementation(async (_n, m) => (m === 'start' ? ending() : h.answers[m]))
      expect((await h.manager.startLinkedRemote(s.id, INPUT)).isError).toBe(true)
    }
    const stop = new AbortController()
    let asked = 0
    h.call.mockImplementation(async (_n, m) => {
      if (m === 'countStarted' && ++asked === 2) stop.abort()
      return h.answers[m]
    })
    expect(await h.manager.startLinkedRemote(s.id, INPUT, stop.signal)).toEqual({ text: STOPPED_TEXT, isError: true })
    h.call.mockImplementation(async (_n, m) => h.answers[m])
    expect((await h.manager.startLinkedRemote(s.id, INPUT)).isError).toBe(false)
  })
})

describe('list_spaces and list_profiles (B8.2)', () => {
  it('without computer the local list, and one line naming the connected computers', async () => {
    const h = setup()
    const s = await starter(h)
    const out = await handlersOf(h, s.id).listSpaces!()
    expect(out.text).toContain(spaceB)
    expect(out.text.endsWith('\nOther computers: Mini. Call list_spaces with computer to see theirs.')).toBe(true)
    expect((await handlersOf(h, s.id).listProfiles!()).text).toBe('Test-On-Alpha | account: Test-Alpha')
    expect(methods(h)).toEqual([])
  })

  it('with computer the answer of that computer', async () => {
    const h = setup()
    const s = await starter(h)
    h.answers.spaces = { text: '1. web | /Users/x/web | profile: none', isError: false, rows: [] }
    h.answers.profiles = { text: 'Test-On-Gamma | account: Test-Gamma', isError: false }
    expect(await handlersOf(h, s.id).listSpaces!({ computer: 'mini' })).toEqual({ text: '1. web | /Users/x/web | profile: none', isError: false })
    expect(await handlersOf(h, s.id).listProfiles!({ computer: 'Mini' })).toEqual({ text: 'Test-On-Gamma | account: Test-Gamma', isError: false })
    expect(h.call.mock.calls.map((c) => [c[0], c[1], c[2]])).toEqual([['Mini', 'spaces', {}], ['Mini', 'profiles', {}]])
    expect((await handlersOf(h, s.id).listSpaces!({ computer: 'Nope' })).text).toBe('No computer called "Nope" is connected. Call list_sessions to see the connected computers.')
    h.call.mockRejectedValueOnce(new Error('Mini did not answer.'))
    expect(await handlersOf(h, s.id).listSpaces!({ computer: 'Mini' })).toEqual({ text: 'Mini did not answer.', isError: true })
  })
})

describe('mark_session_done with a computer (B8.7)', () => {
  it('sends the chain of the caller and its title; the answer is the result', async () => {
    const h = setup()
    const s = await starter(h)
    h.answers.markDone = { text: 'Marked done: "Remote one".', isError: false }
    const out = await handlersOf(h, s.id).markDone!({ link: `${sessionLinkOf(THERE)}@Mini` })
    expect(out).toEqual({ text: 'Marked done: "Remote one".', isError: false })
    expect(h.call.mock.calls[0]![0]).toBe('Mini')
    expect(h.call.mock.calls[0]![2]).toEqual({ id: THERE, starterIds: [s.id], starterTitle: 'Main task' })
  })

  it('an unknown computer, a Stop and a failed call', async () => {
    const h = setup()
    const s = await starter(h)
    expect((await handlersOf(h, s.id).markDone!({ link: `${sessionLinkOf(THERE)}@Nope` })).text).toContain('No computer called "Nope"')
    const stop = new AbortController()
    stop.abort()
    expect((await handlersOf(h, s.id).markDone!({ link: `${sessionLinkOf(THERE)}@Mini` }, stop.signal)).isError).toBe(true)
    expect(methods(h)).toEqual([])
    h.call.mockRejectedValueOnce(new Error('Mini did not answer.'))
    expect(await handlersOf(h, s.id).markDone!({ link: `${sessionLinkOf(THERE)}@Mini` })).toEqual({ text: 'Mini did not answer.', isError: true })
  })
})

describe('the tools (B8.0, B8.8)', () => {
  it('start_session, list_spaces and list_profiles take computer', async () => {
    const h = setup()
    const s = await starter(h)
    const server = runOf(h, s.id).options.mcpServers![LINK_SERVER] as unknown as { instance: { _registeredTools: Record<string, { description: string; inputSchema: { shape: Record<string, unknown> } }> } }
    const tools = server.instance._registeredTools
    for (const name of ['start_session', 'list_spaces', 'list_profiles']) expect(Object.keys(tools[name]!.inputSchema.shape)).toContain('computer')
    expect(tools['start_session']!.description).toContain('With computer (a name from list_spaces) and space: a linked session on that computer.')
    expect(tools['list_spaces']!.description).toContain('With computer: those of that computer.')
    expect(tools['list_profiles']!.description).toContain('With computer: those of that computer.')
  })

  it("read_session passes the call's abort signal for every session", async () => {
    const h = setup()
    const s = await starter(h)
    h.grants.add(s.id, THERE, new Date().toISOString())
    h.call.mockImplementation(async () => new Promise(() => undefined))
    const stop = new AbortController()
    const pending = handlersOf(h, s.id).read({ link: `${sessionLinkOf(THERE)}@Mini` }, stop.signal)
    await settle()
    stop.abort()
    expect(await pending).toEqual({ text: 'Read cancelled.', isError: true })
  })
})
