import { promises as fs } from 'node:fs'
import type { ChatEvent, ContentBlock, SessionId, SessionSummary } from '../../shared/contracts'
import { EXPORT_SECRETS_NOTE } from '../../shared/archiveNotes'
import { toolSummary } from '../../shared/toolSummary'
import type { ClaunesDb } from '../db/database'
import { makeSessionsRepo } from '../db/repositories'
import { archiveReplay, type CopilotRoute, type ReplayOptions } from './replay'

/**
 * Markdown export of an archived session (slice 11). The export is the user's own explicit copy, so it is faithful:
 * nothing is redacted (the index masks secrets, the archive and this export do not). The save confirmation says so.
 */

export interface ExportMeta {
  sessionId: SessionId
  profile: string
  project: string
  startedAt: string
  endedAt: string
  turns: number
}

export { EXPORT_SECRETS_NOTE }

/** The export is the whole conversation: no event cap, no cut tool output (the Claude replay and the Codex route both get these). */
export const EXPORT_REPLAY_LIMITS: ReplayOptions = { maxToolOutput: Infinity, maxEvents: Infinity }

/** The read-only Codex route of the archive window (slice 77b): the conversation of a Codex row, from `thread/read` or the archive copy. */
export type CodexRoute = (summary: SessionSummary) => Promise<ChatEvent[]>

const yamlString = (value: string): string => JSON.stringify(value)

/** A code fence longer than any run of backticks inside the text, so tool output cannot close it early. */
function fence(text: string, lang = ''): string {
  let longest = 0
  for (const run of text.match(/`+/g) ?? []) longest = Math.max(longest, run.length)
  const ticks = '`'.repeat(Math.max(3, longest + 1))
  return `${ticks}${lang}\n${text}\n${ticks}`
}

function toolBlock(block: Extract<ContentBlock, { type: 'tool_use' }>, result: { content: string; isError: boolean } | undefined): string {
  const summary = toolSummary(block.name, block.input)
  const title = `${summary ? `${block.name}: ${summary}` : block.name}${result?.isError ? ' (error)' : ''}`
  const parts = [`<details><summary>${escapeHtml(title)}</summary>`, '', 'Input:', '', fence(JSON.stringify(block.input, null, 2), 'json')]
  if (result) parts.push('', 'Result:', '', fence(result.content))
  parts.push('', '</details>')
  return parts.join('\n')
}

const escapeHtml = (text: string): string => text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')

/**
 * Pure. `## You` / `## Claude` (`## Codex` for a Codex session, slice 79; `## Copilot`, slice 80b) sections; tool calls (with their result) and thinking as collapsed `<details>` blocks.
 * A Codex or Copilot (slice 85a) picture is one `Picture: <prompt>` line (no bytes, no path); a notice is a quoted line.
 */
export function toMarkdown(events: ChatEvent[], meta: ExportMeta, agentName: 'Claude' | 'Codex' | 'Copilot' = 'Claude'): string {
  const results = new Map<string, { content: string; isError: boolean }>()
  for (const event of events) if (event.type === 'tool_result') results.set(event.toolUseId, { content: event.content, isError: event.isError })

  const out: string[] = [
    '---',
    `session: ${yamlString(meta.sessionId)}`,
    `profile: ${yamlString(meta.profile)}`,
    `project: ${yamlString(meta.project)}`,
    `started: ${yamlString(meta.startedAt)}`,
    `ended: ${yamlString(meta.endedAt)}`,
    `turns: ${meta.turns}`,
    '---'
  ]
  let speaker: string | null = null
  const heading = (who: string): void => {
    if (speaker === who) return
    speaker = who
    out.push('', `## ${who}`)
  }

  for (const event of events) {
    if (event.type === 'user_message') {
      heading('You')
      out.push('', event.text)
    } else if (event.type === 'assistant_message') {
      for (const block of event.blocks) {
        heading(agentName)
        if (block.type === 'text') out.push('', block.text)
        else if (block.type === 'thinking') out.push('', '<details><summary>Thinking</summary>', '', block.text, '', '</details>')
        else out.push('', toolBlock(block, results.get(block.id)))
      }
    } else if (event.type === 'codex_picture' || event.type === 'copilot_picture') {
      heading(agentName)
      out.push('', event.prompt ? `Picture: ${event.prompt.replace(/\s+/g, ' ').trim()}` : 'Picture')
    } else if (event.type === 'notice') {
      out.push('', ...event.text.split(/\r\n|\r|\n/).map((line) => `> ${line}`))
    }
  }
  return out.join('\n') + '\n'
}

interface ProfileNames {
  get(id: string): { name: string } | undefined
}

/** Meta from the session row: what the index recorded, with the profile's name when the profile still exists. */
export function metaFor(cdb: ClaunesDb, sessionId: SessionId, profiles: ProfileNames): ExportMeta {
  const row = makeSessionsRepo(cdb).get(sessionId)
  if (!row) throw new Error('This session is not in the archive index (yet).')
  return {
    sessionId,
    profile: profiles.get(row.profileId)?.name ?? (row.profileId ? `${row.profileId} (profile removed)` : 'unknown account'),
    project: row.projectPath,
    startedAt: row.startedAt,
    endedAt: row.endedAt ?? row.startedAt,
    turns: row.turns
  }
}

/** A Codex session goes through the archive window's read-only route (`codexRoute`, unlimited), every other session through its Claude transcript. */
export async function exportMarkdown(cdb: ClaunesDb, sessionId: SessionId, profiles: ProfileNames, codexRoute: CodexRoute, copilotRoute?: CopilotRoute): Promise<string> {
  const meta = metaFor(cdb, sessionId, profiles)
  const events = await archiveReplay(cdb, sessionId, codexRoute, EXPORT_REPLAY_LIMITS, copilotRoute)
  const row = makeSessionsRepo(cdb).get(sessionId)
  return toMarkdown(events, meta, row?.codexThreadId ? 'Codex' : row?.copilotSessionId ? 'Copilot' : 'Claude')
}

export interface SaveDeps {
  /** `dialog.showSaveDialog` in main; returns the chosen path or undefined when cancelled. */
  pickPath(defaultName: string, message: string): Promise<string | undefined>
  /** Default: owner-only file, because the text can hold secrets. */
  writeFile?: (path: string, text: string) => Promise<void>
}

export function exportFileName(title: string, sessionId: string): string {
  const base = title.replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-+|-+$/g, '').slice(0, 60)
  return `${base || `session-${sessionId.slice(0, 8)}`}.md`
}

/** Save dialog first, then the export. Nothing is built or written when the user cancels. */
export async function saveExport(
  cdb: ClaunesDb,
  sessionId: SessionId,
  profiles: ProfileNames,
  codexRoute: CodexRoute,
  deps: SaveDeps,
  copilotRoute?: CopilotRoute
): Promise<{ saved: boolean; path: string | null }> {
  const title = makeSessionsRepo(cdb).get(sessionId)?.title ?? ''
  const path = await deps.pickPath(exportFileName(title, sessionId), EXPORT_SECRETS_NOTE)
  if (!path) return { saved: false, path: null }
  const text = await exportMarkdown(cdb, sessionId, profiles, codexRoute, copilotRoute)
  await (deps.writeFile ?? ((p, t) => fs.writeFile(p, t, { mode: 0o600 })))(path, text)
  return { saved: true, path }
}
