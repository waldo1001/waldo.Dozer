import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react'
import type { Account, AccountId, AccountStatus, Profile, SessionId, SessionSummary, Space } from '../../../shared/contracts'
import type { RemoteOpenGroup } from '../../../shared/remote'
import { AssistantAccountDialog } from '../assistant/AssistantAccountDialog'
import { finishOpen, openAssistantFlow } from '../assistant/model'
import { draftStore } from '../chat/drafts'
import { NewChatDialog } from '../chats/NewChatDialog'
import { loginAccountsOf } from '../accounts/labels'
import { lastNonBrainRoute, toggleBrainRoute } from '../brain/route'
import type { Route } from '../shell/store'
import { needsMeList } from '../../../main/overview/needsMe'
import { api } from '../lib/api'
import { useShell } from '../shell/ShellProvider'
import { droppedByTrash } from '../spaces/deleteModel'
import { useSpaces } from '../spaces/useSpaces'
import { NewSessionDialog } from './NewSessionDialog'
import { isListedSession, startOverviewLoad } from './overviewLoad'
import { needsMeEntries, openRemoteRow, type ListEntry } from '../remote/inlineModel'
import { useRemote } from '../remote/useRemote'
import { useRemoteGroups } from '../remote/useRemoteGroups'
import { startableProfiles } from './profileFilters'
import { QuickSwitcher } from './QuickSwitcher'
import { QuitDialog } from './QuitDialog'
import { TaskbarBadge } from './TaskbarBadge'
import { matchShortcut } from './shortcuts'
import { SPACES_FILTER_FOCUS_EVENT } from '../spaces/quickPick'
import './overview.css'

