import type { AccountId, ClaunesApi, McpServerOption } from '../../shared/contracts'
import type { AuthService } from '../auth/service'
import { validateLoginCode } from '../auth/login'
import { deleteAccount } from './delete'
import { ProfileError, type ProfileStore } from './store'

export interface AccountsApiDeps {
  store: ProfileStore
  /** The running auth service; throws before it has started. */
  auth: () => Pick<AuthService, 'status' | 'login' | 'cancelLogin' | 'submitLoginCode' | 'logout' | 'acknowledgeAccountChange'>
  /** True while a session of the account works or waits (`sessions/busy.ts`). */
  isBusy: (accountId: AccountId) => boolean
  trash: (path: string) => Promise<void>
  mcpServers: () => McpServerOption[]
  env?: NodeJS.ProcessEnv
}

const parseId = (value: unknown): string => {
  if (typeof value !== 'string' || value.length === 0 || value.length > 200) throw new ProfileError('Invalid account id.')
  return value
}

/** The renderer is untrusted: only the label is taken from the input. */
function parseLabel(input: unknown): string {
  if (typeof input !== 'object' || input === null || Array.isArray(input)) throw new ProfileError('Invalid account data.')
  const label = (input as Record<string, unknown>)['label']
  if (typeof label !== 'string') throw new ProfileError('The account "label" must be text.')
  return label
}

/** The handlers of `api.accounts` (decision 62), free of Electron so tests can drive them. */
export function createAccountsApi(deps: AccountsApiDeps): ClaunesApi['accounts'] {
  const { store } = deps
  return {
    list: async () => store.listAccounts(),
    create: async (input) => store.createAccount({ label: parseLabel(input) }),
    update: async (id, changes) => store.updateAccount(parseId(id), { label: parseLabel(changes) }),
    delete: async (id) => deleteAccount(parseId(id), { store, isBusy: deps.isBusy, trash: deps.trash, env: deps.env }),
    status: async (id) => deps.auth().status(parseId(id)),
    login: async (id) => deps.auth().login(parseId(id)),
    cancelLogin: async (id) => deps.auth().cancelLogin(parseId(id)),
    submitLoginCode: async (id, code) => deps.auth().submitLoginCode(parseId(id), validateLoginCode(code)),
    logout: async (id) => deps.auth().logout(parseId(id)),
    acknowledgeAccountChange: async (id) => deps.auth().acknowledgeAccountChange(parseId(id)),
    mcpServers: async () => deps.mcpServers()
  }
}
