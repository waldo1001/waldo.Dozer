import { chmodSync, closeSync, fsyncSync, lstatSync, openSync, readFileSync, realpathSync, renameSync, statSync, unlinkSync, writeSync } from 'node:fs'
import { randomBytes } from 'node:crypto'
import { dirname, join } from 'node:path'
import { isSourceOnly, sourceOnlyMessage } from '../../shared/sourceOnly'
import type { CleanupOffer, Profile, ProfileId } from '../../shared/contracts'

/**
 * Decision 31: show `cleanupPeriodDays`, ask, set 365 on approval. This file holds the ONLY write to a config dir's
 * settings.json that Claunes makes, and `applyCleanup` runs only after the user clicks Apply (it is reached from
 * `archive.applyCleanup`, never from a read path). Rules of the write:
 *  - atomic: temp file beside the real file, fsync, rename;
 *  - every other key, its order and the indentation stay as they were;
 *  - invalid JSON (or anything that is not a JSON object) is refused and left untouched;
 *  - through a symlink: the link is resolved first, the real file is replaced, the link stays (linked profiles share it).
 */

export const CLEANUP_TARGET_DAYS = 365
const KEY = 'cleanupPeriodDays'

export class CleanupError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'CleanupError'
  }
}

export type CleanupRead = { status: 'ok'; days: number | undefined } | { status: 'invalid'; reason: string }

type Json = Record<string, unknown>

function settingsPath(configDir: string): string {
  return join(configDir, 'settings.json')
}

/** The file the settings path really is, or undefined when there is none. A dangling symlink throws. */
function resolveSettings(configDir: string): string | undefined {
  const link = settingsPath(configDir)
  try {
    return realpathSync(link)
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error
    try {
      lstatSync(link)
    } catch {
      return undefined // nothing there at all
    }
    throw new CleanupError('settings.json is a link to a file that does not exist; nothing was changed.')
  }
}

function parseSettings(text: string): { value: Json } | { error: string } {
  let parsed: unknown
  try {
    parsed = JSON.parse(text)
  } catch {
    return { error: 'settings.json is not valid JSON' }
  }
  if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) return { error: 'settings.json is not a JSON object' }
  const days = (parsed as Json)[KEY]
  if (days !== undefined && (typeof days !== 'number' || !Number.isFinite(days))) return { error: `${KEY} is not a number` }
  return { value: parsed as Json }
}

/** Read-only. Follows a symlink. */
export function readCleanupPeriod(configDir: string): CleanupRead {
  let real: string | undefined
  try {
    real = resolveSettings(configDir)
  } catch (error) {
    return { status: 'invalid', reason: error instanceof Error ? error.message : String(error) }
  }
  if (!real) return { status: 'ok', days: undefined }
  let text: string
  try {
    text = readFileSync(real, 'utf8')
  } catch (error) {
    return { status: 'invalid', reason: `settings.json cannot be read (${(error as NodeJS.ErrnoException).code ?? 'error'})` }
  }
  const parsed = parseSettings(text)
  if ('error' in parsed) return { status: 'invalid', reason: parsed.error }
  return { status: 'ok', days: parsed.value[KEY] as number | undefined }
}

/** Decision 11: a profile that links settings.json shares the source's file; the offer belongs to the source. */
export function linksSettings(profile: Pick<Profile, 'shareFromId' | 'sharedItems'>): boolean {
  return profile.shareFromId !== null && profile.sharedItems.includes('settings.json')
}

/** The proposal for one profile, or undefined when nothing should be offered (already 365+, unreadable, answered, linked, deleted). */
export function offerCleanup(profile: Profile): CleanupOffer | undefined {
  if (profile.deletedAt !== null || profile.cleanupOfferedAt || linksSettings(profile) || isSourceOnly(profile)) return undefined // decision 60: never for a source-only profile
  const read = readCleanupPeriod(profile.configDir)
  if (read.status !== 'ok') return undefined
  if (read.days !== undefined && read.days >= CLEANUP_TARGET_DAYS) return undefined
  return { profileId: profile.id, profileName: profile.name, configDir: profile.configDir, currentDays: read.days ?? null, proposedDays: CLEANUP_TARGET_DAYS }
}

export function cleanupOffers(profiles: Profile[]): CleanupOffer[] {
  const offers: CleanupOffer[] = []
  const seen = new Set<string>()
  for (const profile of profiles) {
    const offer = offerCleanup(profile)
    if (!offer) continue
    // Two profiles that resolve to the same file get one offer.
    let key = settingsPath(profile.configDir)
    try {
      key = realpathSync(key)
    } catch {
      // no file yet: the path itself is the key
    }
    if (seen.has(key)) continue
    seen.add(key)
    offers.push(offer)
  }
  return offers
}