export interface OverviewValue {
  summaries: SessionSummary[]
  profiles: Profile[]
  accounts: Account[]
  /** Latest live status per account (plan, email), for the "Profile · account · plan" rows. */
  authByAccount: Record<string, AccountStatus>
  /** Decision 20 order of the window's own sessions. */
  needsMe: SessionSummary[]
  /** Slice 128b (decision 1505): the needs-you rows of the window's own list and of every open Remote group, in the NEEDS ME order; Cmd+1..9 pick from this. */
  needsMeRows: ListEntry[]
  /** Slice 128b: the groups of `remote.open()` (the other Macs, and This Mac while attached); null until the first answer. */
  remoteGroups: RemoteOpenGroup[] | null
  /** Slice 128b (decisions 1505, 1509): opens a session of any side in this window, without switching. `hostId` null is This Mac. */
  openRemoteSession(hostId: string | null, sessionId: SessionId): void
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
  /** Slice 90: takes a hidden space out of Dozer (nothing on disk changes). Rejects with main's reason. */
  removeSpace(path: string): Promise<void>
  /** Slice 90: moves a hidden space and its history to the Trash; its sessions leave the list at once. */
  trashSpace(path: string): Promise<{ failedHistoryFiles: number }>
  /** Decision 88: pins a profile as the space's default (null clears it). */
  setSpaceDefaultProfile(path: string, profileId: string | null): Promise<void>
  /** Slice 102: adds or removes a space from the favorites. */
  setSpaceFavorite(path: string, favorite: boolean): Promise<void>
  /** Slice 45b (B11): `<DOZER_HOME>/chat-cwd` (real path), asked of main once; '' when that failed. `isChatPath` is the only test for "is a chat". */
  chatFolder: string
  /** Slice 45b (B12, B13): opens the New chat dialog; `accountId` is preselected when that account is live. */
  openNewChat(accountId?: AccountId): void
  /** Slice 152e (E3): selects the open Dozer Assistant chat or starts one (a dialog asks for the account the first time); `firstMessage` is sent, or put in the message box while the chat is busy. Never rejects. */
  openAssistant(firstMessage?: string): Promise<void>
  /** True when main runs on the dev fake SDK (DOZER_FAKE_SDK=1). */
  fakeSdk: boolean
  /** Slice 126b: false until the first `sessions.list()` arrived; a session route is judged missing only after that. */
  listLoaded: boolean
  /** Slice 126b: the text of the last failed list load, null when none failed (or since Try again). */
  loadError: string | null
  /** Slice 126b: takes the list, chat folder and diagnostics again (the `Try again` button). */
  reloadOverview(): void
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

type Dialog = { kind: 'switcher' } | { kind: 'new'; profileId?: string; projectPath?: string } | { kind: 'chat'; accountId?: AccountId } | { kind: 'assistant'; firstMessage: string | undefined; storedAccountId: AccountId | null; error?: string } | null

/**
 * Slice 08's state and dialogs inside slice 05's ShellProvider: live session summaries, the Needs me order, the keyboard
 * shortcuts (decision 26), the switcher, the new-session dialog and the quit dialog. The selection is the shell route
 * `{ kind: 'session', sessionId }`.
 */
export function OverviewProvider({ children }: { children: React.ReactNode }): React.JSX.Element {
  const { state, select, refresh, openLogin } = useShell()
  const [summaries, setSummaries] = useState<SessionSummary[]>([])
  const [dialog, setDialog] = useState<Dialog>(null)
  const [fakeSdk, setFakeSdk] = useState(false)
  // Slice 97b (B5.3): the last route that was not the brain, however the brain was opened; memory only.
  const beforeBrain = useRef<Route | null>(null)
  useEffect(() => {
    beforeBrain.current = lastNonBrainRoute(beforeBrain.current, state.route)
  }, [state.route])
  // Slice 45b (B11): null until main answered; the children wait for it, so no view shows a chat as a session.
  const [chatFolder, setChatFolder] = useState<string | null>(null)
  const { spaces, loaded: spacesLoaded, refresh: refreshSpaces, hide: hideSpace, unhide: unhideSpace, remove: removeSpaceOnly, trash: trashSpaceOnly, setDefaultProfile: setSpaceDefaultProfile, setFavorite: setSpaceFavorite } = useSpaces()

  const removeSpace = removeSpaceOnly
  const trashSpace = useCallback(async (path: string) => {
    const result = await trashSpaceOnly(path)
    setSummaries((current) => droppedByTrash(current, path))
    return result
  }, [trashSpaceOnly])

  const selectSession = useCallback((sessionId: SessionId) => {
    select({ kind: 'session', sessionId })
    setDialog(null)
  }, [select])

  const [listLoaded, setListLoaded] = useState(false)
  const [loadError, setLoadError] = useState<string | null>(null)
  const loader = useRef<{ reload(): void } | null>(null)
  // Slice 126b: the open-by-notification check reads the current list without re-subscribing.
  const summariesRef = useRef<SessionSummary[]>([])
  summariesRef.current = summaries
  const reloadOverview = useCallback(() => loader.current?.reload(), [])

  useEffect(() => {
    // Events that arrive before the first list() answers are newer than the list: keep them.
    const fresh = new Map<SessionId, SessionSummary>()
    let loaded = false
    const offSummary = api.on('session:summary', (summary) => {
      if (!loaded) fresh.set(summary.id, summary)
      setSummaries((current) => upsert(current, summary))
    })
    // Slice 126b (P6): an id that is not in the current list opens nothing.
    const offSelect = api.on('app:select-session', ({ sessionId }) => {
      if (isListedSession(summariesRef.current, sessionId)) selectSession(sessionId)
    })
    // Slice 126b (P6, P7): a rejected list is shown and taken again on `attached`; the chat folder and diagnostics come with it.
    const load = startOverviewLoad({
      onStart: () => {
        loaded = false
        fresh.clear()
        setLoadError(null)
      },
      onList: (list) => {
        loaded = true
        setSummaries([...fresh.values(), ...list.filter((s) => !fresh.has(s.id))])
        setListLoaded(true)
      },
      onListError: setLoadError,
      onChatFolder: setChatFolder,
      onFakeSdk: setFakeSdk
    })
    loader.current = load
    return () => {
      loader.current = null
      load.stop()
      offSummary()
      offSelect()
    }
  }, [selectSession])

  const profiles = useMemo(() => state.profiles.filter((p) => p.deletedAt === null), [state.profiles])
  const needsMe = useMemo(() => needsMeList(summaries), [summaries])
  // Slice 128b (decisions 1505, 1506): one subscription to the groups; NEEDS ME, the switcher, the Remote section and the inline route read it from here.
  const remoteGroups = useRemoteGroups()
  const { status: remoteStatus } = useRemote()
  const needsMeRows = useMemo(() => needsMeEntries(summaries, remoteGroups ?? []), [summaries, remoteGroups])
  const openRemoteSession = useCallback(
    (hostId: string | null, sessionId: SessionId) => {
      openRemoteRow({ hostId, sessionId }, remoteStatus, select)
      setDialog(null)
    },
    [remoteStatus, select]
  )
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

  const openNewChat = useCallback(
    (accountId?: AccountId) => {
      void refresh()
      setDialog({ kind: 'chat', accountId })
    },
    [refresh]
  )

  // Slice 152e (E3, P36), 210c: the Assistant (Dozer) opens from the Dozer row of the Operators section and from the update banner only.
  const openAssistant = useCallback(
    (firstMessage?: string) =>
      openAssistantFlow(
        {
          sessions: api.sessions,
          accounts: state.accounts,
          authByAccount: state.authByAccount,
          drafts: draftStore,
          select: selectSession,
          showDialog: (request) => {
            void refresh()
            setDialog({ kind: 'assistant', ...request })
          }
        },
        firstMessage
      ),
    [state.accounts, state.authByAccount, selectSession, refresh]
  )

  useEffect(() => {
    const onKey = (event: KeyboardEvent): void => {
      const action = matchShortcut(event)
      if (!action) return
      if (action.type === 'spaces-filter') {
        // Slice 157 (P20, P13): not while a dialog or a sheet is open (no typing behind a backdrop), and a terminal keeps Ctrl+R for the shell's reverse search.
        if (dialog !== null || document.querySelector('[role="dialog"], [role="alertdialog"]') !== null || (event.target as Element | null)?.closest?.('.xterm')) return
        event.preventDefault()
        window.dispatchEvent(new CustomEvent(SPACES_FILTER_FOCUS_EVENT))
        return
      }
      event.preventDefault()
      switch (action.type) {
        case 'needs-me': {
          const target = needsMeRows[action.index]
          if (target?.remote) openRemoteSession(target.remote.hostId, target.summary.id)
          else if (target) selectSession(target.summary.id)
          break
        }
        case 'switcher':
          setDialog((current) => (current?.kind === 'switcher' ? null : { kind: 'switcher' }))
          break
        case 'new-session':
          openNewSession()
          break
        case 'new-chat':
          openNewChat()
          break
        case 'brain': {
          select(toggleBrainRoute(state.route, beforeBrain.current))
          break
        }
        case 'stop': {
          const open = summaries.find((s) => s.id === selectedId)
          if (open && (open.status === 'working' || open.status === 'waiting')) void api.sessions.stop(open.id).catch(() => undefined)
          break
        }
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [needsMeRows, summaries, selectedId, selectSession, openRemoteSession, openNewSession, openNewChat, state.route, select, dialog])

  const remembered = useMemo(() => Object.fromEntries(spaces.map((s) => [s.path, s.lastProfileId])), [spaces])
  const pinned = useMemo(() => Object.fromEntries(spaces.map((s) => [s.path, s.defaultProfileId])), [spaces])

  const value = useMemo<OverviewValue>(
    () => ({ summaries, profiles, accounts, authByAccount, needsMe, needsMeRows, remoteGroups, openRemoteSession, loginAccounts, selectedId, selectSession, openNewSession, spaces, spacesLoaded, hideSpace, unhideSpace, removeSpace, trashSpace, setSpaceDefaultProfile, setSpaceFavorite, chatFolder: chatFolder ?? '', openNewChat, openAssistant, fakeSdk, listLoaded, loadError, reloadOverview }),
    [summaries, profiles, accounts, authByAccount, needsMe, needsMeRows, remoteGroups, openRemoteSession, loginAccounts, selectedId, selectSession, openNewSession, spaces, spacesLoaded, hideSpace, unhideSpace, removeSpace, trashSpace, setSpaceDefaultProfile, setSpaceFavorite, chatFolder, openNewChat, openAssistant, fakeSdk, listLoaded, loadError, reloadOverview]
  )
  return (
    <OverviewContext.Provider value={value}>
      {chatFolder !== null && children}
      {dialog?.kind === 'switcher' && <QuickSwitcher sessions={summaries} remoteGroups={remoteGroups ?? []} onSelectRemote={(ref, id) => openRemoteSession(ref.hostId, id)} profiles={profiles} accounts={accounts} chatFolder={chatFolder ?? ''} authByAccount={authByAccount} onSelect={selectSession} onClose={() => setDialog(null)} />}
      {dialog?.kind === 'new' && <NewSessionDialog profiles={startableProfiles(profiles, accounts)} accounts={accounts} authByAccount={authByAccount} initialProfileId={dialog.profileId} initialProjectPath={dialog.projectPath} rememberedProfiles={remembered} pinnedProfiles={pinned} onStarted={(summary) => { selectSession(summary.id); refreshSpaces() }} onClose={() => setDialog(null)} />}
      {dialog?.kind === 'chat' && (
        <NewChatDialog
          accounts={accounts}
          authByAccount={authByAccount}
          summaries={summaries}
          chatFolder={chatFolder ?? ''}
          requestedAccountId={dialog.accountId}
          onStarted={(summary) => selectSession(summary.id)}
          onLogin={(accountId) => {
            select({ kind: 'account', accountId })
            openLogin(accountId)
            setDialog(null)
          }}
          onClose={() => setDialog(null)}
        />
      )}
      {dialog?.kind === 'assistant' && (
        <AssistantAccountDialog
          accounts={accounts}
          authByAccount={authByAccount}
          storedAccountId={dialog.storedAccountId}
          firstMessage={dialog.firstMessage}
          initialError={dialog.error}
          onOpened={(result) => {
            finishOpen({ drafts: draftStore, select: selectSession }, result, dialog.firstMessage)
          }}
          onLogin={(accountId) => {
            select({ kind: 'account', accountId })
            openLogin(accountId)
            setDialog(null)
          }}
          onClose={() => setDialog(null)}
        />
      )}
      <QuitDialog />
      <TaskbarBadge />
    </OverviewContext.Provider>
  )
}
