import { basename, join, relative, resolve, sep } from 'node:path'
import type { ArchiveRoot } from './copier'
import { copilotAcceptsSource, copilotSourceDirs } from './copilotLayout'

/**
 * Slice 77a (decisions 808, 809, 810, 811): what the archive copies of a Codex home, and where it puts it. Pure: no I/O.
 *
 * A Codex root copies only the rollouts (`sessions/**` and `archived_sessions/**`, `rollout-*.jsonl` and `rollout-*.jsonl.zst`)
 * and the pictures (`generated_images/**`, png, jpg, jpeg, webp). Everything else of a Codex home is never read: `auth.json`,
 * the SQLite files, locks, `installation_id`, caches, `history.jsonl`. The walk starts only in these three folders; this
 * allow-list is the second gate (a decoy named `auth.json` inside `sessions/` is still refused).
 */
export const CODEX_ARCHIVE_DIRS = ['sessions', 'archived_sessions', 'generated_images'] as const

const ROLLOUT_NAME = /^rollout-.+\.jsonl(?:\.zst)?$/
const PICTURE_NAME = /\.(?:png|jpe?g|webp)$/i

/** `relPath` is the path below the Codex home (`/` or the platform separator). True for a rollout or a picture in its folder. */
export function codexArchivable(relPath: string): boolean {
  const parts = relPath.split(/[\\/]/)
  if (parts.length < 2 || parts.some((p) => p === '' || p === '.' || p === '..')) return false
  const dir = parts[0]
  const name = parts[parts.length - 1]!
  if (dir === 'sessions' || dir === 'archived_sessions') return ROLLOUT_NAME.test(name)
  if (dir === 'generated_images') return PICTURE_NAME.test(name)
  return false
}

/** The path of `sourcePath` below the Codex home when it lies below it, else undefined. */
function belowHome(root: ArchiveRoot, sourcePath: string): string | undefined {
  const abs = resolve(sourcePath)
  if (abs.split(sep).includes('..')) return undefined
  const rel = relative(resolve(root.configDir), abs)
  if (rel === '' || rel.startsWith('..') || resolve(root.configDir, rel) !== abs) return undefined
  return rel
}

/** `<archive>/<account id>/codex/<folder of the source below the Codex home>`. Throws for anything `codexArchivable` refuses. */
export function codexArchiveDirFor(archiveRoot: string, root: ArchiveRoot, sourcePath: string): string {
  const rel = belowHome(root, sourcePath)
  if (rel === undefined || !codexArchivable(rel)) throw new Error('source is not a rollout or a picture below the Codex home')
  const dirRel = rel.slice(0, rel.length - basename(rel).length).replace(/[\\/]$/, '')
  return join(archiveRoot, root.profileId, 'codex', dirRel)
}

/** The folders the copier walks and watches for a root: `<configDir>/projects` for Claude, the three Codex folders for Codex, `session-state` for Copilot (slice 80a). */
export function sourceDirsOf(root: ArchiveRoot): string[] {
  if (root.layout === 'copilot') return copilotSourceDirs(root)
  if (root.layout === 'codex') return CODEX_ARCHIVE_DIRS.map((d) => join(root.configDir, d))
  return [join(root.configDir, 'projects')]
}

/** True when the copier may copy `sourcePath` for this root: any file below `projects` (Claude), a rollout or picture (Codex), a conversation file of a session folder (Copilot). */
export function acceptsSource(root: ArchiveRoot, sourcePath: string): boolean {
  if (root.layout === 'copilot') return copilotAcceptsSource(root, sourcePath)
  if (root.layout !== 'codex') return true
  const rel = belowHome(root, sourcePath)
  return rel !== undefined && codexArchivable(rel)
}
