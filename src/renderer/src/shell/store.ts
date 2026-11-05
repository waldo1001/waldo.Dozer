import type { AccountStatus, AuthState, Profile, ProfileId } from '../../../shared/contracts'

/**
 * Where the detail area points. Add-only: slice 08 and later add their own kinds (a session, the archive).
 */
export type Route = { kind: 'home' } | { kind: 'profile'; profileId: ProfileId } | { kind: 'settings' } | { kind: string; [key: string]: unknown }

export interface ShellState {
  profiles: Profile[]
  /** Latest `AccountStatus` per profile, from `profile:auth` events and explicit checks. */
  authByProfile: Record<ProfileId, AccountStatus>
  loaded: boolean
  /** Message of the last failed profile load, cleared by the next successful one. */
  error: string | null
  route: Route
}

export type ShellAction =
  | { type: 'profilesLoaded'; profiles: Profile[] }
  | { type: 'loadFailed'; message: string }
  | { type: 'authUpdated'; profileId: ProfileId; status: AccountStatus }
  | { type: 'select'; route: Route }

export const initialShellState: ShellState = { profiles: [], authByProfile: {}, loaded: false, error: null, route: { kind: 'home' } }

export function shellReducer(state: ShellState, action: ShellAction): ShellState {
  switch (action.type) {
    case 'profilesLoaded': {
      const ids = new Set(action.profiles.map((p) => p.id))
      const authByProfile = Object.fromEntries(Object.entries(state.authByProfile).filter(([id]) => ids.has(id)))
      const route = state.route.kind === 'profile' && !ids.has(String(state.route['profileId'])) ? ({ kind: 'home' } as Route) : state.route
      return { ...state, profiles: action.profiles, authByProfile, loaded: true, error: null, route }
    }
    case 'loadFailed':
      return { ...state, error: action.message }
    case 'authUpdated': {
      if (!state.profiles.some((p) => p.id === action.profileId)) return state
      return { ...state, authByProfile: { ...state.authByProfile, [action.profileId]: action.status } }
    }
    case 'select':
      return { ...state, route: action.route }
  }
}

/** The live status when there is one, otherwise what the profile stored at the last check. */
export function authStateOf(profile: Profile, authByProfile: Record<ProfileId, AccountStatus>): AuthState {
  return authByProfile[profile.id]?.state ?? profile.lastAuthState
}

/** The default profile first, then by name. */
export function sortedProfiles(profiles: Profile[]): Profile[] {
  return [...profiles].sort((a, b) => Number(b.isDefault) - Number(a.isDefault) || a.name.localeCompare(b.name))
}
