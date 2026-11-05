import type { AccountStatus, Profile, ProfileId } from '../../shared/contracts'
import { isSourceOnly, sourceOnlyMessage } from '../../shared/sourceOnly'
import { log as defaultLog } from '../platform/log'
import { cliRunner, type CliRunner } from '../platform/cli'
import { buildSessionEnv } from '../profiles/env'
import { login, logout } from './login'
import { startAuthMonitor, type AuthMonitor, type AuthMonitorOptions } from './monitor'
import { checkAccount } from './status'
import { settingsWarnings } from './warnings'

export interface AuthServiceOptions {
  /** Live profile list; slice 02's ProfileStore provides it. */
  profiles: () => Profile[]
  /** Writes the three auth fields back to the profile; slice 02's ProfileStore provides it. */
  persist: AuthMonitorOptions['persist']
  emitStatus: (profileId: ProfileId, status: AccountStatus) => void
  emitOutput: (profileId: ProfileId, text: string) => void
  cli?: CliRunner
  baseEnv?: NodeJS.ProcessEnv
  /** PATH of the user's login shell; slice 02 captures it. */
  loginShellPath?: () => string | undefined
  log?: typeof defaultLog
  interval?: number
}

export interface AuthService {
  status(profileId: ProfileId): Promise<AccountStatus>
  login(profileId: ProfileId): Promise<AccountStatus>
  logout(profileId: ProfileId): Promise<void>
  /** Slice 05: the user has seen the account-change warning (decision 40); clears it for good. */
  acknowledgeAccountChange(profileId: ProfileId): Promise<void>
  /** For the session manager on an auth error (decision 18). */
  recheck(profileId: ProfileId): Promise<AccountStatus | null>
  /**
   * Slice 08: a session proved the login is dead although `claude auth status` may still say logged in. Records
   * `needs_login` and keeps it that way across scheduled checks until a login through `login()` succeeds.
   */
  markNeedsLogin(profileId: ProfileId): void
  getLastStatus(profileId: ProfileId): AccountStatus | null
  stop(): void
}

export function createAuthService(options: AuthServiceOptions): AuthService {
  const cli = options.cli ?? cliRunner
  const log = options.log ?? defaultLog
  const deps = (profile: Profile) => ({
    cli,
    env: buildSessionEnv({ base: options.baseEnv ?? process.env, configDir: profile.configDir, loginShellPath: options.loginShellPath?.() }),
    settingsWarnings: () => settingsWarnings(profile.configDir)
  })
  const find = (profileId: ProfileId): Profile => {
    const profile = options.profiles().find((p) => p.id === profileId && p.deletedAt === null)
    if (!profile) throw new Error(`Unknown profile ${profileId}`)
    return profile
  }

  /** Decision 60: login and logout never reach a source-only profile. */
  const findLoginable = (profileId: ProfileId): Profile => {
    const profile = find(profileId)
    if (isSourceOnly(profile)) throw new Error(sourceOnlyMessage(profile.name, 'login'))
    return profile
  }

  /** Profiles forced to needs_login by markNeedsLogin; cleared by a successful login. */
  const forced = new Set<ProfileId>()

  const monitor: AuthMonitor = startAuthMonitor({
    profiles: options.profiles,
    check: (profile) => {
      log('debug', 'auth', 'claude auth status', { profileId: profile.id })
      const pending = checkAccount(profile, deps(profile))
      // Unforced profiles get the promise untouched (no extra tick); forced ones never flip back to logged_in by a check.
      return forced.has(profile.id) ? pending.then((status) => (status.state === 'logged_in' ? { ...status, state: 'needs_login' as const } : status)) : pending
    },
    onStatus: options.emitStatus,
    persist: options.persist,
    interval: options.interval,
    onError: (profileId, error) => log('warn', 'auth', 'status check failed', { profileId, error: error instanceof Error ? error.message : String(error) })
  })

  const logins = new Map<ProfileId, Promise<AccountStatus>>()

  return {
    async status(profileId) {
      const profile = find(profileId)
      // Decision 60: no CLI call; the state stays unknown, so it can never become "needs login".
      if (isSourceOnly(profile)) log('debug', 'auth', 'status skipped: source-only profile', { profileId: profile.id })
      if (isSourceOnly(profile)) return { state: 'unknown', email: null, organization: null, subscriptionType: null, checkedAt: new Date().toISOString(), accountChanged: false, warnings: [] }
      const status = await monitor.recheck(profile.id)
      if (!status) throw new Error(`Status check failed for profile ${profileId}`)
      return status
    },
    async login(profileId) {
      const profile = findLoginable(profileId)
      const running = logins.get(profile.id)
      if (running) return running
      log('info', 'auth', 'login started', { profileId })
      const pending = login(profile, deps(profile), (text) => options.emitOutput(profile.id, text))
        .then((status) => {
          if (status.state === 'logged_in') forced.delete(profile.id)
          monitor.record(profile, status)
          log('info', 'auth', 'login finished', { profileId, state: status.state })
          return status
        })
        .finally(() => logins.delete(profile.id))
      logins.set(profile.id, pending)
      return pending
    },
    async logout(profileId) {
      const profile = findLoginable(profileId)
      log('info', 'auth', 'logout', { profileId })
      await logout(profile, deps(profile))
      // The user left that account on purpose (decision 17, "wrong account"): forget it so the next login is not flagged.
      monitor.record(
        profile,
        { state: 'needs_login', email: null, organization: null, subscriptionType: null, checkedAt: new Date().toISOString(), accountChanged: false, warnings: [] },
        { forgetEmail: true, clearAccountChange: true }
      )
    },
    async acknowledgeAccountChange(profileId) {
      monitor.acknowledge(find(profileId).id)
    },
    recheck: (profileId) => monitor.recheck(profileId),
    markNeedsLogin(profileId) {
      const profile = find(profileId)
      if (isSourceOnly(profile)) return
      forced.add(profile.id)
      const last = monitor.getLastStatus(profile.id)
      monitor.record(profile, {
        state: 'needs_login',
        email: last?.email ?? null,
        organization: last?.organization ?? null,
        subscriptionType: last?.subscriptionType ?? null,
        checkedAt: new Date().toISOString(),
        accountChanged: false,
        warnings: last?.warnings ?? []
      })
    },
    getLastStatus: (profileId) => monitor.getLastStatus(profileId),
    stop: () => monitor.stop()
  }
}
