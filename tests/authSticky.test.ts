import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { startAuthMonitor } from '../src/main/auth/monitor'
import { createAuthService } from '../src/main/auth/service'
import type { AccountStatus, PendingAccountChange, Account } from '../src/shared/contracts'
import { FakeCli, makeAccount } from './authFakes'

function status(email: string | null, overrides: Partial<AccountStatus> = {}): AccountStatus {
  return { state: 'logged_in', email, organization: null, subscriptionType: null, checkedAt: '2026-11-05T10:00:00.000Z', accountChanged: false, warnings: [], ...overrides }
}

/** A tiny in-memory account store so persist() feeds the next check, like the real ProfileStore does. */
function memoryAccounts(initial: Account) {
  let current = initial
  return {
    accounts: () => [current],
    // Like ProfileStore.update: an undefined field means "leave it", null clears.
    persist: vi.fn((_id: string, fields: Partial<Account>) => {
      current = { ...current, ...Object.fromEntries(Object.entries(fields).filter(([, v]) => v !== undefined)) }
    }),
    get: () => current
  }
}

describe('sticky account change (decision 40)', () => {
  beforeEach(() => vi.useFakeTimers())
  afterEach(() => vi.useRealTimers())

  it('persists the pending change on the first check that sees it', async () => {
    const mem = memoryAccounts(makeAccount({ id: 'a', lastAccountEmail: 'old@example.com' }))
    const check = vi.fn(async () => status('new@example.com', { accountChanged: true }))
    startAuthMonitor({ accounts: mem.accounts, check, onStatus: vi.fn(), persist: mem.persist })
    await vi.advanceTimersByTimeAsync(0)
    expect(mem.get().pendingAccountChange).toMatchObject({ from: 'old@example.com', to: 'new@example.com', since: '2026-11-05T10:00:00.000Z' } satisfies Partial<PendingAccountChange>)
  })

  it('keeps reporting accountChanged on later checks until acknowledged', async () => {
    const mem = memoryAccounts(makeAccount({ id: 'a', lastAccountEmail: 'old@example.com' }))
    // The CLI itself only flags the first check; later checks compare with the already updated stored email.
    let first = true
    const check = vi.fn(async () => {
      const result = status('new@example.com', { accountChanged: first })
      first = false
      return result
    })
    const onStatus = vi.fn()
    const monitor = startAuthMonitor({ accounts: mem.accounts, check, onStatus, persist: mem.persist })
    await vi.advanceTimersByTimeAsync(0)
    await monitor.recheck('a')
    await monitor.recheck('a')
    expect(onStatus.mock.calls.map((c) => (c[1] as AccountStatus).accountChanged)).toEqual([true, true, true])
    expect(monitor.getLastStatus('a')?.accountChanged).toBe(true)
  })

  it('does not flag a pending change when the account is logged out (nothing to be wrong about)', async () => {
    const mem = memoryAccounts(makeAccount({ id: 'a', lastAccountEmail: 'new@example.com', pendingAccountChange: { from: 'old@example.com', to: 'new@example.com', since: 'x' } }))
    const check = vi.fn(async () => status(null, { state: 'needs_login' }))
    const monitor = startAuthMonitor({ accounts: mem.accounts, check, onStatus: vi.fn(), persist: mem.persist })
    await vi.advanceTimersByTimeAsync(0)
    expect(monitor.getLastStatus('a')?.accountChanged).toBe(false)
    expect(mem.get().pendingAccountChange).not.toBeNull() // still there for when the login comes back
  })

  it('acknowledge clears the flag, reports the cleared status and later checks stay quiet', async () => {
    const mem = memoryAccounts(makeAccount({ id: 'a', lastAccountEmail: 'new@example.com', pendingAccountChange: { from: 'old@example.com', to: 'new@example.com', since: 'x' } }))
    const check = vi.fn(async () => status('new@example.com'))
    const onStatus = vi.fn()
    const monitor = startAuthMonitor({ accounts: mem.accounts, check, onStatus, persist: mem.persist })
    await vi.advanceTimersByTimeAsync(0)
    expect(monitor.getLastStatus('a')?.accountChanged).toBe(true)
    onStatus.mockClear()
    monitor.acknowledge('a')
    expect(mem.get().pendingAccountChange).toBeNull()
    expect(monitor.getLastStatus('a')?.accountChanged).toBe(false)
    expect(onStatus).toHaveBeenCalledWith('a', expect.objectContaining({ accountChanged: false }))
    await monitor.recheck('a')
    expect(monitor.getLastStatus('a')?.accountChanged).toBe(false)
  })

  it('a check that was already running when the user acknowledged cannot bring the flag back', async () => {
    const mem = memoryAccounts(makeAccount({ id: 'a', lastAccountEmail: 'new@example.com', pendingAccountChange: { from: 'old@example.com', to: 'new@example.com', since: 'x' } }))
    let release: (s: AccountStatus) => void = () => undefined
    const check = vi.fn(() => new Promise<AccountStatus>((resolve) => (release = resolve)))
    const monitor = startAuthMonitor({ accounts: mem.accounts, check, onStatus: vi.fn(), persist: mem.persist })
    monitor.acknowledge('a')
    release(status('new@example.com'))
    await vi.advanceTimersByTimeAsync(0)
    expect(mem.get().pendingAccountChange).toBeNull()
    expect(monitor.getLastStatus('a')?.accountChanged).toBe(false)
  })

  it('acknowledge on an unknown account does nothing', () => {
    const mem = memoryAccounts(makeAccount({ id: 'a' }))
    const monitor = startAuthMonitor({ accounts: mem.accounts, check: async () => status('a@example.com'), onStatus: vi.fn(), persist: mem.persist })
    expect(() => monitor.acknowledge('nope')).not.toThrow()
  })
})

describe('AuthService.acknowledgeAccountChange', () => {
  it('delegates, and rejects an unknown account', async () => {
    const mem = memoryAccounts(makeAccount({ id: 'p1', lastAccountEmail: 'new@example.com', pendingAccountChange: { from: 'old@example.com', to: 'new@example.com', since: 'x' } }))
    const service = createAuthService({
      accounts: mem.accounts,
      persist: mem.persist,
      emitStatus: vi.fn(),
      emitOutput: vi.fn(),
      cli: new FakeCli(),
      baseEnv: { HOME: '/Users/t', PATH: '/usr/bin' },
      log: vi.fn(),
      interval: 3_600_000
    })
    await service.acknowledgeAccountChange('p1')
    expect(mem.get().pendingAccountChange).toBeNull()
    await expect(service.acknowledgeAccountChange('nope')).rejects.toThrow(/Unknown account/)
    service.stop()
  })

  it('logout clears the pending change too (the user left that account on purpose)', async () => {
    const mem = memoryAccounts(makeAccount({ id: 'p1', lastAccountEmail: 'new@example.com', pendingAccountChange: { from: 'old@example.com', to: 'new@example.com', since: 'x' } }))
    const service = createAuthService({
      accounts: mem.accounts,
      persist: mem.persist,
      emitStatus: vi.fn(),
      emitOutput: vi.fn(),
      cli: new FakeCli(),
      baseEnv: { HOME: '/Users/t', PATH: '/usr/bin' },
      log: vi.fn(),
      interval: 3_600_000
    })
    await service.logout('p1')
    expect(mem.get().pendingAccountChange).toBeNull()
    service.stop()
  })
})
