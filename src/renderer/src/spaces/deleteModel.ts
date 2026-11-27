import type { SessionSummary, SpaceDeleteState, SpaceGitCheck } from '../../../shared/contracts'

function count(n: number, one: string, many: string): string {
  return `${n} ${n === 1 ? one : many}`
}

/** Slice 90 (B10): the question of the Trash confirm. */
export function trashQuestion(name: string, state: Pick<SpaceDeleteState, 'sessions' | 'folderExists'>): string {
  if (!state.folderExists) return `The folder is already gone. Move its ${count(state.sessions, 'session', 'sessions')} to the Trash?`
  if (state.sessions === 0) return `Move ${name} to the Trash?`
  return `Move ${name} and its ${count(state.sessions, 'session', 'sessions')} to the Trash?`
}

/** Slice 90 (B10): the git line of the Trash confirm; null when there is nothing to warn about (or the check is not back yet). */
export function gitWarning(check: SpaceGitCheck | null): string | null {
  if (check === null || check.kind === 'none') return null
  if (check.kind === 'failed') return 'Could not check git.'
  const parts: string[] = []
  if (check.changes > 0) parts.push(`${count(check.changes, 'uncommitted change', 'uncommitted changes')}`)
  if (check.unpushed > 0) parts.push(`${count(check.unpushed, 'commit not pushed', 'commits not pushed')}`)
  return parts.length === 0 ? null : parts.join(', ')
}

/** Slice 90 (B10): the line the Hidden group keeps after a Trash that left history files behind. */
export function failedFilesNote(n: number): string | null {
  return n > 0 ? `${count(n, 'history file', 'history files')} could not be moved` : null
}

/** Slice 90 (B11): the summaries that stay once the sessions of `path` and of the folders inside it are trashed. */
export function droppedByTrash(summaries: readonly SessionSummary[], path: string): SessionSummary[] {
  return summaries.filter((s) => !(s.projectPath === path || s.projectPath.startsWith(`${path}/`)))
}

/** Slice 93a (B3): the muted hint on a hidden row that still has live sessions; null when there are none. */
export function openSessionsHint(n: number): string | null {
  return n > 0 ? count(n, 'open session', 'open sessions') : null
}

/** Slice 93a (B4): the note under the Hidden spaces header when the row states could not be loaded. */
export function statesErrorNote(message: string): string {
  return `Could not check the hidden spaces: ${message}`
}
