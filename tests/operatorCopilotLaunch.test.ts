import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import type { McpSdkServerConfigWithInstance } from '@anthropic-ai/claude-agent-sdk'
import { afterEach, describe, expect, it } from 'vitest'
import { createDevFakeCopilot } from '../src/main/copilot/devFakeCopilot'
import { createOperatorProviders } from '../src/main/operators/providers/port'
import { operatorTextFor } from '../src/main/operators/providers/prompt'
import { createOperatorReachPort } from '../src/main/operators/reach/port'
import { createScheduleHandlers } from '../src/main/schedules/tools'
import { makeLinkGrants } from '../src/main/sessionLinks/grants'
import { createSessionLinks } from '../src/main/sessionLinks/instance'
import { copilotPolicy } from '../src/main/sessions/copilot/approvals'
import { translateCopilotEvent } from '../src/main/sessions/copilot/translate'
import type { SessionManager } from '../src/main/sessions/manager'
import { ASSISTANT_SERVER } from '../src/shared/assistant'
import { operatorOfPath } from '../src/shared/operators'
import { createFakeCopilotSessions, type FakeCopilotSessions } from './fakes/fakeCopilotSessions'
import { createHarness } from './fakes/sessionsHarness'
import { NOW } from './reachHelpers'
import { summary } from './overviewHelpers'
import { makeProviderWorld, type ProviderWorld } from './operatorProviderWorld'

// Slice 214a (B2.2, B4.3, B4.5, B5.2, P2, P3, P7, P9): an operator's conversation on a Copilot profile, through the real session manager and a scripted Copilot.

const ASSISTANT_CONFIG = { type: 'sdk', name: ASSISTANT_SERVER, instance: {} } as unknown as McpSdkServerConfigWithInstance

let pw: ProviderWorld
afterEach(() => pw?.w.close())

async function until(condition: () => boolean, what: string): Promise<void> {
  for (let i = 0; i < 400; i++) {
    if (condition()) return
    await new Promise((resolve) => setTimeout(resolve, 5))
  }
  throw new Error(`Timed out waiting for ${what}`)
}

const toolNames = (config: Record<string, unknown>): string[] => ((config['tools'] as Array<{ name: string }> | undefined) ?? []).map((t) => t.name)
const text = (answer: unknown): string => (answer as { textResultForLlm: string }).textResultForLlm

async function setup(more: Parameters<typeof createHarness>[2] = {}, hold = true) {
  const holder: { manager?: SessionManager } = {}
  pw = await makeProviderWorld({ holder })
  const { w } = pw
  await w.service.addSpace('op1', w.alpha)
  await pw.moveTo('pk')
  const fake: FakeCopilotSessions = createFakeCopilotSessions({ hold })
  const links = createSessionLinks({
    grants: makeLinkGrants(w.cdb),
    getSummary: (id) => holder.manager!.list().find((s) => s.id === id),
    manager: () => holder.manager!,
    now: () => Date.now(),
    scheduleHandlers: () =>
      createScheduleHandlers({
        store: w.schedules,
        now: () => NOW,
        summaryOf: (id) => holder.manager!.list().find((s) => s.id === id),
        ask: (sessionId, toolName, input, opts) => holder.manager!.askCard(sessionId, toolName, input, opts),
        setRunReport: (id, news, report) => holder.manager!.setRunReport(id, news, report),
        onChanged: () => undefined
      })
  })
  const reach = createOperatorReachPort({ operators: () => w.store.list(), actions: () => pw.deps.actions(), setAlwaysAllow: (id, path, on) => void w.service.setAlwaysAllow(id, path, on), settings: () => w.settings })
  const h = createHarness(w.profiles, w.accounts, {
    sessionLinks: links,
    operatorReach: reach,
    operatorOf: (path) => operatorOfPath(w.store.list(), path),
    operatorProviders: createOperatorProviders(pw.deps),
    assistant: { serverFor: () => ASSISTANT_CONFIG, targets: () => w.targets },
    openCopilot: fake.open,
    ...more
  })
  holder.manager = h.manager
  return { ...h, fake }
}
type H = Awaited<ReturnType<typeof setup>>

