import { afterEach, describe, expect, it, vi } from 'vitest'
import { FALLBACK_MODELS } from '../src/shared/models'
import { resultSuccess, systemInit } from './fakes/fakeSdk'
import { createHarness, flush, makeAccount, makeProfile, settingsOf } from './fakes/sessionsHarness'

afterEach(() => vi.unstubAllEnvs())

const SDK_MODELS = [
  { value: 'default', displayName: 'Default (recommended)', description: '' },
  { value: 'opus', displayName: 'Opus', description: 'Most capable' },
  { value: 'haiku', displayName: 'Haiku', description: 'Fastest' }
]

describe('model list', () => {
  it('is the static fallback with its note before any session has run', async () => {
    const h = createHarness()
    const list = await h.manager.modelsFor('p1')
    expect(list.source).toBe('fallback')
    expect(list.note).toMatch(/once a session runs/)
    expect(list.models.map((m) => m.value)).toEqual(FALLBACK_MODELS.map((m) => m.value))
    expect(await h.manager.modelsFor(null)).toMatchObject({ source: 'fallback' })
  })

  it('is taken from the SDK after the first live session of an account, and kept per account', async () => {
    const h = createHarness([makeProfile({ id: 'p1' }), makeProfile({ id: 'p2', name: 'Test-Two', accountId: 'a2' })], [makeAccount(), makeAccount({ id: 'a2', configDir: '/tmp/claunes-test/accounts/a2/claude' })])
    const s = await h.manager.start({ profileId: 'p1', projectPath: '/tmp/a', firstMessage: 'x' })
    h.runs[0]!.models = SDK_MODELS
    await h.manager.supportedModels(s.id)
    const list = await h.manager.modelsFor('p1')
    expect(list).toMatchObject({ source: 'sdk', note: null })
    expect(list.models.map((m) => m.value)).toEqual(['opus', 'haiku'])
    expect((await h.manager.modelsFor('p2')).source).toBe('fallback')
    // without a profile, any cached list is better than the static one
    expect((await h.manager.modelsFor(null)).source).toBe('sdk')
  })

  it('two profiles on one account share the list: the models depend on the login, not on the setup', async () => {
    const h = createHarness([makeProfile({ id: 'p1' }), makeProfile({ id: 'p2', name: 'Test-Two' })])
    const s = await h.manager.start({ profileId: 'p1', projectPath: '/tmp/a', firstMessage: 'x' })
    h.runs[0]!.models = SDK_MODELS
    await h.manager.supportedModels(s.id)
    expect((await h.manager.modelsFor('p2')).source).toBe('sdk')
  })

  it('asks the SDK in the background when a run starts, so the cache fills without a picker call', async () => {
    const h = createHarness()
    // the harness run answers supportedModels() with whatever `models` holds when it is called
    await h.manager.start({ profileId: 'p1', projectPath: '/tmp/a', firstMessage: 'x' })
    await flush()
    expect(h.runs[0]!.modelQueries).toBeGreaterThan(0)
  })

  it('stays on the fallback when the SDK fails or returns nothing', async () => {
    const h = createHarness()
    const s = await h.manager.start({ profileId: 'p1', projectPath: '/tmp/a', firstMessage: 'x' })
    h.runs[0]!.modelsError = new Error('not initialised')
    await expect(h.manager.supportedModels(s.id)).resolves.toMatchObject({ source: 'fallback' })
    h.runs[0]!.modelsError = null
    h.runs[0]!.models = []
    await expect(h.manager.supportedModels(s.id)).resolves.toMatchObject({ source: 'fallback' })
  })

  it('an unknown session id is an error, not a silent fallback', async () => {
    const h = createHarness()
    await expect(h.manager.supportedModels('nope')).rejects.toThrow(/Unknown session/)
  })
})

describe('telemetry switch (decision 39)', () => {
  it('a profile with telemetry off passes the session-level override at start and again when the session is resumed', async () => {
    vi.stubEnv('CLAUDE_CODE_ENABLE_TELEMETRY', '1')
    const h = createHarness([makeProfile({ telemetryEnabled: false })])
    const s = await h.manager.start({ profileId: 'p1', projectPath: '/tmp/a', firstMessage: 'x' })
    expect(settingsOf(h.runs[0]!.options)).toEqual({ env: { CLAUDE_CODE_ENABLE_TELEMETRY: '0' } })
    // the override lives in settings, not in the process env, and the parent env's value never leaks in
    expect(Object.keys(h.runs[0]!.options.env ?? {})).not.toContain('CLAUDE_CODE_ENABLE_TELEMETRY')
    h.runs[0]!.emit(systemInit(s.id))
    h.runs[0]!.emit(resultSuccess(s.id))
    await flush()
    await h.manager.markDone(s.id)
    await h.manager.send(s.id, 'again')
    expect(h.runs).toHaveLength(2)
    expect(h.runs[1]!.options.resume).toBe(s.id)
    expect(settingsOf(h.runs[1]!.options)).toEqual({ env: { CLAUDE_CODE_ENABLE_TELEMETRY: '0' } })
  })

  it('a profile with telemetry on passes no override at all (shared settings decide)', async () => {
    const h = createHarness([makeProfile({ telemetryEnabled: true })])
    await h.manager.start({ profileId: 'p1', projectPath: '/tmp/a', firstMessage: 'x' })
    expect(settingsOf(h.runs[0]!.options)).toBeUndefined()
  })

  it('reads the switch per session start: turning it off for the profile affects the next session', async () => {
    const profile = makeProfile({ telemetryEnabled: true })
    const h = createHarness([profile])
    await h.manager.start({ profileId: 'p1', projectPath: '/tmp/a', firstMessage: 'x' })
    profile.telemetryEnabled = false
    await h.manager.start({ profileId: 'p1', projectPath: '/tmp/b', firstMessage: 'y' })
    expect(settingsOf(h.runs[0]!.options)).toBeUndefined()
    expect(settingsOf(h.runs[1]!.options)).toEqual({ env: { CLAUDE_CODE_ENABLE_TELEMETRY: '0' } })
  })
})
