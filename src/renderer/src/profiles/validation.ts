import { PERMISSION_MODES, SHARED_ITEMS, type PermissionMode, type Profile, type ProfileId, type SharedItem } from '../../../shared/contracts'

/** Mirror of slice 02's ProfileStore rules (src/main/profiles/store.ts), for instant feedback. Main still decides. */
export interface ProfileFormValues {
  name: string
  color: string
  icon: string
  shareFromId: ProfileId | null
  sharedItems: SharedItem[]
  telemetryEnabled: boolean
  defaultModel: string
  defaultPermissionMode: PermissionMode
}

export type ProfileFormErrors = Partial<Record<'name' | 'color' | 'icon' | 'shareFromId' | 'defaultPermissionMode', string>>

/** The colors the form offers; a new profile starts with the first one. */
export const SWATCHES = ['#d97757', '#c96442', '#b08a3e', '#5b8c5a', '#3f8f8b', '#4f7cac', '#7a6bb0', '#a8577e']

export const NAME_MAX = 40
const COLOR = /^#[0-9a-fA-F]{6}$/
const segmenter = new Intl.Segmenter(undefined, { granularity: 'grapheme' })

/** Profiles that can be offered as "share from": those that do not share from another one (no chains, decision 11). */
export function shareSources(profiles: Profile[], editingId: ProfileId | null): Profile[] {
  if (editingId !== null && profiles.some((p) => p.shareFromId === editingId)) return []
  return profiles.filter((p) => p.id !== editingId && p.shareFromId === null)
}

/** Decision 9: a new profile shares everything from the default profile unless switched off in the form. */
export function defaultSharing(profiles: Profile[]): { shareFromId: ProfileId | null; sharedItems: SharedItem[] } {
  const source = profiles.find((p) => p.isDefault && p.shareFromId === null)
  return source ? { shareFromId: source.id, sharedItems: [...SHARED_ITEMS] } : { shareFromId: null, sharedItems: [] }
}

/** `profiles` is the live list; `editingId` is the profile being edited, or null when creating. */
export function validateProfileForm(values: ProfileFormValues, profiles: Profile[], editingId: ProfileId | null): ProfileFormErrors {
  const errors: ProfileFormErrors = {}
  const name = values.name.trim()
  if (name.length < 1 || name.length > NAME_MAX) errors.name = `A profile name needs 1 to ${NAME_MAX} characters.`
  else if (profiles.some((p) => p.id !== editingId && p.name.toLowerCase() === name.toLowerCase())) errors.name = `A profile called "${name}" already exists.`
  if (!COLOR.test(values.color)) errors.color = 'The color must look like #336699.'
  if ([...segmenter.segment(values.icon)].length !== 1) errors.icon = 'The icon must be one emoji or one letter.'
  if (values.shareFromId !== null) {
    const source = profiles.find((p) => p.id === values.shareFromId)
    if (values.shareFromId === editingId) errors.shareFromId = 'A profile cannot share from itself.'
    else if (!source) errors.shareFromId = 'The profile to share from does not exist.'
    else if (source.shareFromId !== null) errors.shareFromId = `"${source.name}" itself shares from another profile; sharing chains are not allowed.`
    else if (editingId !== null && profiles.some((p) => p.shareFromId === editingId)) errors.shareFromId = 'Other profiles share from this one, so it cannot share from another profile (no sharing chains).'
  }
  if (!(PERMISSION_MODES as readonly string[]).includes(values.defaultPermissionMode) || values.defaultPermissionMode === 'bypassPermissions') {
    errors.defaultPermissionMode = 'Choose one of the offered permission modes.'
  }
  return errors
}
