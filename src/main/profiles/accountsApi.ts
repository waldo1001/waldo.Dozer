import { ACCOUNT_PROVIDERS, type AccountId, type AccountProvider, type ClaunesApi, type McpServerOption } from '../../shared/contracts'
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

/** The renderer is untrusted: only the label (and, for a new account, the type) is taken from the input. */
function parseLabel(input: unknown): string {
  if (typeof input !== 'object' || input === null || Array.isArray(input)) throw new ProfileError('Invalid account data.')
  const label = (input as Record<string, unknown>)['label']
  if (typeof label !== 'string') throw new ProfileError('The account "label" must be text.')
  return label
}

/** Slice 100 (B2): the switch is a boolean; anything else is refused. */
function parseBoolean(value: unknown): boolean {
  if (typeof value !== 'boolean') throw new ProfileError('Invalid value')
  return value
}

/** Slice 66, 70: the type of a new account. Absent means Claude; anything but a known type is refused. */
function parseProvider(input: unknown): AccountProvider | undefined {
  const provider = (input as Record<string, unknown>)['provider']
  if (provider === undefined) return undefined
  if (typeof provider !== 'string' || !(ACCOUNT_PROVIDERS as readonly string[]).includes(provider)) throw new ProfileError('Unknown account type.')
  return provider as AccountProvider
}

/** The handlers of `api.accounts` (decision 62), free of Electron so tests can drive them. */
export function createAccountsApi(deps: AccountsApiDeps): ClaunesApi['accounts'] {
  const { store } = deps
  return {
    list: async () => store.listAccounts(),
    create: async (input) => {
      const label = parseLabel(input)
      const provider = parseProvider(input)
      return store.createAccount({ label, ...(provider ? { provider } : {}) })
    },
    update: async (id, changes) => store.updateAccount(parseId(id), { label: parseLabel(changes) }),
    setNestWithoutAsking: async (id, on) => store.updateAccount(parseId(id), { nestWithoutAsking: parseBoolean(on) }),
    removeAlwaysAllowedTool: async (id, toolName) => {
      if (typeof toolName !== 'string') throw new ProfileError('Invalid tool name')
      return store.removeAlwaysAllowedTool(parseId(id), toolName)
    },
    delete: async (id) => deleteAccount(parseId(id), { store, isBusy: deps.isBusy, trash: deps.trash, env: deps.env }),
    status: async (id) => deps.auth().status(parseId(id)),
    login: async (id) => deps.auth().login(parseId(id)),
    loginWithCode: async (id) => deps.auth().login(parseId(id), { method: 'device-code' }),
    cancelLogin: async (id) => deps.auth().cancelLogin(parseId(id)),
    submitLoginCode: async (id, code) => deps.auth().submitLoginCode(parseId(id), validateLoginCode(code)),
    logout: async (id) => deps.auth().logout(parseId(id)),
    acknowledgeAccountChange: async (id) => deps.auth().acknowledgeAccountChange(parseId(id)),
    mcpServers: async () => deps.mcpServers()
  }
}
