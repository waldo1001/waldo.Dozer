import { promises as fs } from 'node:fs'
import type { ChatEvent, ContentBlock, SessionId } from '../../shared/contracts'
import { EXPORT_SECRETS_NOTE } from '../../shared/archiveNotes'
import { toolSummary } from '../../shared/toolSummary'
import type { ClaunesDb } from '../db/database'
import { makeSessionsRepo } from '../db/repositories'
import { replayEvents } from './replay'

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

/** Pure. `## You` / `## Claude` sections; tool calls (with their result) and thinking as collapsed `<details>` blocks. */
export function toMarkdown(events: ChatEvent[], meta: ExportMeta): string {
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
  let speaker: 'You' | 'Claude' | null = null
  const heading = (who: 'You' | 'Claude'): void => {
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
        heading('Claude')
        if (block.type === 'text') out.push('', block.text)
        else if (block.type === 'thinking') out.push('', '<details><summary>Thinking</summary>', '', block.text, '', '</details>')
        else out.push('', toolBlock(block, results.get(block.id)))
      }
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

export async function exportMarkdown(cdb: ClaunesDb, sessionId: SessionId, profiles: ProfileNames): Promise<string> {
  const meta = metaFor(cdb, sessionId, profiles)
  const events = await replayEvents(cdb, sessionId, { maxToolOutput: Infinity, maxEvents: Infinity })
  return toMarkdown(events, meta)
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
  deps: SaveDeps
): Promise<{ saved: boolean; path: string | null }> {
  const title = makeSessionsRepo(cdb).get(sessionId)?.title ?? ''
  const path = await deps.pickPath(exportFileName(title, sessionId), EXPORT_SECRETS_NOTE)
  if (!path) return { saved: false, path: null }
  const text = await exportMarkdown(cdb, sessionId, profiles)
  await (deps.writeFile ?? ((p, t) => fs.writeFile(p, t, { mode: 0o600 })))(path, text)
  return { saved: true, path }
}
