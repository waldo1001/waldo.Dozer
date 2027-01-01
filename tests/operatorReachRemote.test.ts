import type { McpSdkServerConfigWithInstance } from '@anthropic-ai/claude-agent-sdk'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { createReachActions, type ReachActions } from '../src/main/operators/reach/actions'
import { forgetComputer } from '../src/main/operators/service'
import { createOperatorReachPort } from '../src/main/operators/reach/port'
import { reachHandlersOf, reachServer } from '../src/main/operators/reach/server'
import { switchOffText } from '../src/main/remote/linkCalls'
import type { SessionManager } from '../src/main/sessions/manager'
import { makeLinkGrants, type LinkGrants } from '../src/main/sessionLinks/grants'
import { createSessionLinks } from '../src/main/sessionLinks/instance'
import { ASSISTANT_SERVER } from '../src/shared/assistant'
import type { PermissionRequest } from '../src/shared/contracts'
import { operatorOfPath } from '../src/shared/operators'
import type { LinkMethod, RemoteLinksPort } from '../src/shared/remoteLinks'
import { sessionLinkOf } from '../src/shared/sessionLinks'
import { createHarness, flush } from './fakes/sessionsHarness'
import { makeWorld, NOW, type World } from './reachHelpers'

// Slice 258g (B10.2 to B10.5): an operator's tools towards another computer, over a fake RemoteLinksPort and the real manager.

const ASSISTANT_CONFIG = { type: 'sdk', name: ASSISTANT_SERVER, instance: {} } as unknown as McpSdkServerConfigWithInstance
const START_TOOL = 'mcp__dozer-operator__start_in_space'
const THERE = '0b7c1111-2222-4333-8444-555566667777'
const PATH = '/Users/x/web'
const TARGET = { ok: true, space: { name: 'web', path: PATH }, profile: 'Test-On-Gamma', accountLabel: 'Test-Gamma' }
const STARTED = { text: `Started linked session "Check": ${sessionLinkOf(THERE)}@Mini, in web.`, isError: false, id: THERE }
const NOBODY = (name: string): string => `No computer called "${name}" is connected. Call list_sessions to see the connected computers.`
const NOT_LISTED = (where: string): string => `${where} is not one of your spaces. Call list_my_spaces; add_space asks the user for a new one.`

let w: World
afterEach(() => w?.close())

const settle = async (): Promise<void> => {
  for (let i = 0; i < 8; i++) await flush()
}

