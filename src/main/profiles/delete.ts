import { existsSync, readdirSync } from 'node:fs'
import { isAbsolute, join, relative } from 'node:path'
import type { AccountId, ProfileId } from '../../shared/contracts'
import { mapLegacy, type LegacyOption } from '../platform/legacyPath'
import { paths } from '../platform/paths'
import { ProfileError, type ProfileStore } from './store'

export interface DeleteDeps<Id extends string> {
  store: ProfileStore
  isBusy: (id: Id) => boolean
  /** Moves a path to the Trash. Injected so tests never use the real one. */
  trash: (path: string) => Promise<void>
  env?: NodeJS.ProcessEnv
  /**
   * Slice 190c (P1): after the move to `~/.dozer`, an account made before it still stores a `configDir` under `~/.claunes`. With this option
   * that path is read where the data really is (`~/.dozer/...`) while `~/.claunes` is the link. Absent: no mapping. Wired by `currentLegacy()`.
   */
  legacy?: LegacyOption
}

const inside = (parent: string, child: string): boolean => {
  const rel = relative(parent, child)
  return rel !== '' && !rel.startsWith('..') && !isAbsolute(rel)
}

/**
 * Decision 62: an account can go when no live profile uses it and none of its sessions runs. Its config dir (login,
 * transcripts) moves to the Trash: the whole `accounts/<id>` folder (which also holds the MCP servers file of slice 19b), or, for an
 * account migrated from a v1 profile (decision 66), only its `claude` config dir, because `profiles/<id>` may also hold a profile's
 * setup, plus `accounts/<id>` when that folder exists.
 */
export async function deleteAccount(id: AccountId, { store, isBusy, trash, env, legacy }: DeleteDeps<AccountId>): Promise<void> {
  const account = store.getAccount(id)
  if (!account) throw new ProfileError('This account no longer exists.')
  const attached = store.list().filter((p) => p.accountId === id)
  if (attached.length > 0) {
    const many = attached.length > 1
    throw new ProfileError(`${attached.map((p) => `"${p.name}"`).join(', ')} ${many ? 'use' : 'uses'} "${account.label}". Attach ${many ? 'them' : 'it'} to another account or delete ${many ? 'them' : 'it'} first.`)
  }
  if (isBusy(id)) throw new ProfileError(`"${account.label}" still has running sessions. Stop them first.`)

  const home = paths.home(env)
  const configDir = mapLegacy(account.configDir, legacy)
  if (!inside(home, configDir)) {
    throw new ProfileError(`The config folder of "${account.label}" is outside the Dozer folder; it will not be moved.`)
  }
  const ownFolder = join(home, 'accounts', id)
  // Slice 66, B8 and slice 70, B8: a Codex or Copilot account's folder holds its login and history; the whole `accounts/<id>` moves in one go.
  const own = ['claude', 'codex', 'copilot'].some((name) => configDir === join(ownFolder, name))
  const target = own ? ownFolder : configDir
  if (existsSync(target)) await trash(target)
  // Slice 19b: the MCP servers file lives in `accounts/<id>`, outside the config dir. A migrated account's target above was only its config dir.
  if (target !== ownFolder && existsSync(ownFolder)) await trash(ownFolder)
  store.markAccountDeleted(id)
}

/**
 * Decision 19, after 62: refuse while sessions run, move the profile's own folder (`profiles/<id>`, where slice 14b
 * builds the injected setup) to the Trash, mark the profile deleted. The account and its login are never touched. A
 * migrated profile's folder may still hold the account's config dir: then only the other entries move.
 */
export async function deleteProfile(id: ProfileId, { store, isBusy, trash, env, legacy }: DeleteDeps<ProfileId>): Promise<void> {
  const profile = store.get(id)
  if (!profile) throw new ProfileError('This profile no longer exists.')
  if (isBusy(id)) throw new ProfileError(`"${profile.name}" still has running sessions. Stop them first.`)

  const folder = paths.profileDir(id, env)
  if (existsSync(folder)) {
    const accountDirs = store.listAccounts().map((a) => mapLegacy(a.configDir, legacy)).filter((dir) => dir === folder || inside(folder, dir))
    if (accountDirs.length === 0) {
      await trash(folder)
    } else if (!accountDirs.includes(folder)) {
      // Keep every entry that is, or contains, a live account's config dir.
      const keep = new Set(accountDirs.map((dir) => join(folder, relative(folder, dir).split('/')[0] ?? '')))
      for (const entry of readdirSync(folder)) {
        const path = join(folder, entry)
        if (!keep.has(path)) await trash(path)
      }
    }
  }
  store.markDeleted(id)
}
