import type { Account, AccountId, AccountStatus, PendingAccountChange } from '../../shared/contracts'

export const AUTH_CHECK_INTERVAL_MS = 15 * 60_000

export type AuthFieldsToPersist = Pick<Account, 'lastAccountEmail' | 'lastAuthState' | 'lastAuthCheckedAt'> & {
  /** Set when a check sees the account change, null when it is acknowledged; absent = leave as stored. */
  pendingAccountChange?: PendingAccountChange | null
}

export interface AuthMonitorOptions {
  accounts: () => Account[]
  check: (account: Account) => Promise<AccountStatus>
  onStatus: (accountId: AccountId, status: AccountStatus) => void
  /** The profile store writes the auth fields back to the account. */
  persist: (accountId: AccountId, fields: AuthFieldsToPersist) => void
  interval?: number
  /** Slice 66, P1: the interval pass checks only the accounts for which this is true (default: every account). The pass at start checks all. */
  timed?: (account: Account) => boolean
  onError?: (accountId: AccountId, error: unknown) => void
}

export interface AuthMonitor {
  checkAll(): Promise<void>
  /** Decision 18: the session manager calls this on an auth error. Resolves null for an unknown or deleted account. */
  recheck(accountId: AccountId): Promise<AccountStatus | null>
  /** Stores, persists and reports a status obtained elsewhere (the login flow), exactly like a scheduled check. */
  record(account: Account, status: AccountStatus, options?: { forgetEmail?: boolean; clearAccountChange?: boolean }): void
  /** The user has seen the account-change warning. Clears the stored flag and reports the cleared status. */
  acknowledge(accountId: AccountId): void
  getLastStatus(accountId: AccountId): AccountStatus | null
  stop(): void
}

/** Decision 18: checks all live accounts now and every `interval`; running sessions are never touched. */
export function startAuthMonitor(options: AuthMonitorOptions): AuthMonitor {
  const last = new Map<AccountId, AccountStatus>()
  const live = (): Account[] => options.accounts().filter((a) => a.deletedAt === null)

  function record(account: Account, status: AccountStatus, recordOptions: { forgetEmail?: boolean; clearAccountChange?: boolean } = {}): void {
    // Re-read the stored account: an acknowledge that happened while this check was running must win.
    const stored = live().find((a) => a.id === account.id) ?? account
    let pending: PendingAccountChange | null = recordOptions.clearAccountChange ? null : (stored.pendingAccountChange ?? null)
    let patch: PendingAccountChange | null | undefined = recordOptions.clearAccountChange ? null : undefined
    if (!recordOptions.clearAccountChange && status.accountChanged && status.email !== null) {
      // The check only flags the first sighting; keep the very first "from" if a change is already pending.
      pending = { from: pending?.from ?? stored.lastAccountEmail ?? 'unknown', to: status.email, since: pending?.since ?? status.checkedAt }
      patch = pending
    }
    // Sticky: stays reported until acknowledged, but only while there is a login to be wrong about.
    const reported: AccountStatus = { ...status, accountChanged: status.state === 'logged_in' && (status.accountChanged || pending !== null) }
    last.set(account.id, reported)
    options.persist(account.id, {
      lastAccountEmail: recordOptions.forgetEmail ? null : (status.email ?? account.lastAccountEmail),
      lastAuthState: status.state,
      lastAuthCheckedAt: status.checkedAt,
      ...(patch !== undefined ? { pendingAccountChange: patch } : {})
    })
    options.onStatus(account.id, reported)
  }

  async function checkOne(account: Account): Promise<AccountStatus | null> {
    try {
      const status = await options.check(account)
      record(account, status)
      return status
    } catch (error) {
      options.onError?.(account.id, error)
      return null
    }
  }

  const checkAll = async (): Promise<void> => {
    await Promise.all(live().map(checkOne))
  }
  void checkAll()
  const checkTimed = async (): Promise<void> => {
    const timed = options.timed ?? (() => true)
    await Promise.all(live().filter(timed).map(checkOne))
  }
  const timer = setInterval(() => void checkTimed(), options.interval ?? AUTH_CHECK_INTERVAL_MS)
  timer.unref?.()

  return {
    checkAll,
    async recheck(accountId) {
      const account = live().find((a) => a.id === accountId)
      return account ? checkOne(account) : null
    },
    record,
    acknowledge(accountId) {
      const account = live().find((a) => a.id === accountId)
      if (!account) return
      options.persist(accountId, {
        lastAccountEmail: account.lastAccountEmail,
        lastAuthState: account.lastAuthState,
        lastAuthCheckedAt: account.lastAuthCheckedAt,
        pendingAccountChange: null
      })
      const previous = last.get(accountId)
      if (previous) {
        const cleared = { ...previous, accountChanged: false }
        last.set(accountId, cleared)
        options.onStatus(accountId, cleared)
      }
    },
    getLastStatus: (accountId) => last.get(accountId) ?? null,
    stop: () => clearInterval(timer)
  }
}