async function setup(options: { entries?: Array<'mini' | 'mini-always' | 'local'> } = {}) {
  w = await makeWorld()
  for (const entry of options.entries ?? ['mini']) {
    const computer = entry === 'local' ? undefined : 'Mini'
    const path = entry === 'local' ? w.alpha : PATH
    const added = await w.service.addSpace('op1', path, computer)
    if (!added.ok) throw new Error(added.error)
    if (entry === 'mini-always') await w.service.setAlwaysAllow('op1', path, true, computer)
  }
  const answers: Partial<Record<LinkMethod, unknown>> = { target: TARGET, countStarted: { count: 0 }, start: STARTED }
  const call = vi.fn(async (_name: string, method: LinkMethod, _payload: unknown): Promise<unknown> => answers[method])
  const computers = [{ name: 'Mini', connected: true, note: null }, { name: 'Laptop', connected: true, note: null }]
  const remote: RemoteLinksPort = { computers: () => computers.filter((c) => c.connected), find: (name) => computers.find((c) => c.connected && c.name.toLowerCase() === name.toLowerCase())?.name ?? null, call, onUp: () => () => undefined }
  const holder: { manager?: SessionManager; actions?: ReachActions } = {}
  const grants: LinkGrants = makeLinkGrants(w.cdb)
  const links = createSessionLinks({ grants, getSummary: (id) => holder.manager!.list().find((s) => s.id === id), manager: () => holder.manager!, now: () => Date.now() })
  const port = createOperatorReachPort({
    operators: () => w.store.list(),
    actions: () => holder.actions!,
    setAlwaysAllow: (id, path, on, computer) => void w.service.setAlwaysAllow(id, path, on, computer),
    settings: () => w.settings
  })
  const h = createHarness(w.profiles, w.accounts, {
    sessionLinks: links,
    remoteLinks: remote,
    operatorReach: port,
    operatorOf: (path) => operatorOfPath(w.store.list(), path),
    assistant: { serverFor: () => ASSISTANT_CONFIG, targets: () => w.targets }
  })
  holder.manager = h.manager
  holder.actions = createReachActions({
    operators: { ofSession: () => (w.current().removedAt === null ? w.current() : undefined), service: w.service },
    targets: w.targets,
    store: w.schedules,
    now: () => NOW,
    summaryOf: (id) => h.manager.list().find((s) => s.id === id),
    ask: async (sessionId, toolName, input, opts) => {
      w.asked.push({ sessionId, toolName, input, ...(opts.decisionReason !== undefined ? { decisionReason: opts.decisionReason } : {}) })
      return w.answers.shift() ?? { behavior: 'allow' }
    },
    onSchedulesChanged: () => undefined,
    settings: () => w.settings,
    openStarted: () => 0,
    startFromOperator: (starterId, operatorId, input, signal) => h.manager.startFromOperator(starterId, operatorId, input as never, signal),
    findComputer: (name) => remote.find(name),
    targetOn: (computer, space, signal) => h.manager.targetOn(computer, { space }, signal)
  })
  const starter = await h.manager.start({ profileId: 'p1', projectPath: w.work, firstMessage: 'hi' })
  await settle()
  const handlers = reachHandlersOf(reachServer(holder.actions, starter.id))!
  return { ...h, starter, grants, call, answers, computers, remote, actions: holder.actions, handlers }
}
type H = Awaited<ReturnType<typeof setup>>

const methods = (h: H): LinkMethod[] => h.call.mock.calls.map((c) => c[1])
const INPUT = { space: PATH, title: 'Check', prompt: 'Say hi', computer: 'Mini' }

async function start(h: H, over: Record<string, unknown> = {}, signal?: AbortSignal) {
  const before = h.requests(h.starter.id).length
  const promise = h.manager.startFromOperator(h.starter.id, 'op1', { ...INPUT, ...over } as never, signal)
  await settle()
  const cards = h.requests(h.starter.id)
  const request: PermissionRequest | undefined = cards.length > before ? cards.at(-1) : undefined
  return { promise, request }
}

