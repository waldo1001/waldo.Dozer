import { useMemo } from 'react'
import { ChatsSection } from '../chats/ChatsSection'
import { NeedsMe } from './NeedsMe'
import { ScheduledSection } from '../schedules/ScheduledSection'
import { useSchedules } from '../schedules/useSchedules'
import { attentionOf } from '../schedules/model'
import { RemoteSection } from '../remote/RemoteSection'
import { useShell } from '../shell/ShellProvider'
import { SpacesSection } from '../spaces/SpacesSection'
import { useOverview } from './OverviewProvider'

/** Layout slot `top`: the Fake SDK badge (CLAUNES_FAKE_SDK=1) and Needs me. */
export function NeedsMeSlot(): React.JSX.Element {
  const { needsMeRows, profiles, accounts, chatFolder, loginAccounts, selectedId, selectSession, openRemoteSession, fakeSdk } = useOverview()
  const { schedules } = useSchedules()
  const { route } = useShell().state
  // Slice 128b: a row of another Mac is labelled and opens inline; the rows of the side the window shows are as before.
  const sessions = useMemo(() => needsMeRows.map((e) => e.summary), [needsMeRows])
  const remotes = useMemo(() => new Map(needsMeRows.map((e) => [e.summary, e.remote] as const)), [needsMeRows])
  const selectedRemote = route.kind === 'remote-session' ? { hostId: (route['hostId'] as string | null) ?? null, sessionId: String(route['sessionId']) } : null
  return (
    <>
      {fakeSdk && (
        <div className="fake-sdk-row">
          <span className="fake-sdk-badge" title="CLAUNES_FAKE_SDK=1: sessions run on a scripted fake. No Claude Code process is started and no login is used.">
            Fake SDK
          </span>
        </div>
      )}
      <NeedsMe sessions={sessions} remoteOf={(s) => remotes.get(s) ?? null} onSelectRemote={(ref, id) => openRemoteSession(ref.hostId, id)} selectedRemote={selectedRemote} profiles={profiles} accounts={accounts} chatFolder={chatFolder} loginAccounts={loginAccounts} scheduleAlerts={attentionOf(schedules)} selectedId={selectedId} onSelect={selectSession} />
    </>
  )
}

/** Layout slot `tree`: the Chats section (slice 45b), then Scheduled (slice 88c; decision 1028), then Remote (slice 127c), then the Spaces section (decisions 77, 78). */
export function TreeSlot(): React.JSX.Element {
  return (
    <>
      <ChatsSection />
      <ScheduledSection />
      <RemoteSection />
      <SpacesSection />
    </>
  )
}
