import { sessionManager } from './singleton'

/** Slice 02 (profile delete) asks this before touching a config dir. True while a session of the profile works or waits. */
export const isProfileBusy = (profileId: string): boolean => sessionManager().isProfileBusy(profileId)