describe('start_in_space with a computer (B10.5)', () => {
  it('alwaysAllow starts through the port without a card', async () => {
    const h = await setup({ entries: ['mini-always'] })
    const { promise, request } = await start(h)
    expect(request).toMatchObject({ toolName: START_TOOL, autoAllowed: 'space' })
    expect(await promise).toEqual({ text: `${STARTED.text} It runs on Mini.`, isError: false })
    // Two computers are connected, and each is asked to count, before the card and after it.
    expect(methods(h)).toEqual(['target', 'countStarted', 'countStarted', 'countStarted', 'countStarted', 'start'])
    expect(h.call.mock.calls[0]![2]).toEqual({ space: PATH })
    expect(h.call.mock.calls.at(-1)![2]).toEqual({ starterId: h.starter.id, starterTitle: 'hi', title: 'Check', prompt: 'Say hi', space: PATH, profile: 'Test-On-Gamma', accountLabel: 'Test-Gamma', mode: 'default' })
    expect(h.grants.has(h.starter.id, THERE)).toBe(true)
  })

  it('without alwaysAllow the card names the computer, profile, account, folder and mode; deny starts nothing', async () => {
    const h = await setup()
    const { promise, request } = await start(h, { computer: 'mini' })
    expect(request).toMatchObject({ toolName: START_TOOL, alwaysSpace: 'web on Mini', input: { title: 'Check', space: PATH, profile: 'Test-On-Gamma', prompt: 'Say hi', computer: 'Mini' } })
    expect(request!.autoAllowed).toBeUndefined()
    expect(request!.decisionReason).toBe(`Starts the session "Check" for Tank on Mini, on the profile Test-On-Gamma (Test-Gamma), in ${PATH}, in default mode. It runs on that computer and that subscription, and Tank may read it afterwards.`)
    await h.manager.answer(h.starter.id, request!.id, { kind: 'deny' })
    expect(await promise).toEqual({ text: 'The user did not allow this session.', isError: true })
    expect(methods(h)).not.toContain('start')
  })

  it('allow_space sets alwaysAllow on the entry of that computer only', async () => {
    const h = await setup({ entries: ['mini'] })
    await w.service.addSpace('op1', PATH, 'Laptop')
    const { promise, request } = await start(h)
    await h.manager.answer(h.starter.id, request!.id, { kind: 'allow_space' })
    expect((await promise).isError).toBe(false)
    expect(w.current().spaces!.map((s) => [s.computer, s.alwaysAllow])).toEqual([['Mini', true], ['Laptop', false]])
    // The same path on the other computer still asks.
    const other = await start(h, { computer: 'Laptop' })
    expect(other.request!.autoAllowed).toBeUndefined()
    await h.manager.answer(h.starter.id, other.request!.id, { kind: 'deny' })
    await other.promise
  })

  it('refuses without a card: an entry without the computer, another computer, no computer given, a removed entry, not connected', async () => {
    const h = await setup({ entries: ['local', 'mini-always'] })
    const cases: Array<[Record<string, unknown>, string]> = [
      [{ space: w.alpha }, NOT_LISTED(`${w.alpha} on Mini`)],
      [{ computer: 'Laptop' }, NOT_LISTED(`${PATH} on Laptop`)],
      [{ computer: '' }, NOT_LISTED(PATH)],
      [{ computer: undefined }, NOT_LISTED(PATH)],
      [{ computer: 'Nope' }, NOT_LISTED(`${PATH} on Nope`)],
      [{ computer: 5 }, 'computer is text.']
    ]
    for (const [over, text] of cases) {
      const { promise, request } = await start(h, over)
      expect(request).toBeUndefined()
      expect(await promise).toEqual({ text, isError: true })
    }
    h.computers[0]!.connected = false
    const gone = await start(h)
    expect(gone.request).toBeUndefined()
    expect(await gone.promise).toEqual({ text: NOBODY('Mini'), isError: true })
    h.computers[0]!.connected = true
    await w.service.removeSpace('op1', PATH, 'Mini')
    expect(await (await start(h)).promise).toEqual({ text: NOT_LISTED(`${PATH} on Mini`), isError: true })
    expect(methods(h)).toEqual([])
  })

  it('a folder other than the one on the list is not started, also when always allowed', async () => {
    const h = await setup({ entries: ['mini-always'] })
    h.answers.target = { ...TARGET, space: { name: 'web', path: '/Users/x/other' } }
    const { promise, request } = await start(h)
    expect(request).toBeUndefined()
    expect(await promise).toEqual({ text: 'The answer could not be read.', isError: true })
    expect(methods(h)).toEqual(['target'])
  })

  it('an entry removed while the card is open starts nothing', async () => {
    const h = await setup()
    const { promise, request } = await start(h)
    await w.service.removeSpace('op1', PATH, 'Mini')
    await h.manager.answer(h.starter.id, request!.id, { kind: 'allow_once' })
    expect(await promise).toEqual({ text: NOT_LISTED(`${PATH} on Mini`), isError: true })
    expect(methods(h)).not.toContain('start')
  })

  it('the limit counts what was started here and what the other computers count, over the ids of the operator folder', async () => {
    const h = await setup({ entries: ['mini-always'] })
    w.settings.operatorMaxOpen = 2
    h.answers.countStarted = { count: 2 }
    const { promise, request } = await start(h)
    expect(request).toBeUndefined()
    expect(await promise).toEqual({ text: 'Tank already has 2 open sessions it started. Ask the user to mark one Done first.', isError: true })
    expect(h.call.mock.calls.find((c) => c[1] === 'countStarted')![2]).toEqual({ starterIds: [h.starter.id] })
  })

  it('at most the 500 newest ids of the folder are asked about', async () => {
    const h = await setup({ entries: ['mini-always'] })
    const row = h.manager.list()[0]!
    for (let i = 0; i < 520; i++) h.repository.upsert({ ...row, id: `00000000-0000-4000-8000-${String(i).padStart(12, '0')}`, startedAt: `2026-01-01T00:00:${String(i % 60).padStart(2, '0')}.000Z` })
    await (await start(h)).promise
    const ids = (h.call.mock.calls.find((c) => c[1] === 'countStarted')![2] as { starterIds: string[] }).starterIds
    expect(ids).toHaveLength(500)
    expect(ids[0]).toBe(h.starter.id)
  })

  it('a local start counts what another computer has too', async () => {
    const h = await setup({ entries: ['local'] })
    w.settings.operatorMaxOpen = 1
    h.answers.countStarted = { count: 1 }
    const out = await h.manager.startFromOperator(h.starter.id, 'op1', { space: w.alpha, title: 'x', prompt: 'y' })
    expect(out).toEqual({ text: 'Tank already has 1 open sessions it started. Ask the user to mark one Done first.', isError: true })
  })

  it('several starts at once cannot pass the limit together', async () => {
    const h = await setup({ entries: ['mini-always'] })
    w.settings.operatorMaxOpen = 1
    const both = await Promise.all([h.manager.startFromOperator(h.starter.id, 'op1', INPUT as never), h.manager.startFromOperator(h.starter.id, 'op1', INPUT as never)])
    expect(both.filter((o) => !o.isError)).toHaveLength(1)
    expect(methods(h).filter((m) => m === 'start')).toHaveLength(1)
  })

  it('a Stop while the other computer has not answered ends it and starts nothing', async () => {
    const h = await setup({ entries: ['mini-always'] })
    h.call.mockImplementation(() => new Promise(() => undefined))
    const abort = new AbortController()
    const { promise } = await start(h, {}, abort.signal)
    abort.abort()
    expect(await promise).toEqual({ text: 'The session was not started: it was stopped.', isError: true })
  })

  it('no answer to the start says it may have started; a refusal of the other computer is passed on as it is', async () => {
    const h = await setup({ entries: ['mini-always'] })
    const refusal = 'This computer already runs 10 sessions started from other computers. Try again when one of them has finished.'
    h.answers.start = { text: refusal, isError: true }
    expect(await (await start(h)).promise).toEqual({ text: refusal, isError: true })
    h.call.mockImplementation(async (_n, method) => {
      if (method === 'start') throw new Error('Mini did not answer.')
      return h.answers[method]
    })
    expect(await (await start(h)).promise).toEqual({ text: 'Mini did not answer. It may still have started there: call list_sessions before you try again.', isError: true })
  })
})

