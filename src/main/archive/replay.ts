import type { SDKMessage } from '@anthropic-ai/claude-agent-sdk'
import { createReadStream, promises as fs } from 'node:fs'
import { createInterface } from 'node:readline'
import { createGunzip } from 'node:zlib'
import type { ChatEvent, SessionId, SessionSummary } from '../../shared/contracts'
import { parseNestedHeader } from '../../shared/nestedSessions'
import type { ClaunesDb } from '../db/database'
import { makeSessionsRepo } from '../db/repositories'
import { createTranslateContext, translate } from '../sessions/translate'

/**
 * Read-only replay of an archived transcript as chat events (slice 11). The lines have the shape of the SDK messages
 * (`type`, `message`), so assistant messages and tool results go through slice 06's `translate()`; the human prompts,
 * which the SDK stream never delivers, are mapped here. `parseTranscript` (slice 10) only aggregates text for the
 * index, so it cannot give an ordered log; the reading rules (skip what is not a line of a conversation) are the same.
 */

export interface ReplayOptions {
  /** One tool result longer than this is cut, with a note of how much. Default 50,000 characters; `Infinity` keeps it whole (export). */
  maxToolOutput?: number
  /** Events after this many are dropped and replaced by one notice. Default 20,000; `Infinity` for the export. */
  maxEvents?: number
  /** Keep sidechain lines, drop user text, and tag events with this parent tool id (slice 34). */
  subagentOf?: string
}

export const REPLAY_MAX_TOOL_OUTPUT = 50_000
export const REPLAY_MAX_EVENTS = 20_000

/**
 * Same cheap pre-filter as the indexer: only conversation lines are worth parsing. Slice 42: also the `system/local_command` line that holds
 * the output of a local command (`/context`, `/usage`, ...). Shared with `history.ts`, `subagentHistory.ts` and `readReplay`.
 */
export const CONVERSATION = /"type"\s*:\s*"(?:user|assistant)"|"subtype"\s*:\s*"local_command"/

type Json = Record<string, unknown>
const isObject = (value: unknown): value is Json => typeof value === 'object' && value !== null && !Array.isArray(value)
const str = (value: unknown): string => (typeof value === 'string' ? value : '')

function humanText(content: unknown): string {
  if (typeof content === 'string') return content
  if (!Array.isArray(content)) return ''
  const parts: string[] = []
  for (const block of content) {
    if (!isObject(block)) continue
    if (block['type'] === 'text') parts.push(str(block['text']))
    else if (block['type'] === 'image') parts.push('[image]')
  }
  return parts.filter((p) => p !== '').join('\n')
}

/** Slice 42, B8: a typed local command is stored as tags; `/name args` is what the user typed. `null` for any other text. */
function commandText(content: unknown): string | null {
  if (typeof content !== 'string' || !content.startsWith('<command-name>/')) return null
  const name = /<command-name>([\s\S]*?)<\/command-name>/.exec(content)?.[1]?.trim() ?? ''
  if (!name.startsWith('/')) return null
  const args = /<command-args>([\s\S]*?)<\/command-args>/.exec(content)?.[1]?.trim() ?? ''
  return args === '' ? name : `${name} ${args}`
}

function cut(content: string, max: number): string {
  if (content.length <= max) return content
  let end = max
  const code = content.charCodeAt(end - 1)
  if (code >= 0xd800 && code <= 0xdbff) end--
  return `${content.slice(0, end)}\n… ${(content.length - end).toLocaleString('en-US')} more characters not shown here (the archive copy has them)`
}

