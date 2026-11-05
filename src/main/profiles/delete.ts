import { existsSync } from 'node:fs'
import { join, relative, isAbsolute } from 'node:path'
import type { ProfileId } from '../../shared/contracts'
import { paths } from '../platform/paths'
import { applyLinks, inspectPath, planLinks } from './links'
import { ProfileError, type ProfileStore } from './store'

export interface DeleteDeps {
  store: ProfileStore
  isBusy: (id: ProfileId) => boolean
  /** Moves a path to the Trash. Injected so tests never use the real one. */
  trash: (path: string) => Promise<void>
  env?: NodeJS.ProcessEnv
}

/** Decision 19: refuse while sessions run, unlink shared items, move the profile folder to the Trash, mark deleted. */
export async function deleteProfile(id: ProfileId, { store, isBusy, trash, env }: DeleteDeps): Promise<void> {
  const profile = store.get(id)
  if (!profile) throw new ProfileError('This profile no longer exists.')
  if (profile.isDefault) throw new ProfileError('The default profile uses ~/.claude and cannot be deleted from the app.')
  if (isBusy(id)) throw new ProfileError(`"${profile.name}" still has running sessions. Stop them first.`)
  const dependants = store.list().filter((p) => p.shareFromId === id)
  if (dependants.length > 0) {
    throw new ProfileError(`${dependants.map((p) => `"${p.name}"`).join(', ')} share from "${profile.name}". Stop sharing first.`)
  }

  const profilesRoot = join(paths.home(env), 'profiles')
  const folder = join(profilesRoot, id)
  const rel = relative(folder, profile.configDir)
  if (rel.startsWith('..') || isAbsolute(rel)) {
    throw new ProfileError(`The config folder of "${profile.name}" is outside the Claunes folder; it will not be moved.`)
  }

  // Unlink first, so the copy in the Trash holds no links into the source profile.
  applyLinks(planLinks(profile.configDir, null, [], inspectPath))
  if (existsSync(folder)) await trash(folder)
  store.markDeleted(id)
}
