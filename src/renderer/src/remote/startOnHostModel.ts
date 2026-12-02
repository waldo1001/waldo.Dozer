import type { Profile, ProfileId, Space, SpaceLink } from '../../../shared/contracts'
import { folderName } from '../../../shared/folderName'
import type { RemoteOpenGroup } from '../../../shared/remote'
import { matchSpace } from './spaceMatch'

/** Slice 135b (decisions 1567-1578): the rules of "New session on <Mac>…", pure. The JSX files only wire these functions. */

export type FolderResult = { kind: 'folder'; path: string } | { kind: 'pick'; note: string | null }

/**
 * P2, P7: the folder on the Mac. The remembered one when it is still there (else the picker with a note); else the Mac's own spaces matched
 * with slice 134's rules; else the picker at the Mac's home. Host paths are POSIX.
 */
export async function resolveFolder(
  space: Space,
  hostId: string,
  hostName: string,
  links: readonly SpaceLink[],
  miniSpaces: readonly Space[],
  folderExists: (path: string) => Promise<boolean>
): Promise<FolderResult> {
  const link = links.find((l) => l.spacePath === space.path && l.hostId === hostId)
  if (link !== undefined) {
    if (await folderExists(link.remotePath)) return { kind: 'folder', path: link.remotePath }
    return { kind: 'pick', note: `${link.remotePath} is no longer on ${hostName}.` }
  }
  const matched = matchSpace(miniSpaces, space.path, space.originKey ?? null)
  if (matched !== null) return { kind: 'folder', path: matched }
  return { kind: 'pick', note: null }
}

/** The parent folder of a POSIX path, or null for the root (the picker's home). */
export function parentOf(path: string): string | null {
  let p = path
  while (p.length > 1 && p.endsWith('/')) p = p.slice(0, -1)
  const i = p.lastIndexOf('/')
  if (i < 0) return null
  return i === 0 ? '/' : p.slice(0, i)
}

/** `folderExists` for a host: its parent lists an entry of that name; a rejection counts as missing. */
export function folderExistsOn(list: (path: string | null) => Promise<{ folders: { name: string }[] }>): (path: string) => Promise<boolean> {
  return async (path) => {
    try {
      const name = folderName(path)
      const listing = await list(parentOf(path))
      return listing.folders.some((f) => f.name === name)
    } catch {
      return false
    }
  }
}

/** P3: the Mac space of that folder: its default profile, else its last used one, when startable; else none. */
export function preselectProfile(folder: string, miniSpaces: readonly Space[], startable: readonly Profile[]): ProfileId | null {
  const space = miniSpaces.find((s) => s.path === folder)
  if (space === undefined) return null
  const ok = (id: ProfileId | null | undefined): id is ProfileId => id !== null && id !== undefined && startable.some((p) => p.id === id)
  if (ok(space.defaultProfileId)) return space.defaultProfileId
  if (ok(space.lastProfileId)) return space.lastProfileId
  return null
}

/** P8: the menu item of a Mac is enabled while its Remote group is open; else disabled with the reason as tooltip. */
export function menuItemState(group: RemoteOpenGroup | undefined, name: string): { enabled: boolean; title: string | null } {
  if (group?.state === 'open') return { enabled: true, title: null }
  if (group?.state === 'connecting') return { enabled: false, title: `Connecting to ${name}…` }
  return { enabled: false, title: `${name} is not reachable.` }
}