describe('schedule_prompt (B10.4)', () => {
  const schedule = { name: 'Daily', prompt: 'Say hi', cron: '0 9 * * *', space: PATH }

  it('in a space that is only on the list with a computer answers that schedules run only here', async () => {
    const h = await setup()
    expect(await h.handlers.schedule_prompt(schedule)).toEqual({ text: 'Schedules run only on this computer.', isError: true })
    expect(w.asked).toEqual([])
    expect(w.schedules.list()).toEqual([])
  })

  it('a space that is also on the list here is scheduled here', async () => {
    const h = await setup({ entries: ['local'] })
    await w.service.addSpace('op1', w.alpha, 'Mini')
    expect((await h.handlers.schedule_prompt({ ...schedule, space: w.alpha })).isError).toBe(false)
  })
})

describe('add_space, remove_space, set_always_allow and list_my_spaces with a computer (B10.2, B10.3)', () => {
  it('add_space asks with a card naming the space and the computer, then adds that entry', async () => {
    const h = await setup({ entries: [] })
    expect(await h.handlers.add_space({ space: PATH, computer: 'mini' })).toEqual({ text: 'Added web on Mini. Starting a session there still asks the user each time.', isError: false })
    expect(w.asked.at(-1)).toMatchObject({ input: { space: PATH, computer: 'Mini' }, decisionReason: `Adds the space web (${PATH}) on Mini to Tank. Tank can then ask to start sessions there.` })
    expect(w.current().spaces).toMatchObject([{ path: PATH, computer: 'Mini', alwaysAllow: false }])
    expect(await h.handlers.add_space({ space: PATH, computer: 'Mini' })).toEqual({ text: 'Tank already has this space.', isError: true })
    expect(w.asked).toHaveLength(1)
  })

  it('add_space: not connected, the error of the target, a denied card and a target that changed add nothing', async () => {
    const h = await setup({ entries: [] })
    expect(await h.handlers.add_space({ space: PATH, computer: 'Nope' })).toEqual({ text: NOBODY('Nope'), isError: true })
    h.answers.target = { ok: false, error: 'That folder no longer exists.' }
    expect(await h.handlers.add_space({ space: PATH, computer: 'Mini' })).toEqual({ text: 'That folder no longer exists.', isError: true })
    expect(w.asked).toEqual([])
    h.answers.target = TARGET
    w.answers.push({ behavior: 'deny' })
    expect((await h.handlers.add_space({ space: PATH, computer: 'Mini' })).isError).toBe(true)
    let n = 0
    h.call.mockImplementation(async () => (++n === 1 ? TARGET : { ...TARGET, space: { name: 'web', path: '/Users/x/moved' } }))
    expect(await h.handlers.add_space({ space: PATH, computer: 'Mini' })).toEqual({ text: 'The answer could not be read.', isError: true })
    expect(w.current().spaces ?? []).toEqual([])
  })

  it('a Stop while add_space waits adds nothing', async () => {
    const h = await setup({ entries: [] })
    h.call.mockImplementation(() => new Promise(() => undefined))
    const abort = new AbortController()
    const promise = h.handlers.add_space({ space: PATH, computer: 'Mini' }, abort.signal)
    await settle()
    abort.abort()
    expect(await promise).toEqual({ text: 'The space was not added: it was stopped.', isError: true })
  })

  it('remove_space and set_always_allow act on the entry of that computer only', async () => {
    const h = await setup({ entries: ['local', 'mini'] })
    await w.service.addSpace('op1', w.alpha, 'Mini')
    expect(await h.handlers.set_always_allow({ space: w.alpha, computer: 'Mini', on: true })).toEqual({ text: `Sessions in ${w.alpha.split('/').pop()} on Mini start without asking.`, isError: false })
    expect(w.asked.at(-1)!.decisionReason).toBe(`Lets Tank start sessions in alpha (${w.alpha}) on Mini without asking, until you switch it off on the operator's screen.`)
    expect(w.current().spaces!.map((s) => s.alwaysAllow)).toEqual([false, false, true])
    expect((await h.handlers.set_always_allow({ space: w.alpha, computer: 'Laptop', on: true })).isError).toBe(true)
    expect(await h.handlers.set_always_allow({ space: w.alpha, computer: 'Mini', on: false })).toEqual({ text: 'Sessions in alpha on Mini ask the user again.', isError: false })
    expect(await h.handlers.remove_space({ space: w.alpha, computer: 'mini' })).toEqual({ text: 'Removed alpha on Mini from your spaces.', isError: false })
    expect(w.current().spaces!.map((s) => s.computer)).toEqual([undefined, 'Mini'])
    expect(await h.handlers.remove_space({ space: PATH })).toEqual({ text: 'Tank does not have this space.', isError: true })
  })

  it('list_my_spaces names the computer; the profile reads not connected while it is away', async () => {
    const h = await setup({ entries: ['local', 'mini-always'] })
    const there = `2. web | ${PATH} | profile: `
    expect((await h.handlers.list_my_spaces()).text.split('\n')).toEqual([`1. alpha | ${w.alpha} | profile: Test-Alpha-Profile (Test-Other) | asks each time`, `${there}Test-On-Gamma (Test-Gamma) | always allowed | on Mini`])
    h.answers.target = { ok: false, error: switchOffText('Mini') }
    expect((await h.handlers.list_my_spaces()).text).toContain(`${there}none | always allowed | on Mini`)
    h.computers[0]!.connected = false
    expect((await h.handlers.list_my_spaces()).text).toContain(`${there}not connected | always allowed | on Mini`)
  })

  it('a Stop ends list_my_spaces', async () => {
    const h = await setup()
    h.call.mockImplementation(() => new Promise(() => undefined))
    const abort = new AbortController()
    const promise = h.handlers.list_my_spaces(undefined, abort.signal)
    await settle()
    abort.abort()
    expect(await promise).toEqual({ text: 'List cancelled.', isError: true })
  })
})

