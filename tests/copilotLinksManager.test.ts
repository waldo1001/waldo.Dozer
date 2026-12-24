import { mkdtempSync, realpathSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createDevFakeCopilot } from '../src/main/copilot/devFakeCopilot'
import { openDatabase, type DozerDb } from '../src/main/db/database'
import { makeLinkGrants } from '../src/main/sessionLinks/grants'
import { createSessionLinks } from '../src/main/sessionLinks/instance'
import type { HandoverDeps, SessionManager } from '../src/main/sessions/manager'
import type { ChatEvent, PermissionRequest, SessionSummary } from '../src/shared/contracts'
import { sessionLinkOf } from '../src/shared/sessionLinks'
import { createFakeCodex } from './fakes/fakeCodex'
import { scriptThreads, type ThreadsHandle } from './fakes/fakeCodexThreads'
import { createFakeCopilotSessions, type FakeCopilotSessions } from './fakes/fakeCopilotSessions'
import { createHarness, makeAccount, makeProfile } from './fakes/sessionsHarness'

// Slice 83a, B1-B3: links in both directions between Copilot and the other sessions, the link tools inside a Copilot session, and nested
// Copilot sessions. Fakes and temp folders only; the live call path is [not verified live].
const copilot = makeAccount({ id: 'k1', label: 'Test-Copilot', configDir: '/tmp/dozer-test/accounts/k1/copilot', provider: 'copilot', lastAuthState: 'logged_in' })
const claude = makeAccount({ id: 'c1', label: 'Test-Claude', configDir: '/tmp/dozer-test/accounts/c1/claude' })
const codex = makeAccount({ id: 'x1', label: 'Test-Codex', configDir: '/tmp/dozer-test/accounts/x1/codex', provider: 'codex' })
const profiles = [makeProfile({ id: 'pk', name: 'Test-On-Copilot', accountId: 'k1' }), makeProfile({ id: 'pc', name: 'Test-On-Claude', accountId: 'c1' }), makeProfile({ id: 'px', name: 'Test-On-Codex', accountId: 'x1' })]

