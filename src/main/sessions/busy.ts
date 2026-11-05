import { busyForAccount, busyForProfile } from '../profiles/busy'
import { getProfileStore } from '../profiles/instance'
import { sessionManager } from './singleton'

/** Profile delete asks this before touching a profile's folder. True while a session of the profile works or waits. */
export const isProfileBusy = (profileId: string): boolean => busyForProfile(sessionManager().list(), profileId)

/** Account delete asks this (decision 62). Reads `accountId` from the session summaries (slice 14b sets it), else the session's profile. */
export const isAccountBusy = (accountId: string): boolean =>
  busyForAccount(sessionManager().list(), accountId, (profileId) => getProfileStore().get(profileId)?.accountId)
