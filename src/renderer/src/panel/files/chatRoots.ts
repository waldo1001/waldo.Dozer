import type { FilePreview } from '../../../../shared/contracts'

/** Slice 91b: the pure logic of the "From the chat" roots of the Files tab (decisions 1057-1066). */

/** `child` is `parent` or lies below it, whole segments only (`/a/mx` is not inside `/a/m`). */
export function isInsidePath(child: string, parent: string): boolean {
  if (child === parent) return true
  const base = parent.endsWith('/') ? parent : parent + '/'
  return child.startsWith(base)
}

/** `from` first, `to` last, every folder between; `[]` when `to` is not under `from`. */
export function chain(from: string, to: string): string[] {
  if (!isInsidePath(to, from)) return []
  const out = [from]
  const base = from.endsWith('/') ? from : from + '/'
  let current = from
  for (const part of to.slice(base.length).split('/').filter(Boolean)) {
    current = current.endsWith('/') ? current + part : `${current}/${part}`
    out.push(current)
  }
  return out
}

/** `home/x` → `~/x`, `home` → `~`; anything else, and any path while `home` is unknown, as it is. */
export function homeLabel(path: string, home: string | null): string {
  if (!home) return path
  if (path === home) return '~'
  const base = home.endsWith('/') ? home : home + '/'
  return path.startsWith(base) ? `~/${path.slice(base.length)}` : path
}

/** P5: where a clicked outside folder goes. Under a root: reuse it. Otherwise it goes on top and absorbs the roots below it. */
export function placeChatFolder(roots: readonly string[], path: string): { roots: string[]; root: string; expandTo: string } {
  const holder = roots.find((root) => isInsidePath(path, root))
  if (holder !== undefined) return { roots: [...roots], root: holder, expandTo: path }
  const absorbed = roots.filter((root) => isInsidePath(root, path))
  return { roots: [path, ...roots.filter((root) => !absorbed.includes(root))], root: path, expandTo: absorbed[0] ?? path }
}

export type OpenRoute = { kind: 'folder'; path: string; outside: boolean; missing: boolean } | { kind: 'preview' }

/** B4.1: what a `files.read` answer for a chat click means. */
export function routeOpen(result: FilePreview | Error, asked: string): OpenRoute {
  if (result instanceof Error || result.kind !== 'none') return { kind: 'preview' }
  if (result.reason === 'folder') return { kind: 'folder', path: result.path, outside: result.outsideProject, missing: false }
  if (result.reason === 'missing' && asked.endsWith('/')) return { kind: 'folder', path: result.path, outside: result.outsideProject, missing: true }
  return { kind: 'preview' }
}