export interface ApplyOptions {
  /** Test seam: runs after the temp file is written and before it replaces the real one. */
  beforeRename?: () => void
}

export interface ApplyResult {
  changed: boolean
  /** The real file that was (or would have been) written. */
  path: string
  previousDays?: number
}

function indentOf(text: string): string | number {
  const match = /^([ \t]+)\S/m.exec(text)
  return match ? match[1]! : 2
}

/**
 * Sets `cleanupPeriodDays` to 365 unless it is already 365 or more. Throws `CleanupError` (nothing written) for invalid
 * JSON, a non-object, a non-numeric value, a dangling link, or when the file changed while the write was prepared.
 */
export function applyCleanup(configDir: string, options: ApplyOptions = {}): ApplyResult {
  const real = resolveSettings(configDir) ?? settingsPath(configDir)
  let before: ReturnType<typeof statSync> | undefined
  let text = ''
  try {
    before = statSync(real)
    if (!before.isFile()) throw new CleanupError('settings.json is not a regular file; nothing was changed.')
    text = readFileSync(real, 'utf8')
  } catch (error) {
    if (error instanceof CleanupError) throw error
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error
    before = undefined
  }

  let settings: Json = {}
  if (before) {
    const parsed = parseSettings(text)
    if ('error' in parsed) throw new CleanupError(`${parsed.error}; it was left untouched. Fix it by hand, then try again.`)
    settings = parsed.value
  }
  const previous = settings[KEY] as number | undefined
  if (previous !== undefined && previous >= CLEANUP_TARGET_DAYS) return { changed: false, path: real, previousDays: previous }

  settings[KEY] = CLEANUP_TARGET_DAYS // an existing key keeps its place; a new one goes last
  const output = JSON.stringify(settings, null, before ? indentOf(text) : 2) + (before ? (text.endsWith('\n') ? '\n' : '') : '\n')

  const temp = join(dirname(real), `.settings.json.${process.pid}.${randomBytes(4).toString('hex')}.tmp`)
  const mode = before ? before.mode & 0o777 : 0o600
  let fd: number | undefined
  try {
    fd = openSync(temp, 'wx', mode)
    writeSync(fd, output)
    fsyncSync(fd)
    closeSync(fd)
    fd = undefined
    chmodSync(temp, mode) // the umask must not change the mode the file had
    options.beforeRename?.()
    // Someone else (Claude Code writes this file too, decision 42) changed it since it was read: do not overwrite.
    let after: ReturnType<typeof statSync> | undefined
    try {
      after = statSync(real)
    } catch {
      after = undefined
    }
    const same = before ? after !== undefined && after.mtimeMs === before.mtimeMs && after.size === before.size && after.ino === before.ino : after === undefined
    if (!same) throw new CleanupError('settings.json changed while it was being updated; nothing was written. Try again.')
    renameSync(temp, real)
  } catch (error) {
    if (fd !== undefined) closeSync(fd)
    try {
      unlinkSync(temp)
    } catch {
      // never created, or already gone
    }
    throw error
  }
  return { changed: true, path: real, previousDays: previous }
}

interface ProfileLookup {
  get(id: ProfileId): Profile | undefined
  update(id: ProfileId, changes: { cleanupOfferedAt: string }): unknown
}

/** The Apply button: the write first, then the record that the offer was answered. Nothing is recorded when the write fails. */
export function applyCleanupForProfile(store: ProfileLookup, profileId: ProfileId, now: () => Date = () => new Date()): ApplyResult {
  const profile = store.get(profileId)
  if (!profile) throw new CleanupError('This profile no longer exists.')
  if (isSourceOnly(profile)) throw new CleanupError(sourceOnlyMessage(profile.name, 'cleanup'))
  if (linksSettings(profile)) throw new CleanupError('This profile uses the settings of another profile. Apply it on the source profile.')
  const result = applyCleanup(profile.configDir)
  store.update(profileId, { cleanupOfferedAt: now().toISOString() })
  return result
}

/** "No thanks": remembers the answer, writes nothing to the config dir. */
export function dismissCleanupForProfile(store: ProfileLookup, profileId: ProfileId, now: () => Date = () => new Date()): void {
  const profile = store.get(profileId)
  if (!profile) throw new CleanupError('This profile no longer exists.')
  if (isSourceOnly(profile)) throw new CleanupError(sourceOnlyMessage(profile.name, 'cleanup'))
  store.update(profileId, { cleanupOfferedAt: now().toISOString() })
}
