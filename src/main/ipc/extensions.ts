import type { Account, AccountId, ClaunesApi } from '../../shared/contracts'
import { addAccountServer, listAccountServers, removeAccountServer } from '../mcp/accountServers'
import { paths } from '../platform/paths'
import { getProfileStore } from '../profiles/instance'
import { ProfileError } from '../profiles/store'
import { registerGroup } from './registry'

export interface ExtensionsApiDeps {
  /** The live store lookup; `undefined` for an unknown id. */
  getAccount: (id: string) => Account | undefined
  env?: NodeJS.ProcessEnv
}

/** Account ids are ids Claunes made (uuids): a path never comes from the renderer, only an id that names a live account. */
const SAFE_ID = /^[A-Za-z0-9_-]{1,100}$/

/**
 * The file of one account. Only an `AccountId` is accepted and it must belong to a live account, so `~/.claude`
 * (which is no account, decision 65) can never be named and a deleted account is refused.
 */
function mcpFileOf(deps: ExtensionsApiDeps, accountId: unknown): string {
  if (typeof accountId !== 'string' || !SAFE_ID.test(accountId)) throw new ProfileError('Invalid account id.')
  const account = deps.getAccount(accountId)
  if (!account || account.deletedAt) throw new ProfileError('This account no longer exists.')
  return paths.accountMcpFile(account.id, deps.env)
}

/** The handlers of `api.extensions` (slice 19b), free of Electron so tests can drive them. */
export function createExtensionsApi(deps: ExtensionsApiDeps): ClaunesApi['extensions'] {
  return {
    mcpServers: async (accountId: AccountId) => listAccountServers(mcpFileOf(deps, accountId)),
    addMcpServer: async (accountId, server) => addAccountServer(mcpFileOf(deps, accountId), server),
    removeMcpServer: async (accountId, name) => removeAccountServer(mcpFileOf(deps, accountId), name)
  }
}

export function registerExtensions(): void {
  registerGroup(
    'extensions',
    createExtensionsApi({
      // Lazy: a corrupt profiles.json must surface as an error on the call, not crash the registration.
      getAccount: (id) => getProfileStore().getAccount(id)
    })
  )
}
