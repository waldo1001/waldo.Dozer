import { describe, expect, it } from 'vitest'
import type { SessionSummary } from '../src/shared/contracts'
import { createHarness, makeProfile } from './fakes/sessionsHarness'

const terminal = makeProfile({ id: 'term', name: '~/.claude', isDefault: true, sessionsAllowed: false, configDir: '/tmp/claunes-test/fake-dot-claude' })
const testD = makeProfile({ id: 'test-d', name: 'Test-D' })
const harness = () => createHarness([terminal, testD])

const stored = (over: Partial<SessionSummary>): SessionSummary => ({
  id: 'old-1', profileId: 'term', projectPath: '/tmp/p', title: 'Old session', titleSource: 'first_message', origin: 'claunes', status: 'idle', waitingKind: null,
  unread: false, needsMeSince: null, model: null, permissionMode: 'default', startedAt: '2026-11-05T09:00:00.000Z', endedAt: null, turns: 1, ...over
})

describe('SessionManager and a source-only profile (decision 60)', () => {
  it('start refuses with a clear message and spawns nothing', async () => {
    const h = harness()
    await expect(h.manager.start({ profileId: 'term', projectPath: '/tmp/p', firstMessage: 'hello' })).rejects.toThrow(/source-only.*clauth.*does not start, resume or send/s)
    expect(h.runs).toHaveLength(0)
    expect(h.manager.list()).toHaveLength(0)
  })

  it('resume (start with resumeSessionId) refuses too', async () => {
    const h = harness()
    await expect(
      h.manager.start({ profileId: 'term', projectPath: '/tmp/p', firstMessage: 'again', resumeSessionId: '11111111-1111-4111-8111-111111111111' })
    ).rejects.toThrow(/source-only/)
    expect(h.runs).toHaveLength(0)
  })

  it('send to a session that already belongs to it (a stored one from before) refuses and starts no process', async () => {
    const h = harness()
    h.repository.upsert(stored({}))
    await expect(h.manager.send('old-1', 'continue')).rejects.toThrow(/source-only/)
    expect(h.runs).toHaveLength(0)
  })

  it('a finished stored session cannot be resumed through send either', async () => {
    const h = harness()
    h.repository.upsert(stored({ id: 'old-2', status: 'done', endedAt: '2026-11-05T09:30:00.000Z' }))
    await expect(h.manager.send('old-2', 'continue')).rejects.toThrow(/source-only/)
    expect(h.runs).toHaveLength(0)
  })

  it('an ordinary profile in the same manager still works', async () => {
    const h = harness()
    const s = await h.manager.start({ profileId: 'test-d', projectPath: '/tmp/p', firstMessage: 'hello' })
    expect(s.profileId).toBe('test-d')
    expect(h.runs).toHaveLength(1)
  })
})
