import type { Profile } from '../../../shared/contracts'
import { useOverview } from '../overview/OverviewProvider'
import { ActionIcon } from './ActionIcon'
import { chatOnLabel, profileRowActions, sessionWithLabel } from './model'

/** Slice 51 (P3): New session with this profile / New chat on its account, beside the row button of the Profiles list. */
export function ProfileRowActions({ profile }: { profile: Profile }): React.JSX.Element | null {
  const { openNewSession, openNewChat, accounts, authByAccount } = useOverview()
  const a = profileRowActions(profile, accounts, authByAccount)
  if (a === null) return null
  return (
    <span className="profile-row-actions">
      <button className="icon-button" title={sessionWithLabel(profile.name)} aria-label={sessionWithLabel(profile.name)} onClick={() => openNewSession(a.profileId)}>
        <ActionIcon kind="session" />
      </button>
      <button className="icon-button" title={chatOnLabel(a.accountLabel)} aria-label={chatOnLabel(a.accountLabel)} onClick={() => openNewChat(a.accountId)}>
        <ActionIcon kind="chat" />
      </button>
    </span>
  )
}
