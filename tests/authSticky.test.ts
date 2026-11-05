import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { startAuthMonitor } from '../src/main/auth/monitor'
import { createAuthService } from '../src/main/auth/service'
import type { AccountStatus, PendingAccountChange, Profile } from '../src/shared/contracts'
import { FakeCli, makeProfile } from './authFakes'

function status(email: string | null, overrides: Partial<AccountStatus> = {}): AccountStatus {
  return { state: 'logged_in', email, organization: null, subscriptionType: null, checkedAt: '2026-11-05T10:00:00.000Z', accountChanged: false, warnings: [], ...overrides }
}

/** A tiny in-memory profile store so persist() feeds the next check, like the real ProfileStore does. */
function memoryProfiles(initial: Profile) {
  let current = initial
  return {
    profiles: () => [current],
    // Like ProfileStore.update: an undefined field means "leave it", null clears.
    persist: vi.fn((_id: string, fields: Partial<Profile>) => {
      current = { ...current, ...Object.fromEntries(Object.entries(fields).filter(([, v]) => v !== undefined)) }
    }),
    get: () => current
  }
}

describe('sticky account change (decision 40)', () => {
  beforeEach(() => vi.useFakeTimers())
  afterEach(() => vi.useRealTimers())

  it('persists the pending change on the first check that sees it', async () => {
    const mem = memoryProfiles(makeProfile({ id: 'a', lastAccountEmail: 'old@example.com' }))
    const check = vi.fn(async () => status('new@example.com', { accountChanged: true }))
    startAuthMonitor({ profiles: mem.profiles, check, onStatus: vi.fn(), persist: mem.persist })
    await vi.advanceTimersByTimeAsync(0)
    expect(mem.get().pendingAccountChange).toMatchObject({ from: 'old@example.com', to: 'new@example.com', since: '2026-11-05T10:00:00.000Z' } satisfies Partial<PendingAccountChange>)
  })

  it('keeps reporting accountChanged on later checks until acknowledged', async () => {
    const mem = memoryProfiles(makeProfile({ id: 'a', lastAccountEmail: 'old@example.com' }))
    // The CLI itself only flags the first check; later checks compare with the already updated stored email.
    let first = true
    const check = vi.fn(async () => {
      const result = status('new@example.com', { accountChanged: first })
      first = false
      return result
    })
    const onStatus = vi.fn()
    const monitor = startAuthMonitor({ profiles: mem.profiles, check, onStatus, persist: mem.persist })
    await vi.advanceTimersByTimeAsync(0)
    await monitor.recheck('a')
    await monitor.recheck('a')
    expect(onStatus.mock.calls.map((c) => (c[1] as AccountStatus).accountChanged)).toEqual([true, true, true])
    expect(monitor.getLastStatus('a')?.accountChanged).toBe(true)
  })

  it('does not flag a pending change when the profile is logged out (nothing to be wrong about)', async () => {
    const mem = memoryProfiles(makeProfile({ id: 'a', lastAccountEmail: 'new@example.com', pendingAccountChange: { from: 'old@example.com', to: 'new@example.com', since: 'x' } }))
    const check = vi.fn(async () => status(null, { state: 'needs_login' }))
    const monitor = startAuthMonitor({ profiles: mem.profiles, check, onStatus: vi.fn(), persist: mem.persist })
    await vi.advanceTimersByTimeAsync(0)
    expect(monitor.getLastStatus('a')?.accountChanged).toBe(false)
    expect(mem.get().pendingAccountChange).not.toBeNull() // still there for when the login comes back
  })

  it('acknowledge clears the flag, reports the cleared status and later checks stay quiet', async () => {
    const mem = memoryProfiles(makeProfile({ id: 'a', lastAccountEmail: 'new@example.com', pendingAccountChange: { from: 'old@example.com', to: 'new@example.com', since: 'x' } }))
    const check = vi.fn(async () => status('new@example.com'))
    const onStatus = vi.fn()
    const monitor = startAuthMonitor({ profiles: mem.profiles, check, onStatus, persist: mem.persist })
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
    const mem = memoryProfiles(makeProfile({ id: 'a', lastAccountEmail: 'new@example.com', pendingAccountChange: { from: 'old@example.com', to: 'new@example.com', since: 'x' } }))
    let release: (s: AccountStatus) => void = () => undefined
    const check = vi.fn(() => new Promise<AccountStatus>((resolve) => (release = resolve)))
    const monitor = startAuthMonitor({ profiles: mem.profiles, check, onStatus: vi.fn(), persist: mem.persist })
    monitor.acknowledge('a')
    release(status('new@example.com'))
    await vi.advanceTimersByTimeAsync(0)
    expect(mem.get().pendingAccountChange).toBeNull()
    expect(monitor.getLastStatus('a')?.accountChanged).toBe(false)
  })

  it('acknowledge on an unknown profile does nothing', () => {
    const mem = memoryProfiles(makeProfile({ id: 'a' }))
    const monitor = startAuthMonitor({ profiles: mem.profiles, check: async () => status('a@example.com'), onStatus: vi.fn(), persist: mem.persist })
    expect(() => monitor.acknowledge('nope')).not.toThrow()
  })
})

describe('AuthService.acknowledgeAccountChange', () => {
  it('delegates, and rejects an unknown profile', async () => {
    const mem = memoryProfiles(makeProfile({ id: 'p1', lastAccountEmail: 'new@example.com', pendingAccountChange: { from: 'old@example.com', to: 'new@example.com', since: 'x' } }))
    const service = createAuthService({
      profiles: mem.profiles,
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
    await expect(service.acknowledgeAccountChange('nope')).rejects.toThrow(/Unknown profile/)
    service.stop()
  })

  it('logout clears the pending change too (the user left that account on purpose)', async () => {
    const mem = memoryProfiles(makeProfile({ id: 'p1', lastAccountEmail: 'new@example.com', pendingAccountChange: { from: 'old@example.com', to: 'new@example.com', since: 'x' } }))
    const service = createAuthService({
      profiles: mem.profiles,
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
