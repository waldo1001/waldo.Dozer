import type { McpSdkServerConfigWithInstance } from '@anthropic-ai/claude-agent-sdk'
import { mkdirSync, mkdtempSync, realpathSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createAssistantActions } from '../src/main/assistant/actions'
import { assistantHandlersOf, assistantServer } from '../src/main/assistant/server'
import type { TargetDeps } from '../src/main/assistant/targets'
import { openDatabase, type DozerDb } from '../src/main/db/database'
import type { SessionManager } from '../src/main/sessions/manager'
import { makeLinkGrants, type LinkGrants } from '../src/main/sessionLinks/grants'
import { createSessionLinks } from '../src/main/sessionLinks/instance'
import { ASSISTANT_SERVER } from '../src/shared/assistant'
import type { PermissionRequest, Space } from '../src/shared/contracts'
import type { LinkMethod, RemoteLinksPort } from '../src/shared/remoteLinks'
import { sessionLinkOf } from '../src/shared/sessionLinks'
import { createHarness, flush, makeAccount, makeProfile } from './fakes/sessionsHarness'

// Slice 258g (B10.6): the Assistant's start_session, list_spaces and list_profiles with a computer.

const ASSISTANT_CONFIG = { type: 'sdk', name: ASSISTANT_SERVER, instance: {} } as unknown as McpSdkServerConfigWithInstance
const THERE = '0b7c1111-2222-4333-8444-555566667777'
const PATH = '/Users/x/web'
const TARGET = { ok: true, space: { name: 'web', path: PATH }, profile: 'Test-On-Gamma', accountLabel: 'Test-Gamma' }
const STARTED = { text: `Started linked session "T": ${sessionLinkOf(THERE)}@Mini, in web.`, isError: false, id: THERE }
const CAP_TEXT = 'This Assistant chat already has 5 open sessions it started. Ask the user to mark one Done first.'

let dir: string
let cdb: DozerDb
beforeEach(() => {
  dir = realpathSync(mkdtempSync(join(tmpdir(), 'dozer-assistant-remote-')))
  cdb = openDatabase(join(dir, 'dozer.db'))
})
afterEach(() => {
  cdb.close()
  rmSync(dir, { recursive: true, force: true })
})

const settle = async (): Promise<void> => {
  for (let i = 0; i < 8; i++) await flush()
}

async function setup(nestWithoutAsking = true) {
  const accounts = [makeAccount({ id: 'a1', label: 'Test-Alpha', nestWithoutAsking })]
  const profiles = [makeProfile({ id: 'p1', name: 'Test-One', accountId: 'a1' })]
  const proj = join(dir, 'proj')
  mkdirSync(proj)
  const space: Space = { path: proj, name: 'proj', lastActivityAt: '2026-11-05T10:00:00.000Z', lastProfileId: null, defaultProfileId: 'p1', active: [], done: [], historyCount: 0, hidden: false }
  const targets: TargetDeps = { spaces: () => [space], profiles: () => profiles, getAccount: (id) => accounts.find((a) => a.id === id), isDirectory: () => true }
  const answers: Partial<Record<LinkMethod, unknown>> = { target: TARGET, countStarted: { count: 0 }, start: STARTED, spaces: { text: '1. web | /Users/x/web', isError: false }, profiles: { text: 'Test-On-Gamma | account: Test-Gamma', isError: false } }
  const call = vi.fn(async (_name: string, method: LinkMethod, _payload: unknown): Promise<unknown> => answers[method])
  const remote: RemoteLinksPort = { computers: () => [{ name: 'Mini', connected: true, note: null }], find: (name) => (name.toLowerCase() === 'mini' ? 'Mini' : null), call, onUp: () => () => undefined }
  const holder: { manager?: SessionManager } = {}
  const grants: LinkGrants = makeLinkGrants(cdb)
  const links = createSessionLinks({ grants, getSummary: (id) => holder.manager!.list().find((s) => s.id === id), manager: () => holder.manager!, now: () => Date.now() })
  const chat = join(dir, 'chat-cwd')
  mkdirSync(chat, { recursive: true })
  const h = createHarness(profiles, accounts, { sessionLinks: links, remoteLinks: remote, chatFolder: () => chat, assistant: { serverFor: () => ASSISTANT_CONFIG, targets: () => targets } })
  holder.manager = h.manager
  const assistant = await h.manager.startChat({ accountId: 'a1', firstMessage: 'hi' }, { assistant: true })
  await settle()
  const actions = createAssistantActions({
    targets,
    store: {} as never,
    now: () => new Date(),
    summaryOf: () => undefined,
    ask: async () => ({ behavior: 'allow' }),
    onChanged: () => undefined,
    startFromAssistant: (id, input, signal) => h.manager.startFromAssistant(id, input as never, signal),
    otherSpacesLine: () => h.manager.otherSpacesLine(),
    listOn: (method, computer, signal) => h.manager.listOn(method, computer, signal)
  })
  const handlers = assistantHandlersOf(assistantServer(actions, assistant.id))!
  return { ...h, assistant, grants, call, answers, handlers }
}
type H = Awaited<ReturnType<typeof setup>>

