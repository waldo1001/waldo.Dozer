import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { startAuthMonitor } from '../src/main/auth/monitor'
import type { AccountStatus, Account } from '../src/shared/contracts'
import { makeAccount } from './authFakes'

function status(email: string | null, state: AccountStatus['state'] = 'logged_in'): AccountStatus {
  return { state, email, organization: null, subscriptionType: null, checkedAt: '2026-11-05T10:00:00.000Z', accountChanged: false, warnings: [] }
}

describe('startAuthMonitor', () => {
  beforeEach(() => vi.useFakeTimers())
  afterEach(() => vi.useRealTimers())

  const setup = (accounts: Account[]) => {
    const check = vi.fn(async (p: Account) => status(`${p.id}@example.com`))
    const onStatus = vi.fn()
    const persist = vi.fn()
    const monitor = startAuthMonitor({ accounts: () => accounts, check, onStatus, persist })
    return { check, onStatus, persist, monitor }
  }
  const a = makeAccount({ id: 'a', label: 'Test-A' })
  const b = makeAccount({ id: 'b', label: 'Test-B' })

  it('checks every live account at start and again after each interval', async () => {
    const deleted = makeAccount({ id: 'gone', deletedAt: '2026-11-05T00:00:00.000Z' })
    const { check } = setup([a, b, deleted])
    await vi.advanceTimersByTimeAsync(0)
    expect(check.mock.calls.map((c) => c[0].id).sort()).toEqual(['a', 'b'])
    await vi.advanceTimersByTimeAsync(14 * 60_000)
    expect(check).toHaveBeenCalledTimes(2)
    await vi.advanceTimersByTimeAsync(60_000)
    expect(check).toHaveBeenCalledTimes(4)
    await vi.advanceTimersByTimeAsync(15 * 60_000)
    expect(check).toHaveBeenCalledTimes(6)
  })

  it('hands each result to onStatus with the account id and stores it', async () => {
    const { onStatus, monitor } = setup([a, b])
    await vi.advanceTimersByTimeAsync(0)
    expect(onStatus).toHaveBeenCalledTimes(2)
    expect(onStatus).toHaveBeenCalledWith('a', expect.objectContaining({ email: 'a@example.com' }))
    expect(monitor.getLastStatus('b')?.email).toBe('b@example.com')
    expect(monitor.getLastStatus('nope')).toBeNull()
  })

  it('persists email, state and check time through the injected callback', async () => {
    const { persist } = setup([a])
    await vi.advanceTimersByTimeAsync(0)
    expect(persist).toHaveBeenCalledWith('a', {
      lastAccountEmail: 'a@example.com',
      lastAuthState: 'logged_in',
      lastAuthCheckedAt: '2026-11-05T10:00:00.000Z'
    })
  })

  it('keeps the stored email when the check has none (logged out), so a later account change is still noticed', async () => {
    const account = makeAccount({ id: 'a', lastAccountEmail: 'old@example.com' })
    const check = vi.fn(async () => status(null, 'needs_login'))
    const persist = vi.fn()
    startAuthMonitor({ accounts: () => [account], check, onStatus: vi.fn(), persist })
    await vi.advanceTimersByTimeAsync(0)
    expect(persist).toHaveBeenCalledWith('a', expect.objectContaining({ lastAccountEmail: 'old@example.com', lastAuthState: 'needs_login' }))
  })

  it('recheck runs exactly one account and reports it', async () => {
    const { check, onStatus, monitor } = setup([a, b])
    await vi.advanceTimersByTimeAsync(0)
    check.mockClear()
    onStatus.mockClear()
    const result = await monitor.recheck('b')
    expect(check).toHaveBeenCalledTimes(1)
    expect(check.mock.calls[0]?.[0].id).toBe('b')
    expect(onStatus).toHaveBeenCalledTimes(1)
    expect(result?.email).toBe('b@example.com')
  })

  it('recheck of an unknown or deleted account does nothing', async () => {
    const { check, monitor } = setup([a])
    await vi.advanceTimersByTimeAsync(0)
    check.mockClear()
    expect(await monitor.recheck('nope')).toBeNull()
    expect(check).not.toHaveBeenCalled()
  })

  it('one failing check does not stop the others or the next round', async () => {
    const check = vi.fn(async (p: Account) => {
      if (p.id === 'a') throw new Error('boom')
      return status('b@example.com')
    })
    const onStatus = vi.fn()
    startAuthMonitor({ accounts: () => [a, b], check, onStatus, persist: vi.fn() })
    await vi.advanceTimersByTimeAsync(15 * 60_000)
    expect(onStatus.mock.calls.filter((c) => c[0] === 'b')).toHaveLength(2)
    expect(check).toHaveBeenCalledTimes(4)
  })

  it('stop() ends the interval', async () => {
    const { check, monitor } = setup([a])
    await vi.advanceTimersByTimeAsync(0)
    monitor.stop()
    check.mockClear()
    await vi.advanceTimersByTimeAsync(60 * 60_000)
    expect(check).not.toHaveBeenCalled()
  })
})
