import type { McpSdkServerConfigWithInstance } from '@anthropic-ai/claude-agent-sdk'
import { afterEach, describe, expect, it } from 'vitest'
import { createOperatorReachPort } from '../src/main/operators/reach/port'
import { createScheduleHandlers, SCHEDULE_TOOL, UPDATE_SCHEDULE_TOOL } from '../src/main/schedules/tools'
import type { SessionManager } from '../src/main/sessions/manager'
import { isGrantableTool } from '../src/main/sessions/toolGrants'
import { makeLinkGrants } from '../src/main/sessionLinks/grants'
import { createSessionLinks } from '../src/main/sessionLinks/instance'
import { ASSISTANT_SERVER } from '../src/shared/assistant'
import { OPERATOR_SERVER, OPERATOR_TOOLS, reachAppend } from '../src/shared/operatorReach'
import { operatorAppend, operatorOfPath } from '../src/shared/operators'
import { createHarness, flush } from './fakes/sessionsHarness'
import { NOW, makeWorld, type World } from './reachHelpers'
import { reachHandlersOf } from '../src/main/operators/reach/server'

// Slice 212a (B2.1, B2.5, B2.6, B6): what a launch in an operator's folder gets, and what a plain space does not.

const ASSISTANT_CONFIG = { type: 'sdk', name: ASSISTANT_SERVER, instance: {} } as unknown as McpSdkServerConfigWithInstance
const LINK_SCHEDULE_TOOLS = [SCHEDULE_TOOL, UPDATE_SCHEDULE_TOOL]

let w: World
afterEach(() => w?.close())

async function setup() {
  w = await makeWorld()
  await w.service.addSpace('op1', w.alpha)
  await w.service.setAlwaysAllow('op1', w.alpha, true)
  await w.service.addSpace('op1', w.beta)
  const holder: { manager?: SessionManager } = {}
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
  const port = createOperatorReachPort({ operators: () => w.store.list(), actions: () => w.actions, setAlwaysAllow: () => undefined, settings: () => w.settings })
  const h = createHarness(w.profiles, w.accounts, {
    sessionLinks: links,
    operatorReach: port,
    operatorOf: (path) => operatorOfPath(w.store.list(), path),
    assistant: { serverFor: () => ASSISTANT_CONFIG, targets: () => w.targets }
  })
  holder.manager = h.manager
  return h
}

describe('a session in the folder of an operator', () => {
  it('has the server dozer-operator and its eleven names, and neither schedule tool of dozer-links', async () => {
    const h = await setup()
    await h.manager.start({ profileId: 'p1', projectPath: w.work, firstMessage: 'hi' })
    const options = h.runs[0]!.options
    expect(options.mcpServers?.[OPERATOR_SERVER]).toBeDefined()
    expect(OPERATOR_TOOLS).toHaveLength(11)
    for (const name of OPERATOR_TOOLS) expect(options.allowedTools).toContain(name)
    for (const name of LINK_SCHEDULE_TOOLS) expect(options.allowedTools).not.toContain(name)
    // The server answers for this session: its handlers are reachable and fixed to the operator.
    const handlers = reachHandlersOf(options.mcpServers?.[OPERATOR_SERVER])!
    expect((await handlers.get_operator({})).text).toContain('Name: Tank')
  })

  it('appends the operator text, a blank line and reachAppend of its spaces', async () => {
    const h = await setup()
    await h.manager.start({ profileId: 'p1', projectPath: w.work, firstMessage: 'hi' })
    const op = w.current()
    const prompt = h.runs[0]!.options.systemPrompt as { type: string; preset: string; append: string }
    expect(prompt.append).toBe(`${operatorAppend(op)}\n\n${reachAppend(op.spaces!)}`)
    expect(prompt.append.endsWith(`- beta (${w.beta})`)).toBe(true)
    expect(prompt.append).toContain(`- alpha (${w.alpha}), always allowed`)
  })

  it('lets the eleven names through canUseTool with no card', async () => {
    const h = await setup()
    const s = await h.manager.start({ profileId: 'p1', projectPath: w.work, firstMessage: 'hi' })
    const result = await h.runs[0]!.options.canUseTool!(OPERATOR_TOOLS[6]!, { name: 'X' }, { signal: new AbortController().signal, toolUseID: 't', suggestions: [] } as never)
    expect(result).toMatchObject({ behavior: 'allow' })
    expect(h.requests(s.id)).toHaveLength(0)
  })

  it('a scheduled run in the folder gets the server too, and the report tool of dozer-links', async () => {
    const h = await setup()
    const { summary } = await import('./overviewHelpers')
    h.repository.upsert(summary({ id: 'run1', accountId: 'a1', status: 'idle', scheduleId: 'sch1', projectPath: w.work }))
    await h.manager.send('run1', 'check it')
    await flush()
    const options = h.runs[0]!.options
    expect(options.mcpServers?.[OPERATOR_SERVER]).toBeDefined()
    expect(options.allowedTools).toContain('mcp__dozer-links__report_run')
    for (const name of LINK_SCHEDULE_TOOLS) expect(options.allowedTools).not.toContain(name)
  })
})

describe('a session of a plain space, and a chat', () => {
  it('has none of it and keeps the schedule tools of dozer-links', async () => {
    const h = await setup()
    await h.manager.start({ profileId: 'p1', projectPath: w.alpha, firstMessage: 'hi' })
    const options = h.runs[0]!.options
    expect(options.mcpServers?.[OPERATOR_SERVER]).toBeUndefined()
    for (const name of OPERATOR_TOOLS) expect(options.allowedTools ?? []).not.toContain(name)
    for (const name of LINK_SCHEDULE_TOOLS) expect(options.allowedTools).toContain(name)
    expect(JSON.stringify(options.systemPrompt ?? '')).not.toContain('Your reach')
  })

  it('a chat gets neither', async () => {
    const h = await setup()
    await h.manager.startChat({ accountId: 'a1', firstMessage: 'hi' })
    const options = h.runs.at(-1)!.options
    expect(options.mcpServers?.[OPERATOR_SERVER]).toBeUndefined()
    expect(JSON.stringify(options.systemPrompt ?? '')).not.toContain('Your reach')
  })
})

describe('cards of the server', () => {
  it('never offer Allow for this session or a lasting grant', () => {
    expect(isGrantableTool('mcp__dozer-operator__add_space')).toBe(false)
    expect(isGrantableTool('mcp__dozer-operator__start_in_space')).toBe(false)
    expect(isGrantableTool('mcp__other-server__thing')).toBe(true)
  })
})
