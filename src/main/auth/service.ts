import type { Account, AccountId, AccountStatus, LocalCheck, ProfileId } from '../../shared/contracts'
import { log as defaultLog } from '../platform/log'
import { isCodexAccount, isCopilotAccount, isLocalAccount, providerOf } from '../../shared/provider'
import { checkLocalAccount } from '../local/check'
import type { CodexAuth } from '../codex/auth'
import type { CopilotAuth, CopilotLoginMethod } from '../copilot/auth'
import { cliRunner, type CliRunner } from '../platform/cli'
import { buildSessionEnv } from '../profiles/env'
import { logout, startLogin, validateLoginCode, type LoginRun } from './login'
import { startAuthMonitor, type AuthMonitor, type AuthMonitorOptions } from './monitor'
import { checkAccount } from './status'
import { settingsWarnings } from './warnings'

export interface AuthServiceOptions {
  /** Live account list; the profile store provides it. */
  accounts: () => Account[]
  /** Writes the auth fields back to the account; the profile store provides it. */
  persist: AuthMonitorOptions['persist']
  emitStatus: (accountId: AccountId, status: AccountStatus) => void
  emitOutput: (accountId: AccountId, text: string) => void
  /**
   * The session manager still reports an auth failure with the id of the PROFILE (slice 14b changes that to the account).
   * This maps a profile id to its account id; an id that is already an account id is used as it is.
   */
  accountOfProfile?: (profileId: ProfileId) => AccountId | null | undefined
  cli?: CliRunner
  /** Slice 66: the Codex login of a Codex account. Without it, a Codex account's login, logout and check refuse with `Codex is not available.` */
  codex?: CodexAuth
  /** Slice 70: the Copilot login of a Copilot account. Without it, a Copilot account's login, logout and check refuse with `Copilot is not available.` */
  copilot?: CopilotAuth
  baseEnv?: NodeJS.ProcessEnv
  /** PATH of the user's login shell. */
  loginShellPath?: () => string | undefined
  log?: typeof defaultLog
  interval?: number
}

export interface AuthService {
  status(accountId: AccountId): Promise<AccountStatus>
  /**
   * One login per account: while one runs, every call returns that same promise and starts no process. Slice 70: `method` is for a Copilot
   * account; `device-code` while its browser login runs cancels that one (it resolves `cancelled: true`) and starts the code login.
   */
  login(accountId: AccountId, options?: { method?: CopilotLoginMethod }): Promise<AccountStatus>
  /**
   * Kills the running login (SIGTERM, SIGKILL after 3 s) and resolves once it is gone. The pending `login` resolves with
   * `cancelled: true` and the last known state; nothing is recorded. Does nothing when no login runs.
   */
  cancelLogin(accountId: AccountId): Promise<void>
  /** Writes a pasted code (plus a newline) to the stdin of the running login. Throws for an invalid code or when none runs. */
  submitLoginCode(accountId: AccountId, code: string): Promise<void>
  logout(accountId: AccountId): Promise<void>
  /** The user has seen the account-change warning (decision 40); clears it for good. */
  acknowledgeAccountChange(accountId: AccountId): Promise<void>
  /** For the session manager on an auth error (decision 18). Takes an account id, or a profile id of the account. */
  recheck(id: AccountId | ProfileId): Promise<AccountStatus | null>
  /**
   * Slice 08: a session proved the login is dead although `claude auth status` may still say logged in. Records
   * `needs_login` and keeps it that way across scheduled checks until a login through `login()` succeeds.
   */
  markNeedsLogin(id: AccountId | ProfileId): void
  getLastStatus(accountId: AccountId): AccountStatus | null
  /** Stops the monitor and kills every running login process (SIGKILL, at once): called on quit. */
  stop(): void
}

