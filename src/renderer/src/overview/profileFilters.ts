import type { AccountStatus, Profile, ProfileId } from '../../../shared/contracts'
import { isSourceOnly } from '../../../shared/sourceOnly'
import { authStateOf } from '../shell/store'

/** Decision 60: the profiles a session can start on. A source-only profile is not offered. */
export function startableProfiles(profiles: Profile[]): Profile[] {
  return profiles.filter((p) => p.deletedAt === null && !isSourceOnly(p))
}

/** Decision 18: profiles whose login is dead, for Needs me. A source-only profile never is, whatever it stored earlier. */
export function loginProfilesOf(profiles: Profile[], authByProfile: Record<ProfileId, AccountStatus>): Profile[] {
  return profiles.filter((p) => !isSourceOnly(p) && authStateOf(p, authByProfile) === 'needs_login')
}
