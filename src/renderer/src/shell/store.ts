import type { Account, AccountId, AccountStatus, AuthState, Profile } from '../../../shared/contracts'

/**
 * Where the detail area points. Add-only: slice 08 and later add their own kinds (a session, the archive).
 * Slice 14c adds `account`.
 */
export type Route =
  | { kind: 'home' }
  | { kind: 'profile'; profileId: string }
  | { kind: 'account'; accountId: AccountId }
  | { kind: 'settings' }
  | { kind: string; [key: string]: unknown }

export interface ShellState {
  /** Live accounts (decision 62): one Claude login each. */
  accounts: Account[]
  /** Live profiles, each attached to one account. */
  profiles: Profile[]
  /** Latest `AccountStatus` per account, from `account:auth` events and explicit checks. */
  authByAccount: Record<AccountId, AccountStatus>
  loaded: boolean
  /** Message of the last failed load, cleared by the next successful one. */
  error: string | null
  route: Route
}

export type ShellAction =
  | { type: 'loaded'; accounts: Account[]; profiles: Profile[] }
  | { type: 'loadFailed'; message: string }
  | { type: 'authUpdated'; accountId: AccountId; status: AccountStatus }
  | { type: 'select'; route: Route }

export const initialShellState: ShellState = { accounts: [], profiles: [], authByAccount: {}, loaded: false, error: null, route: { kind: 'home' } }

export function shellReducer(state: ShellState, action: ShellAction): ShellState {
  switch (action.type) {
    case 'loaded': {
      const accounts = action.accounts.filter((a) => a.deletedAt === null)
      const profiles = action.profiles.filter((p) => p.deletedAt === null)
      const accountIds = new Set(accounts.map((a) => a.id))
      const profileIds = new Set(profiles.map((p) => p.id))
      const authByAccount = Object.fromEntries(Object.entries(state.authByAccount).filter(([id]) => accountIds.has(id)))
      const { route } = state
      const gone =
        (route.kind === 'profile' && !profileIds.has(String(route['profileId']))) || (route.kind === 'account' && !accountIds.has(String(route['accountId'])))
      return { ...state, accounts, profiles, authByAccount, loaded: true, error: null, route: gone ? ({ kind: 'home' } as Route) : route }
    }
    case 'loadFailed':
      return { ...state, error: action.message }
    case 'authUpdated': {
      if (!state.accounts.some((a) => a.id === action.accountId)) return state
      return { ...state, authByAccount: { ...state.authByAccount, [action.accountId]: action.status } }
    }
    case 'select':
      return { ...state, route: action.route }
  }
}

/** The live status when there is one, otherwise what the account stored at the last check. */
export function authStateOf(account: Pick<Account, 'id' | 'lastAuthState'>, authByAccount: Record<AccountId, AccountStatus>): AuthState {
  return authByAccount[account.id]?.state ?? account.lastAuthState
}

const byText = (a: string, b: string): number => a.localeCompare(b, undefined, { sensitivity: 'base' })

export function sortedProfiles(profiles: Profile[]): Profile[] {
  return [...profiles].sort((a, b) => byText(a.name, b.name))
}

export function sortedAccounts(accounts: Account[]): Account[] {
  return [...accounts].sort((a, b) => byText(a.label, b.label))
}
