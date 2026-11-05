import type { Profile, ProfileId } from '../../shared/contracts'
import { paths } from '../platform/paths'

/**
 * TODO(slice 02): replace with `new ProfileStore().get(id)`. Until slice 02 lands this knows only the adopted
 * default profile (decision 10), so the session manager can run against the real `~/.claude` (decision 41).
 */
export function getProfile(id: ProfileId): Profile {
  if (id !== 'default') throw new Error(`Unknown profile ${id}`)
  return {
    id: 'default',
    name: 'Dynex',
    color: '#d97757',
    icon: 'D',
    configDir: paths.defaultClaudeDir(),
    isDefault: true,
    shareFromId: null,
    sharedItems: [],
    defaultModel: null,
    defaultPermissionMode: 'default',
    telemetryEnabled: false,
    lastAccountEmail: null,
    lastAuthState: 'unknown',
    lastAuthCheckedAt: null,
    createdAt: new Date(0).toISOString(),
    deletedAt: null
  }
}
