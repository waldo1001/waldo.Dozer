import type { Account, Profile } from '../../../shared/contracts'
import { sortedAccounts } from '../shell/store'
import { blankProfileValues, type ProfileFormValues } from './validation'

export type OnboardingStage = 'add-account' | 'create-profile' | 'ready'

/**
 * Decision 61 (generic, no names): with no account the home card is "Add your first account"; with an account but no
 * profile it is "Create your first profile"; otherwise there is nothing to set up.
 */
export function onboardingStage(accounts: readonly Account[], profiles: readonly Profile[]): OnboardingStage {
  if (!accounts.some((a) => a.deletedAt === null)) return 'add-account'
  if (!profiles.some((p) => p.deletedAt === null)) return 'create-profile'
  return 'ready'
}

/**
 * The form values behind "Create your first profile": no name and no icon (the user chooses them), the first swatch
 * color, the first account preselected, every item shared from `~/.claude` (decision 9), telemetry off (decisions
 * 39 and 61). Null when there is no live account to attach.
 */
export function firstProfilePrefill(accounts: readonly Account[]): ProfileFormValues | null {
  const first = sortedAccounts(accounts.filter((a) => a.deletedAt === null))[0]
  if (!first) return null
  return { ...blankProfileValues(first.id), telemetryEnabled: false }
}
