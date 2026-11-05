import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react'
import type { Account, AccountStatus, Profile, SessionId, SessionSummary, Space } from '../../../shared/contracts'
import { loginAccountsOf } from '../accounts/labels'
import { needsMeList } from '../../../main/overview/needsMe'
import { api } from '../lib/api'
import { useShell } from '../shell/ShellProvider'
import { useSpaces } from '../spaces/useSpaces'
import { NewSessionDialog } from './NewSessionDialog'
import { startableProfiles } from './profileFilters'
import { QuickSwitcher } from './QuickSwitcher'
import { QuitDialog } from './QuitDialog'
import { matchShortcut } from './shortcuts'
import './overview.css'

export interface OverviewValue {
  summaries: SessionSummary[]
  profiles: Profile[]
  accounts: Account[]
  /** Latest live status per account (plan, email), for the "Profile · account · plan" rows. */
  authByAccount: Record<string, AccountStatus>
  /** Decision 20 order; Cmd+1..9 pick from this. */
  needsMe: SessionSummary[]
  /** Accounts whose login is dead (decision 18); shown in Needs me. */
  loginAccounts: Account[]
  selectedId: SessionId | null
  selectSession(id: SessionId): void
  /** `projectPath` (a space's "+") prefills the folder; the profile preselected is `profileId`, else the folder's remembered one (decision 77). */
  openNewSession(profileId?: string, projectPath?: string): void
  /** Decisions 77, 78: every project folder with its sessions; hidden ones are flagged. */
  spaces: Space[]
  spacesLoaded: boolean
  hideSpace(path: string): Promise<void>
  unhideSpace(path: string): Promise<void>
  /** Decision 88: pins a profile as the space's default (null clears it). */
  setSpaceDefaultProfile(path: string, profileId: string | null): Promise<void>
  /** True when main runs on the dev fake SDK (CLAUNES_FAKE_SDK=1). */
  fakeSdk: boolean
}

const OverviewContext = createContext<OverviewValue | null>(null)

export function useOverview(): OverviewValue {
  const value = useContext(OverviewContext)
  if (!value) throw new Error('useOverview needs an OverviewProvider')
  return value
}

function upsert(list: SessionSummary[], summary: SessionSummary): SessionSummary[] {
  const index = list.findIndex((s) => s.id === summary.id)
  if (index === -1) return [summary, ...list]
  const next = [...list]
  next[index] = summary
  return next
}

type Dialog = { kind: 'switcher' } | { kind: 'new'; profileId?: string; projectPath?: string } | null

/**
 * Slice 08's state and dialogs inside slice 05's ShellProvider: live session summaries, the Needs me order, the keyboard
 * shortcuts (decision 26), the switcher, the new-session dialog and the quit dialog. The selection is the shell route
 * `{ kind: 'session', sessionId }`.
 */
export function OverviewProvider({ children }: { children: React.ReactNode }): React.JSX.Element {
  const { state, select, refresh } = useShell()
  const [summaries, setSummaries] = useState<SessionSummary[]>([])
  const [dialog, setDialog] = useState<Dialog>(null)
  const [fakeSdk, setFakeSdk] = useState(false)
  const { spaces, loaded: spacesLoaded, refresh: refreshSpaces, hide: hideSpace, unhide: unhideSpace, setDefaultProfile: setSpaceDefaultProfile } = useSpaces()

  const selectSession = useCallback((sessionId: SessionId) => {
    select({ kind: 'session', sessionId })
    setDialog(null)
  }, [select])

  useEffect(() => {
    // Events that arrive before the first list() answers are newer than the list: keep them.
    const fresh = new Map<SessionId, SessionSummary>()
    let loaded = false
    const offSummary = api.on('session:summary', (summary) => {
      if (!loaded) fresh.set(summary.id, summary)
      setSummaries((current) => upsert(current, summary))
    })
    const offSelect = api.on('app:select-session', ({ sessionId }) => selectSession(sessionId))
    void api.sessions.list().then((list) => {
      loaded = true
      setSummaries([...fresh.values(), ...list.filter((s) => !fresh.has(s.id))])
    })
    void api.diagnostics.get().then((d) => setFakeSdk(d.fakeSdk === true))
    return () => {
      offSummary()
      offSelect()
    }
  }, [selectSession])

  const profiles = useMemo(() => state.profiles.filter((p) => p.deletedAt === null), [state.profiles])
  const needsMe = useMemo(() => needsMeList(summaries), [summaries])
  const accounts = state.accounts
  const authByAccount = state.authByAccount
  const loginAccounts = useMemo(() => loginAccountsOf(accounts, authByAccount), [accounts, authByAccount])
  const selectedId = state.route.kind === 'session' ? String(state.route['sessionId']) : null

  const openNewSession = useCallback(
    (profileId?: string, projectPath?: string) => {
      void refresh()
      refreshSpaces()
      setDialog({ kind: 'new', profileId, projectPath })
    },
    [refresh, refreshSpaces]
  )

  useEffect(() => {
    const onKey = (event: KeyboardEvent): void => {
      const action = matchShortcut(event)
      if (!action) return
      event.preventDefault()
      switch (action.type) {
        case 'needs-me': {
          const target = needsMe[action.index]
          if (target) selectSession(target.id)
          break
        }
        case 'switcher':
          setDialog((current) => (current?.kind === 'switcher' ? null : { kind: 'switcher' }))
          break
        case 'new-session':
          openNewSession()
          break
        case 'stop': {
          const open = summaries.find((s) => s.id === selectedId)
          if (open && (open.status === 'working' || open.status === 'waiting')) void api.sessions.stop(open.id).catch(() => undefined)
          break
        }
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [needsMe, summaries, selectedId, selectSession, openNewSession])

  const remembered = useMemo(() => Object.fromEntries(spaces.map((s) => [s.path, s.lastProfileId])), [spaces])
  const pinned = useMemo(() => Object.fromEntries(spaces.map((s) => [s.path, s.defaultProfileId])), [spaces])

  const value = useMemo<OverviewValue>(
    () => ({ summaries, profiles, accounts, authByAccount, needsMe, loginAccounts, selectedId, selectSession, openNewSession, spaces, spacesLoaded, hideSpace, unhideSpace, setSpaceDefaultProfile, fakeSdk }),
    [summaries, profiles, accounts, authByAccount, needsMe, loginAccounts, selectedId, selectSession, openNewSession, spaces, spacesLoaded, hideSpace, unhideSpace, setSpaceDefaultProfile, fakeSdk]
  )
  return (
    <OverviewContext.Provider value={value}>
      {children}
      {dialog?.kind === 'switcher' && <QuickSwitcher sessions={summaries} profiles={profiles} accounts={accounts} authByAccount={authByAccount} onSelect={selectSession} onClose={() => setDialog(null)} />}
      {dialog?.kind === 'new' && <NewSessionDialog profiles={startableProfiles(profiles, accounts)} accounts={accounts} authByAccount={authByAccount} initialProfileId={dialog.profileId} initialProjectPath={dialog.projectPath} rememberedProfiles={remembered} pinnedProfiles={pinned} onStarted={(summary) => { selectSession(summary.id); refreshSpaces() }} onClose={() => setDialog(null)} />}
      <QuitDialog />
    </OverviewContext.Provider>
  )
}
