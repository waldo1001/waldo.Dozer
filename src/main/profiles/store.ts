import { randomUUID } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { dirname } from 'node:path'
import { PERMISSION_MODES, SHARED_ITEMS, type NewProfile, type Profile, type ProfileId, type SharedItem } from '../../shared/contracts'
import { migrateDefaultProfile, SOURCE_PROFILE_COLOR, SOURCE_PROFILE_ICON, SOURCE_PROFILE_NAME } from '../../shared/sourceOnly'
import { paths } from '../platform/paths'

/** A problem the user can fix; the message is shown as is. */
export class ProfileError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'ProfileError'
  }
}

interface ProfilesDocument {
  version: 1
  profiles: Profile[]
}

/** What `update` accepts: the editable fields plus the auth fields the auth monitor writes back (slice 03, plus the sticky account change of slice 05). */
export type ProfileChanges = Partial<NewProfile> & Partial<Pick<Profile, 'lastAccountEmail' | 'lastAuthState' | 'lastAuthCheckedAt' | 'pendingAccountChange' | 'cleanupOfferedAt'>>

export interface ProfileStoreOptions {
  /** Environment used to resolve CLAUNES_HOME for new config dirs. Defaults to process.env. */
  env?: NodeJS.ProcessEnv
  /** Writes the temp file of an atomic save. Tests inject a failing one to simulate a crash. */
  writeTemp?: (path: string, data: string) => void
}

const COLOR = /^#[0-9a-fA-F]{6}$/
const NAME_MAX = 40
const segmenter = new Intl.Segmenter(undefined, { granularity: 'grapheme' })

/** Decision 46: profiles live in one JSON file. Writes are atomic (temp file + rename). */
export class ProfileStore {
  private data: ProfilesDocument

  constructor(
    private readonly file: string = paths.profilesFile(),
    private readonly options: ProfileStoreOptions = {}
  ) {
    this.data = this.load()
  }

  list(): Profile[] {
    return this.data.profiles.filter((p) => p.deletedAt === null).map((p) => ({ ...p, sharedItems: [...p.sharedItems] }))
  }

  get(id: ProfileId): Profile | undefined {
    return this.list().find((p) => p.id === id)
  }

  create(input: NewProfile): Profile {
    const id = randomUUID()
    const shareFromId = input.shareFromId ?? null
    const profile: Profile = {
      id,
      name: input.name.trim(),
      color: input.color,
      icon: input.icon,
      configDir: paths.profileConfigDir(id, this.options.env),
      isDefault: false,
      // Decision 60: only the default profile is source-only, and only the store decides that.
      sessionsAllowed: true,
      shareFromId,
      // Decision 9: everything is shared by default; items are turned off per profile.
      sharedItems: input.sharedItems ?? (shareFromId ? [...SHARED_ITEMS] : []),
      defaultModel: input.defaultModel ?? null,
      defaultPermissionMode: input.defaultPermissionMode ?? 'default',
      telemetryEnabled: input.telemetryEnabled ?? true,
      lastAccountEmail: null,
      lastAuthState: 'unknown',
      lastAuthCheckedAt: null,
      createdAt: new Date().toISOString(),
      deletedAt: null
    }
    this.validate(profile)
    this.data.profiles.push(profile)
    this.persist(() => this.data.profiles.pop())
    return this.get(id)!
  }

  update(id: ProfileId, changes: ProfileChanges): Profile {
    const index = this.data.profiles.findIndex((p) => p.id === id && p.deletedAt === null)
    if (index < 0) throw new ProfileError('This profile no longer exists.')
    const previous = this.data.profiles[index]!
    const next: Profile = { ...previous }
    if (changes.name !== undefined) next.name = changes.name.trim()
    if (changes.color !== undefined) next.color = changes.color
    if (changes.icon !== undefined) next.icon = changes.icon
    if (changes.shareFromId !== undefined) next.shareFromId = changes.shareFromId
    if (changes.sharedItems !== undefined) next.sharedItems = changes.sharedItems
    if (changes.defaultModel !== undefined) next.defaultModel = changes.defaultModel
    if (changes.defaultPermissionMode !== undefined) next.defaultPermissionMode = changes.defaultPermissionMode
    if (changes.telemetryEnabled !== undefined) next.telemetryEnabled = changes.telemetryEnabled
    if (changes.lastAccountEmail !== undefined) next.lastAccountEmail = changes.lastAccountEmail
    if (changes.lastAuthState !== undefined) next.lastAuthState = changes.lastAuthState
    if (changes.lastAuthCheckedAt !== undefined) next.lastAuthCheckedAt = changes.lastAuthCheckedAt
    if (changes.pendingAccountChange !== undefined) next.pendingAccountChange = changes.pendingAccountChange
    if (changes.cleanupOfferedAt !== undefined) next.cleanupOfferedAt = changes.cleanupOfferedAt
    this.validate(next)
    this.data.profiles[index] = next
    this.persist(() => (this.data.profiles[index] = previous))
    return this.get(id)!
  }

  markDeleted(id: ProfileId): void {
    const index = this.data.profiles.findIndex((p) => p.id === id && p.deletedAt === null)
    if (index < 0) return
    const previous = this.data.profiles[index]!
    this.data.profiles[index] = { ...previous, deletedAt: new Date().toISOString() }
    this.persist(() => (this.data.profiles[index] = previous))
  }

