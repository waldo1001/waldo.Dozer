import type { Account, AccountId, Profile, Space } from '../../shared/contracts'
import { SPACES_MAX } from '../../shared/assistant'
import { isCodexAccount, isCopilotAccount } from '../../shared/provider'

/** Slice 152d (D2): the spaces and profiles the Assistant may name, and the target of one action. Pure: everything outside is injected. */

export interface TargetDeps {
  spaces(): Space[]
  profiles(): Profile[]
  getAccount(id: AccountId): Account | undefined
  isDirectory(path: string): boolean
}

const NOT_A_SPACE = "That folder is not one of the user's spaces. Call list_spaces and use a path from it."

/** Not deleted, and its account exists, is not deleted and is a Claude account. */
function usableAccount(deps: TargetDeps, profile: Profile | undefined): Account | undefined {
  if (!profile || profile.deletedAt) return undefined
  const account = profile.accountId ? deps.getAccount(profile.accountId) : undefined
  if (!account || account.deletedAt || isCodexAccount(account) || isCopilotAccount(account)) return undefined
  return account
}

/** The profile of a space: its default, else the last used there, when that profile is usable. */
function profileOfSpace(deps: TargetDeps, space: Space): { profile: Profile; account: Account } | undefined {
  const id = space.defaultProfileId ?? space.lastProfileId
  if (id === null) return undefined
  const profile = deps.profiles().find((p) => p.id === id)
  const account = usableAccount(deps, profile)
  return profile && account ? { profile, account } : undefined
}

const byName = (a: string, b: string): number => (a.toLowerCase() < b.toLowerCase() ? -1 : a.toLowerCase() > b.toLowerCase() ? 1 : 0)
const stripSlashes = (path: string): string => {
  const cut = path.replace(/[\\/]+$/, '')
  return cut === '' ? path : cut
}

/** The spaces the user sees, latest activity first, ties by path. */
function shownSpaces(deps: TargetDeps): Space[] {
  return deps
    .spaces()
    .filter((s) => !s.hidden)
    .sort((a, b) => (a.lastActivityAt < b.lastActivityAt ? 1 : a.lastActivityAt > b.lastActivityAt ? -1 : a.path < b.path ? -1 : a.path > b.path ? 1 : 0))
}

/** Slice 258e (B8.2): the same spaces as `listSpacesText`, as data. */
export function listSpacesRows(deps: TargetDeps): Array<{ name: string; path: string; profile: string | null }> {
  return shownSpaces(deps)
    .slice(0, SPACES_MAX)
    .map((s) => ({ name: s.name, path: s.path, profile: profileOfSpace(deps, s)?.profile.name ?? null }))
}

export function listSpacesText(deps: TargetDeps): string {
  const spaces = shownSpaces(deps)
  if (spaces.length === 0) return 'There are no spaces yet. The user starts a first session in a folder with New session.'
  const rows = spaces.slice(0, SPACES_MAX).map((s, i) => {
    const target = profileOfSpace(deps, s)
    return `${i + 1}. ${s.name} | ${s.path} | profile: ${target ? `${target.profile.name} (${target.account.label})` : 'none'}`
  })
  if (spaces.length > SPACES_MAX) rows.push(`and ${spaces.length - SPACES_MAX} more spaces.`)
  return rows.join('\n')
}

/** The usable profiles, by name (case-insensitive), ties by id. */
function usableProfiles(deps: TargetDeps): Array<{ profile: Profile; account: Account }> {
  return deps
    .profiles()
    .flatMap((profile) => {
      const account = usableAccount(deps, profile)
      return account ? [{ profile, account }] : []
    })
    .sort((a, b) => byName(a.profile.name, b.profile.name) || (a.profile.id < b.profile.id ? -1 : a.profile.id > b.profile.id ? 1 : 0))
}

export function listProfilesText(deps: TargetDeps): string {
  const rows = usableProfiles(deps).map(({ profile, account }) => `${profile.name} | account: ${account.label}`)
  return rows.length === 0 ? 'There is no Claude profile yet.' : rows.join('\n')
}

/** Slice 262b (B5.2): the profile a name stands for: case-insensitive and trimmed, among the usable ones. */
export function resolveProfile(deps: TargetDeps, name: string): { ok: true; profile: Profile; account: Account } | { ok: false; error: string } {
  const wanted = name.trim().toLowerCase()
  const named = usableProfiles(deps).filter(({ profile }) => profile.name.trim().toLowerCase() === wanted)
  if (named.length === 0) return { ok: false, error: `No Claude profile is named "${name}". Call list_profiles.` }
  if (named.length > 1) return { ok: false, error: `Two profiles are named "${name}". Ask the user to rename one.` }
  const [only] = named
  return { ok: true, profile: only!.profile, account: only!.account }
}

/** The first failing check gives the error text. */
export function resolveTarget(
  deps: TargetDeps,
  input: { space: string; profile?: string }
): { ok: true; space: Space; profile: Profile; account: Account } | { ok: false; error: string } {
  const fail = (error: string): { ok: false; error: string } => ({ ok: false, error })
  const wanted = typeof input.space === 'string' ? stripSlashes(input.space) : ''
  const space = deps.spaces().find((s) => !s.hidden && stripSlashes(s.path) === wanted)
  if (!space) return fail(NOT_A_SPACE)
  if (!deps.isDirectory(space.path)) return fail('That folder no longer exists.')
  if (input.profile !== undefined) {
    const named = resolveProfile(deps, input.profile)
    return named.ok ? { ok: true, space, profile: named.profile, account: named.account } : named
  }
  const own = profileOfSpace(deps, space)
  if (!own) return fail('That space has no profile yet. Call list_profiles and ask the user which profile to use.')
  return { ok: true, space, profile: own.profile, account: own.account }
}
