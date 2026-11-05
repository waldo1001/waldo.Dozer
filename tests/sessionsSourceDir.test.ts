import { homedir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { createHarness, makeAccount, makeProfile } from './fakes/sessionsHarness'

// Decision 65: ~/.claude is the setup source, never a session or login target. Only paths are compared; nothing is read.
const dotClaude = join(homedir(), '.claude')

describe('SessionManager and ~/.claude (decision 65)', () => {
  it('refuses an account whose config dir is ~/.claude and spawns nothing', async () => {
    const h = createHarness([makeProfile({ accountId: 'bad' })], [makeAccount({ id: 'bad', configDir: dotClaude })])
    await expect(h.manager.start({ profileId: 'p1', projectPath: '/tmp/p', firstMessage: 'hello' })).rejects.toThrow(/does not run sessions on ~\/\.claude/)
    expect(h.runs).toHaveLength(0)
    expect(h.manager.list()).toHaveLength(0)
  })

  it('refuses a config dir inside ~/.claude, with or without a trailing slash', async () => {
    for (const configDir of [join(dotClaude, 'accounts', 'x'), dotClaude + '/']) {
      const h = createHarness([makeProfile({ accountId: 'bad' })], [makeAccount({ id: 'bad', configDir })])
      await expect(h.manager.start({ profileId: 'p1', projectPath: '/tmp/p', firstMessage: 'hello' })).rejects.toThrow(/~\/\.claude/)
      expect(h.runs).toHaveLength(0)
    }
  })

  it('refuses a resume of a stored session whose account is ~/.claude, so no process starts', async () => {
    const h = createHarness([makeProfile({ accountId: 'bad' })], [makeAccount({ id: 'bad', configDir: dotClaude })])
    h.repository.upsert({
      id: 'old-1', profileId: 'p1', accountId: 'bad', projectPath: '/tmp/p', title: 'Old', titleSource: 'first_message', origin: 'claunes', status: 'idle',
      waitingKind: null, unread: false, needsMeSince: null, model: null, permissionMode: 'default', startedAt: '2026-11-05T09:00:00.000Z', endedAt: null, turns: 1
    })
    await expect(h.manager.send('old-1', 'continue')).rejects.toThrow(/~\/\.claude/)
    expect(h.runs).toHaveLength(0)
  })

  it('an ordinary account next to it still works', async () => {
    const h = createHarness()
    const s = await h.manager.start({ profileId: 'p1', projectPath: '/tmp/p', firstMessage: 'hello' })
    expect(s.accountId).toBe('a1')
    expect(h.runs).toHaveLength(1)
  })
})