  /**
   * Decisions 10 and 60: adopts ~/.claude as the source-only "~/.claude" profile, once. The directory itself is neither
   * created nor touched. An existing default profile still called "Dynex" (the pre-60 name) is renamed to "~/.claude"
   * with the new icon and color, keeping its id; a name the user chose is kept. `defaultDir` is a parameter so tests
   * never name the real folder.
   */
  ensureDefault(defaultDir: string = paths.defaultClaudeDir()): Profile {
    const index = this.data.profiles.findIndex((p) => p.deletedAt === null && p.isDefault)
    if (index >= 0) return this.migrateDefault(index)
    const taken = this.list().some((p) => p.name.toLowerCase() === SOURCE_PROFILE_NAME.toLowerCase())
    const profile: Profile = {
      id: randomUUID(),
      name: taken ? `${SOURCE_PROFILE_NAME} (default)` : SOURCE_PROFILE_NAME,
      color: SOURCE_PROFILE_COLOR,
      icon: SOURCE_PROFILE_ICON,
      configDir: defaultDir,
      isDefault: true,
      sessionsAllowed: false,
      shareFromId: null,
      sharedItems: [],
      defaultModel: null,
      defaultPermissionMode: 'default',
      telemetryEnabled: false,
      lastAccountEmail: null,
      lastAuthState: 'unknown',
      lastAuthCheckedAt: null,
      createdAt: new Date().toISOString(),
      deletedAt: null
    }
    this.data.profiles.push(profile)
    this.persist(() => this.data.profiles.pop())
    return this.get(profile.id)!
  }

  private migrateDefault(index: number): Profile {
    const previous = this.data.profiles[index]!
    const changes = migrateDefaultProfile(previous)
    if (!changes) return this.get(previous.id)!
    const next: Profile = { ...previous, ...changes }
    if (changes.name !== undefined) {
      const clash = this.data.profiles.some((p) => p.deletedAt === null && p.id !== previous.id && p.name.toLowerCase() === changes.name!.toLowerCase())
      if (clash) next.name = `${changes.name} (default)`
    }
    this.data.profiles[index] = next
    this.persist(() => (this.data.profiles[index] = previous))
    return this.get(previous.id)!
  }

  /** Writes the whole document: temp file first, then rename over the real one. */
  save(): void {
    mkdirSync(dirname(this.file), { recursive: true })
    const temp = `${this.file}.tmp`
    const write = this.options.writeTemp ?? ((path: string, data: string) => writeFileSync(path, data))
    write(temp, JSON.stringify(this.data, null, 2) + '\n')
    renameSync(temp, this.file)
  }

  private persist(rollback: () => unknown): void {
    try {
      this.save()
    } catch (error) {
      rollback()
      throw error
    }
  }

  private load(): ProfilesDocument {
    if (!existsSync(this.file)) return { version: 1, profiles: [] }
    let parsed: unknown
    try {
      parsed = JSON.parse(readFileSync(this.file, 'utf8'))
    } catch {
      throw new ProfileError(`The profiles file ${this.file} cannot be read. It was left as it is; fix or move it and restart.`)
    }
    const doc = parsed as Partial<ProfilesDocument> | null
    if (!doc || doc.version !== 1 || !Array.isArray(doc.profiles)) {
      throw new ProfileError(`The profiles file ${this.file} has an unknown format. It was left as it is.`)
    }
    // Decision 60: the default profile (~/.claude) never allows sessions, whatever an older or edited file says.
    return { version: 1, profiles: doc.profiles.map((p) => (p.isDefault && p.sessionsAllowed !== false ? { ...p, sessionsAllowed: false } : p)) }
  }

  private validate(profile: Profile): void {
    const name = profile.name
    if (name.length < 1 || name.length > NAME_MAX) throw new ProfileError(`A profile name needs 1 to ${NAME_MAX} characters.`)
    const others = this.data.profiles.filter((p) => p.deletedAt === null && p.id !== profile.id)
    if (others.some((p) => p.name.toLowerCase() === name.toLowerCase())) throw new ProfileError(`A profile called "${name}" already exists.`)
    if (!COLOR.test(profile.color)) throw new ProfileError('The color must look like #336699.')
    if ([...segmenter.segment(profile.icon)].length !== 1) throw new ProfileError('The icon must be one emoji or one letter.')
    if (!(PERMISSION_MODES as readonly string[]).includes(profile.defaultPermissionMode)) throw new ProfileError('Unknown permission mode.')
    for (const item of profile.sharedItems) {
      if (!(SHARED_ITEMS as readonly string[]).includes(item as SharedItem)) throw new ProfileError(`"${String(item)}" cannot be shared.`)
    }
    if (profile.shareFromId !== null) {
      if (profile.shareFromId === profile.id) throw new ProfileError('A profile cannot share from itself.')
      const source = others.find((p) => p.id === profile.shareFromId)
      if (!source) throw new ProfileError('The profile to share from does not exist.')
      if (source.shareFromId !== null) throw new ProfileError(`"${source.name}" itself shares from another profile; sharing chains are not allowed.`)
      if (others.some((p) => p.shareFromId === profile.id)) {
        throw new ProfileError(`Other profiles share from "${profile.name}"; it cannot share from another profile (no sharing chains).`)
      }
    }
  }
}
