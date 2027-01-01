import { mkdirSync, mkdtempSync, realpathSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { TargetDeps } from '../src/main/assistant/targets'
import { createDevFakeCodex } from '../src/main/codex/devFakeCodex'
import { createDevFakeCopilot } from '../src/main/copilot/devFakeCopilot'
import { openDatabase, type DozerDb } from '../src/main/db/database'
import type { ScheduleRecord } from '../src/main/schedules/store'
import { makeLinkGrants } from '../src/main/sessionLinks/grants'
import { createSessionLinks } from '../src/main/sessionLinks/instance'
import { linkInstruction, linkToolSpecs } from '../src/main/sessions/codex/linkTools'
import { copilotLinkTools } from '../src/main/sessions/copilot/linkTools'
import { translateCopilotEvent } from '../src/main/sessions/copilot/translate'
import type { SessionManager } from '../src/main/sessions/manager'
import type { Account, PermissionRequest, SessionSummary, Space } from '../src/shared/contracts'
import { ASSISTANT_SERVER } from '../src/shared/assistant'
import { createFakeCodex } from './fakes/fakeCodex'
import { scriptThreads, type ThreadsHandle } from './fakes/fakeCodexThreads'
import { createFakeCopilotSessions, type FakeCopilotSessions } from './fakes/fakeCopilotSessions'
import { createHarness, makeAccount, makeProfile } from './fakes/sessionsHarness'

// Slice 175b (B8, T14, T15): Codex and Copilot starters get linked sessions (`space`, `profile`, `list_spaces`, `list_profiles`), and a run of
// either provider gets start_session and the message tools. Fake Codex, fake Copilot, fake SDK, temp folders, Test-* names only.
const codex = makeAccount({ id: 'x1', label: 'Test-Codex', configDir: '/tmp/dozer-test/accounts/x1/codex', provider: 'codex' })
const copilot = makeAccount({ id: 'k1', label: 'Test-Copilot', configDir: '/tmp/dozer-test/accounts/k1/copilot', provider: 'copilot', lastAuthState: 'logged_in' })
const claude = makeAccount({ id: 'c1', label: 'Test-Claude', configDir: '/tmp/dozer-test/accounts/c1/claude' })
const profiles = [makeProfile({ id: 'px', name: 'Test-On-Codex', accountId: 'x1' }), makeProfile({ id: 'pk', name: 'Test-On-Copilot', accountId: 'k1' }), makeProfile({ id: 'pc', name: 'Test-On-Claude', accountId: 'c1' })]

let dir: string
let cdb: DozerDb
let spaceB: string
beforeEach(() => {
  dir = realpathSync(mkdtempSync(join(tmpdir(), 'dozer-linked-prov-')))
  cdb = openDatabase(join(dir, 'dozer.db'))
  spaceB = join(dir, 'space-b')
  mkdirSync(spaceB)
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

const space = (path: string, name: string, defaultProfileId: string): Space => ({ path, name, lastActivityAt: '2026-12-15T10:00:00.000Z', lastProfileId: null, defaultProfileId, active: [], done: [], historyCount: 0, hidden: false })
const ASSISTANT_CONFIG = { type: 'sdk', name: ASSISTANT_SERVER, instance: {} } as never
const SLOT = new Date(2026, 11, 15, 8, 0)
const schedule = (profileId: string): ScheduleRecord => ({
  id: `sch-${profileId}`,
  name: 'Sweep',
  prompt: 'continue in the other session',
  cron: '0 8 * * *',
  permissionMode: 'default',
  model: null,
  profileId,
  projectPath: '/tmp/project',
  sourceSessionId: null,
  paused: false,
  deletedAt: null,
  lastSlotAt: null,
  attention: null,
  createdAt: '2026-12-15T00:00:00.000Z',
  updatedAt: '2026-12-15T00:00:00.000Z'
})

function setup(options: { dev?: { codex?: ReturnType<typeof createDevFakeCodex>; copilot?: ReturnType<typeof createDevFakeCopilot> }; accounts?: Account[] } = {}) {
  const accounts = options.accounts ?? [codex, copilot, claude]
  const fake: FakeCopilotSessions = createFakeCopilotSessions({ hold: true })
  const codexFakes: Array<{ threads: ThreadsHandle }> = []
  const holder: { manager?: SessionManager } = {}
  const links = createSessionLinks({ grants: makeLinkGrants(cdb), getSummary: (id) => holder.manager!.list().find((s) => s.id === id), manager: () => holder.manager!, now: () => Date.now() })
  const targets: TargetDeps = { spaces: () => [space(spaceB, 'space-b', 'pc')], profiles: () => profiles, getAccount: (id) => accounts.find((a) => a.id === id), isDirectory: () => true }
  const h = createHarness(profiles.map((p) => ({ ...p })), accounts, {
    sessionLinks: links,
    chatFolder: () => '/tmp/dozer-test/chat-cwd',
    assistant: { serverFor: () => ASSISTANT_CONFIG, targets: () => targets },
    openCopilot: options.dev?.copilot ? (((account: never) => options.dev!.copilot!.open(account)) as never) : fake.open,
    connectCodex:
      options.dev?.codex
        ? (account) => options.dev!.codex!.connect(account)
        : () => {
            const f = createFakeCodex()
            const threads = scriptThreads(f, { hold: true })
            codexFakes.push({ threads })
            return { transport: f.transport, stop: async () => void f.end('exit 0') }
          }
  })
  holder.manager = h.manager
  const current = (id: string): SessionSummary => h.manager.list().find((s) => s.id === id)!
  return { ...h, fake, codexFakes, current }
}
type H = ReturnType<typeof setup>

const cardOf = (h: H, id: string): PermissionRequest | undefined => h.requests(id).at(-1)
const linkedOf = (h: H, starterId: string): SessionSummary[] => h.manager.list().filter((s) => s.linkedFromSessionId === starterId)
const toolNames = (config: Record<string, unknown>): string[] => ((config['tools'] as Array<{ name: string }> | undefined) ?? []).map((t) => t.name)
const dynamicNames = (params: Record<string, unknown> | undefined): string[] => ((params?.['dynamicTools'] as Array<{ name: string }> | undefined) ?? []).map((t) => t.name)
const ALL_FIVE_PLUS = ['read_session', 'wait_for_session', 'start_session', 'list_spaces', 'list_profiles', 'mark_session_done', 'send_to_session', 'list_sessions']

describe('T14: Codex and Copilot starters start linked sessions', () => {
  it('a Codex session start_session with a space starts a Claude linked session in that space (another account: always a card, no session grant)', async () => {
    const h = setup()
    const starter = await h.manager.start({ profileId: 'px', projectPath: '/tmp/project', firstMessage: 'main task' })
    await until(() => h.codexFakes[0]?.threads.activeTurnId() !== null && h.codexFakes[0]?.threads.activeTurnId() !== undefined, 'the Codex turn')
    const call = h.codexFakes[0]!.threads.toolCall('start_session', { title: 'Smoke linked', prompt: 'hello', space: spaceB })
    await until(() => cardOf(h, starter.id) !== undefined, 'the linked card')
    const card = cardOf(h, starter.id)!
    expect(card.hasSuggestions).toBe(false)
    expect(card.input).toMatchObject({ title: 'Smoke linked', space: spaceB, profile: 'Test-On-Claude' })
    await h.manager.answer(starter.id, card.id, { kind: 'allow_once' })
    const answer = (await call) as { contentItems: Array<{ text: string }>; success: boolean }
    expect(answer.success).toBe(true)
    expect(answer.contentItems[0]!.text).toMatch(/^Started linked session "Smoke linked": dozer:\/\/session\/[0-9a-f-]{36}, in space-b\./)
    const child = linkedOf(h, starter.id)[0]!
    expect(child).toMatchObject({ title: 'Smoke linked', projectPath: spaceB, accountId: 'c1', profileId: 'pc', permissionMode: 'default' })
    expect(child.parentSessionId).toBeUndefined()
    expect(h.current(starter.id).linkedFromSessionId).toBeUndefined()
  })

  it('a Copilot session start_session with a space starts a Claude linked session; list_spaces and list_profiles answer', async () => {
    const h = setup()
    const starter = await h.manager.start({ profileId: 'pk', projectPath: '/tmp/project', firstMessage: 'main task' })
    await until(() => h.fake.sessions.length === 1, 'the Copilot session')
    const spaces = (await h.fake.sessions[0]!.callTool('list_spaces', {})) as { textResultForLlm: string; resultType: string }
    expect(spaces.resultType).toBe('success')
    expect(spaces.textResultForLlm).toContain(spaceB)
    const profilesOut = (await h.fake.sessions[0]!.callTool('list_profiles', {})) as { textResultForLlm: string; resultType: string }
    expect(profilesOut.resultType).toBe('success')
    expect(profilesOut.textResultForLlm).toContain('Test-On-Claude')
    const call = h.fake.sessions[0]!.callTool('start_session', { title: 'Smoke linked', prompt: 'hello', space: spaceB })
    await until(() => cardOf(h, starter.id) !== undefined, 'the linked card')
    await h.manager.answer(starter.id, cardOf(h, starter.id)!.id, { kind: 'allow_once' })
    expect(text(await call)).toMatch(/^Started linked session "Smoke linked": dozer:\/\/session\//)
    expect(linkedOf(h, starter.id)[0]).toMatchObject({ projectPath: spaceB, accountId: 'c1' })
  })

  it('a Codex run and a Copilot run get start_session, the space tools and the message tools; a chat gets two', async () => {
    const h = setup()
    const codexRun = await h.manager.startScheduledRun(schedule('px'), null, SLOT)
    await until(() => h.codexFakes[0]?.threads.threadStarts.length === 1, 'the Codex run thread/start')
    expect(dynamicNames(h.codexFakes[0]!.threads.threadStarts[0])).toEqual(ALL_FIVE_PLUS)
    const copilotRun = await h.manager.startScheduledRun(schedule('pk'), null, SLOT)
    await until(() => h.fake.sessions.length === 1, 'the Copilot run session')
    expect(toolNames(h.fake.sessions[0]!.config)).toEqual(ALL_FIVE_PLUS)
    const chat = await h.manager.startChat({ accountId: 'k1', firstMessage: 'chat' })
    await until(() => h.fake.sessions.length === 2, 'the Copilot chat')
    expect(toolNames(h.fake.sessions[1]!.config)).toEqual(['read_session', 'wait_for_session'])
    expect([codexRun.id, copilotRun.id, chat.id].every(Boolean)).toBe(true)
  })

  it('a Copilot run lists sessions and sends a message to another one through send_to_session (another account: a card, then delivered)', async () => {
    const h = setup()
    const target = await h.manager.start({ profileId: 'pc', projectPath: '/tmp/other', firstMessage: 'other task' })
    const run = await h.manager.startScheduledRun(schedule('pk'), null, SLOT)
    await until(() => h.fake.sessions.length === 1, 'the Copilot run session')
    expect(text(await h.fake.sessions[0]!.callTool('list_sessions', {}))).toContain('/tmp/other')
    const call = h.fake.sessions[0]!.callTool('send_to_session', { link: `dozer://session/${target.id}`, message: 'ping from the run' })
    await until(() => cardOf(h, run.id) !== undefined, 'the send card')
    await h.manager.answer(run.id, cardOf(h, run.id)!.id, { kind: 'allow_once' })
    expect((await call as { resultType: string }).resultType).toBe('success')
    await until(() => h.events(target.id).some((e) => e.type === 'user_message' && e.text.includes('ping from the run')), 'the message in the target')
  })

  it('slice 243 (P5): a Copilot starter in Autopilot starts a linked session in default mode', async () => {
    const h = setup()
    const starter = await h.manager.start({ profileId: 'pk', projectPath: '/tmp/project', copilotMode: 'autopilot', firstMessage: 'main task' })
    await until(() => h.fake.sessions.length === 1, 'the Copilot session')
    expect(h.current(starter.id).copilotMode).toBe('autopilot')
    const call = h.fake.sessions[0]!.callTool('start_session', { title: 'From autopilot', prompt: 'hello', space: spaceB })
    await until(() => cardOf(h, starter.id) !== undefined, 'the linked card')
    expect(cardOf(h, starter.id)!.decisionReason).toContain(', in default mode. ')
    await h.manager.answer(starter.id, cardOf(h, starter.id)!.id, { kind: 'allow_once' })
    expect(text(await call)).toMatch(/^Started linked session "From autopilot": /)
    expect(linkedOf(h, starter.id)[0]).toMatchObject({ permissionMode: 'default', accountId: 'c1' })
  })

  it('a run that starts a linked session counts nothing against the cap and its linked session stays open', async () => {
    const h = setup()
    const run = await h.manager.startScheduledRun(schedule('pk'), null, SLOT)
    await until(() => h.fake.sessions.length === 1, 'the Copilot run session')
    const call = h.fake.sessions[0]!.callTool('start_session', { title: 'From run', prompt: 'go', space: spaceB })
    await until(() => cardOf(h, run.id) !== undefined, 'the card')
    await h.manager.answer(run.id, cardOf(h, run.id)!.id, { kind: 'allow_once' })
    expect(text(await call)).toContain('Started linked session "From run"')
    expect(linkedOf(h, run.id)).toHaveLength(1)
  })
})

describe('T15: the shapes', () => {
  it('the Codex start_session schema has title and prompt required, space and profile optional; list_spaces and list_profiles follow only with nest', () => {
    const specs = linkToolSpecs({ nest: true, message: true })
    expect(specs.map((s) => s.name)).toEqual(ALL_FIVE_PLUS)
    const start = specs.find((s) => s.name === 'start_session')!
    const schema = start.inputSchema as { properties: Record<string, unknown>; required: string[] }
    expect(Object.keys(schema.properties)).toEqual(['title', 'prompt', 'space', 'profile', 'computer']) // slice 258f
    expect(schema.required).toEqual(['title', 'prompt'])
    expect(linkToolSpecs({ nest: false, message: true }).map((s) => s.name)).toEqual(['read_session', 'wait_for_session', 'send_to_session', 'list_sessions'])
    expect(linkToolSpecs({ nest: true }).map((s) => s.name)).toEqual(['read_session', 'wait_for_session', 'start_session', 'list_spaces', 'list_profiles', 'mark_session_done'])
    expect(start.description).toContain('With space')
  })

  it('the instruction names list_spaces and tells the model to ask when more than one space could fit', () => {
    expect(linkInstruction({ nest: true })).toContain('list_spaces')
    expect(linkInstruction({ nest: true })).toContain('ask the user')
    expect(linkInstruction({ nest: false })).not.toContain('list_spaces')
  })

  it('a Copilot nested session gets start_session and the space tools (it may start a linked session, not a nested one)', async () => {
    const h = setup()
    const parent = await h.manager.start({ profileId: 'pk', projectPath: '/tmp/project', firstMessage: 'go' })
    await until(() => h.fake.sessions.length === 1, 'the session')
    const call = h.fake.sessions[0]!.callTool('start_session', { title: 'Nested', prompt: 'p' })
    await until(() => cardOf(h, parent.id) !== undefined, 'the start card')
    await h.manager.answer(parent.id, cardOf(h, parent.id)!.id, { kind: 'allow_once' })
    await call
    await until(() => h.fake.sessions.length === 2, 'the nested session')
    expect(toolNames(h.fake.sessions[1]!.config)).toEqual(ALL_FIVE_PLUS)
    // Without space the nested session is refused with the hint (B2.3).
    const refused = await h.fake.sessions[1]!.callTool('start_session', { title: 'Deeper', prompt: 'p' })
    expect(text(refused)).toBe('Nested sessions cannot start nested sessions. Give a space from list_spaces to start a linked session.')
  })

  it('the Copilot tools: a start shows its title and space in the chat, never the prompt; the space tools have no argument', () => {
    expect(copilotLinkTools({ nest: true, message: true, call: async () => ({ text: '', isError: false }) }, () => new AbortController().signal).map((t) => t.name)).toEqual(ALL_FIVE_PLUS)
    const event = (toolName: string, args: Record<string, unknown>) =>
      translateCopilotEvent({ type: 'tool.execution_start', data: { toolCallId: 't1', toolName, arguments: args } }, { model: null, now: () => new Date() })
    const blocks = (toolName: string, args: Record<string, unknown>) => (event(toolName, args)[0] as { blocks: Array<{ input: Record<string, unknown> }> }).blocks[0]!.input
    expect(blocks('start_session', { title: 'T', prompt: 'secret prompt', space: spaceB })).toEqual({ tool: 'start_session', title: 'T', space: spaceB })
    expect(blocks('list_spaces', {})).toEqual({ tool: 'list_spaces' })
    expect(blocks('list_profiles', {})).toEqual({ tool: 'list_profiles' })
  })
})

describe('the dev fakes (smoke): call-start-linked and call-list-spaces', () => {
  it('the dev fake Codex: call-list-spaces answers the spaces, call-start-linked raises the card and starts the linked session', async () => {
    const dev = createDevFakeCodex({ loginMs: 1, slowMs: 1, env: { DOZER_HOME: join(dir, 'home') } })
    const h = setup({ dev: { codex: dev } })
    const s = await h.manager.start({ profileId: 'px', projectPath: '/tmp/project', firstMessage: 'call-list-spaces' })
    const said = (): string => h.events(s.id).flatMap((e) => (e.type === 'assistant_message' ? e.blocks.flatMap((b) => (b.type === 'text' ? [b.text] : [])) : [])).join('\n')
    await until(() => said().includes('Fake Codex got:'), 'the reply with the spaces')
    expect(said()).toContain(spaceB)
    await until(() => h.current(s.id).status === 'idle', 'idle')
    await h.manager.send(s.id, `call-start-linked ${spaceB}`)
    await until(() => h.requests(s.id).length > 0, 'the linked card')
    expect(h.requests(s.id).at(-1)!.input).toMatchObject({ title: 'Fake linked', space: spaceB })
    await h.manager.answer(s.id, h.requests(s.id).at(-1)!.id, { kind: 'allow_once' })
    await until(() => linkedOf(h, s.id).length === 1, 'the linked session')
    expect(linkedOf(h, s.id)[0]).toMatchObject({ title: 'Fake linked', projectPath: spaceB })
  })

  it('the dev fake Copilot: call-list-spaces answers the spaces, call-start-linked raises the card and starts the linked session', async () => {
    const dev = createDevFakeCopilot({ loginMs: 1, env: { DOZER_HOME: join(dir, 'home') } })
    const h = setup({ dev: { copilot: dev } })
    const s = await h.manager.start({ profileId: 'pk', projectPath: '/tmp/project', firstMessage: 'call-list-spaces' })
    const said = (): string => h.events(s.id).flatMap((e) => (e.type === 'assistant_message' ? e.blocks.flatMap((b) => (b.type === 'text' ? [b.text] : [])) : [])).join('\n')
    await until(() => said().includes('(tool:'), 'the reply with the spaces')
    expect(said()).toContain(spaceB)
    await until(() => h.current(s.id).status === 'idle', 'idle')
    await h.manager.send(s.id, `call-start-linked ${spaceB}`)
    await until(() => h.requests(s.id).length > 0, 'the linked card')
    expect(h.requests(s.id).at(-1)!.input).toMatchObject({ title: 'Fake linked', space: spaceB })
    await h.manager.answer(s.id, h.requests(s.id).at(-1)!.id, { kind: 'allow_once' })
    await until(() => linkedOf(h, s.id).length === 1, 'the linked session')
    expect(linkedOf(h, s.id)[0]).toMatchObject({ title: 'Fake linked', projectPath: spaceB })
  })
})

const text = (answer: unknown): string => (answer as { textResultForLlm: string }).textResultForLlm
