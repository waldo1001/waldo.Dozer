import type { ArchiveHit, ArchiveProgress, ArchiveSearchQuery, Profile, SessionSummary } from '../../../shared/contracts'
import { RESUME_IN_TERMINAL_REASON, isSourceOnly } from '../../../shared/sourceOnly'

/** Pure helpers of the archive browser (slice 11); the component only wires them to the API. */

export interface SnippetPart {
  text: string
  mark: boolean
}

/** The FTS snippet marks matches with `[[` and `]]`; they become `<mark>` parts. Text is never treated as HTML. */
export function snippetParts(snippet: string): SnippetPart[] {
  const parts: SnippetPart[] = []
  let rest = snippet
  while (rest.length > 0) {
    const open = rest.indexOf('[[')
    if (open === -1) {
      parts.push({ text: rest, mark: false })
      break
    }
    if (open > 0) parts.push({ text: rest.slice(0, open), mark: false })
    const close = rest.indexOf(']]', open + 2)
    if (close === -1) {
      parts.push({ text: rest.slice(open + 2), mark: true })
      break
    }
    parts.push({ text: rest.slice(open + 2, close), mark: true })
    rest = rest.slice(close + 2)
  }
  return parts.filter((p) => p.text.length > 0)
}

export type ResumeState =
  | { kind: 'enabled'; profileId: string }
  | { kind: 'open'; sessionId: string }
  | { kind: 'disabled'; reason: string }

/**
 * Resume always runs under the hit's own profile: a transcript exists only in the config dir it was written to, and
 * imported "mixed" sessions keep their real profile id, so there is no profile choice. Disabled, with a reason, when
 * Claude Code no longer has the transcript or the profile is gone.
 */
export function resumeState(hit: ArchiveHit, profiles: Profile[], sessions: Pick<SessionSummary, 'id' | 'origin'>[]): ResumeState {
  if (sessions.some((s) => s.id === hit.sessionId && s.origin === 'claunes')) return { kind: 'open', sessionId: hit.sessionId }
  const profile = hit.profileId ? profiles.find((p) => p.id === hit.profileId && p.deletedAt === null) : undefined
  if (!profile) return { kind: 'disabled', reason: 'The profile this session ran under is deleted or unknown, so Claude Code cannot find its transcript.' }
  if (isSourceOnly(profile)) return { kind: 'disabled', reason: RESUME_IN_TERMINAL_REASON } // decision 60
  if (!hit.resumable) return { kind: 'disabled', reason: 'Claude Code no longer has this transcript (it was cleaned up). The archive copy is read-only.' }
  return { kind: 'enabled', profileId: profile.id }
}

const count = new Intl.NumberFormat('en-US')

/** The calm line at the top of the browser: the background import, then the indexing, nothing when both are done. */
export function progressLine(progress: Pick<ArchiveProgress, 'importedFiles' | 'pendingFiles' | 'copy' | 'indexing'> | null): string | null {
  if (!progress) return null
  if (progress.copy !== undefined) {
    if (progress.copy.total > progress.copy.done) return `Importing ${count.format(progress.copy.done)} of ${count.format(progress.copy.total)}`
    const indexing = progress.indexing ?? 0
    return indexing > 0 ? `Indexing ${count.format(indexing)} session${indexing === 1 ? '' : 's'}` : null
  }
  // Older payloads without the split: the plain counters.
  return progress.pendingFiles > 0 ? `Importing ${count.format(progress.importedFiles)} of ${count.format(progress.importedFiles + progress.pendingFiles)}` : null
}

export interface SearchForm {
  text: string
  profileId: string
  projectPath: string
  /** `YYYY-MM-DD` from the date inputs, or empty. */
  from: string
  to: string
}

export const EMPTY_FORM: SearchForm = { text: '', profileId: '', projectPath: '', from: '', to: '' }

export function buildQuery(form: SearchForm): ArchiveSearchQuery {
  const query: ArchiveSearchQuery = { text: form.text.trim() }
  if (form.profileId) query.profileIds = [form.profileId]
  if (form.projectPath) query.projectPath = form.projectPath
  if (form.from) query.from = `${form.from}T00:00:00.000Z`
  if (form.to) query.to = `${form.to}T23:59:59.999Z`
  return query
}

/** Decision-30 limit, stated where the user meets it: no results. */
export const EMPTY_RESULT_NOTE = 'Sub-agent and tool-result files are archived but not searched; only the main session text is.'

export { EXPORT_SECRETS_NOTE } from '../../../shared/archiveNotes'
