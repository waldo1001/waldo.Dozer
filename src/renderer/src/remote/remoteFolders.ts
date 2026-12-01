import type { SessionSummary } from '../../../shared/contracts'
import { folderName } from '../../../shared/folderName'

/** Slice 133: one folder of a host group in the Remote section. `key` is the folder path on that Mac (worktrees cut to their repo). */
export interface RemoteFolderGroup {
  key: string
  label: string
  sessions: SessionSummary[]
}

const WORKTREES = '/.claude/worktrees/'

/** Slice 133 (P3): the folder a session belongs to; a Claude worktree belongs to its repo. Host paths are POSIX (slice 122 P23). */
export function folderKey(projectPath: string): string {
  let path = projectPath
  while (path.length > 1 && path.endsWith('/')) path = path.slice(0, -1)
  const i = path.indexOf(WORKTREES)
  return i > 0 ? path.slice(0, i) : path
}

/** The parent folder's name of a key, or null when the parent is the root or empty. */
function parentName(key: string): string | null {
  const parent = key.slice(0, key.lastIndexOf('/'))
  if (parent === '' || parent === '/') return null
  return folderName(parent)
}

/** Slice 133 (P2, P4, P5): the sessions of one host grouped per folder, folders in order of their first session. */
export function folderGroups(sessions: readonly SessionSummary[]): RemoteFolderGroup[] {
  const byKey = new Map<string, SessionSummary[]>()
  for (const session of sessions) {
    const key = folderKey(session.projectPath)
    const list = byKey.get(key)
    if (list) list.push(session)
    else byKey.set(key, [session])
  }
  const names = new Map<string, number>()
  for (const key of byKey.keys()) names.set(folderName(key), (names.get(folderName(key)) ?? 0) + 1)
  return [...byKey.entries()].map(([key, list]) => {
    const name = folderName(key)
    const parent = (names.get(name) ?? 0) > 1 ? parentName(key) : null
    return { key, label: parent === null ? name : `${parent}/${name}`, sessions: list }
  })
}
