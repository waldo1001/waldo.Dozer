import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import type { McpSdkServerConfigWithInstance } from '@anthropic-ai/claude-agent-sdk'
import { afterEach, describe, expect, it } from 'vitest'
import { createDevFakeCodex } from '../src/main/codex/devFakeCodex'
import { createOperatorProviders } from '../src/main/operators/providers/port'
import { operatorTextFor } from '../src/main/operators/providers/prompt'
import { createOperatorReachPort } from '../src/main/operators/reach/port'
import { createScheduleHandlers } from '../src/main/schedules/tools'
import { makeLinkGrants } from '../src/main/sessionLinks/grants'
import { createSessionLinks } from '../src/main/sessionLinks/instance'
import type { SessionManager } from '../src/main/sessions/manager'
import { ASSISTANT_SERVER } from '../src/shared/assistant'
import { operatorOfPath } from '../src/shared/operators'
import { codexHarness, until } from './fakes/codexHarness'
import type { ThreadScript } from './fakes/fakeCodexThreads'
import { NOW } from './reachHelpers'
import { summary } from './overviewHelpers'
import { makeProviderWorld, type ProviderWorld } from './operatorProviderWorld'

// Slice 214a (B2.2, B4.3, B4.4, P2, P3, P6): an operator's conversation on a Codex profile, through the real session manager and a scripted Codex.

const ASSISTANT_CONFIG = { type: 'sdk', name: ASSISTANT_SERVER, instance: {} } as unknown as McpSdkServerConfigWithInstance
const START_TOOL = 'mcp__dozer-operator__start_in_space'

let pw: ProviderWorld
afterEach(() => pw?.w.close())

type Answer = { contentItems: Array<{ type: string; text: string }>; success: boolean }
const names = (params: Record<string, unknown> | undefined): string[] => ((params?.['dynamicTools'] as Array<{ name: string }> | undefined) ?? []).map((t) => t.name)

async function setup(script: Partial<ThreadScript> = { hold: true }, more: Parameters<typeof codexHarness>[0] extends infer O ? (O extends { extra?: infer E } ? E : never) : never = {}) {
  const holder: { manager?: SessionManager } = {}
  pw = await makeProviderWorld({ holder })
  const { w } = pw
  await w.service.addSpace('op1', w.alpha)
  await pw.moveTo('px')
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
        setRunReport: (id, news, text) => holder.manager!.setRunReport(id, news, text),
        onChanged: () => undefined
      })
  })
  const reach = createOperatorReachPort({ operators: () => w.store.list(), actions: () => pw.deps.actions(), setAlwaysAllow: (id, path, on) => void w.service.setAlwaysAllow(id, path, on), settings: () => w.settings })
  const h = codexHarness({
    script,
    profiles: w.profiles,
    accounts: w.accounts,
    extra: {
      sessionLinks: links,
      operatorReach: reach,
      operatorOf: (path) => operatorOfPath(w.store.list(), path),
      operatorProviders: createOperatorProviders(pw.deps),
      assistant: { serverFor: () => ASSISTANT_CONFIG, targets: () => w.targets },
      ...more
    }
  })
  holder.manager = h.manager
  return h
}
type H = Awaited<ReturnType<typeof setup>>

async function startSession(h: H) {
  const s = await h.manager.start({ profileId: 'px', projectPath: pw.w.work, firstMessage: 'hello' })
  await until(() => h.fakes[0]?.threads.activeTurnId() != null, 'the Codex turn')
  return s
}