export function createAuthService(options: AuthServiceOptions): AuthService {
  const cli = options.cli ?? cliRunner
  const log = options.log ?? defaultLog
  const deps = (account: Account) => ({
    cli,
    env: buildSessionEnv({ base: options.baseEnv ?? process.env, configDir: account.configDir, loginShellPath: options.loginShellPath?.() }),
    settingsWarnings: () => settingsWarnings(account.configDir)
  })
  const codexOf = (): CodexAuth => {
    if (!options.codex) throw new Error('Codex is not available.')
    return options.codex
  }
  const copilotOf = (): CopilotAuth => {
    if (!options.copilot) throw new Error('Copilot is not available.')
    return options.copilot
  }
  const findLive = (accountId: AccountId): Account | undefined => options.accounts().find((a) => a.id === accountId && a.deletedAt === null)
  const find = (accountId: AccountId): Account => {
    const account = findLive(accountId)
    if (!account) throw new Error(`Unknown account ${accountId}`)
    return account
  }
  /** An account id as it is, else the account behind a profile id. */
  const resolve = (id: string): AccountId => (findLive(id) ? id : (options.accountOfProfile?.(id) ?? id))

  /** Accounts forced to needs_login by markNeedsLogin; cleared by a successful login. */
  const forced = new Set<AccountId>()
  /** Slice 186a: the `local` result of the check that is being recorded, so `persist` can store it as `lastLocalCheck` (the monitor knows only the auth fields). */
  const localChecks = new Map<AccountId, LocalCheck>()
  const NO_LOCAL_LOGIN = 'A local model account has no login.'

  const monitor: AuthMonitor = startAuthMonitor({
    accounts: options.accounts,
    // Slice 66, P1 and slice 70, P1: only a Claude account is checked on the timer; every other check of a Codex or Copilot account still goes through here.
    // Slice 186a (B5.3): a local model account is timed too (it is one cheap request to the user's own server).
    timed: (account) => providerOf(account) === 'claude' || providerOf(account) === 'local',
    check: (account) => {
      const provider = providerOf(account)
      log('debug', 'auth', provider === 'claude' ? 'claude auth status' : `${provider} auth check`, { accountId: account.id })
      const pending =
        provider === 'codex'
          ? codexOf().check(account)
          : provider === 'copilot'
            ? copilotOf().check(account)
            : provider === 'local'
              ? checkLocalAccount(account).then((status) => {
                  if (status.local) localChecks.set(account.id, status.local)
                  return status
                })
              : checkAccount(account, deps(account))
      // Unforced accounts get the promise untouched (no extra tick); forced ones never flip back to logged_in by a check.
      return forced.has(account.id) ? pending.then((status) => (status.state === 'logged_in' ? { ...status, state: 'needs_login' as const } : status)) : pending
    },
    onStatus: options.emitStatus,
    persist: (accountId, fields) => {
      const lastLocalCheck = localChecks.get(accountId)
      if (lastLocalCheck === undefined) return options.persist(accountId, fields)
      localChecks.delete(accountId)
      const withLocal: typeof fields & { lastLocalCheck: LocalCheck } = { ...fields, lastLocalCheck }
      return options.persist(accountId, withLocal)
    },
    interval: options.interval,
    onError: (accountId, error) => log('warn', 'auth', 'status check failed', { accountId, error: error instanceof Error ? error.message : String(error) })
  })

  const logins = new Map<AccountId, { run: LoginRun; promise: Promise<AccountStatus>; method: CopilotLoginMethod }>()

  const service: AuthService = {
    async status(accountId) {
      const account = find(accountId)
      const status = await monitor.recheck(account.id)
      if (!status) throw new Error(`Status check failed for account ${accountId}`)
      return status
    },
    // Not async: a second caller must get the very same promise, and the check-and-set below must not yield in between.
    login(accountId, loginOptions) {
      let account: Account
      try {
        account = find(accountId)
      } catch (error) {
        return Promise.reject(error)
      }
      if (isLocalAccount(account)) return Promise.reject(new Error(NO_LOCAL_LOGIN))
      const copilot = isCopilotAccount(account)
      if (loginOptions?.method === 'device-code' && !copilot) return Promise.reject(new Error('Only a Copilot login takes a device code.'))
      const method: CopilotLoginMethod = copilot ? (loginOptions?.method ?? 'web') : 'web'
      const running = logins.get(account.id)
      if (running && (!copilot || loginOptions?.method === undefined || running.method === method)) return running.promise
      if (running) {
        // Slice 70 (B5.3): another way to sign in on the same Copilot account: the running login ends first (it resolves `cancelled: true`).
        log('info', 'auth', 'login cancel requested', { accountId })
        running.run.cancel()
        return running.promise.catch(() => undefined).then(() => service.login(accountId, loginOptions))
      }
      log('info', 'auth', 'login started', { accountId })
      let run: LoginRun
      try {
        const emit = (text: string): void => options.emitOutput(account.id, text)
        run = isCodexAccount(account) ? codexOf().startLogin(account, emit) : copilot ? copilotOf().startLogin(account, emit, method) : startLogin(account, deps(account), emit)
      } catch (error) {
        return Promise.reject(error)
      }
      const promise = run.done
        .then((status) => {
          if (status.cancelled) {
            // Not an outcome: the account keeps the state it had, and nothing is persisted or emitted.
            log('info', 'auth', 'login cancelled', { accountId })
            const last = monitor.getLastStatus(account.id)
            return last ? { ...last, cancelled: true } : status
          }
          if (status.state === 'logged_in') forced.delete(account.id)
          monitor.record(account, status)
          log('info', 'auth', 'login finished', { accountId, state: status.state })
          return status
        })
        .finally(() => {
          if (logins.get(account.id)?.run === run) logins.delete(account.id)
        })
      logins.set(account.id, { run, promise, method })
      return promise
    },
    async cancelLogin(accountId) {
      const account = find(accountId)
      const running = logins.get(account.id)
      if (!running) return
      log('info', 'auth', 'login cancel requested', { accountId })
      running.run.cancel()
      await running.promise.catch(() => undefined)
    },
    async submitLoginCode(accountId, code) {
      const account = find(accountId)
      if (isLocalAccount(account)) throw new Error(NO_LOCAL_LOGIN)
      const clean = validateLoginCode(code)
      const running = logins.get(account.id)
      if (!running) throw new Error('No login is running for this account.')
      running.run.submitCode(clean)
      log('info', 'auth', 'login code submitted', { accountId })
    },
    async logout(accountId) {
      const account = find(accountId)
      if (isLocalAccount(account)) throw new Error(NO_LOCAL_LOGIN)
      log('info', 'auth', 'logout', { accountId })
      if (isCodexAccount(account)) await codexOf().logout(account)
      else if (isCopilotAccount(account)) await copilotOf().logout(account)
      else await logout(account, deps(account))
      // The user left that account on purpose (decision 17, "wrong account"): forget it so the next login is not flagged.
      monitor.record(
        account,
        { state: 'needs_login', email: null, organization: null, subscriptionType: null, checkedAt: new Date().toISOString(), accountChanged: false, warnings: [] },
        { forgetEmail: true, clearAccountChange: true }
      )
    },
    async acknowledgeAccountChange(accountId) {
      monitor.acknowledge(find(accountId).id)
    },
    recheck: (id) => monitor.recheck(resolve(id)),
    markNeedsLogin(id) {
      const account = findLive(resolve(id))
      if (!account) return
      if (isLocalAccount(account)) return // slice 186a (P10): a local account has no login; a 401 is only a recheck, never needs_login or Needs me
      forced.add(account.id)
      const last = monitor.getLastStatus(account.id)
      monitor.record(account, {
        state: 'needs_login',
        email: last?.email ?? null,
        organization: last?.organization ?? null,
        subscriptionType: last?.subscriptionType ?? null,
        checkedAt: new Date().toISOString(),
        accountChanged: false,
        warnings: last?.warnings ?? []
      })
    },
    getLastStatus: (accountId) => monitor.getLastStatus(accountId),
    stop() {
      monitor.stop()
      for (const { run } of logins.values()) run.kill()
    }
  }
  return service
}
