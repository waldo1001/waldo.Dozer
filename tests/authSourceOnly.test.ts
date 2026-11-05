import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createAuthService } from '../src/main/auth/service'
import { startAuthMonitor } from '../src/main/auth/monitor'
import type { AccountStatus, Profile } from '../src/shared/contracts'
import { FakeCli, makeProfile } from './authFakes'

const terminal = makeProfile({ id: 'term', name: '~/.claude', isDefault: true, sessionsAllowed: false, configDir: '/tmp/claunes-test/fake-dot-claude' })
const testD = makeProfile({ id: 'test-d', name: 'Test-D', configDir: '/tmp/claunes-test/test-d/claude' })

function status(email: string | null): AccountStatus {
  return { state: 'logged_in', email, organization: null, subscriptionType: null, checkedAt: '2026-11-05T10:00:00.000Z', accountChanged: false, warnings: [] }
}

describe('auth monitor and a source-only profile (decision 60)', () => {
  beforeEach(() => vi.useFakeTimers())
  afterEach(() => vi.useRealTimers())

  it('never checks it: not at start, not on the interval, not on recheck; state stays unknown', async () => {
    const check = vi.fn(async (p: Profile) => status(`${p.id}@example.com`))
    const onStatus = vi.fn()
    const persist = vi.fn()
    const monitor = startAuthMonitor({ profiles: () => [terminal, testD], check, onStatus, persist })
    await vi.advanceTimersByTimeAsync(0)
    await vi.advanceTimersByTimeAsync(30 * 60_000)
    expect(await monitor.recheck('term')).toBeNull()
    await monitor.checkAll()
    expect(check.mock.calls.every((c) => c[0].id === 'test-d')).toBe(true)
    expect(check.mock.calls.length).toBeGreaterThan(0)
    expect(onStatus.mock.calls.every((c) => c[0] === 'test-d')).toBe(true)
    expect(persist.mock.calls.every((c) => c[0] === 'test-d')).toBe(true)
    expect(monitor.getLastStatus('term')).toBeNull()
    monitor.stop()
  })
})

describe('auth service and a source-only profile (decision 60)', () => {
  beforeEach(() => vi.useFakeTimers())
  afterEach(() => vi.useRealTimers())

  const setup = () => {
    const cli = new FakeCli()
    const persist = vi.fn()
    const emitStatus = vi.fn()
    const log = vi.fn()
    const service = createAuthService({ profiles: () => [terminal, testD], persist, emitStatus, emitOutput: vi.fn(), cli, baseEnv: { HOME: '/Users/t', PATH: '/usr/bin' }, log, interval: 3_600_000 })
    return { cli, persist, emitStatus, log, service }
  }
  const configDirsRun = (cli: FakeCli) => cli.runs.map((r) => r.env['CLAUDE_CONFIG_DIR'])

  it('makes no CLI call for it at start, on status or on recheck, and reports unknown', async () => {
    const { cli, persist, emitStatus, service } = setup()
    await vi.advanceTimersByTimeAsync(0)
    const result = await service.status('term')
    expect(result.state).toBe('unknown')
    expect(await service.recheck('term')).toBeNull()
    expect(service.getLastStatus('term')).toBeNull()
    expect(configDirsRun(cli)).not.toContain(terminal.configDir)
    expect(configDirsRun(cli)).toContain(testD.configDir) // the other profile is still checked
    expect(persist.mock.calls.every((c) => c[0] !== 'term')).toBe(true)
    expect(emitStatus.mock.calls.every((c) => c[0] !== 'term')).toBe(true)
    service.stop()
  })

  it('login and logout refuse with the source-only message and never reach the CLI', async () => {
    const { cli, service } = setup()
    await vi.advanceTimersByTimeAsync(0)
    const runsBefore = cli.runs.length
    await expect(service.login('term')).rejects.toThrow(/source-only.*log in or log out/s)
    await expect(service.logout('term')).rejects.toThrow(/source-only/)
    expect(cli.starts).toHaveLength(0)
    expect(cli.runs).toHaveLength(runsBefore)
    service.stop()
  })

  it('markNeedsLogin does not put it into needs_login', async () => {
    const { persist, emitStatus, service } = setup()
    await vi.advanceTimersByTimeAsync(0)
    persist.mockClear()
    emitStatus.mockClear()
    service.markNeedsLogin('term')
    expect(persist).not.toHaveBeenCalled()
    expect(emitStatus).not.toHaveBeenCalled()
    expect(service.getLastStatus('term')).toBeNull()
    service.stop()
  })
})
