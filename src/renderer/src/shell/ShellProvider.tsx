import { createContext, useCallback, useContext, useEffect, useMemo, useReducer, useRef, useState } from 'react'
import type { Account, AccountId, AccountStatus, Profile } from '../../../shared/contracts'
import { api } from '../lib/api'
import type { ProfileFormValues } from '../profiles/validation'
import { friendlyError } from './errors'
import { SECTIONS_STORAGE_KEY, parseCollapsed, serializeCollapsed, toggleSection as toggleIn, type SidebarSectionId } from './sidebarSections'
import { initialShellState, shellReducer, type Route, type SessionFilter, type ShellState } from './store'

/** What the "Add account" sheet does once the account exists. */
export interface AddAccountOptions {
  /** Open the login sheet for the new account straight away (the onboarding flow). */
  thenLogin?: boolean
}

export interface ShellContextValue {
  state: ShellState
  select(route: Route): void
  /** Reloads accounts and profiles (after create, update, delete, or a pushed auth change). */
  refresh(): Promise<void>
  /** Runs `claude auth status` for one account and stores the result. Throws with a readable message. */
  checkNow(accountId: AccountId): Promise<AccountStatus>
  profileById(id: string): Profile | undefined
  accountById(id: AccountId | null | undefined): Account | undefined
  creating: boolean
  /** Form values the "New profile" sheet opens with, or null for the empty form (the first-profile onboarding card). */
  createPrefill: ProfileFormValues | null
  /** Opens the "New profile" sheet, optionally prefilled. */
  openCreate(prefill?: ProfileFormValues): void
  closeCreate(): void
  /** The account whose login sheet is open, or null. One sheet for the whole app (account screen, Needs me, onboarding). */
  loginFor: AccountId | null
  openLogin(accountId: AccountId): void
  closeLogin(): void
  /** The "Add account" sheet. */
  addAccount: AddAccountOptions | null
  openAddAccount(options?: AddAccountOptions): void
  closeAddAccount(): void
  /** Narrows Spaces to the open sessions of an account or profile; null shows everything (slice 23). */
  filterSessions(filter: SessionFilter | null): void
  /** Sidebar sections that are folded; remembered across restarts in localStorage (P2). */
  collapsedSections: ReadonlySet<SidebarSectionId>
  toggleSection(id: SidebarSectionId): void
  /** No-op when already expanded. */
  expandSection(id: SidebarSectionId): void
}

function readCollapsed(): Set<SidebarSectionId> {
  try {
    return parseCollapsed(localStorage.getItem(SECTIONS_STORAGE_KEY))
  } catch {
    return new Set()
  }
}

const ShellContext = createContext<ShellContextValue | null>(null)

export function useShell(): ShellContextValue {
  const value = useContext(ShellContext)
  if (!value) throw new Error('useShell needs a ShellProvider')
  return value
}

/** Holds the account and profile lists and the latest status per account; everything re-renders from events, no polling. */
export function ShellProvider({ children }: { children: React.ReactNode }): React.JSX.Element {
  const [state, dispatch] = useReducer(shellReducer, initialShellState)
  const [creating, setCreating] = useState(false)
  const [createPrefill, setCreatePrefill] = useState<ProfileFormValues | null>(null)
  const [loginFor, setLoginFor] = useState<AccountId | null>(null)
  const [addAccount, setAddAccount] = useState<AddAccountOptions | null>(null)
  const [collapsedSections, setCollapsedSections] = useState<ReadonlySet<SidebarSectionId>>(readCollapsed)
  const refreshTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  const asked = useRef(new Set<AccountId>())

  const refresh = useCallback(async () => {
    try {
      const [accounts, profiles] = await Promise.all([api.accounts.list(), api.profiles.list()])
      dispatch({ type: 'loaded', accounts, profiles })
    } catch (error) {
      dispatch({ type: 'loadFailed', message: friendlyError(error) })
    }
  }, [])

  useEffect(() => {
    void refresh()
  }, [refresh])

  // Auth results are persisted on the account before the event is sent, so one coalesced reload picks up email, state and
  // the pending account change for every account that changed in a burst (the monitor checks all of them at start).
  useEffect(() => {
    const off = api.on('account:auth', ({ accountId, status }) => {
      dispatch({ type: 'authUpdated', accountId, status })
      clearTimeout(refreshTimer.current)
      refreshTimer.current = setTimeout(() => void refresh(), 150)
    })
    return () => {
      off()
      clearTimeout(refreshTimer.current)
    }
  }, [refresh])

  // The plan is not stored, only the live status carries it. The events of the start-up check may have gone by before this
  // window listened, so ask once for each account that is known to be logged in (no CLI call for the others).
  useEffect(() => {
    for (const account of state.accounts) {
      if (account.lastAuthState !== 'logged_in' || state.authByAccount[account.id] || asked.current.has(account.id)) continue
      asked.current.add(account.id)
      void api.accounts
        .status(account.id)
        .then((status) => dispatch({ type: 'authUpdated', accountId: account.id, status }))
        .catch(() => undefined)
    }
  }, [state.accounts, state.authByAccount])

  useEffect(() => {
    try {
      localStorage.setItem(SECTIONS_STORAGE_KEY, serializeCollapsed(collapsedSections))
    } catch {
      // Storage unavailable: the fold is just not remembered.
    }
  }, [collapsedSections])

  const checkNow = useCallback(async (accountId: AccountId) => {
    try {
      const status = await api.accounts.status(accountId)
      dispatch({ type: 'authUpdated', accountId, status })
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
      accountById: (id) => (id ? state.accounts.find((a) => a.id === id) : undefined),
      creating,
      createPrefill,
      openCreate: (prefill) => {
        setCreatePrefill(prefill ?? null)
        setCreating(true)
      },
      closeCreate: () => {
        setCreating(false)
        setCreatePrefill(null)
      },
      loginFor,
      openLogin: setLoginFor,
      closeLogin: () => setLoginFor(null),
      addAccount,
      openAddAccount: (options) => setAddAccount(options ?? {}),
      closeAddAccount: () => setAddAccount(null),
      filterSessions: (filter) => dispatch({ type: 'filterSessions', filter }),
      collapsedSections,
      toggleSection: (id) => setCollapsedSections((current) => toggleIn(current, id)),
      expandSection: (id) => setCollapsedSections((current) => (current.has(id) ? toggleIn(current, id) : current))
    }),
    [state, refresh, checkNow, creating, createPrefill, loginFor, addAccount, collapsedSections]
  )
  return <ShellContext.Provider value={value}>{children}</ShellContext.Provider>
}