async function startSession(h: H) {
  const s = await h.manager.start({ profileId: 'pk', projectPath: pw.w.work, firstMessage: 'hello' })
  await until(() => h.fake.sessions.length === 1, 'the Copilot session')
  return s
}

describe('the configuration of a conversation in an operator folder', () => {
  it('has the operator text in systemMessage.content, followed only by the sentence of the link tools, and the tools including add_log', async () => {
    const h = await setup()
    await startSession(h)
    const config = h.fake.sessions[0]!.config
    const message = config['systemMessage'] as { mode: string; content: string }
    const operatorText = operatorTextFor(pw.deps, pw.w.work, 'copilot')!
    expect(message.mode).toBe('append')
    expect(message.content).toContain(operatorText)
    expect(message.content.slice(message.content.indexOf(operatorText) + operatorText.length)).toMatch(/^\n\nA link like dozer:\/\/session\/<id>/)
    const tools = toolNames(config)
    expect(tools).toContain('add_log')
    expect(tools).toContain('start_in_space')
    expect(tools).toHaveLength(8 + 20)
    expect(tools.filter((n) => n === 'schedule_prompt')).toHaveLength(1)
  })

  it('the configuration of a resume has the same tools and the same text', async () => {
    const h = await setup()
    h.repository.upsert(summary({ id: 'old1', profileId: 'pk', accountId: 'ak', projectPath: pw.w.work, copilotSessionId: 'cop-1', status: 'idle' }))
    await h.manager.send('old1', 'carry on')
    await until(() => h.fake.sessions.length === 1, 'the resumed session')
    const config = h.fake.sessions[0]!.config
    expect(h.fake.clientCalls.some((c) => c.startsWith('resumeSession'))).toBe(true)
    expect(toolNames(config)).toHaveLength(8 + 20)
    expect(toolNames(config)).toContain('add_log')
    expect((config['systemMessage'] as { content: string }).content).toContain(operatorTextFor(pw.deps, pw.w.work, 'copilot')!)
  })

  it('a folder that is not an operator has the plain tools and no operator text', async () => {
    const h = await setup()
    await h.manager.start({ profileId: 'pk', projectPath: pw.w.alpha, firstMessage: 'hello' })
    await until(() => h.fake.sessions.length === 1, 'the Copilot session')
    expect(toolNames(h.fake.sessions[0]!.config)).not.toContain('add_log')
    expect(JSON.stringify(h.fake.sessions[0]!.config['systemMessage'] ?? '')).not.toContain('You are Tank')
  })
})

describe('what Copilot may do without a card (B4.5, P7)', () => {
  it('copilotPolicy allows a read of a file in the memory folder in mode ask, and refuses with a card one outside', () => {
    const memory = '/tmp/dozer-test/op1-memory'
    const read = (path: string) => copilotPolicy('ask', { kind: 'read', path }, '/tmp/dozer-test/work', undefined, [memory])
    expect(read(join(memory, 'notes', 'a.md'))).toBe('allow')
    expect(read('/tmp/dozer-test/elsewhere/a.md')).toBe('card')
    expect(copilotPolicy('ask', { kind: 'read', path: join(memory, 'notes', 'a.md') }, '/tmp/dozer-test/work')).toBe('card')
  })

  it('copilotPolicy allows a custom-tool named list_my_spaces when the session offers it, and refuses another', () => {
    const request = { kind: 'custom-tool', toolName: 'list_my_spaces' }
    expect(copilotPolicy('ask', request, '/tmp/dozer-test/work', undefined, [], ['list_my_spaces'])).toBe('allow')
    expect(copilotPolicy('ask', { kind: 'custom-tool', toolName: 'other' }, '/tmp/dozer-test/work', undefined, [], ['list_my_spaces'])).toMatchObject({ deny: expect.any(String) })
    expect(copilotPolicy('ask', request, '/tmp/dozer-test/work')).toMatchObject({ deny: expect.any(String) })
  })

  it('a read inside the memory folder of the operator raises no card; a read elsewhere does', async () => {
    const h = await setup()
    const s = await startSession(h)
    const answer = await h.fake.sessions[0]!.request('read', { path: join(pw.memoryDir, 'notes', 'a.md') })
    expect(answer).toEqual({ kind: 'approve-once' })
    expect(h.requests(s.id)).toHaveLength(0)
    void h.fake.sessions[0]!.request('read', { path: join(pw.w.root, 'elsewhere', 'a.md') })
    await until(() => h.requests(s.id).length === 1, 'the card')
  })

  it('translate shows a call of an operator tool by its name only, never its arguments', () => {
    const event = { type: 'tool.execution_start', data: { toolCallId: 't1', toolName: 'set_instructions', arguments: { text: 'secret instructions' } } }
    const [chat] = translateCopilotEvent(event, { model: null, now: () => NOW, extraNames: ['set_instructions'] })
    expect(JSON.stringify(chat)).not.toContain('secret instructions')
    expect(JSON.stringify(chat)).toContain('set_instructions')
  })
})

