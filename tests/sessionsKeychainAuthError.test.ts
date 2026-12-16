import { describe, expect, it, vi } from 'vitest'
import { SessionManager } from '../src/main/sessions/manager'
import { InMemorySessionRepository } from '../src/main/sessions/repository'
import { isAuthFailureMessage } from '../src/main/sessions/authError'
import { assistantText, createFakeSdk } from './fakes/fakeSdk'
import { fakeSetupDeps, flush, makeProfile } from './fakes/sessionsHarness'

// Slice 183b rule 7b (decision 2069): since SDK 0.3.329 a refreshed login the macOS keychain cannot save arrives as
// error 'invalid_request' (api_error_status null), not 'authentication_failed'. Fixtures and the fake SDK only.

describe('isAuthFailureMessage', () => {
  it('authentication_failed is always a sign-in failure', () => {
    expect(isAuthFailureMessage('authentication_failed', '')).toBe(true)
  })
  it('invalid_request with an auth-failure text is one', () => {
    expect(isAuthFailureMessage('invalid_request', 'OAuth token could not be refreshed')).toBe(true)
  })
  it('a plain invalid_request is not', () => {
    expect(isAuthFailureMessage('invalid_request', 'Bad request: max_tokens too large')).toBe(false)
  })
  it('no error code is not, whatever the text says', () => {
    expect(isAuthFailureMessage(undefined, 'please run /login')).toBe(false)
  })
})

function manager(onAuthFailure: (profileId: string, sessionId: string) => void) {
  const { client, runs } = createFakeSdk()
  const m = new SessionManager({
    sdk: client,
    getProfile: (id) => makeProfile({ id, name: `Profile ${id}` }),
    ...fakeSetupDeps().deps,
    repository: new InMemorySessionRepository(),
    emit: () => undefined,
    loginShellPath: async () => undefined,
    claudePath: '/opt/claude',
    onAuthFailure
  })
  return { m, runs }
}

describe('the session manager and an invalid_request assistant message', () => {
  it('flags the account once when its text says the login could not be refreshed', async () => {
    const onAuthFailure = vi.fn()
    const { m, runs } = manager(onAuthFailure)
    const s = await m.start({ profileId: 'p1', projectPath: '/w/a', firstMessage: 'hi' })
    runs[0]!.emit({ ...(assistantText(s.id, 'Your login could not be refreshed. Please run /login.') as object), error: 'invalid_request' } as never)
    await flush()
    expect(onAuthFailure).toHaveBeenCalledOnce()
    expect(onAuthFailure).toHaveBeenCalledWith('p1', s.id)
  })

  it('does not flag it for an ordinary bad request', async () => {
    const onAuthFailure = vi.fn()
    const { m, runs } = manager(onAuthFailure)
    const s = await m.start({ profileId: 'p1', projectPath: '/w/a', firstMessage: 'hi' })
    runs[0]!.emit({ ...(assistantText(s.id, 'Bad request') as object), error: 'invalid_request' } as never)
    await flush()
    expect(onAuthFailure).not.toHaveBeenCalled()
  })
})
