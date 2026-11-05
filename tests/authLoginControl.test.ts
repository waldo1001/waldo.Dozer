import { describe, expect, it, vi } from 'vitest'
import { CANCEL_KILL_AFTER_MS, LOGIN_CODE_MAX, startLogin, validateLoginCode } from '../src/main/auth/login'
import { createAuthService } from '../src/main/auth/service'
import { FakeCli, makeAccount } from './authFakes'

const tick = () => new Promise((resolve) => setImmediate(resolve))

function deps(cli: FakeCli) {
  return { cli, env: { CLAUDE_CONFIG_DIR: '/tmp/x' }, settingsWarnings: () => [], now: () => new Date('2026-11-05T10:00:00.000Z') }
}

describe('validateLoginCode', () => {
  it('accepts a normal code and trims the ends', () => {
    expect(validateLoginCode('abc123#state456')).toBe('abc123#state456')
    expect(validateLoginCode('  abc#def \n')).toBe('abc#def')
    expect(validateLoginCode('x'.repeat(LOGIN_CODE_MAX))).toHaveLength(LOGIN_CODE_MAX)
  })

  it.each([
    ['empty', ''],
    ['only spaces', '   '],
    ['only a newline', '\n'],
    ['too long', 'x'.repeat(LOGIN_CODE_MAX + 1)],
    ['a newline inside', 'abc\ndef'],
    ['a carriage return inside', 'abc\rdef'],
    ['a NUL', 'abc\u0000def'],
    ['an escape', 'abc\u001b[31mdef'],
    ['a tab inside', 'abc\tdef'],
    ['DEL', 'abc\u007fdef'],
    ['a C1 control', 'abc\u009bdef']
  ])('refuses %s', (_name, code) => {
    expect(() => validateLoginCode(code)).toThrow()
  })

  it('refuses anything that is not text', () => {
    expect(() => validateLoginCode(undefined)).toThrow()
    expect(() => validateLoginCode(42)).toThrow()
    expect(() => validateLoginCode({})).toThrow()
  })
})

describe('startLogin: pasted code', () => {
  it('writes the code plus one newline to the stdin of the process', async () => {
    const cli = new FakeCli()
    cli.results = [{ code: 0, stdout: '{"loggedIn":true}', stderr: '' }]
    const run = startLogin(makeAccount(), deps(cli), () => undefined)
    await tick()
    run.submitCode('  abc123#state456 ')
    await tick()
    expect(cli.lastChild!.written).toBe('abc123#state456\n')
    cli.lastChild!.finish(0)
    await run.done
  })

  it('writes nothing for an invalid code and throws', async () => {
    const cli = new FakeCli()
    const run = startLogin(makeAccount(), deps(cli), () => undefined)
    await tick()
    expect(() => run.submitCode('')).toThrow()
    expect(() => run.submitCode('a\nb')).toThrow()
    expect(() => run.submitCode('x'.repeat(LOGIN_CODE_MAX + 1))).toThrow()
    await tick()
    expect(cli.lastChild!.written).toBe('')
    run.kill()
    await run.done
  })

  it('refuses a code once the process has ended', async () => {
    const cli = new FakeCli()
    const run = startLogin(makeAccount(), deps(cli), () => undefined)
    await tick()
    cli.lastChild!.finish(1)
    await run.done
    expect(() => run.submitCode('abc#def')).toThrow(/no login is running/i)
  })
})

describe('startLogin: cancel', () => {
  it('sends SIGTERM, resolves as cancelled (not error) once the process is gone, and never checks the status', async () => {
    const cli = new FakeCli()
    const run = startLogin(makeAccount(), deps(cli), () => undefined)
    await tick()
    run.cancel()
    const status = await run.done
    expect(cli.lastChild!.signals).toEqual(['SIGTERM'])
    expect(status.cancelled).toBe(true)
    expect(status.state).not.toBe('error')
    expect(cli.runs).toHaveLength(0)
  })

  it('sends SIGKILL after 3 seconds when SIGTERM was ignored', async () => {
    vi.useFakeTimers()
    try {
      const cli = new FakeCli()
      const run = startLogin(makeAccount(), deps(cli), () => undefined)
      await vi.advanceTimersByTimeAsync(0)
      cli.lastChild!.stubborn = true
      run.cancel()
      await vi.advanceTimersByTimeAsync(CANCEL_KILL_AFTER_MS - 1)
      expect(cli.lastChild!.signals).toEqual(['SIGTERM'])
      await vi.advanceTimersByTimeAsync(2)
      expect(cli.lastChild!.signals).toEqual(['SIGTERM', 'SIGKILL'])
      const status = await run.done
      expect(status.cancelled).toBe(true)
      expect(status.state).not.toBe('error')
    } finally {
      vi.useRealTimers()
    }
  })

  it('does not send SIGKILL when the process ended after SIGTERM', async () => {
    vi.useFakeTimers()
    try {
      const cli = new FakeCli()
      const run = startLogin(makeAccount(), deps(cli), () => undefined)
      await vi.advanceTimersByTimeAsync(0)
      run.cancel()
      await run.done
      await vi.advanceTimersByTimeAsync(10_000)
      expect(cli.lastChild!.signals).toEqual(['SIGTERM'])
    } finally {
      vi.useRealTimers()
    }
  })

  it('cancelling twice sends one SIGTERM; cancelling a finished login does nothing', async () => {
    const cli = new FakeCli()
    const run = startLogin(makeAccount(), deps(cli), () => undefined)
    await tick()
    cli.lastChild!.stubborn = true
    run.cancel()
    run.cancel()
    expect(cli.lastChild!.signals).toEqual(['SIGTERM'])
    run.kill()
    await run.done

    const cli2 = new FakeCli()
    const run2 = startLogin(makeAccount(), deps(cli2), () => undefined)
    await tick()
    cli2.lastChild!.finish(1)
    await run2.done
    run2.cancel()
    expect(cli2.lastChild!.signals).toEqual([])
  })

  it('kill() sends SIGKILL at once (used on quit)', async () => {
    const cli = new FakeCli()
    const run = startLogin(makeAccount(), deps(cli), () => undefined)
    await tick()
    run.kill()
    expect(cli.lastChild!.signals).toEqual(['SIGKILL'])
    const status = await run.done
    expect(status.cancelled).toBe(true)
  })
})

