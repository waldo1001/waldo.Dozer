import { ChatsSection } from '../chats/ChatsSection'
import { NeedsMe } from './NeedsMe'
import { ScheduledSection } from '../schedules/ScheduledSection'
import { useSchedules } from '../schedules/useSchedules'
import { attentionOf } from '../schedules/model'
import { RemoteSection } from '../remote/RemoteSection'
import { SpacesSection } from '../spaces/SpacesSection'
import { useOverview } from './OverviewProvider'

/** Layout slot `top`: the Fake SDK badge (CLAUNES_FAKE_SDK=1) and Needs me. */
export function NeedsMeSlot(): React.JSX.Element {
  const { needsMe, profiles, accounts, chatFolder, loginAccounts, selectedId, selectSession, fakeSdk } = useOverview()
  const { schedules } = useSchedules()
  return (
    <>
      {fakeSdk && (
        <div className="fake-sdk-row">
          <span className="fake-sdk-badge" title="CLAUNES_FAKE_SDK=1: sessions run on a scripted fake. No Claude Code process is started and no login is used.">
            Fake SDK
          </span>
        </div>
      )}
      <NeedsMe sessions={needsMe} profiles={profiles} accounts={accounts} chatFolder={chatFolder} loginAccounts={loginAccounts} scheduleAlerts={attentionOf(schedules)} selectedId={selectedId} onSelect={selectSession} />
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
