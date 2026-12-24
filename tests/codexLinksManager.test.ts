import { mkdtempSync, realpathSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { createDevFakeCodex } from '../src/main/codex/devFakeCodex'
import { RpcError } from '../src/main/codex/rpc'
import { openDatabase, type DozerDb } from '../src/main/db/database'
import { makeLinkGrants } from '../src/main/sessionLinks/grants'
import { createSessionLinks } from '../src/main/sessionLinks/instance'
import type { HandoverDeps, SessionManager, SessionManagerDeps } from '../src/main/sessions/manager'
import type { ChatEvent, PermissionRequest, SessionSummary } from '../src/shared/contracts'
import { sessionLinkOf } from '../src/shared/sessionLinks'
import { createFakeCodex, type FakeCodex } from './fakes/fakeCodex'
import { scriptThreads, type ThreadScript, type ThreadsHandle } from './fakes/fakeCodexThreads'
import { createHarness, makeAccount, makeProfile } from './fakes/sessionsHarness'

// Slice 78a, B1-B3: links in both directions between Codex and Claude sessions, the link tools inside a Codex session, and nested Codex
// sessions. Fakes and temp folders only; the live call path is [not verified live].
const codex = makeAccount({ id: 'x1', label: 'Test-Codex', configDir: '/tmp/dozer-test/accounts/x1/codex', provider: 'codex' })
const claude = makeAccount({ id: 'c1', label: 'Test-Claude', configDir: '/tmp/dozer-test/accounts/c1/claude' })
const profiles = [makeProfile({ id: 'px', name: 'Test-On-Codex', accountId: 'x1' }), makeProfile({ id: 'pc', name: 'Test-On-Claude', accountId: 'c1' })]

let dir: string
let cdb: DozerDb
beforeEach(() => {
  dir = realpathSync(mkdtempSync(join(tmpdir(), 'dozer-codex-links-')))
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

function setup(script: Partial<ThreadScript> = {}, hook: (fake: FakeCodex, threads: ThreadsHandle, index: number) => void = () => undefined, connect?: SessionManagerDeps['connectCodex']) {
  const fakes: Array<{ fake: FakeCodex; threads: ThreadsHandle; stopped: boolean }> = []
  const sleeps = { count: 0 }
  const holder: { manager?: SessionManager } = {}
  const grants = makeLinkGrants(cdb)
  const links = createSessionLinks({ grants, getSummary: (id) => holder.manager!.list().find((s) => s.id === id), manager: () => holder.manager!, now: () => Date.now(), sleep: async () => (sleeps.count++, new Promise<void>((resolve) => setTimeout(resolve, 5))) })
  const handover: HandoverDeps = { listProfiles: () => profiles, listAccounts: () => [codex, claude], locate: async () => undefined, copy: async () => ({ bytes: 0, from: 'account', files: [] }) as never }
  const h = createHarness(profiles.map((p) => ({ ...p })), [codex, claude], {
    sessionLinks: links,
    handover,
    archiveRoot: () => join(dir, 'archive'),
    connectCodex: connect ?? (() => {
      const fake = createFakeCodex()
      const threads = scriptThreads(fake, script)
      hook(fake, threads, fakes.length)
      const entry = { fake, threads, stopped: false }
      fakes.push(entry)
      return { transport: fake.transport, stop: async () => ((entry.stopped = true), void fake.end('exit 0')) }
    })
  })
  holder.manager = h.manager
  const current = (id: string): SessionSummary => h.manager.list().find((s) => s.id === id)!
  const notices = (id: string): string[] => h.events(id).flatMap((e: ChatEvent) => (e.type === 'notice' ? [`${e.level}: ${e.text}`] : []))
  return { ...h, fakes, sleeps, links, grants, current, notices }
}
type H = ReturnType<typeof setup>

const names = (params: Record<string, unknown> | undefined): string[] => ((params?.['dynamicTools'] as Array<{ name: string }> | undefined) ?? []).map((t) => t.name)

/** A finished Codex session that says `Fake Codex reply to: <text>`. */
async function codexSession(h: H, text = 'hello codex'): Promise<SessionSummary> {
  const s = await h.manager.start({ profileId: 'px', projectPath: '/tmp/project', firstMessage: text })
  await until(() => h.current(s.id).status === 'idle' && h.current(s.id).turns === 1, 'the Codex turn')
  return s
}

describe('B1: a Claude session reads a Codex session', () => {
  it('gets Codex: lines, the Provider header and a notice naming (Codex)', async () => {
    const h = setup()
    const target = await codexSession(h)
    const reader = await h.manager.start({ profileId: 'pc', projectPath: '/tmp/project', firstMessage: `look at ${sessionLinkOf(target.id)}` })
    expect(h.notices(reader.id)).toContain(`info: This session can now read "hello codex" on Test-Codex (Codex). What it reads goes to this session's subscription.`)
    const read = await h.links.service.read(reader.id, { link: sessionLinkOf(target.id) })
    expect(read.isError).toBe(false)
    expect(read.text).toContain('Provider: Codex')
    expect(read.text).toContain('Account: Test-Codex')
    expect(read.text).toContain('Codex: Fake Codex reply to: hello codex')
    expect(read.text).not.toContain('Claude:')
    const wait = await h.links.service.wait(reader.id, { link: sessionLinkOf(target.id) })
    expect(wait.isError).toBe(false)
    expect(wait.text).toContain('Last from Codex: Fake Codex reply to: hello codex')
  })

  it('a Claude target keeps Claude: and says Provider: Claude; the notice names (Claude)', async () => {
    const h = setup()
    const target = await h.manager.start({ profileId: 'pc', projectPath: '/tmp/project', firstMessage: 'claude work' })
    h.runs.find((r) => r.options.sessionId === target.id)!.emit({ type: 'assistant', uuid: 'u1', session_id: target.id, parent_tool_use_id: null, message: { id: 'm1', role: 'assistant', model: 'm', content: [{ type: 'text', text: 'claude says hi' }] } } as never)
    const reader = await h.manager.start({ profileId: 'px', projectPath: '/tmp/project', firstMessage: `see ${sessionLinkOf(target.id)}` })
    expect(h.notices(reader.id).some((n) => n.includes('on Test-Claude (Claude). What it reads'))).toBe(true)
    const read = await h.links.service.read(reader.id, { link: sessionLinkOf(target.id) })
    expect(read.text).toContain('Provider: Claude')
    expect(read.text).toContain('Claude: claude says hi')
  })
})

describe('B2: the link tools inside a Codex session', () => {
  it('thread/start carries the dynamic tools and the instruction (slice 121b: five for a folder session); a chat gets two', async () => {
    const h = setup({ hold: true })
    const s = await h.manager.start({ profileId: 'px', projectPath: '/tmp/project', firstMessage: 'go' })
    await until(() => h.fakes[0]!.threads.threadStarts.length === 1, 'thread/start')
    const first = h.fakes[0]!.threads.threadStarts[0]!
    expect(names(first)).toEqual(['read_session', 'wait_for_session', 'start_session', 'list_spaces', 'list_profiles', 'mark_session_done', 'send_to_session', 'list_sessions']) // slice 175b: the space tools
    expect(String(first['developerInstructions'])).toContain('dozer://session/<id>')
    expect(s.id).toBeTruthy()
    const chat = await h.manager.startChat({ accountId: 'x1', firstMessage: 'chat' })
    await until(() => h.fakes[1]?.threads.threadStarts.length === 1, 'the chat thread/start')
    expect(names(h.fakes[1]!.threads.threadStarts[0])).toEqual(['read_session', 'wait_for_session'])
    expect(chat.id).toBeTruthy()
  })

  it('read_session of a granted Claude session answers its text; an ungranted one the access refusal', async () => {
    const h = setup({ hold: true })
    const claudeSession = await h.manager.start({ profileId: 'pc', projectPath: '/tmp/project', firstMessage: 'claude task' })
    const other = await h.manager.start({ profileId: 'pc', projectPath: '/tmp/project', firstMessage: 'secret task' })
    const s = await h.manager.start({ profileId: 'px', projectPath: '/tmp/project', firstMessage: `read ${sessionLinkOf(claudeSession.id)}` })
    await until(() => h.fakes[0]?.threads.activeTurnId() !== null, 'the Codex turn')
    const granted = (await h.fakes[0]!.threads.toolCall('read_session', { link: sessionLinkOf(claudeSession.id) })) as { contentItems: Array<{ type: string; text: string }>; success: boolean }
    expect(granted.success).toBe(true)
    expect(granted.contentItems[0]!.type).toBe('inputText')
    expect(granted.contentItems[0]!.text).toContain('Provider: Claude')
    expect(granted.contentItems[0]!.text).toContain('You: claude task')
    const refused = (await h.fakes[0]!.threads.toolCall('read_session', { link: sessionLinkOf(other.id) })) as { contentItems: Array<{ text: string }>; success: boolean }
    expect(refused.success).toBe(false)
    expect(refused.contentItems[0]!.text).toContain('This session has no access to that session.')
    const unknown = (await h.fakes[0]!.threads.toolCall('format_disk', {})) as { contentItems: Array<{ text: string }>; success: boolean }
    expect(unknown).toEqual({ contentItems: [{ type: 'inputText', text: 'Dozer has no tool format_disk.' }], success: false })
    expect(s.id).toBeTruthy()
  })

  it('a thread/start that rejects dynamicTools starts again without them and shows the warning', async () => {
    const starts: Array<Record<string, unknown>> = []
    const h = setup({}, (fake) =>
      fake.on('thread/start', (params) => {
        starts.push(params as Record<string, unknown>)
        if ((params as Record<string, unknown>)['dynamicTools'] !== undefined) throw new RpcError(-32600, 'dynamicTools are not supported')
        return { thread: { id: 'thr-1' }, model: 'fake-codex-model' }
      })
    )
    const s = await h.manager.start({ profileId: 'px', projectPath: '/tmp/project', firstMessage: 'hello' })
    await until(() => h.current(s.id).status === 'idle' && h.current(s.id).turns === 1, 'the turn')
    expect(starts).toHaveLength(2)
    expect(names(starts[0])).toHaveLength(8)
    expect(starts[1]).not.toHaveProperty('dynamicTools')
    expect(String(starts[1]!['developerInstructions'] ?? '')).not.toContain('dozer://session/<id>')
    expect(h.notices(s.id)).toContain("warning: Codex could not load Dozer' session tools; links from this session are off.")
    expect(h.current(s.id).codexThreadId).toBe('thr-1')
  })

  it('a call after the tools were refused answers the unknown-tool text, and no process errors', async () => {
    const h = setup({ hold: true }, (fake) =>
      fake.on('thread/start', (params) => {
        if ((params as Record<string, unknown>)['dynamicTools'] !== undefined) throw new RpcError(-32600, 'no')
        return { thread: { id: 'thr-1' }, model: 'fake-codex-model' }
      })
    )
    await h.manager.start({ profileId: 'px', projectPath: '/tmp/project', firstMessage: 'hello' })
    await until(() => h.fakes[0]?.threads.activeTurnId() !== null, 'the turn')
    const out = await h.fakes[0]!.threads.toolCall('read_session', { link: 'dozer://session/x' })
    expect(out).toEqual({ contentItems: [{ type: 'inputText', text: 'Dozer has no tool read_session.' }], success: false })
  })
})

describe('B3: a nested Codex session from a Codex parent', () => {
  const cardOf = (h: H, id: string): PermissionRequest | undefined => h.requests(id).at(-1)

  it('start_session raises a CodexStartSession card; Allow once starts a child with the parent mode, model and effort; its end reaches the parent through the Codex send path', async () => {
    const h = setup({ hold: true })
    const parent = await h.manager.start({ profileId: 'px', projectPath: '/tmp/project', firstMessage: 'main task', codexMode: 'readOnly', model: 'fake-codex-small', effort: 'high' })
    await until(() => h.fakes[0]?.threads.activeTurnId() !== null, 'the parent turn')
    const call = h.fakes[0]!.threads.toolCall('start_session', { title: 'Fix tests', prompt: 'run the tests' })
    await until(() => cardOf(h, parent.id) !== undefined, 'the start card')
    const card = cardOf(h, parent.id)!
    expect(card.toolName).toBe('CodexStartSession')
    expect(card.input).toEqual({ title: 'Fix tests', prompt: 'run the tests' })
    expect(card.decisionReason).toBe('Starts a nested Codex session on this profile, in this folder, in Ask before every change mode. It runs on this subscription.')
    await h.manager.answer(parent.id, card.id, { kind: 'allow_once' })
    const answer = (await call) as { contentItems: Array<{ text: string }>; success: boolean }
    expect(answer.success).toBe(true)
    expect(answer.contentItems[0]!.text).toMatch(/^Started nested session "Fix tests": dozer:\/\/session\/[0-9a-f-]{36}\./)

    const child = h.manager.list().find((s) => s.parentSessionId === parent.id)!
    expect(child).toMatchObject({ title: 'Fix tests', accountId: 'x1', profileId: 'px', projectPath: '/tmp/project', codexMode: 'readOnly', model: 'fake-codex-small', effort: 'high' })
    await until(() => h.fakes[1]?.threads.turnStarts.length === 1, 'the child turn')
    expect(JSON.stringify(h.fakes[1]!.threads.turnStarts[0])).toContain('[Dozer] From parent session')
    expect(names(h.fakes[1]!.threads.threadStarts[0])).toEqual(['read_session', 'wait_for_session', 'start_session', 'list_spaces', 'list_profiles', 'mark_session_done', 'send_to_session', 'list_sessions']) // slice 175b: a nested session may start a linked one (a nested start without a space is refused), and message
    expect(h.grants.has(parent.id, child.id)).toBe(true)

    // The parent's turn ends first, then the child's: the notice goes out as a new turn of the idle parent, through the Codex send path.
    h.fakes[0]!.threads.finishTurn()
    await until(() => h.current(parent.id).status === 'idle', 'the parent idle')
    h.fakes[1]!.threads.finishTurn()
    await until(() => h.fakes[0]!.threads.turnStarts.length === 2, 'the notice turn of the parent')
    const sent = JSON.stringify(h.fakes[0]!.threads.turnStarts[1])
    expect(sent).toContain('[Dozer] From nested session \\"Fix tests\\"')
    expect(sent).toContain('The task you gave it finished.')
    expect(h.runs).toHaveLength(0) // no Claude process was started for it
  })

  it('Deny answers the tool with the refusal text and starts nothing', async () => {
    const h = setup({ hold: true })
    const parent = await h.manager.start({ profileId: 'px', projectPath: '/tmp/project', firstMessage: 'main task' })
    await until(() => h.fakes[0]?.threads.activeTurnId() !== null, 'the parent turn')
    const call = h.fakes[0]!.threads.toolCall('start_session', { title: 'Fix', prompt: 'p' })
    await until(() => cardOf(h, parent.id) !== undefined, 'the start card')
    await h.manager.answer(parent.id, cardOf(h, parent.id)!.id, { kind: 'deny' })
    expect(await call).toEqual({ contentItems: [{ type: 'inputText', text: 'The user did not allow this nested session.' }], success: false })
    expect(h.manager.list().filter((s) => s.parentSessionId === parent.id)).toHaveLength(0)
  })

  it('a not-sent notice of a stopped Codex parent says Codex', async () => {
    const h = setup({ hold: true })
    const parent = await h.manager.start({ profileId: 'px', projectPath: '/tmp/project', firstMessage: 'main task' })
    await until(() => h.fakes[0]?.threads.activeTurnId() !== null, 'the parent turn')
    const call = h.fakes[0]!.threads.toolCall('start_session', { title: 'Fix', prompt: 'p' })
    await until(() => cardOf(h, parent.id) !== undefined, 'the start card')
    await h.manager.answer(parent.id, cardOf(h, parent.id)!.id, { kind: 'allow_once' })
    await call
    await h.manager.stop(parent.id)
    await until(() => h.current(parent.id).status !== 'working', 'the parent stopped')
    h.fakes[1]!.threads.finishTurn()
    await until(() => h.notices(parent.id).some((n) => n.includes('Not sent to ')), 'the not-sent notice')
    expect(h.notices(parent.id).find((n) => n.includes('Not sent to '))).toContain('Not sent to Codex:')
  })
})

describe('P-e: Stop and the end of the process end a call in flight', () => {
  const cardOf = (h: H, id: string): PermissionRequest | undefined => h.requests(id).at(-1)
  /** A Claude session that keeps working, and a Codex reader that was given its link and runs a held turn. */
  async function readerOfWorking(h: H): Promise<{ target: SessionSummary; reader: SessionSummary }> {
    const target = await h.manager.start({ profileId: 'pc', projectPath: '/tmp/project', firstMessage: 'long claude task' })
    const reader = await h.manager.start({ profileId: 'px', projectPath: '/tmp/project', firstMessage: `wait for ${sessionLinkOf(target.id)}` })
    await until(() => h.fakes[0]?.threads.activeTurnId() !== null, 'the reader turn')
    return { target, reader }
  }
  const text = (answer: unknown): string => (answer as { contentItems: Array<{ text: string }> }).contentItems[0]!.text

  it('Stop during a wait_for_session ends the wait at once with Wait cancelled., before the slow interrupt answer', async () => {
    const h = setup({ hold: true, interruptDelayMs: 600 })
    const { target, reader } = await readerOfWorking(h)
    const call = h.fakes[0]!.threads.toolCall('wait_for_session', { link: sessionLinkOf(target.id) })
    await until(() => h.sleeps.count >= 2, 'the wait to poll')
    let stopDone = false
    const stopping = h.manager.stop(reader.id).then(() => void (stopDone = true))
    const answer = await call
    expect(text(answer)).toBe('Wait cancelled.')
    expect(stopDone).toBe(false) // the abort of the call, not the end of the turn, ended the wait
    await stopping
  })

  it('Stop with a pending CodexStartSession card answers the tool with the refusal text and starts no child', async () => {
    const h = setup({ hold: true })
    const parent = await h.manager.start({ profileId: 'px', projectPath: '/tmp/project', firstMessage: 'main task' })
    await until(() => h.fakes[0]?.threads.activeTurnId() !== null, 'the parent turn')
    const call = h.fakes[0]!.threads.toolCall('start_session', { title: 'Fix', prompt: 'p' })
    await until(() => cardOf(h, parent.id) !== undefined, 'the start card')
    await h.manager.stop(parent.id)
    expect(await call).toEqual({ contentItems: [{ type: 'inputText', text: 'The user did not allow this nested session.' }], success: false })
    expect(h.manager.list().filter((s) => s.parentSessionId === parent.id)).toHaveLength(0)
  })

  it('the process ending during a wait ends the wait loop', async () => {
    const h = setup({ hold: true })
    const { target } = await readerOfWorking(h)
    void h.fakes[0]!.threads.toolCall('wait_for_session', { link: sessionLinkOf(target.id) }).catch(() => undefined)
    await until(() => h.sleeps.count >= 2, 'the wait to poll')
    h.fakes[0]!.fake.end('crashed')
    await new Promise((resolve) => setTimeout(resolve, 60))
    const settled = h.sleeps.count
    await new Promise((resolve) => setTimeout(resolve, 60))
    expect(h.sleeps.count).toBe(settled) // no poll after the end
  })
})

describe('P-m: reading a Codex target that is not open starts no lasting process', () => {
  const stored = (over: Partial<SessionSummary> = {}): SessionSummary => ({
    id: '3f2a9c10-1111-4222-8333-444455556666',
    profileId: 'px',
    accountId: 'x1',
    projectPath: '/tmp/project',
    title: 'Stored Codex work',
    titleSource: 'manual',
    origin: 'dozer',
    status: 'idle',
    waitingKind: null,
    unread: false,
    needsMeSince: null,
    model: null,
    permissionMode: 'default',
    codexMode: 'workspace',
    codexThreadId: 'thr-1',
    startedAt: '2026-11-16T09:00:00.000Z',
    endedAt: null,
    turns: 1,
    ...over
  })
  const history = [
    {
      id: 't1',
      items: [
        { type: 'userMessage', id: 'um1', content: [{ type: 'text', text: 'earlier question', text_elements: [] }] },
        { type: 'agentMessage', id: 'am1', text: 'earlier codex answer', phase: null }
      ]
    }
  ]
  const hasOpen = (h: H, id: string): boolean => (h.manager as unknown as { sessions: Map<string, unknown> }).sessions.has(id)

  it('a stored target is read through a short thread/read process: its messages come, the process is stopped, and no session is added', async () => {
    const h = setup({ history })
    const target = stored()
    h.repository.upsert(target)
    const reader = await h.manager.start({ profileId: 'pc', projectPath: '/tmp/project', firstMessage: `see ${sessionLinkOf(target.id)}` })
    const read = await h.links.service.read(reader.id, { link: sessionLinkOf(target.id) })
    expect(read.isError).toBe(false)
    expect(read.text).toContain('Provider: Codex')
    expect(read.text).toContain('You: earlier question')
    expect(read.text).toContain('Codex: earlier codex answer')
    expect(h.fakes).toHaveLength(1)
    expect(h.fakes[0]!.stopped).toBe(true)
    expect(h.fakes[0]!.threads.threadReads).toHaveLength(1)
    expect(h.fakes[0]!.threads.threadResumes).toHaveLength(0)
    expect(hasOpen(h, target.id)).toBe(false)
  })

  it('an open Codex target keeps using its live events and its own process', async () => {
    const h = setup()
    const target = await codexSession(h, 'live work')
    const reader = await h.manager.start({ profileId: 'pc', projectPath: '/tmp/project', firstMessage: `see ${sessionLinkOf(target.id)}` })
    const read = await h.links.service.read(reader.id, { link: sessionLinkOf(target.id) })
    expect(read.text).toContain('Codex: Fake Codex reply to: live work')
    expect(h.fakes).toHaveLength(1) // no second process for the read
    expect(h.fakes[0]!.threads.threadReads).toHaveLength(0)
  })

  it('a stored target whose read fails is read as a notice, never a throw', async () => {
    const h = setup({ readError: 'thread not found' })
    const target = stored()
    h.repository.upsert(target)
    const reader = await h.manager.start({ profileId: 'pc', projectPath: '/tmp/project', firstMessage: `see ${sessionLinkOf(target.id)}` })
    const read = await h.links.service.read(reader.id, { link: sessionLinkOf(target.id) })
    expect(read.isError).toBe(false)
    expect(read.text).toContain('Notice (warning): Codex could not load this session')
    expect(hasOpen(h, target.id)).toBe(false)
  })

  it('a stored target that never sent has no conversation and starts no process', async () => {
    const h = setup()
    const target = stored({ codexThreadId: null, started: false, turns: 0 })
    h.repository.upsert(target)
    const reader = await h.manager.start({ profileId: 'pc', projectPath: '/tmp/project', firstMessage: `see ${sessionLinkOf(target.id)}` })
    const read = await h.links.service.read(reader.id, { link: sessionLinkOf(target.id) })
    expect(read.text).toContain('No conversation yet.')
    expect(h.fakes).toHaveLength(0)
  })
})

describe('the answers of start cards do not pile up, and a rehydrated parent gets its history first', () => {
  const cardOf = (h: H, id: string): PermissionRequest | undefined => h.requests(id).at(-1)
  const answers = (h: H): number => (h.manager as unknown as { codexAnswers: Map<string, unknown> }).codexAnswers.size

  it('the raw answer of a CodexStartSession card is dropped once the tool call settled (allow and deny)', async () => {
    const h = setup({ hold: true })
    const parent = await h.manager.start({ profileId: 'px', projectPath: '/tmp/project', firstMessage: 'main task' })
    await until(() => h.fakes[0]?.threads.activeTurnId() !== null, 'the parent turn')
    for (const kind of ['allow_once', 'deny'] as const) {
      const before = h.requests(parent.id).length
      const call = h.fakes[0]!.threads.toolCall('start_session', { title: `T-${kind}`, prompt: 'p' })
      await until(() => h.requests(parent.id).length > before, 'the card')
      await h.manager.answer(parent.id, cardOf(h, parent.id)!.id, kind === 'deny' ? { kind: 'deny' } : { kind })
      await call
      expect(answers(h)).toBe(0)
    }
  })

  it('a parent that was closed and is rehydrated reads its history before the notice turn', async () => {
    const history = [{ id: 'h1', items: [{ type: 'agentMessage', id: 'am0', text: 'before the restart', phase: null }] }]
    const h = setup({ hold: true, history })
    const parent = await h.manager.start({ profileId: 'px', projectPath: '/tmp/project', firstMessage: 'main task' })
    await until(() => h.fakes[0]?.threads.activeTurnId() !== null, 'the parent turn')
    const call = h.fakes[0]!.threads.toolCall('start_session', { title: 'Fix tests', prompt: 'run' })
    await until(() => h.requests(parent.id).length > 0, 'the card')
    await h.manager.answer(parent.id, h.requests(parent.id).at(-1)!.id, { kind: 'allow_once' })
    await call
    h.fakes[0]!.threads.finishTurn()
    await until(() => h.current(parent.id).status === 'idle', 'the parent idle')
    // The parent leaves memory (an app restart would do the same); its row stays.
    ;(h.manager as unknown as { sessions: Map<string, unknown> }).sessions.delete(parent.id)
    h.fakes[1]!.threads.finishTurn()
    await until(() => h.fakes[2]?.threads.turnStarts.length === 1, 'the notice turn on the new process')
    expect(h.fakes[2]!.threads.threadResumes[0]).toHaveProperty('initialTurnsPage')
    const events = h.manager.events(parent.id)
    const notice = events.findIndex((e) => e.type === 'user_message' && e.text.includes('From nested session'))
    const old = events.findIndex((e) => e.type === 'assistant_message' && JSON.stringify(e.blocks).includes('before the restart'))
    expect(old).toBeGreaterThanOrEqual(0)
    expect(old).toBeLessThan(notice)
  })
})

describe('the dev fake Codex (smoke): call-read and call-start', () => {
  it('call-read of a Claude link answers its content; call-start raises the card and starts a nested Codex session', async () => {
    const dev = createDevFakeCodex({ loginMs: 1, slowMs: 1, env: { DOZER_HOME: join(dir, 'home') } })
    const h = setup({}, undefined, (account) => dev.connect(account))
    const target = await h.manager.start({ profileId: 'pc', projectPath: '/tmp/project', firstMessage: 'claude task' })
    const s = await h.manager.start({ profileId: 'px', projectPath: '/tmp/project', firstMessage: `call-read ${sessionLinkOf(target.id)}` })
    const got = (): string => h.events(s.id).flatMap((e) => (e.type === 'assistant_message' ? e.blocks.flatMap((b) => (b.type === 'text' ? [b.text] : [])) : [])).join('\n')
    await until(() => got().includes('Fake Codex got:'), 'the reply with the read')
    expect(got()).toContain('Provider: Claude')
    expect(h.events(s.id).some((e) => e.type === 'assistant_message' && e.blocks.some((b) => b.type === 'tool_use' && b.name === 'DozerLink'))).toBe(true)
    await until(() => h.current(s.id).status === 'idle', 'idle')

    await h.manager.send(s.id, 'call-start please')
    await until(() => h.requests(s.id).length > 0, 'the start card')
    const card = h.requests(s.id).at(-1)!
    expect(card.toolName).toBe('CodexStartSession')
    await h.manager.answer(s.id, card.id, { kind: 'allow_once' })
    await until(() => h.manager.list().some((c) => c.parentSessionId === s.id), 'the nested session')
    expect(h.manager.list().find((c) => c.parentSessionId === s.id)).toMatchObject({ title: 'Fake nested', accountId: 'x1' })
  })
})
