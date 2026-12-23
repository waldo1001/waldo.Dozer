import { useEffect } from 'react'
import { ArchiveBrowser } from './archive/ArchiveBrowser'
import { BrainScreen } from './brain/BrainScreen'
import { useDoneTracking } from './brain/doneStore'
import { ChatFixtureRoute } from './chat/ChatFixtureRoute'
import { draftStore } from './chat/drafts'
import { api } from './lib/api'
import { NavButtons } from './navigation/NavButtons'
import { OverviewProvider } from './overview/OverviewProvider'
import { NeedsMeSlot, TreeSlot } from './overview/Slots'
import { HistoryRoute } from './spaces/HistoryRoute'
import { AccountScreen } from './accounts/AccountScreen'
import { AddAccountSheet, LoginHost } from './accounts/AccountSheets'
import { OperatorScreen } from './operators/OperatorScreen'
import { NewProfileSheet, ProfileScreen } from './profiles/ProfileScreen'
import { ScheduleScreen } from './schedules/ScheduleScreen'
import { SessionLinkProvider } from './sessionLinks/SessionLinkProvider'
import { RemoteSessionRoute } from './remote/RemoteSessionRoute'
import { Home } from './shell/Home'
import { Layout } from './shell/Layout'
import { SettingsScreen } from './shell/SettingsScreen'
import { ShellProvider, useShell } from './shell/ShellProvider'
import { WorkspaceProvider } from './workspace/WorkspaceProvider'
import { WorkspaceRoute } from './workspace/WorkspaceRoute'
import { installRunOutputDrafts } from './terminal/runOutputDraft'

function Detail(): React.JSX.Element {
  const { state } = useShell()
  const { route } = state
  if (route.kind === 'profile') return <ProfileScreen key={String(route['profileId'])} profileId={String(route['profileId'])} />
  if (route.kind === 'account') return <AccountScreen key={String(route['accountId'])} accountId={String(route['accountId'])} />
  if (route.kind === 'settings') return <SettingsScreen />
  if (route.kind === 'archive') return <ArchiveBrowser />
  if (route.kind === 'brain') return <BrainScreen />
  if (route.kind === 'history') return <HistoryRoute key={String(route['sessionId'])} sessionId={String(route['sessionId'])} />
  if (route.kind === 'operator') return <OperatorScreen key={String(route['operatorId'])} operatorId={String(route['operatorId'])} />
  if (route.kind === 'schedule') return <ScheduleScreen key={String(route['scheduleId'])} scheduleId={String(route['scheduleId'])} />
  if (route.kind === 'session' || route.kind === 'space') return <WorkspaceRoute route={route} />
  // Slice 128b (decision 1503): a session of another Mac opens as a single view; never a tab, a pane or a judged-missing session.
  if (route.kind === 'remote-session') {
    const hostId = (route['hostId'] as string | null) ?? null
    const sessionId = String(route['sessionId'])
    return <RemoteSessionRoute key={`${hostId ?? 'this-mac'}:${sessionId}`} hostId={hostId} sessionId={sessionId} />
  }
  // The chat fixture, reached from Settings ("Chat fixture").
  if (route.kind === 'fixture') {
    return (
      <div className="detail-fixture">
        <ChatFixtureRoute />
      </div>
    )
  }
  return <Home />
}

/**
 * Composition root (slice 05 owns it; later slices add one import and one element each).
 * Layout slots: `top` (above the session tree) holds slice 08's Needs me, `tree` (below it) its session tree; the detail
 * shows a session through the route `{ kind: 'session' }`.
 */
export function App(): React.JSX.Element {
  // Slice 94b: a Run click's output becomes a composer draft, whichever session is on screen.
  useEffect(() => installRunOutputDrafts(api, draftStore), [])
  // Slice 97b (P14): which sessions turned Done while this window ran, for the brain's fade.
  useDoneTracking()
  return (
    <ShellProvider>
      <OverviewProvider>
        <SessionLinkProvider>
          <WorkspaceProvider>
            <Layout top={<NeedsMeSlot />} tree={<TreeSlot />} nav={<NavButtons />}>
              <Detail />
            </Layout>
          </WorkspaceProvider>
        </SessionLinkProvider>
      </OverviewProvider>
      <NewProfileSheet />
      <AddAccountSheet />
      <LoginHost />
    </ShellProvider>
  )
}
