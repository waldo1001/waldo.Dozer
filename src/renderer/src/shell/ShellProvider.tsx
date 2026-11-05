import { createContext, useCallback, useContext, useEffect, useMemo, useReducer, useRef, useState } from 'react'
import type { AccountStatus, Profile, ProfileId } from '../../../shared/contracts'
import { isSourceOnly } from '../../../shared/sourceOnly'
import { api } from '../lib/api'
import type { ProfileFormValues } from '../profiles/validation'
import { friendlyError } from './errors'
import { initialShellState, shellReducer, type Route, type ShellState } from './store'

export interface ShellContextValue {
  state: ShellState
  select(route: Route): void
  /** Reloads the profile list (after create, update, delete, or a pushed auth change). */
  refresh(): Promise<void>
  /** Runs `claude auth status` for one profile and stores the result. Throws with a readable message. */
  checkNow(profileId: ProfileId): Promise<AccountStatus>
  profileById(id: ProfileId): Profile | undefined
  creating: boolean
  /** Decision 60 (add-only): form values the "New profile" sheet opens with, or null for the empty form. */
  createPrefill: ProfileFormValues | null
  /** Opens the "New profile" sheet, optionally prefilled (the first-profile onboarding card). */
  openCreate(prefill?: ProfileFormValues): void
  closeCreate(): void
}

const ShellContext = createContext<ShellContextValue | null>(null)

export function useShell(): ShellContextValue {
  const value = useContext(ShellContext)
  if (!value) throw new Error('useShell needs a ShellProvider')
  return value
}

/** Holds the profile list and the latest account status per profile; everything re-renders from events, no polling (spec behaviour 3). */
export function ShellProvider({ children }: { children: React.ReactNode }): React.JSX.Element {
  const [state, dispatch] = useReducer(shellReducer, initialShellState)
  const [creating, setCreating] = useState(false)
  const [createPrefill, setCreatePrefill] = useState<ProfileFormValues | null>(null)
  const refreshTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  const selectedOnce = useRef(false)

  const refresh = useCallback(async () => {
    try {
      dispatch({ type: 'profilesLoaded', profiles: await api.profiles.list() })
    } catch (error) {
      dispatch({ type: 'loadFailed', message: friendlyError(error) })
    }
  }, [])

  useEffect(() => {
    void refresh()
  }, [refresh])

  // Auth results are persisted on the profile before the event is sent, so one coalesced reload picks up email, state and
  // the pending account change for every profile that changed in a burst (the monitor checks all of them at start).
  useEffect(() => {
    const off = api.on('profile:auth', ({ profileId, status }) => {
      dispatch({ type: 'authUpdated', profileId, status })
      clearTimeout(refreshTimer.current)
      refreshTimer.current = setTimeout(() => void refresh(), 150)
    })
    return () => {
      off()
      clearTimeout(refreshTimer.current)
    }
  }, [refresh])

  // Behaviour 1: with nothing but the default profile, open it, so the explanation and the call to action are in view.
  useEffect(() => {
    if (!state.loaded || selectedOnce.current) return
    selectedOnce.current = true
    const only = state.profiles.length === 1 ? state.profiles[0] : undefined
    // Decision 60: a source-only profile alone is not opened; the home view offers to create the first real profile.
    if (only && !isSourceOnly(only) && state.route.kind === 'home') dispatch({ type: 'select', route: { kind: 'profile', profileId: only.id } })
  }, [state.loaded, state.profiles, state.route.kind])

  const checkNow = useCallback(async (profileId: ProfileId) => {
    try {
      const status = await api.auth.status(profileId)
      dispatch({ type: 'authUpdated', profileId, status })
      return status
    } catch (error) {
      throw new Error(friendlyError(error))
    }
  }, [])

  const value = useMemo<ShellContextValue>(
    () => ({
      state,
      select: (route) => dispatch({ type: 'select', route }),
      refresh,
      checkNow,
      profileById: (id) => state.profiles.find((p) => p.id === id),
      creating,
      createPrefill,
      openCreate: (prefill) => {
        setCreatePrefill(prefill ?? null)
        setCreating(true)
      },
      closeCreate: () => {
        setCreating(false)
        setCreatePrefill(null)
      }
    }),
    [state, refresh, checkNow, creating, createPrefill]
  )
  return <ShellContext.Provider value={value}>{children}</ShellContext.Provider>
}
