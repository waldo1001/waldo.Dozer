import { BrowserWindow } from 'electron'
import { createAuthService, type AuthService, type AuthServiceOptions } from '../auth/service'
import { emitEvent } from './registry'

let service: AuthService | null = null

const windows = (): BrowserWindow[] => BrowserWindow.getAllWindows()

/**
 * Started from src/main/index.ts once the profile store exists; checks all accounts now and every 15 minutes.
 * Decision 62: login state belongs to accounts. The `auth` IPC group is gone; `ipc/accounts.ts` serves `accounts.*`.
 */
export function startAuthService(options: Omit<AuthServiceOptions, 'emitStatus' | 'emitOutput'>): AuthService {
  service?.stop()
  service = createAuthService({
    ...options,
    emitStatus: (accountId, status) => emitEvent(windows, 'account:auth', { accountId, status }),
    emitOutput: (accountId, text) => emitEvent(windows, 'account:auth-output', { accountId, text })
  })
  return service
}

/** The running service, for the session manager (`recheck` on an auth error). Null before startAuthService. */
export function getAuthService(): AuthService | null {
  return service
}
