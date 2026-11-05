import { afterEach, describe, expect, it, vi } from 'vitest'
import { createDevFakeSdk } from '../src/main/sessions/devFakeSdk'
import { SessionManager } from '../src/main/sessions/manager'
import { InMemorySessionRepository } from '../src/main/sessions/repository'
import type { ChatEvent, PermissionRequest } from '../src/shared/contracts'
import { fakeSetupDeps, makeProfile } from './fakes/sessionsHarness'

function setup() {
  const events: ChatEvent[] = []
  const manager = new SessionManager({
    sdk: createDevFakeSdk({ stepMs: 1 }),
    getProfile: (id) => makeProfile({ id }),
    ...fakeSetupDeps().deps,
    repository: new InMemorySessionRepository(),
    emit: (event, payload) => {
      if (event === 'session:event') events.push((payload as { event: ChatEvent }).event)
    },
    loginShellPath: async () => undefined,
    claudePath: '/never/spawned'
  })
  const summary = (id: string) => manager.list().find((s) => s.id === id)!
  const waitFor = (fn: () => boolean) => vi.waitFor(() => expect(fn()).toBe(true), { timeout: 20_000 })
  const lastRequest = (): PermissionRequest | undefined => events.flatMap((e) => (e.type === 'permission_request' ? [e.request] : [])).at(-1)
  const models = () => events.flatMap((e) => (e.type === 'assistant_message' ? [e.model] : []))
  return { manager, events, summary, waitFor, lastRequest, models }
}

afterEach(() => vi.restoreAllMocks())

describe('dev fake SDK: plan mode', () => {
  it('a session started in plan mode asks ExitPlanMode with plan text; approving leaves plan mode', async () => {
    const h = setup()
    const s = await h.manager.start({ profileId: 'p1', projectPath: '/tmp', firstMessage: 'Add a README to this folder', permissionMode: 'plan' })
    await h.waitFor(() => h.summary(s.id).status === 'waiting')
    const request = h.lastRequest()!
    expect(request.toolName).toBe('ExitPlanMode')
    expect(typeof request.input['plan']).toBe('string')
    expect(h.summary(s.id).permissionMode).toBe('plan')
    await h.manager.answer(s.id, request.id, { kind: 'answer', updatedInput: request.input })
    await h.waitFor(() => h.summary(s.id).status === 'idle')
    expect(h.summary(s.id).permissionMode).toBe('default')
    expect(h.events.find((e) => e.type === 'tool_result')).toMatchObject({ isError: false })
  })

  it('a prompt containing "plan" asks ExitPlanMode even outside plan mode; "Keep planning" stays in the mode', async () => {
    const h = setup()
    const s = await h.manager.start({ profileId: 'p1', projectPath: '/tmp', firstMessage: 'Plan how to add a README' })
    await h.waitFor(() => h.summary(s.id).status === 'waiting')
    expect(h.lastRequest()?.toolName).toBe('ExitPlanMode')
    await h.manager.answer(s.id, h.lastRequest()!.id, { kind: 'deny', note: 'Keep planning.' })
    await h.waitFor(() => h.summary(s.id).status === 'idle')
    expect(h.summary(s.id).permissionMode).toBe('default')
    expect(h.events.find((e) => e.type === 'tool_result')).toMatchObject({ isError: true })
  })

  it('switching to plan mode through setPermissionMode makes the next turn ask for plan approval', async () => {
    const h = setup()
    const s = await h.manager.start({ profileId: 'p1', projectPath: '/tmp', firstMessage: 'Say hello' })
    await h.waitFor(() => h.summary(s.id).status === 'idle')
    await h.manager.setPermissionMode(s.id, 'plan')
    await h.manager.send(s.id, 'Now do something useful')
    await h.waitFor(() => h.summary(s.id).status === 'waiting')
    expect(h.lastRequest()?.toolName).toBe('ExitPlanMode')
  })
})

describe('dev fake SDK: models', () => {
  it('supportedModels() returns a short list', async () => {
    const sdk = createDevFakeSdk({ stepMs: 1 })
    const run = sdk.start({ prompt: (async function* () {})(), options: {} })
    const models = await run.supportedModels()
    expect(models.length).toBeGreaterThanOrEqual(2)
    expect(models.length).toBeLessThanOrEqual(4)
    expect(models.every((m) => m.value && m.displayName)).toBe(true)
    run.close()
  })

  it('setModel changes the model reported by the next assistant message, not the earlier ones', async () => {
    const h = setup()
    const s = await h.manager.start({ profileId: 'p1', projectPath: '/tmp', firstMessage: 'Say hello', model: 'fake-large' })
    await h.waitFor(() => h.summary(s.id).status === 'idle')
    expect(h.models()).toEqual(['fake-large'])
    await h.manager.setModel(s.id, 'fake-small')
    expect(h.summary(s.id).model).toBe('fake-small')
    await h.manager.send(s.id, 'And again')
    await h.waitFor(() => h.summary(s.id).turns === 2)
    expect(h.models()).toEqual(['fake-large', 'fake-small'])
  })

  it('the manager caches the fake list for the profile', async () => {
    const h = setup()
    const s = await h.manager.start({ profileId: 'p1', projectPath: '/tmp', firstMessage: 'Say hello' })
    await h.waitFor(() => h.summary(s.id).status === 'idle')
    const list = await h.manager.supportedModels(s.id)
    expect(list.source).toBe('sdk')
    expect((await h.manager.modelsFor('p1')).source).toBe('sdk')
  })
})
