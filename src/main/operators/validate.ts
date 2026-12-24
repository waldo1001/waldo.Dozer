import { realpathSync, statSync } from 'node:fs'
import { isAbsolute } from 'node:path'
import type { Operator, Profile } from '../../shared/contracts'
import { BUILT_IN_NAME, INSTRUCTIONS_MAX, OPERATOR_NAME_MAX, homeKeyOf, operatorOfPath } from '../../shared/operators'
import { isInside } from './home'

/** Slice 210 (B2): the rules of an operator, each with the literal text of the spec. Pure; the service chains them. */
export type Checked<T> = { ok: true; value: T } | { ok: false; error: string }

const COLOR = /^#[0-9a-fA-F]{6}$/
const segmenter = new Intl.Segmenter(undefined, { granularity: 'grapheme' })

const fail = (error: string): { ok: false; error: string } => ({ ok: false, error })

/** B2.1 (P11): trimmed, 1 to 40 characters, unique ignoring case among the operators not removed (`selfId` excepted) and not `Dozer`. */
export function validateName(raw: unknown, operators: readonly Pick<Operator, 'id' | 'name' | 'removedAt'>[], selfId?: string): Checked<string> {
  const name = typeof raw === 'string' ? raw.trim() : ''
  if (name === '') return fail('Give it a name.')
  if ([...name].length > OPERATOR_NAME_MAX) return fail(`Names can be ${OPERATOR_NAME_MAX} characters at most.`)
  const lower = name.toLowerCase()
  if (lower === BUILT_IN_NAME.toLowerCase() || operators.some((o) => o.removedAt === null && o.id !== selfId && o.name.toLowerCase() === lower)) {
    return fail(`Another operator is already called ${name}.`)
  }
  return { ok: true, value: name }
}

export interface ProfileLookup {
  getProfile(id: string): Pick<Profile, 'deletedAt'> | undefined
}

/** B2.2, B1.1 of slice 214 (P1): the profile exists and is not deleted; any provider runs an operator. */
export function validateProfile(profileId: unknown, lookup: ProfileLookup): Checked<string> {
  if (typeof profileId !== 'string' || profileId === '') return fail('Profile not found.')
  const profile = lookup.getProfile(profileId)
  if (profile === undefined || profile.deletedAt !== null) return fail('Profile not found.')
  return { ok: true, value: profileId }
}

/** B2.3: `null` or exactly one grapheme. */
export function validateIcon(icon: unknown): Checked<string | null> {
  if (icon === null) return { ok: true, value: null }
  if (typeof icon !== 'string' || [...segmenter.segment(icon)].length !== 1) return fail('One emoji or one letter.')
  return { ok: true, value: icon }
}

/** B2.3: `null` or `#rrggbb`. */
export function validateColor(color: unknown): Checked<string | null> {
  if (color === null) return { ok: true, value: null }
  if (typeof color !== 'string' || !COLOR.test(color)) return fail('Pick a colour.')
  return { ok: true, value: color }
}

/** B2.4 (P13): at most 20,000 characters, stored as typed. */
export function validateInstructions(text: unknown): Checked<string> {
  if (typeof text !== 'string') return fail('Instructions can be 20,000 characters at most.')
  if (text.length > INSTRUCTIONS_MAX) return fail('Instructions can be 20,000 characters at most.')
  return { ok: true, value: text }
}

export interface FolderCheckDeps {
  /** The real path of the chat folder. */
  chatFolder: string
  dozerHome: string
  operators: readonly Operator[]
}

const real = (path: string): string => {
  try {
    return realpathSync(path)
  } catch {
    return path
  }
}

/**
 * B2.5 (P4, P8): an existing folder is resolved with `realpathSync` first, then refused in this order: missing or not a folder, the chat folder,
 * `DOZER_HOME` or inside it, a Claude worktree (slice 218), a folder an operator already has. Both ends are compared as real paths.
 */
export function checkExistingFolder(path: string, deps: FolderCheckDeps): { ok: true; realPath: string } | { ok: false; error: string } {
  let realPath: string
  try {
    // A relative path would resolve against main's working folder: refuse it before `realpathSync` (as `sessions:start` does).
    if (typeof path !== 'string' || !isAbsolute(path)) throw new Error('no absolute path')
    realPath = realpathSync(path)
    if (!statSync(realPath).isDirectory()) throw new Error('not a folder')
  } catch {
    return { ok: false, error: 'Folder not found.' }
  }
  if (realPath === real(deps.chatFolder)) return { ok: false, error: 'This folder belongs to chats.' }
  if (isInside(real(deps.dozerHome), realPath)) return { ok: false, error: "This folder is part of Dozer's own data." }
  // Slice 218 (B2): a worktree is its repo for every list of Dozer, so it cannot be an operator's folder of its own.
  if (homeKeyOf(realPath) !== realPath) return { ok: false, error: 'This folder is a Claude worktree. Pick its repo instead.' }
  const owner = operatorOfPath(deps.operators, realPath)
  if (owner !== undefined) return { ok: false, error: `This folder already belongs to ${owner.name}.` }
  return { ok: true, realPath }
}
