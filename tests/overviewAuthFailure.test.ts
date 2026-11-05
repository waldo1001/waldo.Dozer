import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createAuthService } from '../src/main/auth/service'
import { handleAuthFailure } from '../src/main/overview/authFailure'
import { isAuthFailureText } from '../src/main/sessions/authError'
import { FakeCli, LOGGED_IN_JSON, makeAccount } from './authFakes'

describe('isAuthFailureText', () => {
  it('recognizes the observed failure and its relatives', () => {
    for (const text of [
      'Failed to authenticate: OAuth session expired and could not be refreshed',
      'API Error: 401 {"type":"error","error":{"type":"authentication_error"}}',
      'Invalid authentication credentials',
      'Please run /login to sign in',
      'OAuth token has expired'
    ]) {
      expect(isAuthFailureText(text), text).toBe(true)
    }
  })
  it('ignores ordinary errors and prose', () => {
    for (const text of ['Fake failure: the scripted run ended with an error', 'boom', 'rate limit reached', 'Authentication is described in the docs', '']) {
      expect(isAuthFailureText(text), text).toBe(false)
    }
  })
})

describe('handleAuthFailure', () => {
  it('rechecks the account and then forces needs_login', async () => {
    const order: string[] = []
    const auth = {
      recheck: vi.fn(async (id: string) => {
        order.push(`recheck:${id}`)
        return null
      }),
      markNeedsLogin: vi.fn((id: string) => {
        order.push(`force:${id}`)
      })
    }
    await handleAuthFailure('p1', auth)
    expect(order).toEqual(['recheck:p1', 'force:p1'])
  })

  it('still forces needs_login when the recheck throws, and tolerates a missing auth service', async () => {
    const auth = { recheck: vi.fn().mockRejectedValue(new Error('cli missing')), markNeedsLogin: vi.fn() }
    await handleAuthFailure('p1', auth)
    expect(auth.markNeedsLogin).toHaveBeenCalledWith('p1')
    await expect(handleAuthFailure('p1', null)).resolves.toBeUndefined()
  })
})

describe('AuthService.markNeedsLogin', () => {
  let dir: string
  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'claunes-auth-force-'))
  })
  afterEach(() => rmSync(dir, { recursive: true, force: true }))

  function setup() {
    const account = makeAccount({ id: 'p1', configDir: dir })
    const cli = new FakeCli()
    const emitStatus = vi.fn()
    const persist = vi.fn()
    const service = createAuthService({ accounts: () => [account], persist, emitStatus, emitOutput: vi.fn(), cli, baseEnv: { HOME: '/Users/t', PATH: '/usr/bin' }, log: vi.fn(), interval: 3_600_000 })
    return { service, cli, emitStatus, persist }
  }

  it('makes the account needs_login (stored and emitted) although `claude auth status` still says logged in', async () => {
    const { service, cli, emitStatus, persist } = setup()
    cli.results = [{ code: 0, stdout: LOGGED_IN_JSON, stderr: '' }]
    expect((await service.status('p1')).state).toBe('logged_in')
    service.markNeedsLogin('p1')
    expect(service.getLastStatus('p1')?.state).toBe('needs_login')
    expect(emitStatus).toHaveBeenLastCalledWith('p1', expect.objectContaining({ state: 'needs_login' }))
    expect(persist).toHaveBeenLastCalledWith('p1', expect.objectContaining({ lastAuthState: 'needs_login' }))
    // the lying status must not flip it back on the next check
    expect((await service.status('p1')).state).toBe('needs_login')
  })

  it('a finished login clears the forced state', async () => {
    const { service, cli } = setup()
    service.markNeedsLogin('p1')
    cli.results = [{ code: 0, stdout: LOGGED_IN_JSON, stderr: '' }]
    const pending = service.login('p1')
    cli.lastChild!.finish(0)
    const after = await pending
    expect(after.state).toBe('logged_in')
    expect((await service.status('p1')).state).toBe('logged_in')
  })

  it('leaves other accounts alone', async () => {
    const p1 = makeAccount({ id: 'p1', configDir: dir })
    const p2 = makeAccount({ id: 'p2', configDir: dir })
    const cli = new FakeCli()
    const service = createAuthService({ accounts: () => [p1, p2], persist: vi.fn(), emitStatus: vi.fn(), emitOutput: vi.fn(), cli, baseEnv: { PATH: '/usr/bin' }, log: vi.fn(), interval: 3_600_000 })
    service.markNeedsLogin('p1')
    expect((await service.status('p2')).state).toBe('logged_in')
  })
})
