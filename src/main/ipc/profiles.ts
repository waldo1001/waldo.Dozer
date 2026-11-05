import { PERMISSION_MODES, SHARED_ITEMS, type NewProfile, type Profile } from '../../shared/contracts'
import { log } from '../platform/log'
import { prepareConfigDir } from '../profiles/configDir'
import { deleteProfile } from '../profiles/delete'
import { getProfileStore } from '../profiles/instance'
import { ProfileError } from '../profiles/store'
import { moveToTrash } from '../profiles/trash'
import { isProfileBusy } from '../sessions/busy'
import { registerGroup } from './registry'

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v)

/** The renderer is untrusted: reduce input to the known NewProfile fields with the right primitive types. */
export function parseNewProfile(input: unknown, partial: boolean): Partial<NewProfile> {
  if (!isRecord(input)) throw new ProfileError('Invalid profile data.')
  const out: Record<string, unknown> = {}
  const str = (key: string): void => {
    if (input[key] === undefined) return
    if (typeof input[key] !== 'string') throw new ProfileError(`"${key}" must be text.`)
    out[key] = input[key]
  }
  str('name')
  str('color')
  str('icon')
  if (!partial) for (const key of ['name', 'color', 'icon']) if (out[key] === undefined) throw new ProfileError(`"${key}" is required.`)
  if (input['shareFromId'] !== undefined) {
    if (input['shareFromId'] !== null && typeof input['shareFromId'] !== 'string') throw new ProfileError('"shareFromId" must be an id or null.')
    out['shareFromId'] = input['shareFromId']
  }
  if (input['sharedItems'] !== undefined) {
    const items = input['sharedItems']
    if (!Array.isArray(items) || items.some((i) => !(SHARED_ITEMS as readonly unknown[]).includes(i))) throw new ProfileError('Unknown shared item.')
    out['sharedItems'] = [...new Set(items)]
  }
  if (input['defaultModel'] !== undefined) {
    if (input['defaultModel'] !== null && typeof input['defaultModel'] !== 'string') throw new ProfileError('"defaultModel" must be text or null.')
    out['defaultModel'] = input['defaultModel']
  }
  if (input['defaultPermissionMode'] !== undefined) {
    if (!(PERMISSION_MODES as readonly unknown[]).includes(input['defaultPermissionMode'])) throw new ProfileError('Unknown permission mode.')
    out['defaultPermissionMode'] = input['defaultPermissionMode']
  }
  if (input['telemetryEnabled'] !== undefined) {
    if (typeof input['telemetryEnabled'] !== 'boolean') throw new ProfileError('"telemetryEnabled" must be true or false.')
    out['telemetryEnabled'] = input['telemetryEnabled']
  }
  return out as Partial<NewProfile>
}

const parseId = (id: unknown): string => {
  if (typeof id !== 'string' || id.length === 0) throw new ProfileError('Invalid profile id.')
  return id
}

export function registerProfiles(): void {
  // Lazy: a corrupt profiles.json must surface as an error on the call, not crash the registration.
  const store = {
    list: () => getProfileStore().list(),
    create: (i: NewProfile) => getProfileStore().create(i),
    update: (id: string, c: Partial<NewProfile>) => getProfileStore().update(id, c),
    ensureDefault: () => getProfileStore().ensureDefault(),
    get raw() {
      return getProfileStore()
    }
  }
  registerGroup('profiles', {
    list: async () => store.list(),
    create: async (input: NewProfile): Promise<Profile> => {
      const created = store.create(parseNewProfile(input, false) as NewProfile)
      try {
        prepareConfigDir(created, store.raw)
      } catch (error) {
        log('error', 'profiles', 'prepareConfigDir failed after create', { profileId: created.id, error: error instanceof Error ? error.message : String(error) })
      }
      return created
    },
    update: async (id, changes): Promise<Profile> => {
      const updated = store.update(parseId(id), parseNewProfile(changes, true))
      prepareConfigDir(updated, store.raw)
      return updated
    },
    delete: async (id) => deleteProfile(parseId(id), { store: store.raw, isBusy: isProfileBusy, trash: moveToTrash }),
    ensureDefault: async () => store.ensureDefault()
  })
}