describe('auth service: login control', () => {
  const setup = () => {
    const account = makeAccount({ id: 'a1' })
    const cli = new FakeCli()
    const emitStatus = vi.fn()
    const persist = vi.fn()
    const service = createAuthService({
      accounts: () => [account],
      persist,
      emitStatus,
      emitOutput: vi.fn(),
      cli,
      baseEnv: { HOME: '/Users/t', PATH: '/usr/bin' },
      log: vi.fn(),
      interval: 3_600_000
    })
    return { account, cli, emitStatus, persist, service }
  }

  it('single flight: a second login while one runs returns the same promise and starts no process', async () => {
    const { cli, service } = setup()
    const first = service.login('a1')
    const second = service.login('a1')
    const third = service.login('a1')
    expect(second).toBe(first)
    expect(third).toBe(first)
    await tick()
    expect(cli.starts).toHaveLength(1)
    cli.lastChild!.finish(0)
    await first
    service.stop()
  })

  it('starts a new process once the previous login has ended', async () => {
    const { cli, service } = setup()
    const first = service.login('a1')
    await tick()
    cli.lastChild!.finish(1)
    await first
    const second = service.login('a1')
    await tick()
    expect(cli.starts).toHaveLength(2)
    cli.lastChild!.finish(1)
    await second
    service.stop()
  })

  it('cancelLogin kills the process, resolves the pending login as cancelled and leaves the state alone', async () => {
    const { cli, service, emitStatus, persist } = setup()
    await service.status('a1')
    emitStatus.mockClear()
    persist.mockClear()
    const pending = service.login('a1')
    await tick()
    await service.cancelLogin('a1')
    const status = await pending
    expect(cli.lastChild!.signals).toContain('SIGTERM')
    expect(status.cancelled).toBe(true)
    expect(status.state).not.toBe('error')
    // a cancelled login is not an outcome: nothing is recorded or emitted
    expect(persist).not.toHaveBeenCalled()
    expect(emitStatus).not.toHaveBeenCalled()
    // and a new login can start straight away
    const again = service.login('a1')
    await tick()
    expect(cli.starts).toHaveLength(2)
    cli.lastChild!.finish(1)
    await again
    service.stop()
  })

  it('cancelLogin with nothing running does nothing and does not throw', async () => {
    const { cli, service } = setup()
    await expect(service.cancelLogin('a1')).resolves.toBeUndefined()
    expect(cli.starts).toHaveLength(0)
    service.stop()
  })

  it('cancelLogin rejects an unknown account', async () => {
    const { service } = setup()
    await expect(service.cancelLogin('nope')).rejects.toThrow(/Unknown account/)
    service.stop()
  })

  it('submitLoginCode writes the code to the running login', async () => {
    const { cli, service } = setup()
    const pending = service.login('a1')
    await tick()
    await service.submitLoginCode('a1', 'abc#def')
    await tick()
    expect(cli.lastChild!.written).toBe('abc#def\n')
    cli.lastChild!.finish(0)
    await pending
    service.stop()
  })

  it('submitLoginCode refuses an invalid code and a missing login', async () => {
    const { cli, service } = setup()
    await expect(service.submitLoginCode('a1', 'abc#def')).rejects.toThrow(/no login is running/i)
    const pending = service.login('a1')
    await tick()
    await expect(service.submitLoginCode('a1', '')).rejects.toThrow()
    await expect(service.submitLoginCode('a1', 'a\nb')).rejects.toThrow()
    expect(cli.lastChild!.written).toBe('')
    cli.lastChild!.finish(1)
    await pending
    service.stop()
  })

  it('quit: stop() kills every running login process at once', async () => {
    const account2 = makeAccount({ id: 'a2', configDir: '/tmp/claunes-test/a2/claude' })
    const account1 = makeAccount({ id: 'a1' })
    const cli = new FakeCli()
    const children: unknown[] = []
    const start = cli.start.bind(cli)
    cli.start = (args, env) => {
      const child = start(args, env)
      children.push(cli.lastChild)
      return child
    }
    const service = createAuthService({
      accounts: () => [account1, account2],
      persist: vi.fn(),
      emitStatus: vi.fn(),
      emitOutput: vi.fn(),
      cli,
      baseEnv: { HOME: '/Users/t', PATH: '/usr/bin' },
      log: vi.fn(),
      interval: 3_600_000
    })
    const p1 = service.login('a1')
    const p2 = service.login('a2')
    await tick()
    expect(children).toHaveLength(2)
    service.stop()
    for (const child of children as { signals: string[] }[]) expect(child.signals).toEqual(['SIGKILL'])
    await Promise.all([p1, p2])
  })
})