let dir: string
let cdb: DozerDb
beforeEach(() => {
  dir = realpathSync(mkdtempSync(join(tmpdir(), 'dozer-copilot-links-')))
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

function setup(options: { hold?: boolean; open?: (account: unknown) => never } = {}) {
  const fake: FakeCopilotSessions = createFakeCopilotSessions({ hold: options.hold })
  const codexFakes: Array<{ threads: ThreadsHandle }> = []
  const sleeps = { count: 0 }
  const holder: { manager?: SessionManager } = {}
  const grants = makeLinkGrants(cdb)
  const links = createSessionLinks({ grants, getSummary: (id) => holder.manager!.list().find((s) => s.id === id), manager: () => holder.manager!, now: () => Date.now(), sleep: async () => (sleeps.count++, new Promise<void>((resolve) => setTimeout(resolve, 5))) })
  const handover: HandoverDeps = { listProfiles: () => profiles, listAccounts: () => [copilot, claude, codex], locate: async () => undefined, copy: async () => ({ bytes: 0, from: 'account', files: [] }) as never }
  const h = createHarness(profiles.map((p) => ({ ...p })), [copilot, claude, codex], {
    sessionLinks: links,
    handover,
    archiveRoot: () => join(dir, 'archive'),
    chatFolder: () => '/tmp/dozer-test/chat-cwd',
    openCopilot: options.open ?? fake.open,
    connectCodex: () => {
      const f = createFakeCodex()
      const threads = scriptThreads(f, {})
      codexFakes.push({ threads })
      return { transport: f.transport, stop: async () => void f.end('exit 0') }
    }
  })
  holder.manager = h.manager
  const current = (id: string): SessionSummary => h.manager.list().find((s) => s.id === id)!
  const notices = (id: string): string[] => h.events(id).flatMap((e: ChatEvent) => (e.type === 'notice' ? [`${e.level}: ${e.text}`] : []))
  return { ...h, fake, codexFakes, sleeps, links, grants, current, notices }
}
type H = ReturnType<typeof setup>

const text = (answer: unknown): string => (answer as { textResultForLlm: string }).textResultForLlm
const toolNames = (config: Record<string, unknown>): string[] => ((config['tools'] as Array<{ name: string }> | undefined) ?? []).map((t) => t.name)
const hasOpen = (h: H, id: string): boolean => (h.manager as unknown as { sessions: Map<string, unknown> }).sessions.has(id)
const cardOf = (h: H, id: string): PermissionRequest | undefined => h.requests(id).at(-1)

/** A finished Copilot session that says `Fake Copilot reply to: <text>`. */
async function copilotSession(h: H, message = 'hello copilot'): Promise<SessionSummary> {
  const s = await h.manager.start({ profileId: 'pk', projectPath: '/tmp/project', firstMessage: message })
  await until(() => h.current(s.id).status === 'idle' && h.current(s.id).turns === 1, 'the Copilot turn')
  return s
}

describe('B1: a Claude session reads a Copilot session', () => {
  it('gets Copilot: lines and the Provider header, with a notice naming (Copilot)', async () => {
    const h = setup()
    const target = await copilotSession(h)
    const reader = await h.manager.start({ profileId: 'pc', projectPath: '/tmp/project', firstMessage: `look at ${sessionLinkOf(target.id)}` })
    expect(h.notices(reader.id)).toContain(`info: This session can now read "hello copilot" on Test-Copilot (Copilot). What it reads goes to this session's subscription.`)
    const read = await h.links.service.read(reader.id, { link: sessionLinkOf(target.id) })
    expect(read.isError).toBe(false)
    expect(read.text).toContain('Provider: Copilot')
    expect(read.text).toContain('Account: Test-Copilot')
    expect(read.text).toContain('Copilot: Fake Copilot reply to: hello copilot')
    expect(read.text).not.toContain('Claude:')
    const wait = await h.links.service.wait(reader.id, { link: sessionLinkOf(target.id) })
    expect(wait.text).toContain('Last from Copilot: Fake Copilot reply to: hello copilot')
  })

  it('the Claude and Codex notices keep their words', async () => {
    const h = setup()
    const target = await h.manager.start({ profileId: 'pc', projectPath: '/tmp/project', firstMessage: 'claude work' })
    const reader = await h.manager.start({ profileId: 'pk', projectPath: '/tmp/project', firstMessage: `see ${sessionLinkOf(target.id)}`, })
    expect(h.notices(reader.id).some((n) => n.includes('on Test-Claude (Claude). What it reads'))).toBe(true)
  })
})

describe('B1.4, B1.5: a Copilot session that is not open is read from its row and its files', () => {
  const stored = (over: Partial<SessionSummary> = {}): SessionSummary => ({
    id: '3f2a9c10-1111-4222-8333-444455556666',
    profileId: 'pk',
    accountId: 'k1',
    projectPath: '/tmp/project',
    title: 'Stored Copilot work',
    titleSource: 'manual',
    origin: 'dozer',
    status: 'idle',
    waitingKind: null,
    unread: false,
    needsMeSince: null,
    model: null,
    permissionMode: 'default',
    copilotMode: 'ask',
    copilotSessionId: 'cop-1',
    startedAt: '2026-11-16T09:00:00.000Z',
    endedAt: null,
    turns: 1,
    ...over
  })
  const earlier: ChatEvent[] = [
    { type: 'user_message', id: 'u1', text: 'earlier question', attachments: [], at: '2026-11-16T09:00:01.000Z' },
    { type: 'assistant_message', messageId: 'a1', blocks: [{ type: 'text', text: 'earlier copilot answer' }], model: '', at: '2026-11-16T09:00:02.000Z' }
  ]

  it('is read through a stubbed copilotArchiveReplay, once; no session is added and no client is opened', async () => {
    const h = setup()
    const target = stored()
    h.repository.upsert(target)
    const replay = vi.spyOn(h.manager, 'copilotArchiveReplay').mockResolvedValue(earlier)
    const reader = await h.manager.start({ profileId: 'pc', projectPath: '/tmp/project', firstMessage: `see ${sessionLinkOf(target.id)}` })
    const read = await h.links.service.read(reader.id, { link: sessionLinkOf(target.id) })
    expect(read.isError).toBe(false)
    expect(read.text).toContain('Provider: Copilot')
    expect(read.text).toContain('You: earlier question')
    expect(read.text).toContain('Copilot: earlier copilot answer')
    expect(replay).toHaveBeenCalledTimes(1)
    expect(hasOpen(h, target.id)).toBe(false)
    expect(h.fake.opened).toBe(0)
  })

  it('a row without copilotSessionId has no entries and never replays', async () => {
    const h = setup()
    const target = stored({ copilotSessionId: undefined, started: false, turns: 0 })
    h.repository.upsert(target)
    const replay = vi.spyOn(h.manager, 'copilotArchiveReplay').mockResolvedValue(earlier)
    const reader = await h.manager.start({ profileId: 'pc', projectPath: '/tmp/project', firstMessage: `see ${sessionLinkOf(target.id)}` })
    const read = await h.links.service.read(reader.id, { link: sessionLinkOf(target.id) })
    expect(read.text).toContain('No conversation yet.')
    expect(replay).not.toHaveBeenCalled()
  })

  it('a replay that throws is one warning notice, never a throw', async () => {
    const h = setup()
    const target = stored()
    h.repository.upsert(target)
    vi.spyOn(h.manager, 'copilotArchiveReplay').mockRejectedValue(new Error('folder gone...'))
    const reader = await h.manager.start({ profileId: 'pc', projectPath: '/tmp/project', firstMessage: `see ${sessionLinkOf(target.id)}` })
    const read = await h.links.service.read(reader.id, { link: sessionLinkOf(target.id) })
    expect(read.isError).toBe(false)
    expect(read.text).toContain('Notice (warning): Copilot could not load this session: folder gone.')
  })

  it('an open session whose history is still pending reads the replay first, then its own events', async () => {
    const h = setup()
    const target = await copilotSession(h, 'live copilot')
    ;(h.manager as unknown as { sessions: Map<string, { copilotHistoryPending?: boolean }> }).sessions.get(target.id)!.copilotHistoryPending = true
    const replay = vi.spyOn(h.manager, 'copilotArchiveReplay').mockResolvedValue(earlier)
    const events = await h.manager.linkEvents(target.id)
    expect(replay).toHaveBeenCalledTimes(1)
    expect(events[0]).toMatchObject({ type: 'user_message', text: 'earlier question' })
    expect(JSON.stringify(events.slice(2))).toContain('Fake Copilot reply to: live copilot')
  })

  it('an open session with its history loaded gives its own events and never replays', async () => {
    const h = setup()
    const target = await copilotSession(h, 'live copilot')
    const replay = vi.spyOn(h.manager, 'copilotArchiveReplay').mockResolvedValue(earlier)
    const events = await h.manager.linkEvents(target.id)
    expect(replay).not.toHaveBeenCalled()
    expect(JSON.stringify(events)).toContain('Fake Copilot reply to: live copilot')
  })
})

describe('B2: the link tools inside a Copilot session', () => {
  it('a Copilot chat gets read and wait only; a session seven (slices 121b, 175b); a nested one seven', async () => {
    const h = setup({ hold: true })
    const parent = await h.manager.start({ profileId: 'pk', projectPath: '/tmp/project', firstMessage: 'go' })
    await until(() => h.fake.sessions.length === 1, 'the session')
    expect(toolNames(h.fake.sessions[0]!.config)).toEqual(['read_session', 'wait_for_session', 'start_session', 'list_spaces', 'list_profiles', 'mark_session_done', 'send_to_session', 'list_sessions'])
    const chat = await h.manager.startChat({ accountId: 'k1', firstMessage: 'chat' })
    await until(() => h.fake.sessions.length === 2, 'the chat session')
    expect(toolNames(h.fake.sessions[1]!.config)).toEqual(['read_session', 'wait_for_session'])
    const call = h.fake.sessions[0]!.callTool('start_session', { title: 'Nested', prompt: 'p' })
    await until(() => cardOf(h, parent.id) !== undefined, 'the start card')
    await h.manager.answer(parent.id, cardOf(h, parent.id)!.id, { kind: 'allow_once' })
    await call
    await until(() => h.fake.sessions.length === 3, 'the nested session')
    expect(toolNames(h.fake.sessions[2]!.config)).toEqual(['read_session', 'wait_for_session', 'start_session', 'list_spaces', 'list_profiles', 'mark_session_done', 'send_to_session', 'list_sessions']) // slice 175b: a nested session may start a linked one
    expect(chat.id).toBeTruthy()
  })

  it('read_session of a pasted Claude link answers its text; an ungranted one the access refusal; wait_for_session of an idle Codex session answers at once', async () => {
    const h = setup({ hold: true })
    const claudeSession = await h.manager.start({ profileId: 'pc', projectPath: '/tmp/project', firstMessage: 'claude task' })
    const other = await h.manager.start({ profileId: 'pc', projectPath: '/tmp/project', firstMessage: 'secret task' })
    const codexSession = await h.manager.start({ profileId: 'px', projectPath: '/tmp/project', firstMessage: 'codex task' })
    await until(() => h.codexFakes[0]?.threads.activeTurnId() !== null && h.codexFakes[0] !== undefined, 'the Codex turn')
    h.codexFakes[0]!.threads.finishTurn()
    await until(() => h.current(codexSession.id).status === 'idle', 'the Codex session idle')
    const s = await h.manager.start({ profileId: 'pk', projectPath: '/tmp/project', firstMessage: `read ${sessionLinkOf(claudeSession.id)} and ${sessionLinkOf(codexSession.id)}` })
    await until(() => h.fake.sessions.length === 1, 'the Copilot session')
    const session = h.fake.sessions[0]!
    const granted = await session.callTool('read_session', { link: sessionLinkOf(claudeSession.id) })
    expect(granted).toMatchObject({ resultType: 'success' })
    expect(text(granted)).toContain('Provider: Claude')
    expect(text(granted)).toContain('You: claude task')
    const refused = await session.callTool('read_session', { link: sessionLinkOf(other.id) })
    expect(refused).toMatchObject({ resultType: 'failure' })
    expect(text(refused)).toContain('This session has no access to that session.')
    const waited = await session.callTool('wait_for_session', { link: sessionLinkOf(codexSession.id) })
    expect(waited).toMatchObject({ resultType: 'success' })
    expect(text(waited)).toContain('Provider: Codex')
    expect(s.id).toBeTruthy()
  })

  it('Stop during wait_for_session (the target keeps working) ends the call with Wait cancelled.', async () => {
    const h = setup({ hold: true })
    const target = await h.manager.start({ profileId: 'pc', projectPath: '/tmp/project', firstMessage: 'long claude task' })
    const reader = await h.manager.start({ profileId: 'pk', projectPath: '/tmp/project', firstMessage: `wait for ${sessionLinkOf(target.id)}` })
    await until(() => h.fake.sessions.length === 1, 'the reader session')
    const call = h.fake.sessions[0]!.callTool('wait_for_session', { link: sessionLinkOf(target.id) })
    await until(() => h.sleeps.count >= 2, 'the wait to poll')
    await h.manager.stop(reader.id)
    expect(text(await call)).toBe('Wait cancelled.')
    expect(h.current(target.id).status).toBe('working')
  })
})

describe('B3: a nested Copilot session from a Copilot parent', () => {
  it('start_session raises a CopilotStartSession card naming the mode; Allow once starts a Copilot child with the parent mode, model and effort; nothing piles up in codexAnswers', async () => {
    const h = setup({ hold: true })
    const parent = await h.manager.start({ profileId: 'pk', projectPath: '/tmp/project', firstMessage: 'main task', copilotMode: 'acceptEdits', model: 'gpt-p', effort: 'high' })
    await until(() => h.fake.sessions.length === 1, 'the parent session')
    const call = h.fake.sessions[0]!.callTool('start_session', { title: 'fix tests', prompt: 'run them' })
    await until(() => cardOf(h, parent.id) !== undefined, 'the start card')
    const card = cardOf(h, parent.id)!
    expect(card.toolName).toBe('CopilotStartSession')
    expect(card.input).toEqual({ title: 'fix tests', prompt: 'run them' })
    expect(card.decisionReason).toBe('Starts a nested Copilot session on this profile, in this folder, in Accept edits mode. It runs on this subscription.')
    await h.manager.answer(parent.id, card.id, { kind: 'allow_once' })
    const answer = await call
    expect(answer).toMatchObject({ resultType: 'success' })
    expect(text(answer)).toMatch(/^Started nested session "fix tests": dozer:\/\/session\/[0-9a-f-]{36}\./)
    const child = h.manager.list().find((s) => s.parentSessionId === parent.id)!
    expect(child).toMatchObject({ title: 'fix tests', accountId: 'k1', profileId: 'pk', projectPath: '/tmp/project', copilotMode: 'acceptEdits', model: 'gpt-p', effort: 'high' })
    expect(h.grants.has(parent.id, child.id)).toBe(true)
    await until(() => h.fake.sessions.length === 2 && h.fake.sessions[1]!.sent.length === 1, 'the child turn')
    expect(String(h.fake.sessions[1]!.sent[0]!['prompt'])).toContain('[Dozer] From parent session')
    expect((h.manager as unknown as { codexAnswers: Map<string, unknown> }).codexAnswers.size).toBe(0)
  })

  it('Deny answers the refusal text and starts nothing; so does Stop of the parent while the card waits', async () => {
    const h = setup({ hold: true })
    const parent = await h.manager.start({ profileId: 'pk', projectPath: '/tmp/project', firstMessage: 'main task' })
    await until(() => h.fake.sessions.length === 1, 'the parent session')
    const denied = h.fake.sessions[0]!.callTool('start_session', { title: 'Fix', prompt: 'p' })
    await until(() => cardOf(h, parent.id) !== undefined, 'the start card')
    await h.manager.answer(parent.id, cardOf(h, parent.id)!.id, { kind: 'deny' })
    expect(await denied).toEqual({ textResultForLlm: 'The user did not allow this nested session.', resultType: 'failure', error: 'The user did not allow this nested session.' })
    expect(h.manager.list().filter((s) => s.parentSessionId === parent.id)).toHaveLength(0)

    const before = h.requests(parent.id).length
    const stopped = h.fake.sessions[0]!.callTool('start_session', { title: 'Fix', prompt: 'p' })
    await until(() => h.requests(parent.id).length > before, 'the second card')
    await h.manager.stop(parent.id)
    expect(text(await stopped)).toBe('The user did not allow this nested session.')
    expect(h.manager.list().filter((s) => s.parentSessionId === parent.id)).toHaveLength(0)
    expect((h.manager as unknown as { codexAnswers: Map<string, unknown> }).codexAnswers.size).toBe(0)
  })

  it('the child turn ending while the parent is idle is sent to the parent through the Copilot path, no Claude run is launched', async () => {
    const h = setup({ hold: true })
    const parent = await h.manager.start({ profileId: 'pk', projectPath: '/tmp/project', firstMessage: 'main task' })
    await until(() => h.fake.sessions.length === 1, 'the parent session')
    const call = h.fake.sessions[0]!.callTool('start_session', { title: 'Fix tests', prompt: 'run' })
    await until(() => cardOf(h, parent.id) !== undefined, 'the start card')
    await h.manager.answer(parent.id, cardOf(h, parent.id)!.id, { kind: 'allow_once' })
    await call
    h.fake.sessions[0]!.idle()
    await until(() => h.current(parent.id).status === 'idle', 'the parent idle')
    await until(() => h.fake.sessions[1]?.sent.length === 1, 'the child turn')
    h.fake.sessions[1]!.idle()
    await until(() => h.fake.sessions[0]!.sent.length === 2, 'the notice turn of the parent')
    const sent = String(h.fake.sessions[0]!.sent[1]!['prompt'])
    expect(sent.startsWith('[Dozer] From nested session "Fix tests"')).toBe(true)
    expect(sent).toContain('The task you gave it finished.')
    expect(h.runs).toHaveLength(0)
  })

  it('a stopped parent gets the info Not sent to Copilot: this session is stopped.', async () => {
    const h = setup({ hold: true })
    const parent = await h.manager.start({ profileId: 'pk', projectPath: '/tmp/project', firstMessage: 'main task' })
    await until(() => h.fake.sessions.length === 1, 'the parent session')
    const call = h.fake.sessions[0]!.callTool('start_session', { title: 'Fix', prompt: 'p' })
    await until(() => cardOf(h, parent.id) !== undefined, 'the start card')
    await h.manager.answer(parent.id, cardOf(h, parent.id)!.id, { kind: 'allow_once' })
    await call
    await h.manager.stop(parent.id)
    await until(() => h.current(parent.id).status !== 'working', 'the parent stopped')
    await until(() => h.fake.sessions[1]?.sent.length === 1, 'the child turn')
    h.fake.sessions[1]!.idle()
    await until(() => h.notices(parent.id).some((n) => n.includes('Not sent to ')), 'the not-sent notice')
    expect(h.notices(parent.id).find((n) => n.includes('Not sent to '))).toBe('info: Nested session "Fix" finished. Not sent to Copilot: this session is stopped.')
  })

  it('P12: a Claude parent starts a Claude child on its own account, even with a Copilot account present', async () => {
    const h = setup({ hold: true })
    const parent = await h.manager.start({ profileId: 'pc', projectPath: '/tmp/project', firstMessage: 'main task' })
    const call = h.links.service.start(parent.id, { title: 'Fix', prompt: 'p' })
    await until(() => cardOf(h, parent.id) !== undefined, 'the start card')
    expect(cardOf(h, parent.id)!.toolName).not.toBe('CopilotStartSession')
    await h.manager.answer(parent.id, cardOf(h, parent.id)!.id, { kind: 'allow_once' })
    expect((await call).isError).toBe(false)
    expect(h.manager.list().find((s) => s.parentSessionId === parent.id)).toMatchObject({ accountId: 'c1' })
    expect(h.fake.opened).toBe(0)
  })
})

describe('the dev fake Copilot (smoke): list-tools, call-read and call-start', () => {
  it('list-tools names the tools; call-read of a Claude link answers its content with a DozerLink card; call-start raises the card and starts a nested Copilot session', async () => {
    const dev = createDevFakeCopilot({ loginMs: 1, env: { DOZER_HOME: join(dir, 'home') } })
    const h = setup({ open: ((account: never) => dev.open(account)) as never })
    const target = await h.manager.start({ profileId: 'pc', projectPath: '/tmp/project', firstMessage: 'claude task' })
    const s = await h.manager.start({ profileId: 'pk', projectPath: '/tmp/project', firstMessage: 'list-tools' })
    const got = (): string => h.events(s.id).flatMap((e) => (e.type === 'assistant_message' ? e.blocks.flatMap((b) => (b.type === 'text' ? [b.text] : [])) : [])).join('\n')
    await until(() => got().includes('(tool:'), 'the reply with the tool names')
    expect(got()).toContain('read_session, wait_for_session, start_session, list_spaces, list_profiles, mark_session_done, send_to_session, list_sessions')
    await until(() => h.current(s.id).status === 'idle', 'idle')
    await h.manager.send(s.id, `see ${sessionLinkOf(target.id)} call-read ${sessionLinkOf(target.id)}`)
    await until(() => got().includes('Account: Test-Claude'), 'the reply with the read')
    expect(got()).toContain('Session: "claude task"')
    expect(h.events(s.id).some((e) => e.type === 'assistant_message' && e.blocks.some((b) => b.type === 'tool_use' && b.name === 'DozerLink'))).toBe(true)
    await until(() => h.current(s.id).status === 'idle', 'idle')

    await h.manager.send(s.id, 'call-start please')
    await until(() => h.requests(s.id).length > 0, 'the start card')
    const card = h.requests(s.id).at(-1)!
    expect(card.toolName).toBe('CopilotStartSession')
    await h.manager.answer(s.id, card.id, { kind: 'allow_once' })
    await until(() => h.manager.list().some((c) => c.parentSessionId === s.id), 'the nested session')
    expect(h.manager.list().find((c) => c.parentSessionId === s.id)).toMatchObject({ title: 'Fake nested', accountId: 'k1' })
  })
})
