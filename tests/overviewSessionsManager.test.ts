import { describe, expect, it, vi } from 'vitest'
import { SessionManager } from '../src/main/sessions/manager'
import { InMemorySessionRepository } from '../src/main/sessions/repository'
import type { ChatEvent, SessionSummary } from '../src/shared/contracts'
import { assistantText, createFakeSdk, resultError, resultSuccess, systemInit } from './fakes/fakeSdk'
import { createHarness, fakeSetupDeps, flush, makeProfile } from './fakes/sessionsHarness'
import { summary } from './overviewHelpers'

function manager(extra: Partial<ConstructorParameters<typeof SessionManager>[0]> = {}, repository = new InMemorySessionRepository()) {
  const { client, runs } = createFakeSdk()
  const emitted: ChatEvent[] = []
  const m = new SessionManager({
    sdk: client,
    getProfile: (id) => makeProfile({ id, name: `Profile ${id}` }),
    ...fakeSetupDeps().deps,
    repository,
    emit: (event, payload) => {
      if (event === 'session:event') emitted.push((payload as { event: ChatEvent }).event)
    },
    loginShellPath: async () => undefined,
    claudePath: '/opt/claude',
    ...extra
  })
  return { m, runs, repository, emitted }
}

describe('sessions from a previous run (slice 08, resume path)', () => {
  it('send() on an interrupted session that is only in the repository resumes it with the same id and its stored settings', async () => {
    const repository = new InMemorySessionRepository()
    repository.upsert(summary({ id: 'old', profileId: 'p1', projectPath: '/work/x', status: 'interrupted', model: 'claude-opus-4-7', permissionMode: 'plan', turns: 2 }))
    const { m, runs } = manager({}, repository)
    await m.send('old', 'carry on')
    expect(runs).toHaveLength(1)
    expect(runs[0]!.options).toMatchObject({ resume: 'old', cwd: '/work/x', model: 'claude-opus-4-7', permissionMode: 'plan' })
    expect(runs[0]!.options.sessionId).toBeUndefined()
    expect(m.list().find((s) => s.id === 'old')).toMatchObject({ status: 'working', turns: 2, title: 'A session' })
  })

  it('a done session can be resumed the same way', async () => {
    const repository = new InMemorySessionRepository()
    repository.upsert(summary({ id: 'finished', status: 'done', endedAt: '2026-11-05T10:00:00.000Z' }))
    const { m, runs } = manager({}, repository)
    await m.send('finished', 'one more thing')
    expect(runs[0]!.options.resume).toBe('finished')
    expect(m.list()[0]).toMatchObject({ status: 'working', endedAt: null })
  })

  it('markRead and markDone work on a session that is only in the repository', async () => {
    const repository = new InMemorySessionRepository()
    repository.upsert(summary({ id: 'u', status: 'idle', unread: true, needsMeSince: '2026-11-05T12:00:00.000Z' }))
    repository.upsert(summary({ id: 'i', status: 'interrupted' }))
    const { m } = manager({}, repository)
    await m.markRead('u')
    await m.markDone('i')
    expect(repository.get('u')).toMatchObject({ unread: false, needsMeSince: null })
    expect(repository.get('i')?.status).toBe('done')
  })

  it('events() of such a session explains that the live log was lost', async () => {
    const repository = new InMemorySessionRepository()
    repository.upsert(summary({ id: 'old', status: 'interrupted' }))
    const { m } = manager({}, repository)
    expect(m.events('old').some((e) => e.type === 'notice')).toBe(true)
  })

  it('still refuses a session that exists nowhere', async () => {
    const { m } = manager()
    await expect(m.send('nope', 'x')).rejects.toThrow(/Unknown session/)
  })
})

