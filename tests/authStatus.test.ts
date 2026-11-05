import { describe, expect, it } from 'vitest'
import { checkAccount, parseAuthStatus } from '../src/main/auth/status'
import { FakeCli, LOGGED_IN_JSON, LOGGED_OUT_JSON, makeProfile } from './authFakes'

describe('parseAuthStatus', () => {
  it('reads a logged-in answer with email, organisation and subscription', () => {
    expect(parseAuthStatus(LOGGED_IN_JSON)).toEqual({
      loggedIn: true,
      email: 'test.user@example.com',
      organization: 'Example Org',
      subscriptionType: 'max',
      expiresAt: '2026-12-01T00:00:00.000Z'
    })
  })

  it('reads a logged-out answer', () => {
    expect(parseAuthStatus(LOGGED_OUT_JSON)).toEqual({
      loggedIn: false,
      email: null,
      organization: null,
      subscriptionType: null,
      expiresAt: null
    })
  })

  it('throws on garbage', () => {
    expect(() => parseAuthStatus('not json')).toThrow()
    expect(() => parseAuthStatus('{"email":"a@b.c"}')).toThrow()
    expect(() => parseAuthStatus('[]')).toThrow()
  })
})

describe('checkAccount', () => {
  const env = { CLAUDE_CONFIG_DIR: '/tmp/x' }
  const fixed = () => new Date('2026-11-05T10:00:00.000Z')
  const run = (cli: FakeCli, profile = makeProfile(), warnings: string[] = []) =>
    checkAccount(profile, { cli, env, settingsWarnings: () => warnings, now: fixed })

  it('asks the CLI for the status of the profile config dir', async () => {
    const cli = new FakeCli()
    await run(cli)
    expect(cli.runs).toHaveLength(1)
    expect(cli.runs[0]?.args).toEqual(['auth', 'status', '--json'])
    expect(cli.runs[0]?.env).toBe(env)
  })

  it('maps a logged-in answer', async () => {
    const cli = new FakeCli()
    cli.results = [{ code: 0, stdout: LOGGED_IN_JSON, stderr: '' }]
    const status = await run(cli)
    expect(status).toMatchObject({
      state: 'logged_in',
      email: 'test.user@example.com',
      organization: 'Example Org',
      subscriptionType: 'max',
      checkedAt: '2026-11-05T10:00:00.000Z',
      accountChanged: false,
      warnings: []
    })
  })

  it('maps a logged-out answer to needs_login, even though the CLI exits 1 then (observed)', async () => {
    const cli = new FakeCli()
    cli.results = [{ code: 1, stdout: LOGGED_OUT_JSON, stderr: '' }]
    const status = await run(cli)
    expect(status.state).toBe('needs_login')
    expect(status.email).toBeNull()
  })

  it('maps a failing CLI with unusable output to error and keeps the last 300 chars of stderr', async () => {
    const cli = new FakeCli()
    cli.results = [{ code: 2, stdout: '', stderr: 'x'.repeat(500) + 'THE-END' }]
    const status = await run(cli)
    expect(status.state).toBe('error')
    expect(status.warnings).toHaveLength(1)
    expect(status.warnings[0]).toHaveLength(300)
    expect(status.warnings[0]?.endsWith('THE-END')).toBe(true)
  })

  it('maps invalid JSON on exit 0 to error', async () => {
    const cli = new FakeCli()
    cli.results = [{ code: 0, stdout: 'hello', stderr: '' }]
    expect((await run(cli)).state).toBe('error')
  })

  it('maps a CLI that could not run at all (null exit code, e.g. timeout) to error', async () => {
    const cli = new FakeCli()
    cli.results = [{ code: null, stdout: '', stderr: '' }]
    const status = await run(cli)
    expect(status.state).toBe('error')
    expect(status.warnings[0]).toMatch(/did not finish|timed out|no exit/i)
  })

  it('flags accountChanged only when a stored email differs from the current one (decision 40)', async () => {
    const cli = new FakeCli()
    cli.results = [{ code: 0, stdout: LOGGED_IN_JSON, stderr: '' }]
    expect((await run(cli, makeProfile({ lastAccountEmail: 'other@example.com' }))).accountChanged).toBe(true)
    expect((await run(cli, makeProfile({ lastAccountEmail: 'test.user@example.com' }))).accountChanged).toBe(false)
    expect((await run(cli, makeProfile({ lastAccountEmail: null }))).accountChanged).toBe(false)
  })

  it('does not flag a change while logged out', async () => {
    const cli = new FakeCli()
    cli.results = [{ code: 1, stdout: LOGGED_OUT_JSON, stderr: '' }]
    expect((await run(cli, makeProfile({ lastAccountEmail: 'other@example.com' }))).accountChanged).toBe(false)
  })

  it('carries the settings warnings', async () => {
    const cli = new FakeCli()
    const status = await run(cli, makeProfile(), ['apiKeyHelper is set'])
    expect(status.warnings).toEqual(['apiKeyHelper is set'])
  })
})
