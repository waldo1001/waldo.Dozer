import { promises as fs } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import type { RemoteFolder, RemoteFolderList } from '../../shared/contracts'
import { isRefused } from '../files/boundary'

/** Slice 122e, B5.1: the folder picker of a host. At most this many sub-folders are returned; `more` says there are others. */
export const MAX_FOLDERS = 500
const NOT_AVAILABLE = 'That folder is not available.'

export interface ListFoldersDeps {
  home: string
  /** The locked places of decision 136 (`refusedRoots` of the files service). */
  refusedRoots(): string[]
  /** `dev:ino` of a path, `null` when it does not exist (a throw refuses: the identity cannot be told). Optional: without it only names are compared. */
  idOf?(path: string): string | null
}

/**
 * `path` null is the home folder. The real path is resolved first; a path that is not a readable folder, or that is (or lies inside) a refused
 * root, rejects `That folder is not available.` The renderer is untrusted, so this is the whole gate: nothing here reads file content.
 */
export async function listFolders(path: string | null, deps: ListFoldersDeps): Promise<RemoteFolderList> {
  const asked = path === null ? deps.home : path
  if (typeof asked !== 'string' || asked.length === 0 || asked.length > 4096 || asked.includes('\0')) throw new Error(NOT_AVAILABLE)
  let real: string
  try {
    real = await fs.realpath(resolve(asked))
    if (!(await fs.stat(real)).isDirectory()) throw new Error(NOT_AVAILABLE)
  } catch {
    throw new Error(NOT_AVAILABLE)
  }
  const roots = deps.refusedRoots()
  // The way the files service does it (decision 136): the refused roots by name and, when `idOf` is given, by device and inode, so an alias is refused too.
  const refusedIds = new Set<string>()
  if (deps.idOf) {
    for (const root of roots) {
      try {
        const id = deps.idOf(root)
        if (id !== null) refusedIds.add(id)
      } catch {
        // a root that cannot be examined still matches by name
      }
    }
  }
  const ctx = { projectReal: '', grants: new Set<string>(), refusedRoots: roots, refusedIds, ...(deps.idOf ? { idOf: deps.idOf } : {}) }
  // Both spellings: the root of the list may be given by its link-free path only.
  if (isRefused(real, ctx) || isRefused(resolve(asked), ctx)) throw new Error(NOT_AVAILABLE)
  let entries
  try {
    entries = await fs.readdir(real, { withFileTypes: true })
  } catch {
    throw new Error(NOT_AVAILABLE)
  }
  const names: string[] = []
  for (const entry of entries) {
    if (entry.name.startsWith('.')) continue
    if (entry.isDirectory()) names.push(entry.name)
    else if (entry.isSymbolicLink()) {
      try {
        if ((await fs.stat(join(real, entry.name))).isDirectory()) names.push(entry.name)
      } catch {
        // a dangling link is no folder
      }
    }
  }
  names.sort((a, b) => a.localeCompare(b, undefined, { sensitivity: 'base' }))
  const shown = names.slice(0, MAX_FOLDERS)
  const folders: RemoteFolder[] = await Promise.all(
    shown.map(async (name) => {
      const full = join(real, name)
      const isRepo = await fs.access(join(full, '.git')).then(
        () => true,
        () => false
      )
      return { path: full, name, isRepo }
    })
  )
  const parent = dirname(real)
  return { path: real, parent: parent === real ? null : parent, folders, more: names.length > MAX_FOLDERS }
}
