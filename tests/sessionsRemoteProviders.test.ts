import { mkdirSync, mkdtempSync, realpathSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { TargetDeps } from '../src/main/assistant/targets'
import { createDevFakeCodex } from '../src/main/codex/devFakeCodex'
import { createDevFakeCopilot } from '../src/main/copilot/devFakeCopilot'
import { openDatabase, type DozerDb } from '../src/main/db/database'
import { makeLinkGrants } from '../src/main/sessionLinks/grants'
import { createSessionLinks } from '../src/main/sessionLinks/instance'
import { answerToolCall, linkInstruction, linkToolSpecs, type LinkToolDeps } from '../src/main/sessions/codex/linkTools'
import { copilotLinkTools, type CopilotLinks } from '../src/main/sessions/copilot/linkTools'
import { translateCopilotEvent } from '../src/main/sessions/copilot/translate'
import type { HandoverDeps, SessionManager } from '../src/main/sessions/manager'
import type { Account, PermissionRequest, SessionSummary, Space } from '../src/shared/contracts'
import { nestedHeader } from '../src/shared/nestedSessions'
import type { LinkMethod, RemoteLinksPort } from '../src/shared/remoteLinks'
import { sessionLinkOf, sessionRefOf } from '../src/shared/sessionLinks'
import { createFakeCodex } from './fakes/fakeCodex'
import { scriptThreads, type ThreadsHandle } from './fakes/fakeCodexThreads'
import { createFakeCopilotSessions, type FakeCopilotSessions } from './fakes/fakeCopilotSessions'
import { createHarness, flush, makeAccount, makeProfile } from './fakes/sessionsHarness'

// Slice 258f (B9): the link tools of a Codex and of a Copilot session towards another computer, over a fake RemoteLinksPort. Fakes only.

let dir: string
let cdb: DozerDb
beforeEach(() => {
  dir = realpathSync(mkdtempSync(join(tmpdir(), 'dozer-remote-providers-')))
  cdb = openDatabase(join(dir, 'dozer.db'))
})
afterEach(() => {
  cdb.close()
  rmSync(dir, { recursive: true, force: true })
})

async function until(condition: () => boolean, what: string): Promise<void> {
  for (let i = 0; i < 400; i++) {
    if (condition()) return
    await new Promise((resolve) => setTimeout(resolve, 5))
  }
  throw new Error(`Timed out waiting for ${what}`)
}

type Provider = 'codex' | 'copilot'
const THERE = '0b7c1111-2222-4333-8444-555566667777'
const THERE_LINK = sessionRefOf({ id: THERE, computer: 'Mini' })
const NOPE = 'No computer called "Nope" is connected. Call list_sessions to see the connected computers.'
const SPACE = '/Users/x/web'
const TARGET = { ok: true, space: { name: 'web', path: SPACE }, profile: 'Test-On-Gamma', accountLabel: 'Test-Gamma' }
const STARTED = { text: `Started linked session "Remote one": ${THERE_LINK}, in web.`, isError: false, id: THERE }
const PEEK = { id: THERE, title: 'There', accountLabel: 'Test-Gamma', provider: 'Claude', projectPath: SPACE }

const space = (path: string, name: string): Space => ({ path, name, lastActivityAt: '2026-12-15T10:00:00.000Z', lastProfileId: null, defaultProfileId: 'px', active: [], done: [], historyCount: 0, hidden: false })

interface SetupOptions {
  provider: Provider
  account?: Partial<Account>
  /** The smoke's dev fake in place of the scripted one. */
  dev?: boolean
}

function setup({ provider, account = {}, dev = false }: SetupOptions) {
  const accounts = [
    makeAccount({ id: 'x1', label: 'Test-Codex', configDir: '/tmp/dozer-test/accounts/x1/codex', provider: 'codex', ...(provider === 'codex' ? account : {}) }),
    makeAccount({ id: 'k1', label: 'Test-Copilot', configDir: '/tmp/dozer-test/accounts/k1/copilot', provider: 'copilot', lastAuthState: 'logged_in', ...(provider === 'copilot' ? account : {}) })
  ]
  const profiles = [makeProfile({ id: 'px', name: 'Test-On-Codex', accountId: 'x1' }), makeProfile({ id: 'pk', name: 'Test-On-Copilot', accountId: 'k1' })]
  const local = join(dir, 'space-local')
  mkdirSync(local, { recursive: true })
  const targets: TargetDeps = { spaces: () => [space(local, 'space-local')], profiles: () => profiles, getAccount: (id) => accounts.find((a) => a.id === id), isDirectory: () => true }
  const holder: { manager?: SessionManager } = {}
  const grants = makeLinkGrants(cdb)
  const links = createSessionLinks({ grants, getSummary: (id) => holder.manager!.list().find((s) => s.id === id), manager: () => holder.manager!, now: () => Date.now(), sleep: () => new Promise<void>((resolve) => setTimeout(resolve, 5)) })
  const answers: Partial<Record<LinkMethod, unknown>> = {
    target: TARGET,
    countStarted: { count: 0 },
    start: STARTED,
    peek: PEEK,
    send: { text: `Sent to "There": ${THERE_LINK}.`, isError: false },
    read: { text: 'What is read there', isError: false },
    waitCheck: { done: true, text: 'It finished there' },
    markDone: { text: 'Marked done: "There".', isError: false },
    spaces: { text: 'Spaces of Mini', isError: false, rows: [] },
    profiles: { text: 'Profiles of Mini', isError: false, rows: [] },
    list: { text: 'Sessions of Mini', isError: false }
  }
  const hanging = new Set<LinkMethod>()
  const call = vi.fn((_name: string, method: LinkMethod, _payload: unknown): Promise<unknown> => (hanging.has(method) ? new Promise<unknown>(() => undefined) : Promise.resolve(answers[method])))
  const port: RemoteLinksPort = {
    computers: () => [{ name: 'Mini', connected: true, note: null }],
    find: (name) => (name.toLowerCase() === 'mini' ? 'Mini' : null),
    call,
    onUp: () => () => undefined
  }
  const codexFakes: Array<{ threads: ThreadsHandle }> = []
  const copilotFake: FakeCopilotSessions = createFakeCopilotSessions({ hold: true })
  const devCodex = createDevFakeCodex({ loginMs: 1, slowMs: 1, env: { DOZER_HOME: join(dir, 'home') } })
  const devCopilot = createDevFakeCopilot({ loginMs: 1, env: { DOZER_HOME: join(dir, 'home') } })
  const handover: HandoverDeps = { listProfiles: () => profiles, listAccounts: () => accounts, locate: async () => undefined, copy: async () => ({ bytes: 0, from: 'account', files: [] }) as never }
  const h = createHarness(profiles, accounts, {
    sessionLinks: links,
    handover,
    archiveRoot: () => join(dir, 'archive'),
    remoteLinks: port,
    assistant: { serverFor: () => undefined as never, targets: () => targets },
    openCopilot: dev ? (((a: never) => devCopilot.open(a)) as never) : copilotFake.open,
    connectCodex: dev
      ? (a) => devCodex.connect(a)
      : () => {
          const fake = createFakeCodex()
          const threads = scriptThreads(fake, { hold: true })
          codexFakes.push({ threads })
          return { transport: fake.transport, stop: async () => void fake.end('exit 0') }
        }
  })
  holder.manager = h.manager
  return { ...h, provider, grants, call, answers, hanging, codexFakes, copilotFake }
}
type H = ReturnType<typeof setup>

const methods = (h: H): LinkMethod[] => h.call.mock.calls.map((c) => c[1])
const payloadOf = (h: H, method: LinkMethod): unknown => h.call.mock.calls.find((c) => c[1] === method)?.[2]
const cardOf = (h: H, id: string): PermissionRequest | undefined => h.requests(id).at(-1)
const current = (h: H, id: string): SessionSummary => h.manager.list().find((s) => s.id === id)!

/** A session of the provider whose turn runs, so its link tools can be called. */
async function sender(h: H, firstMessage = 'main task'): Promise<SessionSummary> {
  const s = await h.manager.start({ profileId: h.provider === 'codex' ? 'px' : 'pk', projectPath: '/tmp/project', firstMessage })
  if (h.provider === 'codex') await until(() => h.codexFakes[0] !== undefined && h.codexFakes[0].threads.activeTurnId() !== null, 'the Codex turn')
  else await until(() => h.copilotFake.sessions.length === 1 && h.copilotFake.sessions[0]!.sent.length === 1, 'the Copilot turn')
  return s
}

/** One call of a link tool as the provider makes it. */
async function tool(h: H, name: string, args: unknown): Promise<{ text: string; ok: boolean }> {
  if (h.provider === 'codex') {
    const out = (await h.codexFakes[0]!.threads.toolCall(name, args)) as { contentItems: Array<{ text: string }>; success: boolean }
    return { text: out.contentItems.map((c) => c.text).join('\n'), ok: out.success }
  }
  const out = (await h.copilotFake.sessions[0]!.callTool(name, args)) as { textResultForLlm: string; resultType: string }
  return { text: out.textResultForLlm, ok: out.resultType === 'success' }
}

const finishTurn = async (h: H, id: string): Promise<void> => {
  if (h.provider === 'codex') h.codexFakes[0]!.threads.finishTurn()
  else h.copilotFake.sessions[0]!.idle()
  await until(() => current(h, id).status === 'idle', 'idle')
}

const COMPUTER_TOOLS = ['start_session', 'list_spaces', 'list_profiles']

describe('B9: the specs and sentences', () => {
  const specs = linkToolSpecs({ nest: true, message: true })
  const spec = (name: string) => specs.find((s) => s.name === name)!
  const properties = (name: string): Record<string, unknown> => (spec(name).inputSchema as { properties: Record<string, unknown> }).properties

  it('the Codex specs of the three tools hold computer, the Copilot tools too; no other tool does', () => {
    for (const name of COMPUTER_TOOLS) expect(properties(name)['computer']).toEqual({ type: 'string' })
    expect(specs.filter((s) => 'computer' in (s.inputSchema as { properties: object }).properties).map((s) => s.name)).toEqual(COMPUTER_TOOLS)
    const links = { nest: true, message: true, call: async () => ({ text: '', isError: false }) } as CopilotLinks
    const tools = copilotLinkTools(links, () => new AbortController().signal)
    for (const name of COMPUTER_TOOLS) expect((tools.find((t) => t.name === name)!.parameters['properties'] as Record<string, unknown>)['computer']).toEqual({ type: 'string' })
  })

  it('the descriptions and the instruction have the sentences of B6.8 and B8.8', () => {
    expect(spec('start_session').description).toContain(' With computer (a name from list_spaces) and space: a linked session on that computer.')
    expect(spec('list_spaces').description).toContain(' With computer: those of that computer.')
    expect(spec('list_profiles').description).toContain(' With computer: those of that computer.')
    expect(spec('send_to_session').description).toContain(' A link ending in @<computer> is a session on another computer.')
    expect(spec('list_sessions').description).toBe('List the open Dozer sessions on this computer and on every connected computer: title, link, status, account, provider and folder. Use it to find a session to send to. It gives no access to read them.')
    expect(linkInstruction({ nest: false })).toContain("names another Dozer session. A link that ends in @<computer> names a session on another computer; use the link exactly as given. Use read_session")
  })

  it('a computer that is not text is refused before any dependency is called', async () => {
    const deps = { read: vi.fn(), wait: vi.fn(), start: vi.fn(), send: vi.fn(), list: vi.fn(), listSpaces: vi.fn(), listProfiles: vi.fn() } as unknown as LinkToolDeps
    for (const name of COMPUTER_TOOLS) {
      const out = await answerToolCall({ tool: name, arguments: { title: 't', prompt: 'p', computer: 5 } }, deps)
      expect(out).toEqual({ contentItems: [{ type: 'inputText', text: 'computer is text.' }], success: false })
    }
    for (const fn of [deps.start, deps.listSpaces, deps.listProfiles]) expect(fn).not.toHaveBeenCalled()
  })

  it('the Copilot chat line of a start or a list names the computer', () => {
    const line = (toolName: string, args: Record<string, unknown>): unknown => {
      const out = translateCopilotEvent({ type: 'tool.execution_start', data: { toolCallId: 't', toolName, arguments: args } }, { model: null, now: () => new Date(0) })
      return (out[0] as { blocks: Array<{ input: unknown }> }).blocks[0]!.input
    }
    expect(line('start_session', { title: 'T', prompt: 'secret', space: SPACE, computer: 'Mini' })).toEqual({ tool: 'start_session', title: 'T', space: SPACE, computer: 'Mini' })
    expect(line('list_spaces', { computer: 'Mini' })).toEqual({ tool: 'list_spaces', computer: 'Mini' })
    expect(line('list_profiles', {})).toEqual({ tool: 'list_profiles' })
    expect(line('list_sessions', { computer: 'Mini' })).toEqual({ tool: 'list_sessions' })
  })
})

describe.each<Provider>(['codex', 'copilot'])('B9: a %s session and another computer', (provider) => {
  const word = provider === 'codex' ? 'Codex' : 'Copilot'
  const args = { title: 'Remote one', prompt: 'hello there', space: SPACE, computer: 'Mini' }

  it('start_session with computer reaches startLinkedRemote with the same value; the card has the usual tool name; Allow starts it', async () => {
    const h = setup({ provider })
    const s = await sender(h)
    const spy = vi.spyOn(h.manager, 'startLinkedRemote')
    const out = tool(h, 'start_session', args)
    await until(() => cardOf(h, s.id) !== undefined, 'the start card')
    expect(spy).toHaveBeenCalledWith(s.id, args, expect.any(AbortSignal))
    expect(cardOf(h, s.id)!.toolName).toBe(`${word}StartSession`)
    expect(cardOf(h, s.id)!.input).toMatchObject({ computer: 'Mini', space: SPACE })
    expect(cardOf(h, s.id)!.offersSession).toBe(true)
    await h.manager.answer(s.id, cardOf(h, s.id)!.id, { kind: 'allow_once' })
    expect(await out).toEqual({ text: `${STARTED.text} It runs on Mini.`, ok: true })
    expect(h.grants.has(s.id, THERE)).toBe(true)
    expect(h.manager.list().filter((x) => x.linkedFromSessionId === s.id)).toEqual([])
  })

  it('Allow for this session and the account switch skip the start card, as for a Claude sender', async () => {
    const h = setup({ provider })
    const s = await sender(h)
    const first = tool(h, 'start_session', args)
    await until(() => cardOf(h, s.id) !== undefined, 'the start card')
    await h.manager.answer(s.id, cardOf(h, s.id)!.id, { kind: 'allow_session' })
    await first
    expect((await tool(h, 'start_session', args)).ok).toBe(true)
    expect(cardOf(h, s.id)!.autoAllowed).toBe('session')
    const g = setup({ provider, account: { nestWithoutAsking: true } })
    const t = await sender(g)
    expect((await tool(g, 'start_session', args)).ok).toBe(true)
    expect(cardOf(g, t.id)!.autoAllowed).toBe('account')
  })

  it('an unknown computer refuses with the text a Claude sender gets; an empty one is no computer; one that is not text is refused', async () => {
    const h = setup({ provider })
    await sender(h)
    for (const name of ['start_session', 'list_spaces', 'list_profiles']) {
      expect(await tool(h, name, { ...args, computer: 'Nope' })).toEqual({ text: NOPE, ok: false })
      expect(await tool(h, name, { ...args, computer: 7 })).toEqual({ text: 'computer is text.', ok: false })
    }
    const spaces = await tool(h, 'list_spaces', { computer: '  ' })
    expect(spaces.text).toContain('space-local')
    expect(spaces.text).toContain('Other computers: Mini. Call list_spaces with computer to see theirs.')
    expect(await tool(h, 'start_session', { title: 't', prompt: 'p', computer: '', profile: 'x' })).toEqual({ text: 'Give a space with the profile, or leave both out for a nested session.', ok: false })
    expect(methods(h)).toEqual([])
  })

  it('without a computer the calls are as before: no computer reaches the service', async () => {
    const h = setup({ provider })
    await sender(h)
    const spaces = vi.spyOn(h.manager, 'listOn')
    const remote = vi.spyOn(h.manager, 'startLinkedRemote')
    expect((await tool(h, 'list_spaces', {})).text).toContain('space-local')
    expect((await tool(h, 'list_profiles', {})).text).toBe(h.manager.listProfiles().text)
    expect(spaces).not.toHaveBeenCalled()
    expect(remote).not.toHaveBeenCalled()
  })

  it('list_spaces and list_profiles with computer ask that computer', async () => {
    const h = setup({ provider })
    await sender(h)
    expect(await tool(h, 'list_spaces', { computer: 'mini' })).toEqual({ text: 'Spaces of Mini', ok: true })
    expect(await tool(h, 'list_profiles', { computer: 'Mini' })).toEqual({ text: 'Profiles of Mini', ok: true })
    expect(methods(h)).toEqual(['spaces', 'profiles'])
    expect((await tool(h, 'list_sessions', {})).text).toContain('On Mini:\nSessions of Mini')
  })

  it('send_to_session to a link with a computer: card, Allow, the send and read access; Allow for this session skips the card', async () => {
    const h = setup({ provider })
    const s = await sender(h)
    const out = tool(h, 'send_to_session', { link: THERE_LINK, message: 'hi' })
    await until(() => cardOf(h, s.id) !== undefined, 'the send card')
    expect(cardOf(h, s.id)!.toolName).toBe(`${word}SendToSession`)
    await h.manager.answer(s.id, cardOf(h, s.id)!.id, { kind: 'allow_session' })
    expect(await out).toEqual({ text: `Sent to "There": ${THERE_LINK}.`, ok: true })
    expect(payloadOf(h, 'send')).toMatchObject({ id: THERE, senderId: s.id, message: 'hi' })
    expect(h.grants.has(s.id, THERE)).toBe(true)
    expect((await tool(h, 'send_to_session', { link: THERE_LINK, message: 'again' })).ok).toBe(true)
    expect(cardOf(h, s.id)!.autoAllowed).toBe('session')
  })

  it('with the account switch on five sends go without a card and the sixth shows it', async () => {
    const h = setup({ provider, account: { nestWithoutAsking: true } })
    const s = await sender(h)
    for (let i = 0; i < 5; i++) {
      expect((await tool(h, 'send_to_session', { link: THERE_LINK, message: `m${i}` })).ok).toBe(true)
      expect(cardOf(h, s.id)!.autoAllowed).toBe('account')
    }
    const sixth = tool(h, 'send_to_session', { link: THERE_LINK, message: 'm6' })
    await until(() => h.requests(s.id).length === 6, 'the sixth card')
    expect(cardOf(h, s.id)!.autoAllowed).toBeUndefined()
    await h.manager.answer(s.id, cardOf(h, s.id)!.id, { kind: 'deny' })
    expect(await sixth).toEqual({ text: 'The user did not allow this message.', ok: false })
  })

  it('read, wait and mark done take a link with a computer', async () => {
    const h = setup({ provider })
    const s = await sender(h, `look at ${THERE_LINK}`)
    expect(await tool(h, 'read_session', { link: THERE_LINK })).toEqual({ text: 'What is read there', ok: true })
    expect(await tool(h, 'wait_for_session', { link: THERE_LINK })).toEqual({ text: 'It finished there', ok: true })
    expect(await tool(h, 'mark_session_done', { link: THERE_LINK })).toEqual({ text: 'Marked done: "There".', ok: true })
    expect(methods(h)).toEqual(['read', 'waitCheck', 'markDone'])
    expect(payloadOf(h, 'markDone')).toMatchObject({ id: THERE, starterIds: [s.id] })
  })

  it('a notice of another computer starts a turn in the sender', async () => {
    const h = setup({ provider })
    const s = await sender(h)
    const out = tool(h, 'send_to_session', { link: THERE_LINK, message: 'hi' })
    await until(() => cardOf(h, s.id) !== undefined, 'the send card')
    await h.manager.answer(s.id, cardOf(h, s.id)!.id, { kind: 'allow_once' })
    await out
    await finishTurn(h, s.id)
    const text = `${nestedHeader({ direction: 'peer', sessionId: THERE, title: 'There', computer: 'Mini' })}\nThe turn after your message finished.`
    h.manager.takeRemoteNotices('Mini', [{ id: 'n1', senderId: s.id, kind: 'turn', text }])
    await until(() => current(h, s.id).status === 'working', 'the notice turn')
    expect(h.events(s.id).some((e) => e.type === 'user_message' && e.from?.computer === 'Mini')).toBe(true)
  })

  it.each<[string, LinkMethod, Record<string, unknown>, string]>([
    ['start_session', 'target', args, 'The session was not started: it was stopped.'],
    ['send_to_session', 'peek', { link: THERE_LINK, message: 'hi' }, 'The message was not sent: the session was stopped.'],
    ['read_session', 'read', { link: THERE_LINK }, 'Read cancelled.'],
    ['wait_for_session', 'waitCheck', { link: THERE_LINK }, 'Wait cancelled.'],
    ['list_sessions', 'list', {}, 'List cancelled.'],
    ['list_spaces', 'spaces', { computer: 'Mini' }, 'List cancelled.'],
    ['list_profiles', 'profiles', { computer: 'Mini' }, 'List cancelled.']
  ])('a Stop ends %s while the other computer does not answer', async (name, method, input, answered) => {
    const h = setup({ provider })
    const s = await sender(h, `look at ${THERE_LINK}`)
    h.hanging.add(method)
    const out = tool(h, name, input)
    await until(() => methods(h).includes(method), `the ${method} call`)
    await h.manager.stop(s.id)
    expect((await out).text).toBe(answered)
    expect(methods(h)).not.toContain('start')
    expect(methods(h)).not.toContain('send')
  })

  it('mark_session_done gets the signal that a Stop aborts', async () => {
    const h = setup({ provider })
    const s = await sender(h)
    const spy = vi.spyOn(h.manager, 'markStartedDoneRemote')
    h.hanging.add('markDone')
    void tool(h, 'mark_session_done', { link: THERE_LINK }).catch(() => undefined)
    await until(() => spy.mock.calls.length === 1, 'the mark')
    const signal = spy.mock.calls[0]![3]!
    expect(signal.aborted).toBe(false)
    await h.manager.stop(s.id)
    expect(signal.aborted).toBe(true)
  })

  it('the dev fake passes a computer on its trigger words', async () => {
    const h = setup({ provider, dev: true })
    const s = await h.manager.start({ profileId: provider === 'codex' ? 'px' : 'pk', projectPath: '/tmp/project', firstMessage: 'call-list-spaces on Mini' })
    await until(() => current(h, s.id).status === 'idle' && methods(h).includes('spaces'), 'the spaces of Mini')
    await h.manager.send(s.id, `call-start-linked ${SPACE} on Mini`)
    await until(() => cardOf(h, s.id) !== undefined, 'the start card')
    expect(cardOf(h, s.id)!.input).toMatchObject({ computer: 'Mini', space: SPACE })
    await h.manager.answer(s.id, cardOf(h, s.id)!.id, { kind: 'allow_once' })
    await until(() => methods(h).includes('start') && current(h, s.id).status === 'idle', 'the start')
    await h.manager.send(s.id, 'call-list-spaces')
    await flush()
    await until(() => current(h, s.id).status === 'idle', 'idle')
    expect(methods(h).filter((m) => m === 'spaces')).toHaveLength(1)
  })
})

describe('B9: local links keep working', () => {
  it('a plain link of this computer is not treated as one of another', async () => {
    const h = setup({ provider: 'codex' })
    const s = await sender(h)
    const out = await tool(h, 'read_session', { link: sessionLinkOf(THERE) })
    expect(out.ok).toBe(false)
    expect(methods(h)).toEqual([])
    expect(s.id).toBeTruthy()
  })
})
