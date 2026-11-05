import type { AccountStatus, Profile, ProfileId } from '../../shared/contracts'

export const AUTH_CHECK_INTERVAL_MS = 15 * 60_000

export type AuthFieldsToPersist = Pick<Profile, 'lastAccountEmail' | 'lastAuthState' | 'lastAuthCheckedAt'>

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
  record(profile: Profile, status: AccountStatus, options?: { forgetEmail?: boolean }): void
  getLastStatus(profileId: ProfileId): AccountStatus | null
  stop(): void
}

/** Decision 18: checks all live profiles now and every `interval`; running sessions are never touched. */
export function startAuthMonitor(options: AuthMonitorOptions): AuthMonitor {
  const last = new Map<ProfileId, AccountStatus>()
  const live = (): Profile[] => options.profiles().filter((p) => p.deletedAt === null)

  function record(profile: Profile, status: AccountStatus, recordOptions: { forgetEmail?: boolean } = {}): void {
    last.set(profile.id, status)
    options.persist(profile.id, {
      lastAccountEmail: recordOptions.forgetEmail ? null : (status.email ?? profile.lastAccountEmail),
      lastAuthState: status.state,
      lastAuthCheckedAt: status.checkedAt
    })
    options.onStatus(profile.id, status)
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
    getLastStatus: (profileId) => last.get(profileId) ?? null,
    stop: () => clearInterval(timer)
  }
}