// Review of 258g (F1): a start reads again, after every wait, the permission it skips a card on.
const NO_LONGER = (where: string): string => `The space ${where} no longer starts without asking. Try again.`
const ACCOUNT_OFF = 'This account no longer starts sessions without asking. Try again.'
const nameOf = (path: string): string => path.split('/').pop()!

/** Every `countStarted` from the `from`th on waits until `release`. With two computers, one count is two calls. */
function holdCounts(h: H, from: number) {
  let n = 0
  let release!: () => void
  const gate = new Promise<void>((resolve) => (release = resolve))
  h.call.mockImplementation(async (_name, method) => {
    if (method === 'countStarted' && ++n >= from) await gate
    return h.answers[method]
  })
  return { release, reached: (): boolean => n >= from }
}

const sessions = (h: H): number => h.manager.list().length

describe('a permission withdrawn while a start waits for a count (F1)', () => {
  it('remote: Always allow off during the second count starts nothing', async () => {
    const h = await setup({ entries: ['mini-always'] })
    const hold = holdCounts(h, 3)
    const { promise } = await start(h)
    expect(hold.reached()).toBe(true)
    await w.service.setAlwaysAllow('op1', PATH, false, 'Mini')
    hold.release()
    expect(await promise).toEqual({ text: NO_LONGER('web on Mini'), isError: true })
    expect(methods(h)).not.toContain('start')
  })

  it('remote: the computer removed from Remote hosts during the second count starts nothing; added again, a start shows its card', async () => {
    const h = await setup({ entries: ['mini-always'] })
    const hold = holdCounts(h, 3)
    const { promise } = await start(h)
    forgetComputer(w.store, 'mini')
    hold.release()
    expect(await promise).toEqual({ text: NO_LONGER('web on Mini'), isError: true })
    expect(methods(h)).not.toContain('start')
    const again = await start(h)
    expect(again.request!.autoAllowed).toBeUndefined()
    await h.manager.answer(h.starter.id, again.request!.id, { kind: 'deny' })
    await again.promise
  })

  it('remote: the operator removed during the second count starts nothing', async () => {
    const h = await setup({ entries: ['mini-always'] })
    const hold = holdCounts(h, 3)
    const { promise } = await start(h)
    w.store.patch('op1', { removedAt: NOW.toISOString() })
    hold.release()
    expect(await promise).toEqual({ text: 'This operator was removed.', isError: true })
    expect(methods(h)).not.toContain('start')
  })

  it('Always allow for this space, clicked after the computer is gone, does not switch it on', async () => {
    const h = await setup()
    const { promise, request } = await start(h)
    h.computers[0]!.connected = false
    await h.manager.answer(h.starter.id, request!.id, { kind: 'allow_space' })
    await promise
    expect(w.current().spaces!.map((s) => s.alwaysAllow)).toEqual([false])
  })

  it('local: Always allow off during the first count shows the card', async () => {
    const h = await setup({ entries: ['local'] })
    await w.service.setAlwaysAllow('op1', w.alpha, true)
    const hold = holdCounts(h, 1)
    const { promise, request } = await start(h, { space: w.alpha, computer: undefined })
    expect(request).toBeUndefined()
    await w.service.setAlwaysAllow('op1', w.alpha, false)
    hold.release()
    await settle()
    const card = h.requests(h.starter.id).at(-1)!
    expect(card.autoAllowed).toBeUndefined()
    await h.manager.answer(h.starter.id, card.id, { kind: 'deny' })
    expect(await promise).toEqual({ text: 'The user did not allow this session.', isError: true })
  })

  it('local: the operator removed during the first count shows no card and starts nothing', async () => {
    const h = await setup({ entries: ['local'] })
    const hold = holdCounts(h, 1)
    const { promise } = await start(h, { space: w.alpha, computer: undefined })
    const before = h.requests(h.starter.id).length
    w.store.patch('op1', { removedAt: NOW.toISOString() })
    hold.release()
    await settle()
    expect(h.requests(h.starter.id)).toHaveLength(before)
    expect(await promise).toEqual({ text: 'This operator was removed.', isError: true })
  })

  it('local: Always allow off during the second count starts nothing', async () => {
    const h = await setup({ entries: ['local'] })
    await w.service.setAlwaysAllow('op1', w.alpha, true)
    const hold = holdCounts(h, 3)
    const count = sessions(h)
    const { promise } = await start(h, { space: w.alpha, computer: undefined })
    await w.service.setAlwaysAllow('op1', w.alpha, false)
    hold.release()
    expect(await promise).toEqual({ text: NO_LONGER(nameOf(w.alpha)), isError: true })
    expect(sessions(h)).toBe(count)
  })

  it('local: the operator or the entry removed during the second count, after the card, starts nothing', async () => {
    for (const what of ['operator', 'entry'] as const) {
      const h = await setup({ entries: ['local'] })
      const hold = holdCounts(h, 3)
      const count = sessions(h)
      const { promise, request } = await start(h, { space: w.alpha, computer: undefined })
      await h.manager.answer(h.starter.id, request!.id, { kind: 'allow_once' })
      await settle()
      expect(hold.reached()).toBe(true)
      if (what === 'operator') w.store.patch('op1', { removedAt: NOW.toISOString() })
      else await w.service.removeSpace('op1', w.alpha)
      hold.release()
      expect(await promise).toEqual({ text: what === 'operator' ? 'This operator was removed.' : NOT_LISTED(w.alpha), isError: true })
      expect(sessions(h)).toBe(count)
      if (what === 'operator') w.close()
    }
  })

  it('a limit lowered while a start waits counts, here and on another computer', async () => {
    for (const where of ['local', 'remote'] as const) {
      const h = await setup({ entries: where === 'local' ? ['local'] : ['mini-always'] })
      if (where === 'local') await w.service.setAlwaysAllow('op1', w.alpha, true)
      h.answers.countStarted = { count: 1 }
      const hold = holdCounts(h, 3)
      const { promise } = await start(h, where === 'local' ? { space: w.alpha, computer: undefined } : {})
      w.settings.operatorMaxOpen = 2
      hold.release()
      expect(await promise).toEqual({ text: 'Tank already has 2 open sessions it started. Ask the user to mark one Done first.', isError: true })
      if (where === 'local') w.close()
    }
  })

  for (const kind of ['nested', 'linked', 'linked remote'] as const) {
    it(`a ${kind} start: the account switch turned off during the second count starts nothing`, async () => {
      const h = await setup({ entries: [] })
      const account = w.accounts[0]!
      account.nestWithoutAsking = true
      // Not the operator's own conversation: it starts sessions with start_in_space only.
      const plain = await h.manager.start({ profileId: 'p1', projectPath: w.alpha, firstMessage: 'hi' })
      await settle()
      const hold = holdCounts(h, 3)
      const count = sessions(h)
      const input = { title: 'Check', prompt: 'Say hi' }
      const promise =
        kind === 'nested'
          ? h.manager.startNested(plain.id, input)
          : kind === 'linked'
            ? h.manager.startLinked(plain.id, { ...input, space: w.beta })
            : h.manager.startLinkedRemote(plain.id, { ...input, space: PATH, computer: 'Mini' })
      await settle()
      expect(hold.reached()).toBe(true)
      expect(h.requests(plain.id).at(-1)).toMatchObject({ autoAllowed: 'account' })
      account.nestWithoutAsking = false
      hold.release()
      expect(await promise).toEqual({ text: ACCOUNT_OFF, isError: true })
      expect(sessions(h)).toBe(count)
      expect(methods(h)).not.toContain('start')
    })
  }
})