/** Pure: transcript lines to chat events, in file order. Lines that are not part of the main conversation are skipped. */
export function linesToEvents(lines: Iterable<string>, options: ReplayOptions = {}): ChatEvent[] {
  const maxTool = options.maxToolOutput ?? REPLAY_MAX_TOOL_OUTPUT
  const maxEvents = options.maxEvents ?? REPLAY_MAX_EVENTS
  const subagentOf = options.subagentOf
  const ctx = createTranslateContext()
  const events: ChatEvent[] = []
  let dropped = 0
  let lastAt = new Date(0).toISOString()

  const add = (event: ChatEvent): void => {
    if (events.length < maxEvents) events.push(event)
    else dropped++
  }

  for (const raw of lines) {
    if (raw.length === 0 || !CONVERSATION.test(raw)) continue
    let line: unknown
    try {
      line = JSON.parse(raw)
    } catch {
      continue // a partial last line while a session is still running
    }
    if (!isObject(line)) continue
    // Sub-agent turns that sit in the main file and meta lines (hooks, caveats) are not part of the conversation.
    // A subagent's own transcript (slice 34) is all sidechain lines: `subagentOf` keeps them.
    if ((line['isSidechain'] === true && subagentOf === undefined) || line['isMeta'] === true) continue
    const at = str(line['timestamp']) || lastAt
    lastAt = at
    // Slice 42, B8: the output of a local command is a `system` line with the text between <local-command-stdout> tags, and no assistant line.
    if (line['type'] === 'system') {
      const content = line['subtype'] === 'local_command' ? line['content'] : undefined
      if (typeof content === 'string' && subagentOf === undefined) {
        const text = /<local-command-stdout>([\s\S]*?)<\/local-command-stdout>/.exec(content)?.[1]?.trim() ?? ''
        if (text !== '') add({ type: 'assistant_message', messageId: str(line['uuid']) || `local-${events.length}`, blocks: [{ type: 'text', text }], model: '<synthetic>', at, parentToolUseId: null })
      }
      continue
    }
    const message = isObject(line['message']) ? line['message'] : undefined
    if (!message) continue

    if (line['type'] === 'assistant') {
      for (const event of translate(line as unknown as SDKMessage, ctx, () => new Date(at))) {
        if (event.type !== 'assistant_message') continue
        if (event.blocks.length === 0) continue
        // Claude Code writes one line per content block, all sharing the message id; a missing id must not merge two messages.
        add({ ...event, messageId: event.messageId || str(line['uuid']), at, ...(subagentOf !== undefined ? { parentToolUseId: subagentOf } : {}) })
      }
      continue
    }

    // user line: the prompt (text), tool results, or both
    const content = message['content']
    // A subagent's prompt is the card's Input already: its user text is not a message of the chat.
    const text = subagentOf !== undefined ? '' : commandText(content) ?? humanText(Array.isArray(content) ? content.filter((b) => isObject(b) && b['type'] !== 'tool_result') : content)
    // Slice 62 (B22, P20): a nested message is marked again after a restart; `text` stays whole.
    const nested = text === '' ? null : parseNestedHeader(text)
    if (text !== '') add({ type: 'user_message', id: str(line['uuid']) || `line-${events.length}`, text, attachments: [], at, ...(nested ? { from: nested.from } : {}) })
    for (const event of translate(line as unknown as SDKMessage, ctx, () => new Date(at))) {
      if (event.type === 'tool_result') add({ ...event, content: cut(event.content, maxTool), ...(subagentOf !== undefined ? { parentToolUseId: subagentOf } : {}) })
    }
  }

  if (dropped > 0) events.push(droppedNotice(maxEvents, dropped, lastAt))
  return events
}

function droppedNotice(maxEvents: number, dropped: number, at: string): ChatEvent {
  const shown = maxEvents.toLocaleString('en-US')
  return { type: 'notice', level: 'info', text: `Only the first ${shown} events are shown (${dropped.toLocaleString('en-US')} more). Export the session for the whole transcript.`, at }
}

/** Slice 77b: the limits of `linesToEvents` for events that did not come from lines (a Codex replay): long tool results cut, events past the maximum replaced by one notice. */
export function limitEvents(input: ChatEvent[], options: ReplayOptions = {}): ChatEvent[] {
  const maxTool = options.maxToolOutput ?? REPLAY_MAX_TOOL_OUTPUT
  const maxEvents = options.maxEvents ?? REPLAY_MAX_EVENTS
  const events: ChatEvent[] = []
  let dropped = 0
  for (const event of input) {
    if (events.length >= maxEvents) dropped++
    else events.push(event.type === 'tool_result' ? { ...event, content: cut(event.content, maxTool) } : event)
  }
  if (dropped > 0) events.push(droppedNotice(maxEvents, dropped, ('at' in (events[events.length - 1] ?? {}) ? (events[events.length - 1] as { at: string }).at : new Date(0).toISOString())))
  return events
}

