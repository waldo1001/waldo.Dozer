import { BROWSER_MODES, PERMISSION_MODES, SHARED_ITEMS, type NewProfile, type Profile } from '../../shared/contracts'
import { refreshBrowserAppearance } from '../browser/appearance'
import { deleteProfile } from '../profiles/delete'
import { getProfileStore } from '../profiles/instance'
import { ProfileError } from '../profiles/store'
import { moveToTrash } from '../profiles/trash'
import { currentLegacy } from '../platform/startMove'
import { isProfileBusy } from '../sessions/busy'
import { parseCodexMode, parseCopilotMode, parseEffort } from '../sessions/validate'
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
  // Decision 62: sharing always comes from ~/.claude. A `shareFromId` from an older renderer is read and dropped.
  if (input['shareFromId'] !== undefined && input['shareFromId'] !== null && typeof input['shareFromId'] !== 'string') throw new ProfileError('"shareFromId" must be an id or null.')
  if (input['accountId'] !== undefined) {
    if (input['accountId'] !== null && (typeof input['accountId'] !== 'string' || input['accountId'].length === 0 || input['accountId'].length > 200)) throw new ProfileError('"accountId" must be an id or null.')
    out['accountId'] = input['accountId']
  }
  if (input['mcpServerNames'] !== undefined) {
    const names = input['mcpServerNames']
    if (!Array.isArray(names) || names.length > 200 || names.some((n) => typeof n !== 'string' || n.trim().length === 0 || n.length > 200)) throw new ProfileError('"mcpServerNames" must be a list of server names.')
    out['mcpServerNames'] = [...new Set(names.map((n: string) => n.trim()))]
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
  // Slice 68b (B13.3): the defaults of a Codex profile.
  try {
    if (input['defaultCodexMode'] !== undefined) out['defaultCodexMode'] = parseCodexMode(input['defaultCodexMode'])
    if (input['defaultEffort'] !== undefined) out['defaultEffort'] = parseEffort(input['defaultEffort'])
    if (input['defaultCopilotMode'] !== undefined) out['defaultCopilotMode'] = parseCopilotMode(input['defaultCopilotMode']) // slice 74b (B11.4): the defaults of a Copilot profile
  } catch (error) {
    throw new ProfileError(error instanceof Error ? error.message : 'Invalid profile data.')
  }
  if (input['telemetryEnabled'] !== undefined) {
    if (typeof input['telemetryEnabled'] !== 'boolean') throw new ProfileError('"telemetryEnabled" must be true or false.')
    out['telemetryEnabled'] = input['telemetryEnabled']
  }
  if (input['chromeEnabled'] !== undefined) {
    if (typeof input['chromeEnabled'] !== 'boolean') throw new ProfileError('"chromeEnabled" must be true or false.')
    out['chromeEnabled'] = input['chromeEnabled']
  }
  if (input['browserMode'] !== undefined) {
    if (typeof input['browserMode'] !== 'string' || !(BROWSER_MODES as readonly string[]).includes(input['browserMode'])) throw new ProfileError('"browserMode" must be "no", "standard" or "dark".')
    out['browserMode'] = input['browserMode']
  }
  // Slice 186b (B6.1, P8): the Dozer tools switch (the guide and the session link tools); absent = on.
  if (input['dozerTools'] !== undefined) {
    if (typeof input['dozerTools'] !== 'boolean') throw new ProfileError('"dozerTools" must be true or false.')
    out['dozerTools'] = input['dozerTools']
  }
  // Slice 201: the switch "Run without asking in Auto" (Local model accounts only; the store drops it elsewhere).
  if (input['autoWithoutAsking'] !== undefined) {
    if (typeof input['autoWithoutAsking'] !== 'boolean') throw new ProfileError('"autoWithoutAsking" must be true or false.')
    out['autoWithoutAsking'] = input['autoWithoutAsking']
  }
  return out as Partial<NewProfile>
}

/** Slice 155 (B5.6, P3): a saved browser mode reaches the open pages at once; a failing refresh never fails the save. */
export function afterProfileUpdate(parsed: Partial<NewProfile>, refresh: () => Promise<void> = refreshBrowserAppearance): void {
  if (parsed.browserMode === undefined) return
  void refresh().catch(() => undefined)
}

const parseId = (id: unknown): string => {
  if (typeof id !== 'string' || id.length === 0) throw new ProfileError('Invalid profile id.')
  return id
}

export function registerProfiles(): void {
  // Lazy: a corrupt profiles.json must surface as an error on the call, not crash the registration.
  registerGroup('profiles', {
    list: async () => getProfileStore().list(),
    create: async (input: NewProfile): Promise<Profile> => getProfileStore().create(parseNewProfile(input, false) as NewProfile),
    update: async (id, changes): Promise<Profile> => {
      const parsed = parseNewProfile(changes, true)
      const store = getProfileStore()
      const current = store.get(parseId(id))
      // Switching account under a running session would split its transcript from its login.
      if (current && parsed.accountId !== undefined && parsed.accountId !== current.accountId && isProfileBusy(current.id)) {
        throw new ProfileError(`"${current.name}" still has running sessions. Stop them before attaching another account.`)
      }
      const updated = store.update(parseId(id), parsed)
      afterProfileUpdate(parsed)
      return updated
    },
    delete: async (id) => deleteProfile(parseId(id), { store: getProfileStore(), isBusy: isProfileBusy, trash: moveToTrash, ...(currentLegacy() ? { legacy: currentLegacy() } : {}) })
  })
}
