import { SHARED_ITEMS, type Profile } from '../../../shared/contracts'
import { isSourceOnly } from '../../../shared/sourceOnly'
import { SWATCHES, type ProfileFormValues } from './validation'

/** Decisions 60 and 61: the home view offers "Create your first profile" while no profile other than the source-only one exists. */
export function needsFirstProfile(profiles: Profile[]): boolean {
  const live = profiles.filter((p) => p.deletedAt === null)
  return live.length > 0 && live.every(isSourceOnly)
}

/**
 * The form values behind that button: no name and no icon (the user chooses them), the first swatch color, sharing
 * every item from the source-only profile, telemetry off (decisions 39 and 61). Null when there is no source profile
 * to share from. Otherwise it is the normal form.
 */
export function firstProfilePrefill(profiles: Profile[]): ProfileFormValues | null {
  const source = profiles.find((p) => p.deletedAt === null && isSourceOnly(p) && p.isDefault && p.shareFromId === null)
  if (!source) return null
  return {
    name: '',
    icon: '',
    color: SWATCHES[0]!,
    shareFromId: source.id,
    sharedItems: [...SHARED_ITEMS],
    telemetryEnabled: false,
    defaultModel: '',
    defaultPermissionMode: 'default'
  }
}
