import { SHARED_ITEMS, type Profile } from '../../../shared/contracts'
import { isSourceOnly } from '../../../shared/sourceOnly'
import type { ProfileFormValues } from './validation'

/** Decision 60: the home view offers "Create your Dynex profile" while no profile other than the source-only one exists. */
export function needsDynexOnboarding(profiles: Profile[]): boolean {
  const live = profiles.filter((p) => p.deletedAt === null)
  return live.length > 0 && live.every(isSourceOnly)
}

/**
 * The form values behind that button: Dynex, D, the Dynex orange, sharing every item from the source-only profile,
 * telemetry off (decision 39). Null when there is no source profile to share from. Otherwise it is the normal form.
 */
export function dynexPrefill(profiles: Profile[]): ProfileFormValues | null {
  const source = profiles.find((p) => p.deletedAt === null && isSourceOnly(p) && p.isDefault && p.shareFromId === null)
  if (!source) return null
  return {
    name: 'Dynex',
    icon: 'D',
    color: '#d97757',
    shareFromId: source.id,
    sharedItems: [...SHARED_ITEMS],
    telemetryEnabled: false,
    defaultModel: '',
    defaultPermissionMode: 'default'
  }
}
