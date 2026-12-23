import type { McpSdkServerConfigWithInstance } from '@anthropic-ai/claude-agent-sdk'
import { afterEach, describe, expect, it } from 'vitest'
import { createOperatorReachPort } from '../src/main/operators/reach/port'
import { ASSISTANT_SERVER } from '../src/shared/assistant'
import type { PermissionRequest, SessionSummary } from '../src/shared/contracts'
import { operatorOfPath } from '../src/shared/operators'
import { resultSuccess } from './fakes/fakeSdk'
import { createHarness, flush } from './fakes/sessionsHarness'
import { makeWorld, type World } from './reachHelpers'

// Slice 212a (B3, B2.6): starting a session in a space of an operator, through the real session manager and the fake SDK.

const ASSISTANT_CONFIG = { type: 'sdk', name: ASSISTANT_SERVER, instance: {} } as unknown as McpSdkServerConfigWithInstance
const START_TOOL = 'mcp__dozer-operator__start_in_space'

let w: World
afterEach(() => w?.close())

const settle = async (): Promise<void> => {
  for (let i = 0; i < 6; i++) await flush()
}

async function setup(spaces: string[] = ['alpha']) {
  w = await makeWorld()
  for (const name of spaces) {
    const added = await w.service.addSpace('op1', name === 'alpha' ? w.alpha : w.beta)
    if (!added.ok) throw new Error(added.error)
  }
  const port = createOperatorReachPort({
    operators: () => w.store.list(),
    actions: () => w.actions,
    setAlwaysAllow: (id, path, on) => void w.service.setAlwaysAllow(id, path, on),
    settings: () => w.settings
  })
  const h = createHarness(w.profiles, w.accounts, {
    operatorReach: port,
    operatorOf: (path) => operatorOfPath(w.store.list(), path),
    assistant: { serverFor: () => ASSISTANT_CONFIG, targets: () => w.targets }
  })
  const starter = await h.manager.start({ profileId: 'p1', projectPath: w.work, firstMessage: 'hi' })
  await settle()
  return { h, starter }
}
type H = Awaited<ReturnType<typeof setup>>['h']

const linkedOf = (h: H, starterId: string): SessionSummary[] => h.manager.list().filter((s) => s.linkedFromSessionId === starterId)

/** Starts and waits for the card, if one is raised. */
async function start(h: H, starterId: string, over: Record<string, unknown> = {}) {
  const before = h.requests(starterId).length
  const promise = h.manager.startFromOperator(starterId, 'op1', { space: w.alpha, title: 'Check', prompt: 'Say hi', ...over } as never)
  await settle()
  const cards = h.requests(starterId)
  const request: PermissionRequest | undefined = cards.length > before ? cards.at(-1) : undefined
  return { promise, request }
}

