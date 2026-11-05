import type { Profile, ProfileId } from '../../shared/contracts'
import { getProfileStore } from '../profiles/instance'

/** The session manager's view of a profile: live profiles of the ProfileStore only. */
export function getProfile(id: ProfileId): Profile {
  const profile = getProfileStore().get(id)
  if (!profile) throw new Error(`Unknown profile ${id}`)
  return profile
}
