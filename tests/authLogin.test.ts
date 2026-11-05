import { describe, expect, it, vi } from 'vitest'
import { login, logout } from '../src/main/auth/login'
import { FakeCli, LOGGED_IN_JSON, makeProfile } from './authFakes'

const tick = () => new Promise((resolve) => setImmediate(resolve))

function deps(cli: FakeCli, extra: Record<string, unknown> = {}) {
  return { cli, env: { CLAUDE_CONFIG_DIR: '/tmp/x' }, settingsWarnings: () => [], now: () => new Date('2026-11-05T10:00:00.000Z'), ...extra }
}

describe('login', () => {
  it('starts auth login --claudeai with the profile env and forwards output lines', async () => {
    const cli = new FakeCli()
    cli.results = [{ code: 0, stdout: LOGGED_IN_JSON, stderr: '' }]
    const lines: string[] = []
    const pending = login(makeProfile(), deps(cli), (text) => lines.push(text))
    await tick()
    expect(cli.starts[0]?.args).toEqual(['auth', 'login', '--claudeai'])
    expect(cli.starts[0]?.env['CLAUDE_CONFIG_DIR']).toBe('/tmp/x')
    cli.lastChild!.stdout.write('Opening browser to sign in\n')
    cli.lastChild!.stderr.write('Paste code here if prompted > \n')
    await tick()
    cli.lastChild!.finish(0)
    const status = await pending
    expect(lines.join('')).toContain('Opening browser to sign in')
    expect(lines.join('')).toContain('Paste code here if prompted')
    expect(status.state).toBe('logged_in')
    expect(status.email).toBe('test.user@example.com')
    // the status check ran after the exit, never before
    expect(cli.runs.map((r) => r.args.join(' '))).toEqual(['auth status --json'])
  })

  it('reports exit code 1 as an error state carrying the stderr tail, without a status check', async () => {
    const cli = new FakeCli()
    const pending = login(makeProfile(), deps(cli), () => undefined)
    await tick()
    cli.lastChild!.stderr.write('login failed: access denied\n')
    await tick()
    cli.lastChild!.finish(1)
    const status = await pending
    expect(status.state).toBe('error')
    expect(status.warnings.join(' ')).toContain('access denied')
    expect(cli.runs).toHaveLength(0)
  })

  it('kills the process and returns error after the 10 minute timeout (fake clock)', async () => {
    vi.useFakeTimers()
    try {
      const cli = new FakeCli()
      const pending = login(makeProfile(), deps(cli), () => undefined)
      await vi.advanceTimersByTimeAsync(9 * 60_000)
      expect(cli.lastChild!.killed).toBe(false)
      await vi.advanceTimersByTimeAsync(61_000)
      const status = await pending
      expect(cli.lastChild!.killed).toBe(true)
      expect(status.state).toBe('error')
      expect(status.warnings.join(' ')).toMatch(/timed out/i)
    } finally {
      vi.useRealTimers()
    }
  })

  it('returns error when the process cannot be started', async () => {
    const cli = new FakeCli()
    cli.start = () => {
      throw new Error('spawn ENOENT')
    }
    const status = await login(makeProfile(), deps(cli), () => undefined)
    expect(status.state).toBe('error')
    expect(status.warnings.join(' ')).toContain('ENOENT')
  })
})

describe('logout', () => {
  it('runs auth logout with the profile env', async () => {
    const cli = new FakeCli()
    cli.results = [{ code: 0, stdout: '', stderr: '' }]
    await logout(makeProfile(), deps(cli))
    expect(cli.runs[0]?.args).toEqual(['auth', 'logout'])
    expect(cli.runs[0]?.env['CLAUDE_CONFIG_DIR']).toBe('/tmp/x')
  })

  it('throws with the stderr tail when the CLI fails', async () => {
    const cli = new FakeCli()
    cli.results = [{ code: 1, stdout: '', stderr: 'boom' }]
    await expect(logout(makeProfile(), deps(cli))).rejects.toThrow(/boom/)
  })
})