const methods = (h: H): LinkMethod[] => h.call.mock.calls.map((c) => c[1])
const INPUT = { space: PATH, title: 'T', prompt: 'say hi', computer: 'Mini' }

async function start(h: H, over: Record<string, unknown> = {}, signal?: AbortSignal) {
  const before = h.requests(h.assistant.id).length
  const promise = h.handlers.start({ ...INPUT, ...over }, signal)
  await settle()
  const cards = h.requests(h.assistant.id)
  const request: PermissionRequest | undefined = cards.length > before ? cards.at(-1) : undefined
  return { promise, request }
}

describe('start_session of the Assistant with a computer', () => {
  it('always shows the card, also with the account switch on; no session grant', async () => {
    const h = await setup(true)
    for (let i = 0; i < 2; i++) {
      const { promise, request } = await start(h)
      expect(request!.autoAllowed).toBeUndefined()
      expect(request!.offersSession).not.toBe(true)
      expect(request!.toolName).toBe('mcp__dozer-assistant__start_session')
      expect(request!.input).toEqual({ title: 'T', space: PATH, profile: 'Test-On-Gamma', prompt: 'say hi', computer: 'Mini' })
      expect(request!.decisionReason).toBe(`Starts the session "T" on Mini, on the profile Test-On-Gamma (Test-Gamma), in ${PATH}, in default mode. It runs on that computer and that subscription, and this session may read it afterwards.`)
      await h.manager.answer(h.assistant.id, request!.id, { kind: 'allow_session' })
      expect(await promise).toEqual({ text: `${STARTED.text} It runs on Mini.`, isError: false })
    }
    expect(h.call.mock.calls.find((c) => c[1] === 'start')![2]).toMatchObject({ starterId: h.assistant.id, starterTitle: 'Dozer', mode: 'default' })
    expect(h.grants.has(h.assistant.id, THERE)).toBe(true)
  })

  it('the cap counts what the other computer has', async () => {
    const h = await setup()
    h.answers.countStarted = { count: 5 }
    const { promise, request } = await start(h)
    expect(request).toBeUndefined()
    expect(await promise).toEqual({ text: CAP_TEXT, isError: true })
    expect(h.call.mock.calls.find((c) => c[1] === 'countStarted')![2]).toEqual({ starterIds: [h.assistant.id] })
  })

  it('the cap of a local start counts the other computer too', async () => {
    const h = await setup()
    h.answers.countStarted = { count: 5 }
    expect(await h.manager.startFromAssistant(h.assistant.id, { space: join(dir, 'proj'), title: 'T', prompt: 'p' })).toEqual({ text: CAP_TEXT, isError: true })
  })

  it('a computer that is not connected, a deny and a Stop start nothing', async () => {
    const h = await setup()
    expect(await h.handlers.start({ ...INPUT, computer: 'Nope' })).toEqual({ text: 'No computer called "Nope" is connected. Call list_sessions to see the connected computers.', isError: true })
    const denied = await start(h)
    await h.manager.answer(h.assistant.id, denied.request!.id, { kind: 'deny' })
    expect(await denied.promise).toEqual({ text: 'The user did not allow this session.', isError: true })
    expect(methods(h)).not.toContain('start')
    h.call.mockImplementation(() => new Promise(() => undefined))
    const abort = new AbortController()
    const waiting = await start(h, {}, abort.signal)
    abort.abort()
    expect(await waiting.promise).toEqual({ text: 'The session was not started: it was stopped.', isError: true })
  })

  it('only the Assistant can use it', async () => {
    const h = await setup()
    const other = await h.manager.start({ profileId: 'p1', projectPath: '/tmp/project', firstMessage: 'x' })
    expect(await h.manager.startFromAssistant(other.id, INPUT)).toEqual({ text: 'Only the Dozer Assistant can use this tool.', isError: true })
    expect(methods(h)).toEqual([])
  })
})

describe('list_spaces and list_profiles of the Assistant', () => {
  it('with a computer answer what it lists; without one name the other computers', async () => {
    const h = await setup()
    expect(await h.handlers.listSpaces('Mini')).toEqual({ text: '1. web | /Users/x/web', isError: false })
    expect(await h.handlers.listProfiles('Mini')).toEqual({ text: 'Test-On-Gamma | account: Test-Gamma', isError: false })
    expect((await h.handlers.listSpaces()).text).toMatch(/\nOther computers: Mini\. Call list_spaces with computer to see theirs\.$/)
    expect((await h.handlers.listProfiles()).text).toBe('Test-One | account: Test-Alpha')
  })

  it('a Stop ends the wait', async () => {
    const h = await setup()
    h.call.mockImplementation(() => new Promise(() => undefined))
    const abort = new AbortController()
    const promise = h.handlers.listSpaces('Mini', abort.signal)
    await settle()
    abort.abort()
    expect(await promise).toEqual({ text: 'List cancelled.', isError: true })
  })
})
