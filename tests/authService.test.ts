import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createAuthService } from '../src/main/auth/service'
import { FakeCli, LOGGED_IN_JSON, makeAccount } from './authFakes'

const tick = () => new Promise((resolve) => setImmediate(resolve))

describe('createAuthService', () => {
  let dir: string
  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'claunes-auth-svc-'))
  })
  afterEach(() => rmSync(dir, { recursive: true, force: true }))

  const setup = (accountOverrides = {}) => {
    const account = makeAccount({ id: 'p1', configDir: dir, ...accountOverrides })
    const cli = new FakeCli()
    const emitStatus = vi.fn()
    const emitOutput = vi.fn()
    const persist = vi.fn()
    const service = createAuthService({
      accounts: () => [account],
      persist,
      emitStatus,
      emitOutput,
      cli,
      baseEnv: { HOME: '/Users/t', PATH: '/usr/bin', ANTHROPIC_API_KEY: 'sk-ant-secret', CLAUDE_CONFIG_DIR: '/elsewhere' },
      log: vi.fn(),
      interval: 3_600_000
    })
    return { account, cli, emitStatus, emitOutput, persist, service }
  }

  it('runs every CLI call with the scrubbed env of the account config dir', async () => {
    const { cli, service } = setup()
    await service.status('p1')
    const env = cli.runs.at(-1)!.env
    expect(env['CLAUDE_CONFIG_DIR']).toBe(dir)
    expect(env).not.toHaveProperty('ANTHROPIC_API_KEY')
    service.stop()
  })

  it('status checks, persists and emits, and includes warnings from the config dir settings', async () => {
    writeFileSync(join(dir, 'settings.json'), JSON.stringify({ apiKeyHelper: '/bin/k' }))
    const { service, persist, emitStatus } = setup()
    const status = await service.status('p1')
    expect(status.state).toBe('logged_in')
    expect(status.warnings.join(' ')).toContain('apiKeyHelper')
    expect(persist).toHaveBeenCalledWith('p1', expect.objectContaining({ lastAuthState: 'logged_in', lastAccountEmail: 'test.user@example.com' }))
    expect(emitStatus).toHaveBeenCalledWith('p1', status)
    service.stop()
  })

  it('rejects an unknown or deleted account', async () => {
    const { service } = setup({ id: 'p1' })
    await expect(service.status('nope')).rejects.toThrow(/Unknown account/)
    await expect(service.login('nope')).rejects.toThrow(/Unknown account/)
    await expect(service.logout('nope')).rejects.toThrow(/Unknown account/)
    service.stop()
  })

  it('login forwards output as events, records the confirmed status and shares one run between callers', async () => {
    const { cli, service, emitOutput, emitStatus, persist } = setup()
    const first = service.login('p1')
    const second = service.login('p1')
    await tick()
    expect(cli.starts).toHaveLength(1)
    cli.lastChild!.stdout.write('Open this URL\n')
    await tick()
    cli.lastChild!.finish(0)
    const [a, b] = await Promise.all([first, second])
    expect(a).toBe(b)
    expect(emitOutput).toHaveBeenCalledWith('p1', 'Open this URL\n')
    expect(a.state).toBe('logged_in')
    expect(emitStatus).toHaveBeenCalledWith('p1', a)
    expect(persist).toHaveBeenCalledWith('p1', expect.objectContaining({ lastAccountEmail: 'test.user@example.com' }))
    // a new login can start once the first is over
    const third = service.login('p1')
    await tick()
    expect(cli.starts).toHaveLength(2)
    cli.lastChild!.finish(1)
    await third
    service.stop()
  })

  it('logout forgets the stored email and reports needs_login', async () => {
    const { cli, service, persist, emitStatus } = setup({ lastAccountEmail: 'wrong@example.com' })
    cli.results = [{ code: 0, stdout: '', stderr: '' }]
    await service.logout('p1')
    expect(cli.runs.at(-1)!.args).toEqual(['auth', 'logout'])
    expect(persist).toHaveBeenLastCalledWith('p1', expect.objectContaining({ lastAccountEmail: null, lastAuthState: 'needs_login' }))
    expect(emitStatus).toHaveBeenLastCalledWith('p1', expect.objectContaining({ state: 'needs_login' }))
    expect(service.getLastStatus('p1')?.state).toBe('needs_login')
    service.stop()
  })

  it('does not forget the email when logout fails', async () => {
    const { cli, service, persist } = setup({ lastAccountEmail: 'wrong@example.com' })
    cli.results = [{ code: 1, stdout: '', stderr: 'nope' }]
    await expect(service.logout('p1')).rejects.toThrow()
    expect(persist).not.toHaveBeenCalledWith('p1', expect.objectContaining({ lastAccountEmail: null }))
    service.stop()
  })

  it('the start-up check covers the account list and recheck serves the session manager', async () => {
    const { cli, service } = setup()
    await tick()
    expect(cli.runs).toHaveLength(1)
    cli.results = [{ code: 1, stdout: JSON.stringify({ loggedIn: false }), stderr: '' }]
    const status = await service.recheck('p1')
    expect(status?.state).toBe('needs_login')
    expect(LOGGED_IN_JSON).toBeTruthy()
    service.stop()
  })
  it('two accounts are checked independently with their own config dir', async () => {
    const one = makeAccount({ id: 'a1', configDir: join(dir, 'one') })
    const two = makeAccount({ id: 'a2', label: 'Test-Acc-Two', configDir: join(dir, 'two') })
    const cli = new FakeCli()
    const service = createAuthService({ accounts: () => [one, two], persist: vi.fn(), emitStatus: vi.fn(), emitOutput: vi.fn(), cli, baseEnv: { HOME: '/Users/t', PATH: '/usr/bin' }, log: vi.fn(), interval: 3_600_000 })
    await tick()
    expect(cli.runs.map((r) => r.env['CLAUDE_CONFIG_DIR']).sort()).toEqual([join(dir, 'one'), join(dir, 'two')])
    service.stop()
  })

  it('the session manager may report a PROFILE id: it is mapped to the account, and unknown ids are ignored', async () => {
    const account = makeAccount({ id: 'a1', configDir: dir })
    const emitStatus = vi.fn()
    const service = createAuthService({
      accounts: () => [account],
      accountOfProfile: (id) => (id === 'profile-1' ? 'a1' : null),
      persist: vi.fn(),
      emitStatus,
      emitOutput: vi.fn(),
      cli: new FakeCli(),
      baseEnv: { HOME: '/Users/t', PATH: '/usr/bin' },
      log: vi.fn(),
      interval: 3_600_000
    })
    await tick()
    emitStatus.mockClear()
    service.markNeedsLogin('profile-1')
    expect(emitStatus).toHaveBeenCalledWith('a1', expect.objectContaining({ state: 'needs_login' }))
    emitStatus.mockClear()
    service.markNeedsLogin('unknown-profile')
    expect(emitStatus).not.toHaveBeenCalled()
    expect(await service.recheck('profile-1')).toMatchObject({ state: 'needs_login' })
    service.stop()
  })
})
