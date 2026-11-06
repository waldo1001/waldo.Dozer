import type { Account, AccountId, ClaunesApi } from '../../shared/contracts'
import { addAccountServer, listAccountServers, removeAccountServer } from '../mcp/accountServers'
import { createAccountPlugins, type AccountPluginsService } from '../plugins/accountPlugins'
import { cliRunner } from '../platform/cli'
import { paths } from '../platform/paths'
import { getProfileStore } from '../profiles/instance'
import { getLoginShellPath } from '../profiles/loginShell'
import { ProfileError } from '../profiles/store'
import { registerGroup } from './registry'

export interface ExtensionsApiDeps {
  /** The live store lookup; `undefined` for an unknown id. */
  getAccount: (id: string) => Account | undefined
  env?: NodeJS.ProcessEnv
  /** The plugin commands of slice 19c. Tests give a stand-in; the app builds the real one (the bundled `claude`). */
  plugins: AccountPluginsService
}

/** Account ids are ids Claunes made (uuids): a path never comes from the renderer, only an id that names a live account. */
const SAFE_ID = /^[A-Za-z0-9_-]{1,100}$/

/**
 * One live account by id. Only an `AccountId` is accepted and it must belong to a live account, so `~/.claude`
 * (which is no account, decision 65) can never be named and a deleted account is refused.
 */
function accountOf(deps: ExtensionsApiDeps, accountId: unknown): Account {
  if (typeof accountId !== 'string' || !SAFE_ID.test(accountId)) throw new ProfileError('Invalid account id.')
  const account = deps.getAccount(accountId)
  if (!account || account.deletedAt) throw new ProfileError('This account no longer exists.')
  return account
}

const mcpFileOf = (deps: ExtensionsApiDeps, accountId: unknown): string => paths.accountMcpFile(accountOf(deps, accountId).id, deps.env)

/** Types only: the rules on ids, sources and values live in `plugins/accountPlugins.ts`, which every caller goes through. */
function text(value: unknown, what: string): string {
  if (typeof value !== 'string') throw new ProfileError(`Invalid ${what}.`)
  return value
}

/** The handlers of `api.extensions` (slices 19b and 19c), free of Electron so tests can drive them. */
export function createExtensionsApi(deps: ExtensionsApiDeps): ClaunesApi['extensions'] {
  const plugins = deps.plugins
  return {
    mcpServers: async (accountId: AccountId) => listAccountServers(mcpFileOf(deps, accountId)),
    addMcpServer: async (accountId, server) => addAccountServer(mcpFileOf(deps, accountId), server),
    removeMcpServer: async (accountId, name) => removeAccountServer(mcpFileOf(deps, accountId), name),
    plugins: async (accountId) => plugins.plugins(accountOf(deps, accountId)),
    marketplaces: async (accountId) => plugins.marketplaces(accountOf(deps, accountId)),
    addMarketplace: async (accountId, source) => plugins.addMarketplace(accountOf(deps, accountId), text(source, 'marketplace source')),
    availablePlugins: async (accountId) => plugins.available(accountOf(deps, accountId)),
    installPlugin: async (accountId, id, acceptCommandSha256) => {
      const account = accountOf(deps, accountId)
      return plugins.install(account, text(id, 'plugin id'), acceptCommandSha256 === undefined ? undefined : text(acceptCommandSha256, 'confirmation'))
    },
    uninstallPlugin: async (accountId, id) => plugins.uninstall(accountOf(deps, accountId), text(id, 'plugin id')),
    pluginOptions: async (accountId, id) => plugins.options(accountOf(deps, accountId), text(id, 'plugin id')),
    configurePlugin: async (accountId, id, values) => {
      const account = accountOf(deps, accountId)
      if (typeof values !== 'object' || values === null || Array.isArray(values)) throw new ProfileError('Invalid option values.')
      return plugins.configure(account, text(id, 'plugin id'), values)
    }
  }
}

export function registerExtensions(): void {
  registerGroup(
    'extensions',
    createExtensionsApi({
      // Lazy: a corrupt profiles.json must surface as an error on the call, not crash the registration.
      getAccount: (id) => getProfileStore().getAccount(id),
      plugins: createAccountPlugins({ cli: cliRunner, base: process.env, loginShellPath: getLoginShellPath, neutralCwd: paths.pluginCwd() })
    })
  )
}
