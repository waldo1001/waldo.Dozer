import { isChatPath } from '../../../shared/chat'
import { isAssistantHit } from '../assistant/model'
import { isCodexAccount, isCopilotAccount } from '../../../shared/provider'
import { projectName } from '../overview/sessionTree'
import type { Account, ArchiveHit, ArchiveProgress, ArchiveSearchQuery, Profile, SessionSummary } from '../../../shared/contracts'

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

/** The archive root id of `~/.claude` (`SOURCE_ROOT_ID` in main; a test keeps them equal). Its sessions are history only. */
export const CLAUDE_HOME_ROOT = 'claude-home'

export const RESUME_IN_TERMINAL_REASON = 'Resume it in the terminal or Claude Desktop'

export type ResumeState =
  | { kind: 'enabled'; profileId: string; accountId: string; chat?: true }
  | { kind: 'open'; sessionId: string }
  | { kind: 'disabled'; reason: string }

/** The live profile a hit ran under. An import carries its account id where the profile id would be: no profile then. */
export function hitProfile(hit: Pick<ArchiveHit, 'profileId'>, profiles: readonly Profile[]): Profile | undefined {
  return hit.profileId ? profiles.find((p) => p.id === hit.profileId && p.deletedAt === null) : undefined
}

/** Slice 80b (P9): the live account behind a hit, for its provider tag; undefined for `~/.claude` history and for a deleted or unknown account (no tag then). */
export function hitAccount(hit: Pick<ArchiveHit, 'accountId'>, accounts: readonly Account[]): Account | undefined {
  if (!hit.accountId || hit.accountId === CLAUDE_HOME_ROOT) return undefined
  return accounts.find((a) => a.id === hit.accountId && a.deletedAt === null)
}

/** What to call the login behind a hit. */
export function hitAccountLabel(hit: Pick<ArchiveHit, 'accountId'>, accounts: readonly Account[]): string {
  if (hit.accountId === CLAUDE_HOME_ROOT) return '~/.claude history'
  return accounts.find((a) => a.id === hit.accountId && a.deletedAt === null)?.label ?? 'Unknown account'
}

const NO_TRANSCRIPT_REASON = 'Claude Code no longer has this transcript (it was cleaned up). The archive copy is read-only.'
/** Slice 80b (B6.2): a Copilot hit is resumable while its `events.jsonl` is still in the account's home. */
export const NO_COPILOT_SESSION_REASON = 'Copilot no longer has this session (its folder was deleted). The archive copy is read-only.'

/** Slice 45b (B20): what the hit line and the folder select call a folder; the chat folder is `Chat`. Slice 152e (E7): `Assistant` for a chat that is the Dozer Assistant. */
export function archiveFolderLabel(path: string, chatFolder: string, assistant = false): string {
  return isChatPath(path, chatFolder) ? (assistant ? 'Assistant' : 'Chat') : projectName(path)
}

/**
 * Resume runs under the account that owns the transcript (decisions 52, 62: it exists only in that config dir), with the
 * hit's own profile for its setup, or, for an import that has no profile of its own, the first profile (by name) attached
 * to that account. Disabled, with a reason, when the account or the transcript is gone, or no profile can carry it.
 */