describe('startFromOperator', () => {
  it('a start in an unlisted space returns the text of B3.3 and raises no card', async () => {
    const { h, starter } = await setup()
    const { promise, request } = await start(h, starter.id, { space: w.beta })
    expect(request).toBeUndefined()
    expect(await promise).toEqual({ text: `${w.beta} is not one of your spaces. Call list_my_spaces; add_space asks the user for a new one.`, isError: true })
    expect(linkedOf(h, starter.id)).toHaveLength(0)
  })

  it('a start in a listed space raises a card with alwaysSpace; allow_once starts on the space profile and the space stays asking', async () => {
    const { h, starter } = await setup()
    const { promise, request } = await start(h, starter.id)
    expect(request).toMatchObject({ toolName: START_TOOL, alwaysSpace: 'alpha', input: { title: 'Check', space: w.alpha, profile: 'Test-Alpha-Profile', prompt: 'Say hi' } })
    expect(request?.decisionReason).toBe(`Starts the session "Check" for Tank on the profile Test-Alpha-Profile (Test-Other), in ${w.alpha}, in default mode. It runs on that subscription, and Tank may read it afterwards.`)
    await h.manager.answer(starter.id, request!.id, { kind: 'allow_once' })
    const out = await promise
    const child = linkedOf(h, starter.id)[0]!
    expect(out).toEqual({ text: `Started "Check": dozer://session/${child.id}, in alpha. It runs on its own; read it with read_session, or wait for it with wait_for_session if you need its result.`, isError: false })
    expect(child).toMatchObject({ projectPath: w.alpha, profileId: 'pa', accountId: 'a2', permissionMode: 'default', title: 'Check', linkedFromSessionId: starter.id })
    expect(w.current().spaces?.[0]?.alwaysAllow).toBe(false)
  })

  it('the answer allow_space starts the session and sets alwaysAllow; the next start raises no card and appends autoAllowed space', async () => {
    const { h, starter } = await setup()
    const first = await start(h, starter.id)
    await h.manager.answer(starter.id, first.request!.id, { kind: 'allow_space' })
    expect((await first.promise).isError).toBe(false)
    expect(w.current().spaces?.[0]?.alwaysAllow).toBe(true)
    const before = h.requests(starter.id).length
    const again = await start(h, starter.id, { title: 'Second' })
    expect((await again.promise).isError).toBe(false)
    const auto = h.requests(starter.id).slice(before)
    expect(auto).toHaveLength(1)
    expect(auto[0]).toMatchObject({ toolName: START_TOOL, autoAllowed: 'space' })
    expect(linkedOf(h, starter.id)).toHaveLength(2)
    // The event log holds the resolved line too.
    expect(h.events(starter.id).some((e) => e.type === 'permission_resolved' && e.requestId === auto[0]!.id)).toBe(true)
  })

  it('Deny returns the refusal and starts nothing', async () => {
    const { h, starter } = await setup()
    const { promise, request } = await start(h, starter.id)
    await h.manager.answer(starter.id, request!.id, { kind: 'deny' })
    expect(await promise).toEqual({ text: 'The user did not allow this session.', isError: true })
    expect(linkedOf(h, starter.id)).toHaveLength(0)
    expect(w.current().spaces?.[0]?.alwaysAllow).toBe(false)
  })

  it('with operatorMaxOpen 1 and one open started session the start is refused; after it is Done it starts', async () => {
    const { h, starter } = await setup()
    w.settings.operatorMaxOpen = 1
    const first = await start(h, starter.id)
    await h.manager.answer(starter.id, first.request!.id, { kind: 'allow_once' })
    await first.promise
    const open = linkedOf(h, starter.id)[0]!
    const refused = await start(h, starter.id, { title: 'Second' })
    expect(refused.request).toBeUndefined()
    expect(await refused.promise).toEqual({ text: 'Tank already has 1 open sessions it started. Ask the user to mark one Done first.', isError: true })
    h.runs.find((r) => r.options.sessionId === open.id)!.emit(resultSuccess(open.id)) // its turn ends: idle, then Done
    await settle()
    await h.manager.markDone(open.id)
    await settle()
    const next = await start(h, starter.id, { title: 'Third' })
    expect(next.request).toBeDefined()
    await h.manager.answer(starter.id, next.request!.id, { kind: 'allow_once' })
    expect((await next.promise).isError).toBe(false)
  })

  it('the space is removed from the list while the card waits: the start returns the text of B3.3', async () => {
    const { h, starter } = await setup()
    const { promise, request } = await start(h, starter.id)
    await w.service.removeSpace('op1', w.alpha)
    await h.manager.answer(starter.id, request!.id, { kind: 'allow_once' })
    expect(await promise).toEqual({ text: `${w.alpha} is not one of your spaces. Call list_my_spaces; add_space asks the user for a new one.`, isError: true })
    expect(linkedOf(h, starter.id)).toHaveLength(0)
  })

  it('a session that is not in the operator folder, or an operator that is gone, answers This operator was removed.', async () => {
    const { h, starter } = await setup()
    const other = await h.manager.start({ profileId: 'p1', projectPath: w.alpha, firstMessage: 'plain' })
    const out = await h.manager.startFromOperator(other.id, 'op1', { space: w.alpha, title: 'x', prompt: 'y' })
    expect(out).toEqual({ text: 'This operator was removed.', isError: true })
    expect(await h.manager.startFromOperator(starter.id, 'nobody', { space: w.alpha, title: 'x', prompt: 'y' })).toEqual({ text: 'This operator was removed.', isError: true })
  })
})

describe('startLinked from an operator folder (B2.6)', () => {
  it('returns An operator starts sessions in a space with start_in_space.', async () => {
    const { h, starter } = await setup()
    const out = await h.manager.startLinked(starter.id, { title: 'x', prompt: 'y', space: w.alpha })
    expect(out).toEqual({ text: 'An operator starts sessions in a space with start_in_space.', isError: true })
  })
})