describe('first turn hook (titles)', () => {
  it('reports the first successful turn with the first message and the reply text', async () => {
    const onTurnFinished = vi.fn()
    const { m, runs } = manager({ onTurnFinished })
    const s = await m.start({ profileId: 'p1', projectPath: '/w', firstMessage: 'Fix the build' })
    runs[0]!.emit(assistantText(s.id, 'It is **fixed**.'))
    runs[0]!.emit(resultSuccess(s.id))
    await flush()
    expect(onTurnFinished).toHaveBeenCalledOnce()
    const info = onTurnFinished.mock.calls[0]![0]
    expect(info.firstMessage).toBe('Fix the build')
    expect(info.firstReply).toBe('It is **fixed**.')
    expect(info.summary).toMatchObject({ id: s.id, turns: 1, titleSource: 'first_message' })
  })

  it('does not report a failed first turn, or a second turn', async () => {
    const onTurnFinished = vi.fn()
    const { m, runs } = manager({ onTurnFinished })
    const s = await m.start({ profileId: 'p1', projectPath: '/w', firstMessage: 'a' })
    runs[0]!.emit(resultError(s.id))
    await flush()
    expect(onTurnFinished).not.toHaveBeenCalled()
    await m.send(s.id, 'again')
    runs[0]!.emit(resultSuccess(s.id))
    await flush()
    expect(onTurnFinished).not.toHaveBeenCalled() // turns === 1 after a failed turn counts, but this is the second finished turn
  })

  it('setGeneratedTitle applies once, and never over a manual rename', async () => {
    const { m, repository } = manager()
    const s = await m.start({ profileId: 'p1', projectPath: '/w', firstMessage: 'Fix the build' })
    expect(m.setGeneratedTitle(s.id, 'Fixing the build')).toBe(true)
    expect(repository.get(s.id)).toMatchObject({ title: 'Fixing the build', titleSource: 'generated' })
    await m.rename(s.id, 'My name')
    expect(m.setGeneratedTitle(s.id, 'Another')).toBe(false)
    expect(repository.get(s.id)).toMatchObject({ title: 'My name', titleSource: 'manual' })
  })
})

describe('authentication failures (decision 18)', () => {
  const AUTH_TEXT = 'Failed to authenticate: OAuth session expired and could not be refreshed'

  it('the observed failure (assistant text, then an error result) reports the profile once and adds a notice, without touching other sessions', async () => {
    const onAuthFailure = vi.fn()
    const { m, runs, emitted } = manager({ onAuthFailure })
    const a = await m.start({ profileId: 'p1', projectPath: '/w/a', firstMessage: 'hi' })
    const b = await m.start({ profileId: 'p2', projectPath: '/w/b', firstMessage: 'hello' })
    runs[0]!.emit(systemInit(a.id))
    runs[0]!.emit(assistantText(a.id, AUTH_TEXT))
    runs[0]!.emit(resultError(a.id, [AUTH_TEXT]))
    await flush()
    expect(onAuthFailure).toHaveBeenCalledOnce()
    expect(onAuthFailure).toHaveBeenCalledWith('p1', a.id)
    expect(emitted.some((e) => e.type === 'notice' && e.level === 'error' && /log in/i.test(e.text))).toBe(true)
    expect(m.list().find((s) => s.id === a.id)?.status).toBe('error')
    expect(m.list().find((s) => s.id === b.id)?.status).toBe('working')
  })

  it('an assistant message flagged authentication_failed counts, even before the result', async () => {
    const onAuthFailure = vi.fn()
    const { m, runs } = manager({ onAuthFailure })
    const a = await m.start({ profileId: 'p1', projectPath: '/w/a', firstMessage: 'hi' })
    runs[0]!.emit({ ...(assistantText(a.id, 'Invalid API key') as object), error: 'authentication_failed' } as never)
    await flush()
    expect(onAuthFailure).toHaveBeenCalledWith('p1', a.id)
  })

  it('does not fire for ordinary failures, nor for assistant text that merely mentions authentication', async () => {
    const onAuthFailure = vi.fn()
    const { m, runs } = manager({ onAuthFailure })
    const a = await m.start({ profileId: 'p1', projectPath: '/w/a', firstMessage: 'explain oauth' })
    runs[0]!.emit(assistantText(a.id, 'OAuth session expiry means the token must be refreshed; authentication can fail for many reasons.'))
    runs[0]!.emit(resultSuccess(a.id))
    await flush()
    await m.send(a.id, 'now fail')
    runs[0]!.emit(resultError(a.id, ['Fake failure: the scripted run ended with an error']))
    await flush()
    expect(onAuthFailure).not.toHaveBeenCalled()
  })

  it('a hook that throws cannot break the session', async () => {
    const { m, runs } = manager({ onAuthFailure: () => { throw new Error('boom') } })
    const a = await m.start({ profileId: 'p1', projectPath: '/w/a', firstMessage: 'hi' })
    runs[0]!.emit(resultError(a.id, [AUTH_TEXT]))
    await flush()
    expect(m.list()[0]!.status).toBe('error')
  })
})

describe('harness sanity', () => {
  it('createHarness still works with the new optional deps', async () => {
    const h = createHarness()
    const s = (await h.manager.start({ profileId: 'p1', projectPath: '/w', firstMessage: 'x' })) as SessionSummary
    expect(s.status).toBe('working')
  })
})