export function resumeState(hit: ArchiveHit, profiles: Profile[], accounts: readonly Account[], sessions: Pick<SessionSummary, 'id' | 'origin'>[], chatFolder = ''): ResumeState {
  if (sessions.some((s) => s.id === hit.sessionId && s.origin === 'dozer')) return { kind: 'open', sessionId: hit.sessionId }
  if (hit.accountId === CLAUDE_HOME_ROOT) return { kind: 'disabled', reason: RESUME_IN_TERMINAL_REASON }
  const account = hit.accountId ? accounts.find((a) => a.id === hit.accountId && a.deletedAt === null) : undefined
  if (!account) return { kind: 'disabled', reason: 'The account this session ran under is deleted or unknown, so Claude Code cannot find its transcript.' }
  // Slice 45b (B20): a chat has no profile; it resumes as a chat on the account that owns its transcript.
  if (isChatPath(hit.projectPath, chatFolder)) {
    if (!hit.resumable) return { kind: 'disabled', reason: isCopilotAccount(account) ? NO_COPILOT_SESSION_REASON : NO_TRANSCRIPT_REASON }
    return { kind: 'enabled', profileId: '', accountId: account.id, chat: true }
  }
  const own = hitProfile(hit, profiles)
  const carrier = own ?? [...profiles].filter((p) => p.deletedAt === null && p.accountId === account.id).sort((a, b) => a.name.localeCompare(b.name))[0]
  if (!carrier) return { kind: 'disabled', reason: `No profile uses "${account.label}". Create or attach one to resume this session.` }
  // Slice 77b (B4.3): a Codex conversation resumes through its thread in Codex, not through a plain `.jsonl` of the archive (Codex may have compressed it).
  if (!hit.resumable && !isCodexAccount(account)) return { kind: 'disabled', reason: isCopilotAccount(account) ? NO_COPILOT_SESSION_REASON : NO_TRANSCRIPT_REASON }
  return { kind: 'enabled', profileId: carrier.id, accountId: account.id }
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
  /** Slice 14c: an account id, or empty for all accounts. */
  accountId: string
  projectPath: string
  /** Slice 30: Claude worktrees of the folder, set by a space's "Show all in Archive"; picking a folder by hand clears it. */
  alsoProjectPaths?: string[]
  /** Slice 219a: only Dozer's chats, set by Dozer's "Show all in Archive"; picking a folder by hand clears it. */
  assistantOnly?: boolean
  /** `YYYY-MM-DD` from the date inputs, or empty. */
  from: string
  to: string
}

export const EMPTY_FORM: SearchForm = { text: '', profileId: '', accountId: '', projectPath: '', from: '', to: '' }

export function buildQuery(form: SearchForm): ArchiveSearchQuery {
  const query: ArchiveSearchQuery = { text: form.text.trim() }
  // No text but a folder: a listing of that folder's sessions (a space's "Show all in Archive"), not a bounded search.
  if (query.text === '' && form.projectPath) query.limit = 500
  if (form.profileId) query.profileIds = [form.profileId]
  if (form.accountId) query.accountIds = [form.accountId]
  if (form.projectPath) query.projectPath = form.projectPath
  if (form.projectPath && form.alsoProjectPaths && form.alsoProjectPaths.length > 0) query.alsoProjectPaths = form.alsoProjectPaths.slice(0, 500)
  if (form.from) query.from = `${form.from}T00:00:00.000Z`
  if (form.to) query.to = `${form.to}T23:59:59.999Z`
  return query
}

/** Decision-30 limit, stated where the user meets it: no results. */
export const EMPTY_RESULT_NOTE = 'Sub-agent and tool-result files are archived but not searched; only the main session text is.'

export { EXPORT_SECRETS_NOTE } from '../../../shared/archiveNotes'

/** Slice 30: the folder filter a route carries (both keys, defensively read). */
export function routeArchiveFilter(route: { kind: string; [key: string]: unknown }): { projectPath: string; alsoProjectPaths: string[]; assistantOnly: boolean } {
  if (route.kind !== 'archive') return { projectPath: '', alsoProjectPaths: [], assistantOnly: false }
  const also = route['alsoProjectPaths']
  return {
    projectPath: typeof route['projectPath'] === 'string' ? route['projectPath'] : '',
    alsoProjectPaths: Array.isArray(also) ? also.filter((p): p is string => typeof p === 'string') : [],
    assistantOnly: route['assistantOnly'] === true
  }
}

/** Slice 219a: the note beside the heading while only Dozer's chats are listed. */
export const ASSISTANT_ONLY_NOTE = "Only Dozer's chats"

/** Slice 219a (B3.4): the hits to show; under the filter only those whose loaded session is an Assistant chat, order kept. */
export function visibleHits(
  hits: ArchiveHit[] | null,
  assistantOnly: boolean | undefined,
  summaries: readonly Pick<SessionSummary, 'id' | 'assistant'>[]
): ArchiveHit[] | null {
  if (assistantOnly !== true || hits === null) return hits
  return hits.filter((h) => isAssistantHit(h, summaries))
}

export function worktreesNote(count: number): string | null {
  if (count <= 0) return null
  return count === 1 ? 'Includes 1 Claude worktree of this folder' : `Includes ${count} Claude worktrees of this folder`
}
