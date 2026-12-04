import { mkdirSync, mkdtempSync, realpathSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { McpSdkServerConfigWithInstance } from '@anthropic-ai/claude-agent-sdk'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { TargetDeps } from '../src/main/assistant/targets'
import { openDatabase, type ClaunesDb } from '../src/main/db/database'
import { assistantSystemPrompt } from '../src/main/sessions/assistant'
import type { SessionManager } from '../src/main/sessions/manager'
import { makeLinkGrants, type LinkGrants } from '../src/main/sessionLinks/grants'
import { createSessionLinks } from '../src/main/sessionLinks/instance'
import { LINK_SERVER, LINK_TOOLS, MESSAGE_TOOLS, NEST_TOOL, linkHandlersOf } from '../src/main/sessionLinks/server'
import { ASSISTANT_ACTION_TOOLS, ASSISTANT_SERVER } from '../src/shared/assistant'
import { HELP_SERVER, HELP_TOOLS } from '../src/shared/help'
import type { Account, PermissionRequest, SessionSummary, Space } from '../src/shared/contracts'
import { sessionLinkOf } from '../src/shared/sessionLinks'
import { resultSuccess } from './fakes/fakeSdk'
import { createHarness, flush, makeAccount, makeProfile } from './fakes/sessionsHarness'

// Slice 152d (D1, D3, D8, D9): the Assistant's actions in the session manager. Fake SDK, temp folders, Test-* names only.

let dir: string
let cdb: ClaunesDb
let proj: string
beforeEach(() => {
  dir = realpathSync(mkdtempSync(join(tmpdir(), 'claunes-assistant-actions-mgr-')))
  cdb = openDatabase(join(dir, 'claunes.db'))
  proj = join(dir, 'proj')
  mkdirSync(proj)
})
afterEach(() => {
  cdb.close()
  rmSync(dir, { recursive: true, force: true })
})

const START = 'mcp__claunes-assistant__start_session'
const SEND = 'mcp__claunes-links__send_to_session'
const READ = 'mcp__claunes-links__read_session'
const ASSISTANT_CONFIG = { type: 'sdk', name: ASSISTANT_SERVER, instance: {} } as unknown as McpSdkServerConfigWithInstance
const HELP_CONFIG = { type: 'sdk', name: HELP_SERVER, instance: {} } as unknown as McpSdkServerConfigWithInstance

function setup(accountOverrides: Partial<Account> = {}) {
  const accounts = [makeAccount({ id: 'a1', label: 'Test-Alpha', ...accountOverrides })]
  const profiles = [makeProfile({ id: 'p1', name: 'Test-One', accountId: 'a1' }), makeProfile({ id: 'p2', name: 'Test-Two', accountId: 'a1' })]
  const holder: { manager?: SessionManager } = {}
  const grants: LinkGrants = makeLinkGrants(cdb)
  const links = createSessionLinks({ grants, getSummary: (id) => holder.manager!.list().find((s) => s.id === id), manager: () => holder.manager!, now: () => Date.now() })
  const serverFor = vi.spyOn(links, 'serverFor')
  const chat = join(dir, 'chat-cwd')
  mkdirSync(chat, { recursive: true })
  const space: Space = { path: proj, name: 'proj', lastActivityAt: '2026-11-05T10:00:00.000Z', lastProfileId: null, defaultProfileId: 'p1', active: [], done: [], historyCount: 0, hidden: false }
  const targets: TargetDeps = { spaces: () => [space], profiles: () => profiles, getAccount: (id) => accounts.find((a) => a.id === id), isDirectory: () => true }
  const h = createHarness(profiles, accounts, {
    sessionLinks: links,
    chatFolder: () => chat,
    help: { serverFor: () => HELP_CONFIG },
    assistant: { serverFor: () => ASSISTANT_CONFIG, targets: () => targets }
  })
  holder.manager = h.manager
  return { ...h, grants, links, serverFor, chat, space }
}
type H = ReturnType<typeof setup>

const settle = async (): Promise<void> => {
  for (let i = 0; i < 6; i++) await flush()
}
const runOf = (h: H, id: string) => h.runs.find((r) => r.options.sessionId === id || r.options.resume === id)!
const get = (h: H, id: string): SessionSummary => h.manager.list().find((s) => s.id === id)!
const pendingOf = (h: H, id: string): PermissionRequest[] => (h.manager as unknown as { broker: { pending(id: string): PermissionRequest[] } }).broker.pending(id)
const userMessages = (h: H, id: string) => h.events(id).flatMap((e) => (e.type === 'user_message' ? [e] : []))
const assistantOf = (h: H): Promise<SessionSummary> => h.manager.startChat({ accountId: 'a1', firstMessage: 'hi' }, { assistant: true })

/** The start asked for; `request` is the card that was raised. */
async function start(h: H, assistantId: string, over: Record<string, unknown> = {}) {
  const before = h.requests(assistantId).length
  const promise = h.manager.startFromAssistant(assistantId, { space: proj, title: 'Smoke child', prompt: 'say hi', ...over } as never)
  await settle()
  const cards = h.requests(assistantId)
  const request: PermissionRequest | undefined = cards.length > before ? cards.at(-1) : undefined
  return { promise, request }
}
async function startAllowed(h: H, assistantId: string, over: Record<string, unknown> = {}) {
  const { promise, request } = await start(h, assistantId, over)
  if (request) await h.manager.answer(assistantId, request.id, { kind: 'allow_once' })
  return { out: await promise, request }
}
const startedBy = (h: H, assistantId: string): SessionSummary[] => h.manager.list().filter((s) => s.startedByAssistantId === assistantId)

describe('the launch of the Assistant with actions (D1)', () => {
  it('has the assistant server, the six names and the two message tools, and the prompt with paragraph 4', async () => {
    const h = setup()
    await assistantOf(h)
    const options = h.runs[0]!.options
    expect(options.mcpServers?.[ASSISTANT_SERVER]).toBe(ASSISTANT_CONFIG)
    for (const name of [...ASSISTANT_ACTION_TOOLS, ...MESSAGE_TOOLS, ...LINK_TOOLS, ...HELP_TOOLS]) expect(options.allowedTools, name).toContain(name)
    expect(options.allowedTools).not.toContain(NEST_TOOL)
    expect(options.systemPrompt).toBe(assistantSystemPrompt(true))
    expect(String(options.systemPrompt).split('\n\n')).toHaveLength(6)
    expect(options.tools).toEqual(['ToolSearch'])
    const linkOpts = h.serverFor.mock.calls[0]![1]!
    expect(linkOpts).toMatchObject({ nest: false, message: true, readAsk: true })
    expect(linkOpts.schedule).toBeUndefined()
  })

  it('the action tools and the message tools ask no card in canUseTool; everything else stays denied', async () => {
    const h = setup()
    const a = await assistantOf(h)
    const ask = (toolName: string) => h.runs[0]!.options.canUseTool!(toolName, { x: 1 }, { signal: new AbortController().signal, toolUseID: 't', suggestions: [] } as never)
    for (const name of [...ASSISTANT_ACTION_TOOLS, ...MESSAGE_TOOLS, ...LINK_TOOLS]) expect(await ask(name), name).toMatchObject({ behavior: 'allow' })
    for (const name of ['Bash', 'WebFetch', 'mcp__claude_ai_Gmail__send', 'mcp__claunes-assistant__other', NEST_TOOL]) expect(await ask(name), name).toMatchObject({ behavior: 'deny' })
    expect(h.requests(a.id)).toHaveLength(0)
  })

  it('without the assistant port the Assistant has no assistant server and the prompt of 152c', async () => {
    const chat = join(dir, 'chat-cwd')
    mkdirSync(chat, { recursive: true })
    const h = createHarness([makeProfile()], [makeAccount()], { chatFolder: () => chat, help: { serverFor: () => HELP_CONFIG } })
    await h.manager.startChat({ accountId: 'a1', firstMessage: 'hi' }, { assistant: true })
    expect(h.runs[0]!.options.mcpServers?.[ASSISTANT_SERVER]).toBeUndefined()
    expect(h.runs[0]!.options.systemPrompt).toBe(assistantSystemPrompt(false))
  })

  it('a plain chat and a project session never get the assistant server', async () => {
    const h = setup()
    await h.manager.startChat({ accountId: 'a1', firstMessage: 'hi' })
    await h.manager.start({ profileId: 'p1', projectPath: proj, firstMessage: 'hi' })
    for (const run of h.runs) expect(run.options.mcpServers?.[ASSISTANT_SERVER]).toBeUndefined()
  })
})

describe('startFromAssistant (D3)', () => {
  it('allowed starts a session in default mode with the title, the marker, the header first line, and grants the read', async () => {
    const h = setup()
    const a = await assistantOf(h)
    const { promise, request } = await start(h, a.id)
    expect(request).toMatchObject({
      toolName: START,
      input: { title: 'Smoke child', space: proj, profile: 'Test-One', prompt: 'say hi' },
      decisionReason: `Starts the session "Smoke child" on the profile Test-One (Test-Alpha), in ${proj}, in default mode. It runs on that subscription, and this chat may read that session afterwards.`
    })
    expect(request!.offersSession).toBeFalsy()
    expect(startedBy(h, a.id)).toHaveLength(0)
    await h.manager.answer(a.id, request!.id, { kind: 'allow_once' })
    const out = await promise
    const [child] = startedBy(h, a.id)
    expect(child).toMatchObject({ title: 'Smoke child', titleSource: 'manual', permissionMode: 'default', profileId: 'p1', projectPath: proj, startedByAssistantId: a.id, origin: 'claunes' })
    expect(child).not.toHaveProperty('parentSessionId')
    expect(out).toEqual({ text: `Started "Smoke child": ${sessionLinkOf(child!.id)}, in proj. Use wait_for_session to wait for it and read_session to see it.`, isError: false })
    const first = userMessages(h, child!.id)[0]!
    expect(first.text).toBe(`[Claunes] From session "Claunes Assistant" claunes://session/${a.id}\nsay hi`)
    expect(runOf(h, child!.id).options.model).toBeUndefined()
    expect(h.grants.has(a.id, child!.id)).toBe(true)
    expect(h.grants.has(child!.id, a.id)).toBe(false) // the child gets no read of the Assistant from its first message
  })

  it('a named profile is used', async () => {
    const h = setup()
    const a = await assistantOf(h)
    const { request } = await startAllowed(h, a.id, { profile: 'test-two' })
    expect(request!.input).toMatchObject({ profile: 'Test-Two' })
    expect(startedBy(h, a.id)[0]).toMatchObject({ profileId: 'p2' })
  })

  it('denied returns the refusal and starts nothing', async () => {
    const h = setup()
    const a = await assistantOf(h)
    const { promise, request } = await start(h, a.id)
    await h.manager.answer(a.id, request!.id, { kind: 'deny' })
    expect(await promise).toEqual({ text: 'The user did not allow this session.', isError: true })
    expect(startedBy(h, a.id)).toHaveLength(0)
  })

  it('a caller that is a plain chat or a project session is refused, with no card', async () => {
    const h = setup()
    const chat = await h.manager.startChat({ accountId: 'a1', firstMessage: 'hi' })
    const session = await h.manager.start({ profileId: 'p1', projectPath: proj, firstMessage: 'hi' })
    for (const id of [chat.id, session.id]) {
      expect(await h.manager.startFromAssistant(id, { space: proj, title: 't', prompt: 'p' })).toEqual({ text: 'Only the Claunes Assistant can use this tool.', isError: true })
      expect(h.requests(id)).toHaveLength(0)
    }
    expect((await h.manager.startFromAssistant('nope', { space: proj, title: 't', prompt: 'p' })).isError).toBe(true)
  })

  it('refuses a bad title, a bad prompt and a bad target with the texts of D3, with no card', async () => {
    const h = setup()
    const a = await assistantOf(h)
    const call = (over: Record<string, unknown>) => h.manager.startFromAssistant(a.id, { space: proj, title: 't', prompt: 'p', ...over } as never)
    expect(await call({ title: '  ' })).toEqual({ text: 'Give a title of 1 to 80 characters.', isError: true })
    expect((await call({ title: 'x'.repeat(81) })).text).toBe('Give a title of 1 to 80 characters.')
    expect(await call({ prompt: '' })).toEqual({ text: 'Give the task as a prompt of 1 to 20000 characters.', isError: true })
    expect((await call({ prompt: 'x'.repeat(20_001) })).text).toBe('Give the task as a prompt of 1 to 20000 characters.')
    expect((await call({ space: '/not/a/space' })).text).toMatch(/^That folder is not one of the user's spaces/)
    expect(h.requests(a.id)).toHaveLength(0)
  })

  it('a space hidden while the card is pending: allowing it starts nothing and returns the target error', async () => {
    const h = setup()
    const a = await assistantOf(h)
    const { promise, request } = await start(h, a.id)
    h.space.hidden = true
    await h.manager.answer(a.id, request!.id, { kind: 'allow_once' })
    const out = await promise
    expect(out.isError).toBe(true)
    expect(out.text).toMatch(/^That folder is not one of the user's spaces/)
    expect(startedBy(h, a.id)).toHaveLength(0)
    expect(h.manager.list().filter((s) => s.projectPath === proj)).toHaveLength(0)
  })

  it('the sixth open one returns the text of D3.5, and marking one Done frees a place', async () => {
    const h = setup()
    const a = await assistantOf(h)
    for (let i = 1; i <= 5; i++) expect((await startAllowed(h, a.id, { title: `Child ${i}` })).out.isError).toBe(false)
    const cards = h.requests(a.id).length
    const sixth = await h.manager.startFromAssistant(a.id, { space: proj, title: 'Child 6', prompt: 'p' })
    expect(sixth).toEqual({ text: 'This Assistant chat already has 5 open sessions it started. Ask the user to mark one Done first.', isError: true })
    expect(h.requests(a.id)).toHaveLength(cards)
    const first = startedBy(h, a.id)[0]!
    runOf(h, first.id).emit(resultSuccess(first.id))
    await settle()
    await h.manager.markDone(first.id)
    expect((await startAllowed(h, a.id, { title: 'Child 6' })).out.isError).toBe(false)
  })
})

describe('sendToSession from the Assistant (D9)', () => {
  it('raises a card even with nestWithoutAsking on the account, and offers no session grant', async () => {
    const h = setup({ nestWithoutAsking: true })
    const a = await assistantOf(h)
    const receiver = await h.manager.start({ profileId: 'p1', projectPath: proj, firstMessage: 'work' })
    runOf(h, receiver.id).emit(resultSuccess(receiver.id))
    await settle()
    const promise = h.manager.sendToSession(a.id, { link: sessionLinkOf(receiver.id), message: 'hello there' })
    await settle()
    const card = h.requests(a.id).at(-1)!
    expect(card).toMatchObject({ toolName: SEND })
    expect(card.autoAllowed).toBeUndefined()
    expect(card.offersSession).toBeFalsy()
    expect(pendingOf(h, a.id)).toHaveLength(1)
    await h.manager.answer(a.id, card.id, { kind: 'allow_once' })
    expect((await promise).isError).toBe(false)
  })

  it('a plain project session on the same account is unchanged: no card with nestWithoutAsking', async () => {
    const h = setup({ nestWithoutAsking: true })
    const sender = await h.manager.start({ profileId: 'p1', projectPath: proj, firstMessage: 'a' })
    const receiver = await h.manager.start({ profileId: 'p1', projectPath: proj, firstMessage: 'b' })
    runOf(h, receiver.id).emit(resultSuccess(receiver.id))
    await settle()
    const promise = h.manager.sendToSession(sender.id, { link: sessionLinkOf(receiver.id), message: 'hello there' })
    await settle()
    expect(h.requests(sender.id).at(-1)).toMatchObject({ toolName: SEND, autoAllowed: 'account' })
    expect((await promise).isError).toBe(false)
  })
})

describe('reading with a card (D8)', () => {
  async function target(h: H): Promise<SessionSummary> {
    const s = await h.manager.start({ profileId: 'p1', projectPath: proj, firstMessage: 'the work' })
    runOf(h, s.id).emit(resultSuccess(s.id))
    await settle()
    return s
  }

  it('the read card names the session, Allow reads and holds until Done, and nothing goes into the grants table', async () => {
    const h = setup()
    const a = await assistantOf(h)
    const t = await target(h)
    const handlers = linkHandlersOf(runOf(h, a.id).options.mcpServers?.[LINK_SERVER])!
    const link = sessionLinkOf(t.id)
    const first = handlers.read({ link })
    await settle()
    const card = h.requests(a.id).at(-1)!
    expect(card).toMatchObject({ toolName: READ, input: { link, title: t.title } })
    expect(card.decisionReason).toBe(`Reads "${t.title}" on Test-Alpha (Claude), in ${proj}. What it reads goes to this chat's subscription. Allow lets this chat read that session until the chat is Done.`)
    expect(h.manager.hasSessionRead(a.id, t.id)).toBe(false)
    await h.manager.answer(a.id, card.id, { kind: 'allow_once' })
    const out = await first
    expect(out.isError).toBe(false)
    expect(h.manager.hasSessionRead(a.id, t.id)).toBe(true)
    expect(h.grants.has(a.id, t.id)).toBe(false)
    const before = h.requests(a.id).length
    expect((await handlers.read({ link })).isError).toBe(false)
    expect(h.requests(a.id)).toHaveLength(before)
    runOf(h, a.id).emit(resultSuccess(a.id))
    await settle()
    await h.manager.markDone(a.id)
    expect(h.manager.hasSessionRead(a.id, t.id)).toBe(false)
  })

  it('Deny gives the refusal; a project session never gets the card, its read stays NO_ACCESS', async () => {
    const h = setup()
    const a = await assistantOf(h)
    const t = await target(h)
    const handlers = linkHandlersOf(runOf(h, a.id).options.mcpServers?.[LINK_SERVER])!
    const denied = handlers.read({ link: sessionLinkOf(t.id) })
    await settle()
    await h.manager.answer(a.id, h.requests(a.id).at(-1)!.id, { kind: 'deny' })
    expect(await denied).toEqual({ text: 'The user did not allow reading that session.', isError: true })
    const other = await h.manager.start({ profileId: 'p1', projectPath: proj, firstMessage: 'x' })
    const plain = linkHandlersOf(runOf(h, other.id).options.mcpServers?.[LINK_SERVER])!
    expect((await plain.read({ link: sessionLinkOf(t.id) })).text).toMatch(/^This session has no access/)
    expect(h.requests(other.id)).toHaveLength(0)
  })

  it('askReadAccess for a session that does not exist asks no card and returns false', async () => {
    const h = setup()
    const a = await assistantOf(h)
    expect(await h.manager.askReadAccess(a.id, '12345678-1111-4222-8333-444455556666')).toBe(false)
    expect(h.requests(a.id)).toHaveLength(0)
  })
})
