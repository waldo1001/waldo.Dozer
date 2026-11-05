import { BrowserWindow } from 'electron'
import { createAuthService, type AuthService, type AuthServiceOptions } from '../auth/service'
import { emitEvent, registerGroup } from './registry'

let service: AuthService | null = null

const windows = (): BrowserWindow[] => BrowserWindow.getAllWindows()

/** Started from src/main/index.ts once the profile source exists; checks all profiles now and every 15 minutes. */
export function startAuthService(options: Omit<AuthServiceOptions, 'emitStatus' | 'emitOutput'>): AuthService {
  service?.stop()
  service = createAuthService({
    ...options,
    emitStatus: (profileId, status) => emitEvent(windows, 'profile:auth', { profileId, status }),
    emitOutput: (profileId, text) => emitEvent(windows, 'profile:auth-output', { profileId, text })
  })
  return service
}

/** The running service, for the session manager (`recheck` on an auth error). Null before startAuthService. */
export function getAuthService(): AuthService | null {
  return service
}

function running(): AuthService {
  if (!service) throw new Error('Auth service is not running yet')
  return service
}

function profileId(value: unknown): string {
  if (typeof value !== 'string' || value.length === 0 || value.length > 200) throw new Error('Invalid profile id')
  return value
}

export function registerAuth(): void {
  registerGroup('auth', {
    status: (id) => running().status(profileId(id)),
    login: (id) => running().login(profileId(id)),
    logout: (id) => running().logout(profileId(id)),
    acknowledgeAccountChange: (id) => running().acknowledgeAccountChange(profileId(id))
  })
}
