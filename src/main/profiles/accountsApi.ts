import { ACCOUNT_PROVIDERS, type AccountId, type AccountProvider, type DozerApi, type McpServerOption } from '../../shared/contracts'
import type { AuthService } from '../auth/service'
import { validateLoginCode } from '../auth/login'
import { labelFor, normalizeBaseUrl, validateLocalEndpoint } from '../local/endpoint'
import { LOCAL_COMPACT_ENV } from '../local/env'
import { listLocalModels, type OllamaDeps } from '../local/ollamaApi'
import { deleteAccount } from './delete'
import type { LegacyOption } from '../platform/legacyPath'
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
  /** Slice 190e (P1): the old and the new data folder, so an account that still stores `~/.claunes/...` is deleted where its folder really is. */
  legacy?: LegacyOption
  /** Slice 186a: the calls to the Ollama server; tests give a short timeout. Defaults to the real `fetch` with 5 seconds. */
  ollama?: OllamaDeps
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

function objectOf(input: unknown): Record<string, unknown> {
  if (typeof input !== 'object' || input === null || Array.isArray(input)) throw new ProfileError('Invalid account data.')
  return input as Record<string, unknown>
}

function textOf(value: unknown, name: string): string {
  if (typeof value !== 'string') throw new ProfileError(`The "${name}" must be text.`)
  return value
}

/** Slice 186a (B3): the address and token of a request to a local model server. The renderer is untrusted. */
function parseServer(input: unknown): { baseUrl: string; token: string } {
  const o = objectOf(input)
  return { baseUrl: textOf(o['baseUrl'], 'address'), token: textOf(o['token'], 'token') }
}

/** The handlers of `api.accounts` (decision 62), free of Electron so tests can drive them. */
export function createAccountsApi(deps: AccountsApiDeps): DozerApi['accounts'] {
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
    setAllowedFrom: async (id, fromId, on) => store.setAllowedFrom(parseId(id), parseId(fromId), parseBoolean(on)),
    removeAlwaysAllowedTool: async (id, toolName) => {
      if (typeof toolName !== 'string') throw new ProfileError('Invalid tool name')
      return store.removeAlwaysAllowedTool(parseId(id), toolName)
    },
    delete: async (id) => deleteAccount(parseId(id), { store, isBusy: deps.isBusy, trash: deps.trash, env: deps.env, ...(deps.legacy ? { legacy: deps.legacy } : {}) }),
    status: async (id) => deps.auth().status(parseId(id)),
    login: async (id) => deps.auth().login(parseId(id)),
    loginWithCode: async (id) => deps.auth().login(parseId(id), { method: 'device-code' }),
    cancelLogin: async (id) => deps.auth().cancelLogin(parseId(id)),
    submitLoginCode: async (id, code) => deps.auth().submitLoginCode(parseId(id), validateLoginCode(code)),
    logout: async (id) => deps.auth().logout(parseId(id)),
    acknowledgeAccountChange: async (id) => deps.auth().acknowledgeAccountChange(parseId(id)),
    mcpServers: async () => deps.mcpServers(),
    localModels: async (input) => listLocalModels(parseServer(input), deps.ollama),
    createLocal: async (input) => {
      const o = objectOf(input)
      const { baseUrl: typed, token } = parseServer(input)
      const baseUrl = normalizeBaseUrl(typed)
      const contextWindow = o['contextWindow']
      if (typeof contextWindow !== 'number') throw new ProfileError('The context window must be a number.')
      const names = o['models']
      if (!Array.isArray(names) || names.length < 1 || names.length > 20 || names.some((n) => typeof n !== 'string')) throw new ProfileError('Pick 1 to 20 models.')
      const wanted = [...new Set(names as string[])]
      validateLocalEndpoint({ baseUrl, model: wanted[0]!, token, contextWindow }) // before any request: a bad token or window never reaches the server
      const listed = await listLocalModels({ baseUrl, token }, deps.ollama)
      if (!listed.ok) throw new ProfileError(listed.message)
      for (const name of wanted) {
        if (!listed.models.some((m) => m.name === name && m.tools)) throw new ProfileError(`This server has no model called ${name} with tool support.`)
      }
      const taken = store.listAccounts().map((a) => a.label)
      const inputs = wanted.map((model) => {
        const label = labelFor(model, listed.host, taken)
        taken.push(label)
        return { label, provider: 'local' as const, local: { baseUrl, model, token, contextWindow } }
      })
      return store.createAccounts(inputs)
    },
    updateLocal: async (id, changes) => {
      const accountId = parseId(id)
      const o = objectOf(changes)
      if ('model' in o) throw new ProfileError('The model of a local account cannot change; add a new account.')
      const local: { baseUrl?: string; token?: string; contextWindow?: number } = {}
      if (o['baseUrl'] !== undefined) local.baseUrl = textOf(o['baseUrl'], 'address')
      if (o['token'] !== undefined) local.token = textOf(o['token'], 'token')
      if (o['contextWindow'] !== undefined) {
        if (typeof o['contextWindow'] !== 'number') throw new ProfileError('The context window must be a number.')
        local.contextWindow = o['contextWindow']
      }
      store.updateAccount(accountId, { local })
      try {
        await deps.auth().status(accountId) // B5: one check with the new values; it records the result on the account
      } catch {
        // the check's own failure is not the save's: the account keeps its previous state
      }
      return store.getAccount(accountId)!
    },
    localCompact: async () => LOCAL_COMPACT_ENV !== null
  }
}
