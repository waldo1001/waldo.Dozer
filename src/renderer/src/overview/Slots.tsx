import { NeedsMe } from './NeedsMe'
import { SpacesSection } from '../spaces/SpacesSection'
import { useOverview } from './OverviewProvider'

/** Layout slot `top`: the Fake SDK badge (CLAUNES_FAKE_SDK=1) and Needs me. */
export function NeedsMeSlot(): React.JSX.Element {
  const { needsMe, profiles, loginAccounts, selectedId, selectSession, fakeSdk } = useOverview()
  return (
    <>
      {fakeSdk && (
        <div className="fake-sdk-row">
          <span className="fake-sdk-badge" title="CLAUNES_FAKE_SDK=1: sessions run on a scripted fake. No Claude Code process is started and no login is used.">
            Fake SDK
          </span>
        </div>
      )}
      <NeedsMe sessions={needsMe} profiles={profiles} loginAccounts={loginAccounts} selectedId={selectedId} onSelect={selectSession} />
    </>
  )
}

/** Layout slot `tree`: the Spaces section (decisions 77, 78), plus the New session button. */
export function TreeSlot(): React.JSX.Element {
  return <SpacesSection />
}
