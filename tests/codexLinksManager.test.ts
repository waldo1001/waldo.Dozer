import { mkdtempSync, realpathSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { createDevFakeCodex } from '../src/main/codex/devFakeCodex'
import { RpcError } from '../src/main/codex/rpc'
import { openDatabase, type ClaunesDb } from '../src/main/db/database'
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
const codex = makeAccount({ id: 'x1', label: 'Test-Codex', configDir: '/tmp/claunes-test/accounts/x1/codex', provider: 'codex' })
const claude = makeAccount({ id: 'c1', label: 'Test-Claude', configDir: '/tmp/claunes-test/accounts/c1/claude' })
const profiles = [makeProfile({ id: 'px', name: 'Test-On-Codex', accountId: 'x1' }), makeProfile({ id: 'pc', name: 'Test-On-Claude', accountId: 'c1' })]

let dir: string
let cdb: ClaunesDb
beforeEach(() => {
  dir = realpathSync(mkdtempSync(join(tmpdir(), 'claunes-codex-links-')))
  cdb = openDatabase(join(dir, 'claunes.db'))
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
  const fakes: Array<{ fake: FakeCodex; threads: ThreadsHandle }> = []
  const holder: { manager?: SessionManager } = {}
  const grants = makeLinkGrants(cdb)
  const links = createSessionLinks({ grants, getSummary: (id) => holder.manager!.list().find((s) => s.id === id), manager: () => holder.manager!, now: () => Date.now() })
  const handover: HandoverDeps = { listProfiles: () => profiles, listAccounts: () => [codex, claude], locate: async () => undefined, copy: async () => ({ bytes: 0, from: 'account', files: [] }) as never }
  const h = createHarness(profiles.map((p) => ({ ...p })), [codex, claude], {
    sessionLinks: links,
    handover,
    connectCodex: connect ?? (() => {
      const fake = createFakeCodex()
      const threads = scriptThreads(fake, script)
      hook(fake, threads, fakes.length)
      fakes.push({ fake, threads })
      return { transport: fake.transport, stop: async () => void fake.end('exit 0') }
    })
  })
  holder.manager = h.manager
  const current = (id: string): SessionSummary => h.manager.list().find((s) => s.id === id)!
  const notices = (id: string): string[] => h.events(id).flatMap((e: ChatEvent) => (e.type === 'notice' ? [`${e.level}: ${e.text}`] : []))
  return { ...h, fakes, links, grants, current, notices }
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
  it('thread/start carries the three dynamic tools and the instruction; a chat and a nested session get two', async () => {
    const h = setup({ hold: true })
    const s = await h.manager.start({ profileId: 'px', projectPath: '/tmp/project', firstMessage: 'go' })
    await until(() => h.fakes[0]!.threads.threadStarts.length === 1, 'thread/start')
    const first = h.fakes[0]!.threads.threadStarts[0]!
    expect(names(first)).toEqual(['read_session', 'wait_for_session', 'start_session'])
    expect(String(first['developerInstructions'])).toContain('claunes://session/<id>')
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
    expect(unknown).toEqual({ contentItems: [{ type: 'inputText', text: 'Claunes has no tool format_disk.' }], success: false })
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
    expect(names(starts[0])).toHaveLength(3)
    expect(starts[1]).not.toHaveProperty('dynamicTools')
    expect(String(starts[1]!['developerInstructions'] ?? '')).not.toContain('claunes://session/<id>')
    expect(h.notices(s.id)).toContain("warning: Codex could not load Claunes' session tools; links from this session are off.")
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
    const out = await h.fakes[0]!.threads.toolCall('read_session', { link: 'claunes://session/x' })
    expect(out).toEqual({ contentItems: [{ type: 'inputText', text: 'Claunes has no tool read_session.' }], success: false })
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
    expect(answer.contentItems[0]!.text).toMatch(/^Started nested session "Fix tests": claunes:\/\/session\/[0-9a-f-]{36}\./)

    const child = h.manager.list().find((s) => s.parentSessionId === parent.id)!
    expect(child).toMatchObject({ title: 'Fix tests', accountId: 'x1', profileId: 'px', projectPath: '/tmp/project', codexMode: 'readOnly', model: 'fake-codex-small', effort: 'high' })
    await until(() => h.fakes[1]?.threads.turnStarts.length === 1, 'the child turn')
    expect(JSON.stringify(h.fakes[1]!.threads.turnStarts[0])).toContain('[Claunes] From parent session')
    expect(names(h.fakes[1]!.threads.threadStarts[0])).toEqual(['read_session', 'wait_for_session']) // one level only
    expect(h.grants.has(parent.id, child.id)).toBe(true)

    // The parent's turn ends first, then the child's: the notice goes out as a new turn of the idle parent, through the Codex send path.
    h.fakes[0]!.threads.finishTurn()
    await until(() => h.current(parent.id).status === 'idle', 'the parent idle')
    h.fakes[1]!.threads.finishTurn()
    await until(() => h.fakes[0]!.threads.turnStarts.length === 2, 'the notice turn of the parent')
    const sent = JSON.stringify(h.fakes[0]!.threads.turnStarts[1])
    expect(sent).toContain('[Claunes] From nested session \\"Fix tests\\"')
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

describe('the dev fake Codex (smoke): call-read and call-start', () => {
  it('call-read of a Claude link answers its content; call-start raises the card and starts a nested Codex session', async () => {
    const dev = createDevFakeCodex({ loginMs: 1, slowMs: 1, env: { CLAUNES_HOME: join(dir, 'home') } })
    const h = setup({}, undefined, (account) => dev.connect(account))
    const target = await h.manager.start({ profileId: 'pc', projectPath: '/tmp/project', firstMessage: 'claude task' })
    const s = await h.manager.start({ profileId: 'px', projectPath: '/tmp/project', firstMessage: `call-read ${sessionLinkOf(target.id)}` })
    const got = (): string => h.events(s.id).flatMap((e) => (e.type === 'assistant_message' ? e.blocks.flatMap((b) => (b.type === 'text' ? [b.text] : [])) : [])).join('\n')
    await until(() => got().includes('Fake Codex got:'), 'the reply with the read')
    expect(got()).toContain('Provider: Claude')
    expect(h.events(s.id).some((e) => e.type === 'assistant_message' && e.blocks.some((b) => b.type === 'tool_use' && b.name === 'ClaunesLink'))).toBe(true)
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