export async function* readLines(path: string, gz = path.endsWith('.gz')): AsyncGenerator<string> {
  const source = createReadStream(path)
  let input: NodeJS.ReadableStream = source
  if (gz) {
    const gunzip = createGunzip()
    source.on('error', (error) => gunzip.destroy(error))
    input = source.pipe(gunzip)
  }
  const reader = createInterface({ input, crlfDelay: Infinity })
  try {
    for await (const line of reader) yield line
  } finally {
    reader.close()
    source.destroy()
  }
}

export interface ArchivedTranscript {
  archivePath: string
  sourcePath: string
  version: number
}

async function exists(path: string): Promise<boolean> {
  try {
    return (await fs.stat(path)).isFile()
  } catch {
    return false
  }
}

/** The newest archived copy of a session's main transcript, from the index and `archive_files`. */
export async function findArchivedTranscript(cdb: ClaunesDb, sessionId: SessionId): Promise<ArchivedTranscript | undefined> {
  const state = cdb.db.prepare('SELECT source_path, version FROM index_state WHERE session_id = ? ORDER BY ord LIMIT 1').get(sessionId) as
    | { source_path: string; version: number }
    | undefined
  if (!state) return undefined
  const files = cdb.db
    .prepare('SELECT archive_path, version FROM archive_files WHERE source_path = ? ORDER BY version DESC')
    .all(state.source_path) as Array<{ archive_path: string; version: number }>
  if (files.length === 0) return undefined
  for (const file of files) {
    // The row may still name the plain file after the compressor swapped it for a .gz (or the other way round).
    const plain = file.archive_path.replace(/\.gz$/, '')
    for (const candidate of [file.archive_path, plain, `${plain}.gz`]) {
      if (await exists(candidate)) return { archivePath: candidate, sourcePath: state.source_path, version: file.version }
    }
  }
  return { archivePath: files[0]!.archive_path, sourcePath: state.source_path, version: files[0]!.version }
}

export async function replayEvents(cdb: ClaunesDb, sessionId: SessionId, options: ReplayOptions = {}): Promise<ChatEvent[]> {
  const found = await findArchivedTranscript(cdb, sessionId)
  if (!found) throw new Error('This session is not in the archive index (yet).')
  if (!(await exists(found.archivePath))) throw new Error('The archived file of this session cannot be found any more.')
  const lines: string[] = []
  // Keep only conversation lines: api-request blobs and file snapshots are most of the bytes and none of the chat.
  for await (const line of readLines(found.archivePath)) if (CONVERSATION.test(line)) lines.push(line)
  return linesToEvents(lines, options)
}

/**
 * Slice 77b (B3.1): `archive.replay`. A row with a Codex thread id goes to `codexRoute` BEFORE the Claude path: the rollout it was indexed from is not a
 * Claude transcript, and the Claude line filter would give an empty replay (a Codex session Claunes started finds its rollout through `index_state` too).
 */
/** Slice 80b (B3.1): the read-only Copilot route of the archive window: the conversation of a Copilot row, from its folder or its archive copy. */
export type CopilotRoute = (summary: SessionSummary) => Promise<ChatEvent[]>

export async function archiveReplay(
  cdb: ClaunesDb,
  sessionId: SessionId,
  codexRoute: (summary: SessionSummary) => Promise<ChatEvent[]>,
  options: ReplayOptions = {},
  copilotRoute?: CopilotRoute
): Promise<ChatEvent[]> {
  const summary = makeSessionsRepo(cdb).get(sessionId)
  if (summary?.codexThreadId) return codexRoute(summary)
  // Slice 80b (B3.1): a Copilot row goes to its route too, before the Claude path: `events.jsonl` is not a Claude transcript.
  if (summary?.copilotSessionId) {
    if (!copilotRoute) throw new Error('Copilot sessions are not readable here.')
    return copilotRoute(summary)
  }
  return replayEvents(cdb, sessionId, options)
}