describe('thread/start of a conversation in an operator folder', () => {
  it('has developerInstructions with the operator text, and the 7 link tools and the 20 operator tools, one schedule_prompt', async () => {
    const h = await setup()
    await startSession(h)
    const params = h.fakes[0]!.threads.threadStarts[0]!
    const text = operatorTextFor(pw.deps, pw.w.work, 'codex')!
    const instructions = String(params['developerInstructions'])
    expect(instructions).toContain(text)
    // The operator text follows what the setup says and comes before the sentence of the link tools, which is all that follows it.
    expect(instructions.slice(instructions.indexOf(text) + text.length)).toMatch(/^\n\nA link like dozer:\/\/session\/<id>/)
    const tools = names(params)
    expect(tools).toContain('start_in_space')
    expect(tools).toContain('save_note')
    expect(tools).toHaveLength(7 + 20)
    expect(tools.filter((n) => n === 'schedule_prompt')).toHaveLength(1)
    expect(tools.filter((n) => n === 'update_schedule')).toHaveLength(1)
    const schedule = (params['dynamicTools'] as Array<{ name: string; description: string }>).find((t) => t.name === 'schedule_prompt')!
    expect(schedule.description).toContain('in your own folder')
    expect(schedule.description).toContain('Mode (workspace, readOnly)')
  })

  it('a folder that is not an operator keeps the plain tools and the plain instructions', async () => {
    const h = await setup()
    await h.manager.start({ profileId: 'px', projectPath: pw.w.alpha, firstMessage: 'hello' })
    await until(() => h.fakes[0]?.threads.threadStarts.length === 1, 'thread/start')
    const params = h.fakes[0]!.threads.threadStarts[0]!
    expect(names(params)).not.toContain('save_note')
    expect(names(params).filter((n) => n === 'schedule_prompt')).toHaveLength(1)
    expect(String(params['developerInstructions'] ?? '')).not.toContain('You are Tank')
  })

  it('a scheduled run in the folder (B5.3) gets the operator tools and report_run, with no schedule tool of the links', async () => {
    const h = await setup()
    h.repository.upsert(summary({ id: 'run1', profileId: 'px', accountId: 'ax', projectPath: pw.w.work, scheduleId: 'sch1', status: 'idle' }))
    await h.manager.send('run1', 'check it')
    await until(() => h.fakes[0]?.threads.threadStarts.length === 1, 'thread/start')
    const tools = names(h.fakes[0]!.threads.threadStarts[0])
    expect(tools).toContain('report_run')
    expect(tools).toContain('start_in_space')
    expect(tools.filter((n) => n === 'schedule_prompt')).toHaveLength(1)
    expect(String(h.fakes[0]!.threads.threadStarts[0]!['developerInstructions'])).toContain('This is a scheduled run: call report_run before you finish.')
  })

  it('a chat gets no operator tools even in the folder of an operator', async () => {
    const h = await setup()
    await h.manager.startChat({ accountId: 'ax', firstMessage: 'chat' })
    await until(() => h.fakes[0]?.threads.threadStarts.length === 1, 'thread/start')
    expect(names(h.fakes[0]!.threads.threadStarts[0])).toEqual(['read_session', 'wait_for_session'])
  })
})

describe('the calls', () => {
  it('rename_operator renames the operator and answers You are now called Tanker.', async () => {
    const h = await setup()
    await startSession(h)
    const answer = (await h.fakes[0]!.threads.toolCall('rename_operator', { name: 'Tanker' })) as Answer
    expect(answer).toEqual({ contentItems: [{ type: 'inputText', text: 'You are now called Tanker.' }], success: true })
    expect(pw.w.store.get('op1')?.name).toBe('Tanker')
  })

  it('save_note writes the note and tells the window', async () => {
    const h = await setup()
    await startSession(h)
    const answer = (await h.fakes[0]!.threads.toolCall('save_note', { title: 'A', text: 'hello' })) as Answer
    expect(answer).toEqual({ contentItems: [{ type: 'inputText', text: 'Saved A (a.md).' }], success: true })
    expect(pw.memoryChanged).toHaveBeenCalledWith('op1')
  })

  it('start_in_space in a listed space raises a card under mcp__dozer-operator__start_in_space with alwaysSpace; Deny answers the refusal', async () => {
    const h = await setup()
    const s = await startSession(h)
    const call = h.fakes[0]!.threads.toolCall('start_in_space', { space: pw.w.alpha, title: 'Check', prompt: 'Say hi' })
    await until(() => h.requests(s.id).length > 0, 'the card')
    const card = h.requests(s.id).at(-1)!
    expect(card).toMatchObject({ toolName: START_TOOL, alwaysSpace: 'alpha', input: { title: 'Check', space: pw.w.alpha, profile: 'Test-Alpha-Profile', prompt: 'Say hi' } })
    await h.manager.answer(s.id, card.id, { kind: 'deny' })
    expect(await call).toEqual({ contentItems: [{ type: 'inputText', text: 'The user did not allow this session.' }], success: false })
    expect(h.manager.list().filter((x) => x.linkedFromSessionId === s.id)).toHaveLength(0)
  })

  it('start_session with a space answers An operator starts sessions in a space with start_in_space.', async () => {
    const h = await setup()
    await startSession(h)
    const answer = (await h.fakes[0]!.threads.toolCall('start_session', { space: pw.w.alpha, title: 'T', prompt: 'p' })) as Answer
    expect(answer).toEqual({ contentItems: [{ type: 'inputText', text: 'An operator starts sessions in a space with start_in_space.' }], success: false })
  })

  it('a tool that is not there is refused as before', async () => {
    const h = await setup()
    await startSession(h)
    const answer = (await h.fakes[0]!.threads.toolCall('format_disk', {})) as Answer
    expect(answer).toEqual({ contentItems: [{ type: 'inputText', text: 'Dozer has no tool format_disk.' }], success: false })
  })
})

