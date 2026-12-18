import { createAccountsApi } from '../profiles/accountsApi'
import { listMcpServers } from '../mcp/servers'
import { getProfileStore } from '../profiles/instance'
import { moveToTrash } from '../profiles/trash'
import { isAccountBusy } from '../sessions/busy'
import { currentLegacy } from '../platform/startMove'
import { getAuthService } from './auth'
import { registerGroup } from './registry'

function runningAuth() {
  const auth = getAuthService()
  if (!auth) throw new Error('Auth service is not running yet')
  return auth
}

export function registerAccounts(): void {
  // Lazy: a corrupt profiles.json must surface as an error on the call, not crash the registration.
  registerGroup(
    'accounts',
    createAccountsApi({
      get store() {
        return getProfileStore()
      },
      auth: runningAuth,
      isBusy: isAccountBusy,
      trash: moveToTrash,
      mcpServers: () => listMcpServers(),
      legacy: currentLegacy()
    })
  )
}
