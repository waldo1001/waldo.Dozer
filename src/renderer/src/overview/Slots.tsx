import { useMemo } from 'react'
import { ChatsSection } from '../chats/ChatsSection'
import { NeedsMe } from './NeedsMe'
import { OperatorsSection } from '../operators/OperatorsSection'
import { ScheduledSection } from '../schedules/ScheduledSection'
import { useSchedules } from '../schedules/useSchedules'
import { attentionOf } from '../schedules/model'
import { RemoteSection } from '../remote/RemoteSection'
import { useShell } from '../shell/ShellProvider'
import { SpacesSection } from '../spaces/SpacesSection'
import { useOverview } from './OverviewProvider'

/** Layout slot `top`: the Fake SDK badge (DOZER_FAKE_SDK=1) and Needs me. */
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
          <span className="fake-sdk-badge" title="DOZER_FAKE_SDK=1: sessions run on a scripted fake. No Claude Code process is started and no login is used.">
            Fake SDK
          </span>
        </div>
      )}
      <NeedsMe sessions={sessions} remoteOf={(s) => remotes.get(s) ?? null} onSelectRemote={(ref, id) => openRemoteSession(ref.hostId, id)} selectedRemote={selectedRemote} profiles={profiles} accounts={accounts} chatFolder={chatFolder} loginAccounts={loginAccounts} scheduleAlerts={attentionOf(schedules)} selectedId={selectedId} onSelect={selectSession} />
    </>
  )
}

/** Layout slot `tree` (slice 210b, P16): Operators, Spaces (decisions 77, 78), Chats (slice 45b), Scheduled (slice 88c), Remote (slice 127c). */
export function TreeSlot(): React.JSX.Element {
  return (
    <>
      <OperatorsSection />
      <SpacesSection />
      <ChatsSection />
      <ScheduledSection />
      <RemoteSection />
    </>
  )
}