describe('a reopened conversation (B4.4, P6)', () => {
  it('thread/resume has the operator text in developerInstructions and no tools, and the session shows the notice', async () => {
    const h = await setup({ threadId: 'thr-1' })
    h.repository.upsert(summary({ id: 'old1', profileId: 'px', accountId: 'ax', projectPath: pw.w.work, codexThreadId: 'thr-1', status: 'idle' }))
    await h.manager.send('old1', 'carry on')
    await until(() => (h.fakes[0]?.threads.threadResumes.length ?? 0) === 1, 'thread/resume')
    const params = h.fakes[0]!.threads.threadResumes[0]!
    expect(String(params['developerInstructions'])).toContain(operatorTextFor(pw.deps, pw.w.work, 'codex')!)
    expect(params['dynamicTools']).toBeUndefined()
    await until(() => h.events('old1').some((e) => e.type === 'notice'), 'the notice')
    const notices = h.events('old1').flatMap((e) => (e.type === 'notice' ? [e.text] : []))
    expect(notices).toContain("Tank's tools are off in a reopened Codex conversation. Start a new conversation to use them.")
  })

  it('a new conversation shows no such notice', async () => {
    const h = await setup()
    const s = await startSession(h)
    expect(h.events(s.id).flatMap((e) => (e.type === 'notice' ? [e.text] : [])).some((t) => t.includes('tools are off'))).toBe(false)
  })

  it('a reopened conversation outside an operator folder shows no such notice either', async () => {
    const h = await setup({ threadId: 'thr-2' })
    h.repository.upsert(summary({ id: 'old2', profileId: 'px', accountId: 'ax', projectPath: pw.w.alpha, codexThreadId: 'thr-2', status: 'idle' }))
    await h.manager.send('old2', 'carry on')
    await until(() => (h.fakes[0]?.threads.threadResumes.length ?? 0) === 1, 'thread/resume')
    expect(h.events('old2').flatMap((e) => (e.type === 'notice' ? [e.text] : [])).some((t) => t.includes('tools are off'))).toBe(false)
  })
})

describe('the dev fake of Codex (B4.6)', () => {
  it('call-tool <name> <json> asks any tool the thread was given, with the JSON as its arguments', async () => {
    const h = await setup({}, { connectCodex: (account) => createDevFakeCodex({ env: { DOZER_HOME: pw.w.root } }).connect(account) })
    const s = await h.manager.start({ profileId: 'px', projectPath: pw.w.work, firstMessage: 'call-tool save_note {"title":"A","text":"hello"}' })
    await until(() => h.events(s.id).some((e) => e.type === 'assistant_message' && JSON.stringify(e.blocks).includes('Fake Codex got: Saved A (a.md).')), 'the answer of the tool')
    expect(readFileSync(join(pw.memoryDir, 'notes', 'a.md'), 'utf8')).toContain('hello')
    await h.manager.send(s.id, 'call-tool rename_operator {"name":"Tanker"}')
    await until(() => h.events(s.id).some((e) => e.type === 'assistant_message' && JSON.stringify(e.blocks).includes('Fake Codex got: You are now called Tanker.')), 'the second answer')
    expect(pw.w.store.get('op1')?.name).toBe('Tanker')
  })
})
