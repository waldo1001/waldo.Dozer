import type { ProfileId } from '../../shared/contracts'
import { log } from '../platform/log'

/** The part of the auth service this needs (slice 03's AuthService satisfies it). */
export interface AuthFailureTarget {
  recheck(profileId: ProfileId): Promise<unknown>
  markNeedsLogin(profileId: ProfileId): void
}

/**
 * Decision 18: a session reported an authentication failure. Ask the auth service to re-check the profile, then force
 * `needs_login`, because `claude auth status` can still say logged in while the OAuth refresh fails
 * (docs/SDK-FACTS.md, "Observed in slice 06"). Other sessions, running or not, are left alone.
 */
export async function handleAuthFailure(profileId: ProfileId, auth: AuthFailureTarget | null): Promise<void> {
  if (!auth) {
    log('warn', 'overview', 'auth failure reported but the auth service is not running', { profileId })
    return
  }
  try {
    await auth.recheck(profileId)
  } catch (error) {
    log('warn', 'overview', 'recheck after an auth failure failed', { profileId, error: error instanceof Error ? error.message : String(error) })
  }
  auth.markNeedsLogin(profileId)
  log('info', 'overview', 'profile marked needs_login after a session auth failure', { profileId })
}
