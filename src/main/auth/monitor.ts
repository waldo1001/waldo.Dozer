import { isSourceOnly } from '../../shared/sourceOnly'
import type { AccountStatus, PendingAccountChange, Profile, ProfileId } from '../../shared/contracts'

export const AUTH_CHECK_INTERVAL_MS = 15 * 60_000

export type AuthFieldsToPersist = Pick<Profile, 'lastAccountEmail' | 'lastAuthState' | 'lastAuthCheckedAt'> & {
  /** Slice 05: set when a check sees the account change, null when it is acknowledged; absent = leave as stored. */
  pendingAccountChange?: PendingAccountChange | null
}

export interface AuthMonitorOptions {
  profiles: () => Profile[]
  check: (profile: Profile) => Promise<AccountStatus>
  onStatus: (profileId: ProfileId, status: AccountStatus) => void
  /** Slice 02's store provides this; until it is merged the caller passes a no-op. */
  persist: (profileId: ProfileId, fields: AuthFieldsToPersist) => void
  interval?: number
  onError?: (profileId: ProfileId, error: unknown) => void
}

export interface AuthMonitor {
  checkAll(): Promise<void>
  /** Decision 18: the session manager calls this on an auth error. Resolves null for an unknown or deleted profile. */
  recheck(profileId: ProfileId): Promise<AccountStatus | null>
  /** Stores, persists and reports a status obtained elsewhere (the login flow), exactly like a scheduled check. */
  record(profile: Profile, status: AccountStatus, options?: { forgetEmail?: boolean; clearAccountChange?: boolean }): void
  /** Slice 05: the user has seen the account-change warning. Clears the stored flag and reports the cleared status. */
  acknowledge(profileId: ProfileId): void
  getLastStatus(profileId: ProfileId): AccountStatus | null
  stop(): void
}

/** Decision 60: a source-only profile (Terminal on ~/.claude) is never checked, logged in or logged out by Claunes. */
export const isCheckable = (profile: Profile): boolean => profile.deletedAt === null && !isSourceOnly(profile)

/** Decision 18: checks all live profiles now and every `interval`; running sessions are never touched. */
export function startAuthMonitor(options: AuthMonitorOptions): AuthMonitor {
  const last = new Map<ProfileId, AccountStatus>()
  const live = (): Profile[] => options.profiles().filter(isCheckable)

  function record(profile: Profile, status: AccountStatus, recordOptions: { forgetEmail?: boolean; clearAccountChange?: boolean } = {}): void {
    // Re-read the stored profile: an acknowledge that happened while this check was running must win.
    const stored = live().find((p) => p.id === profile.id) ?? profile
    let pending: PendingAccountChange | null = recordOptions.clearAccountChange ? null : (stored.pendingAccountChange ?? null)
    let patch: PendingAccountChange | null | undefined = recordOptions.clearAccountChange ? null : undefined
    if (!recordOptions.clearAccountChange && status.accountChanged && status.email !== null) {
      // The check only flags the first sighting; keep the very first "from" if a change is already pending.
      pending = { from: pending?.from ?? stored.lastAccountEmail ?? 'unknown', to: status.email, since: pending?.since ?? status.checkedAt }
      patch = pending
    }
    // Sticky (slice 05): stays reported until acknowledged, but only while there is a login to be wrong about.
    const reported: AccountStatus = { ...status, accountChanged: status.state === 'logged_in' && (status.accountChanged || pending !== null) }
    last.set(profile.id, reported)
    options.persist(profile.id, {
      lastAccountEmail: recordOptions.forgetEmail ? null : (status.email ?? profile.lastAccountEmail),
      lastAuthState: status.state,
      lastAuthCheckedAt: status.checkedAt,
      ...(patch !== undefined ? { pendingAccountChange: patch } : {})
    })
    options.onStatus(profile.id, reported)
  }

  async function checkOne(profile: Profile): Promise<AccountStatus | null> {
    try {
      const status = await options.check(profile)
      record(profile, status)
      return status
    } catch (error) {
      options.onError?.(profile.id, error)
      return null
    }
  }

  const checkAll = async (): Promise<void> => {
    await Promise.all(live().map(checkOne))
  }
  void checkAll()
  const timer = setInterval(() => void checkAll(), options.interval ?? AUTH_CHECK_INTERVAL_MS)
  timer.unref?.()

  return {
    checkAll,
    async recheck(profileId) {
      const profile = live().find((p) => p.id === profileId)
      return profile ? checkOne(profile) : null
    },
    record,
    acknowledge(profileId) {
      const profile = live().find((p) => p.id === profileId)
      if (!profile) return
      options.persist(profileId, {
        lastAccountEmail: profile.lastAccountEmail,
        lastAuthState: profile.lastAuthState,
        lastAuthCheckedAt: profile.lastAuthCheckedAt,
        pendingAccountChange: null
      })
      const previous = last.get(profileId)
      if (previous) {
        const cleared = { ...previous, accountChanged: false }
        last.set(profileId, cleared)
        options.onStatus(profileId, cleared)
      }
    },
    getLastStatus: (profileId) => last.get(profileId) ?? null,
    stop: () => clearInterval(timer)
  }
}