describe('the calls', () => {
  it('callTool(save_note) writes the note; callTool(rename_operator) renames', async () => {
    const h = await setup()
    await startSession(h)
    const session = h.fake.sessions[0]!
    expect(await session.callTool('save_note', { title: 'A', text: 'hello' })).toEqual({ textResultForLlm: 'Saved A (a.md).', resultType: 'success' })
    expect(text(await session.callTool('rename_operator', { name: 'Tanker' }))).toBe('You are now called Tanker.')
  })

  it('callTool(schedule_prompt) raises a card; Allow stores a schedule with providerMode ask and the operator', async () => {
    const h = await setup()
    const s = await startSession(h)
    const call = h.fake.sessions[0]!.callTool('schedule_prompt', { name: 'Daily', prompt: 'Say hi', cron: '0 9 * * *' })
    await until(() => h.requests(s.id).length === 1, 'the schedule card')
    const card = h.requests(s.id)[0]!
    expect(card.toolName).toBe('mcp__dozer-operator__schedule_prompt')
    expect(card.input).toMatchObject({ name: 'Daily', mode: 'ask', profile: 'Test-On-Copilot' })
    await h.manager.answer(s.id, card.id, { kind: 'allow_once' })
    expect(text(await call)).toContain('Scheduled "Daily"')
    expect(pw.w.schedules.list()).toHaveLength(1)
    expect(pw.w.schedules.list()[0]).toMatchObject({ name: 'Daily', providerMode: 'ask', permissionMode: 'default', operatorId: 'op1', profileId: 'pk', projectPath: pw.w.work })
  })

  it('callTool(start_in_space) in a listed space raises the card with alwaysSpace', async () => {
    const h = await setup()
    const s = await startSession(h)
    const call = h.fake.sessions[0]!.callTool('start_in_space', { space: pw.w.alpha, title: 'Check', prompt: 'Say hi' })
    await until(() => h.requests(s.id).length === 1, 'the start card')
    expect(h.requests(s.id)[0]).toMatchObject({ toolName: 'mcp__dozer-operator__start_in_space', alwaysSpace: 'alpha' })
    await h.manager.answer(s.id, h.requests(s.id)[0]!.id, { kind: 'deny' })
    expect(text(await call)).toBe('The user did not allow this session.')
  })
})

describe('the dev fake of Copilot (B4.6)', () => {
  it('call-tool <name> <json> calls any tool of the config, with the JSON as its arguments', async () => {
    const h = await setup({ openCopilot: (account) => createDevFakeCopilot({ env: { DOZER_HOME: pw.w.root } }).open(account) })
    const s = await h.manager.start({ profileId: 'pk', projectPath: pw.w.work, firstMessage: 'call-tool save_note {"title":"A","text":"hello"}' })
    await until(() => h.events(s.id).some((e) => e.type === 'assistant_message' && JSON.stringify(e.blocks).includes('(tool: Saved A (a.md).)')), 'the answer of the tool')
    expect(readFileSync(join(pw.memoryDir, 'notes', 'a.md'), 'utf8')).toContain('hello')
  })
})
