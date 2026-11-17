import { join, relative, resolve, sep } from 'node:path'
import type { ArchiveRoot } from './copier'

/**
 * Slice 80a (P1, P2, P3): what the archive copies of a Copilot home, and where it puts it. Pure: no I/O.
 *
 * A Copilot root copies only the conversation files below `<home>/session-state/<session id>/`: `events.jsonl`, `workspace.yaml`,
 * `plan.md`, and every regular file below `checkpoints/`, `files/` and `research/`. Everything else of a Copilot home is never read:
 * `config.json` (the login), settings, logs, `session-store.db`, MCP and OAuth files, plugins; and inside `session-state`: `session.db*`,
 * locks and holds, dot files and anything else. The walk starts only in `session-state/`; this allow-list is the second gate.
 */
export const SESSION_DIR = /^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/
export const COPILOT_SESSION_FILES = ['events.jsonl', 'workspace.yaml', 'plan.md'] as const
export const COPILOT_SESSION_FOLDERS = ['checkpoints', 'files', 'research'] as const

const STATE_DIR = 'session-state'

/** A name that is refused wherever it sits: locks, holds, the plan session's database and its WAL files. */
function refusedName(name: string): boolean {
  return name.endsWith('.lock') || name.endsWith('.hold') || name.startsWith('session.db')
}

/** `relPath` is the path below the Copilot home (`/` or the platform separator). True for a conversation file of a session folder. */
export function copilotArchivable(relPath: string): boolean {
  const parts = relPath.split(/[\\/]/)
  if (parts.length < 3 || parts.some((p) => p === '' || p === '.' || p === '..' || p.startsWith('.'))) return false
  if (parts[0] !== STATE_DIR || !SESSION_DIR.test(parts[1]!)) return false
  const name = parts[parts.length - 1]!
  if (refusedName(name)) return false
  if (parts.length === 3) return (COPILOT_SESSION_FILES as readonly string[]).includes(name)
  return (COPILOT_SESSION_FOLDERS as readonly string[]).includes(parts[2]!)
}

/** The path of `sourcePath` below the Copilot home when it lies below it, else undefined. */
function belowHome(root: ArchiveRoot, sourcePath: string): string | undefined {
  const abs = resolve(sourcePath)
  if (abs.split(sep).includes('..')) return undefined
  const rel = relative(resolve(root.configDir), abs)
  if (rel === '' || rel.startsWith('..') || resolve(root.configDir, rel) !== abs) return undefined
  return rel
}

/** `<archive>/<account id>/copilot/<folder of the source below the Copilot home>`. Throws for anything `copilotArchivable` refuses. */
export function copilotArchiveDirFor(archiveRoot: string, root: ArchiveRoot, sourcePath: string): string {
  const rel = belowHome(root, sourcePath)
  if (rel === undefined || !copilotArchivable(rel)) throw new Error('source is not a Copilot session file below the Copilot home')
  const parts = rel.split(/[\\/]/)
  return join(archiveRoot, root.profileId, 'copilot', ...parts.slice(0, -1))
}

/** The one folder the copier walks and watches for a Copilot root. */
export function copilotSourceDirs(root: ArchiveRoot): string[] {
  return [join(root.configDir, STATE_DIR)]
}

/** True when the copier may copy `sourcePath` for this Copilot root. */
export function copilotAcceptsSource(root: ArchiveRoot, sourcePath: string): boolean {
  const rel = belowHome(root, sourcePath)
  return rel !== undefined && copilotArchivable(rel)
}
