import { pictureItem } from './codex/pictureView'
import { copilotPictureItem } from './copilot/copilotPicture'
import type { NestedFrom } from '../../../shared/nestedSessions'
import type { AttachmentNote, ChatEvent, PermissionAnswer, PermissionRequest, SessionStatus, WaitingKind } from '../../../shared/contracts'

export type ChatItem =
  | { kind: 'user'; id: string; text: string; attachments: string[]; files?: AttachmentNote[]; from?: NestedFrom; at: string }
  | { kind: 'assistant'; messageId: string; blocks: ViewBlock[]; streaming: boolean; at: string | null }
  | { kind: 'permission'; request: PermissionRequest; answer: PermissionAnswer | null }
  | { kind: 'notice'; level: 'info' | 'warning' | 'error'; text: string; at: string }
  | { kind: 'turn'; success: boolean; costUsd: number; durationMs: number; errors: string[]; at: string }
  /** Slice 17c (P8): the CLI compacted the context here. Live only. */
  | { kind: 'compacted'; at: string }
  /** Slice 75b (B4.1): a picture Codex made; the bytes come on request (`sessions.picture`). */
  | { kind: 'picture'; itemId: string; bytes: number; width: number | null; height: number | null; prompt: string | null; at: string; /** Slice 85b: set for a Copilot picture (the alt text); a Codex picture has none. */ maker?: 'Copilot' }

export type ViewBlock =
  | { type: 'text'; text: string }
  | { type: 'thinking'; text: string }
  | {
      type: 'tool'
      id: string
      name: string
      input: Record<string, unknown>
      result: { content: string; isError: boolean } | null
      children: ChatItem[]
      /** Decision 702: the last 200 lines a Codex command printed while it runs (set only while there is no result). */
      liveOutput?: string
    }

export interface ChatView {
  items: ChatItem[]
  status: SessionStatus
  waitingKind: WaitingKind | null
  /** The oldest permission or question request that is still unanswered, while the session can still use the answer. */
  pending: PermissionRequest | null
  /** Slice 150: the suggestion for the next message, until the next turn starts. */
  suggestion: { id: string; text: string } | null
}

type AssistantItem = Extract<ChatItem, { kind: 'assistant' }>
type ToolBlock = Extract<ViewBlock, { type: 'tool' }>

/** Statuses in which an unanswered request can no longer be answered (the run is over). */
const ENDED: ReadonlySet<SessionStatus> = new Set(['idle', 'interrupted', 'error', 'done'])

/** Slice 06 may add `parentToolUseId` to events from subagents; read it without requiring it in the contract. */
function parentOf(event: ChatEvent): string | null {
  const value = (event as { parentToolUseId?: unknown }).parentToolUseId
  return typeof value === 'string' && value.length > 0 ? value : null
}

/**
 * Pure. Folds the event log into what the chat shows. Builds fresh objects on every call and never
 * mutates the events, so the result is safe to hand to React.
 */
export function reduceEvents(events: ChatEvent[]): ChatView {
  const items: ChatItem[] = []
  // Where each assistant item lives (top level or a tool's children), keyed by message id.
  const homes = new Map<string, { item: AssistantItem; list: ChatItem[] }>()
  // Streamed blocks per message, by block index; the item's `blocks` is rebuilt from it on each delta.
  const streamed = new Map<string, Map<number, ViewBlock>>()
  const tools = new Map<string, ToolBlock>()
  const earlyResults = new Map<string, { content: string; isError: boolean }>()
  const liveOutput = new Map<string, string>()
  const permissions = new Map<string, Extract<ChatItem, { kind: 'permission' }>>()
  let status: SessionStatus = 'idle'
  let waitingKind: WaitingKind | null = null
  let suggestion: { id: string; text: string } | null = null

  function listFor(event: ChatEvent): ChatItem[] {
    const parent = parentOf(event)
    return (parent !== null ? tools.get(parent)?.children : undefined) ?? items
  }

  function registerTool(block: ToolBlock): void {
    tools.set(block.id, block)
    const early = earlyResults.get(block.id)
    if (early) {
      block.result = early
      earlyResults.delete(block.id)
    }
  }

  function streamingItem(event: { messageId: string }, source: ChatEvent): Map<number, ViewBlock> {
    let map = streamed.get(event.messageId)
    if (!map) {
      map = new Map()
      streamed.set(event.messageId, map)
      const item: AssistantItem = { kind: 'assistant', messageId: event.messageId, blocks: [], streaming: true, at: null }
      const list = listFor(source)
      list.push(item)
      homes.set(event.messageId, { item, list })
    }
    return map
  }

  function onDelta(event: Extract<ChatEvent, { type: 'text_delta' | 'thinking_delta' }>): void {
    const home = homes.get(event.messageId)
    if (home && !home.item.streaming) return // late delta after the final message: the final blocks win
    const map = streamingItem(event, event)
    const type = event.type === 'text_delta' ? 'text' : 'thinking'
    const existing = map.get(event.blockIndex)
    if (existing && existing.type === type) existing.text += event.text
    else map.set(event.blockIndex, { type, text: event.text })
    const current = homes.get(event.messageId)
    if (current) current.item.blocks = [...map.entries()].sort((a, b) => a[0] - b[0]).map(([, block]) => block)
  }

  function viewBlocks(blocks: Extract<ChatEvent, { type: 'assistant_message' }>['blocks']): ViewBlock[] {
    return blocks.map((block): ViewBlock => {
      if (block.type !== 'tool_use') return { type: block.type, text: block.text }
      const tool: ToolBlock = { type: 'tool', id: block.id, name: block.name, input: block.input, result: null, children: [] }
      return tool
    })
  }

  function sameBlock(a: ViewBlock, b: ViewBlock): boolean {
    if (a.type === 'tool' || b.type === 'tool') return a.type === 'tool' && b.type === 'tool' && a.id === b.id
    return a.type === b.type && a.text === b.text
  }

  function onAssistant(event: Extract<ChatEvent, { type: 'assistant_message' }>): void {
    const fresh = viewBlocks(event.blocks)
    const home = homes.get(event.messageId)
    if (home && home.item.streaming) {
      // The final message replaces what was streamed; tool blocks keep their children and results.
      streamed.delete(event.messageId)
      home.item.blocks = fresh
      home.item.streaming = false
      home.item.at = event.at
    } else if (home) {
      // Claude Code emits one assistant message per content block, all sharing the message id: append the new ones.
      for (const block of fresh) {
        if (!home.item.blocks.some((existing) => sameBlock(existing, block))) home.item.blocks.push(block)
      }
      home.item.at = event.at
    } else {
      const item: AssistantItem = { kind: 'assistant', messageId: event.messageId, blocks: fresh, streaming: false, at: event.at }
      const list = listFor(event)
      list.push(item)
      homes.set(event.messageId, { item, list })
    }
    for (const block of homes.get(event.messageId)?.item.blocks ?? []) {
      if (block.type === 'tool' && !tools.has(block.id)) registerTool(block)
    }
  }

  for (const event of events) {
    switch (event.type) {
      case 'user_message':
        suggestion = null
        items.push({ kind: 'user', id: event.id, text: event.text, attachments: [...event.attachments], ...(event.files ? { files: event.files } : {}), ...(event.from ? { from: event.from } : {}), at: event.at })
        break
      case 'text_delta':
      case 'thinking_delta':
        onDelta(event)
        break
      case 'assistant_message':
        onAssistant(event)
        break
      case 'tool_output_delta':
        liveOutput.set(event.toolUseId, event.replace ? event.text : (liveOutput.get(event.toolUseId) ?? '') + event.text)
        break
      case 'tool_result': {
        const result = { content: event.content, isError: event.isError }
        const tool = tools.get(event.toolUseId)
        if (tool) tool.result = result
        else earlyResults.set(event.toolUseId, result)
        break
      }
      case 'permission_request': {
        const item: Extract<ChatItem, { kind: 'permission' }> = { kind: 'permission', request: event.request, answer: null }
        permissions.set(event.request.id, item)
        items.push(item)
        break
      }
      case 'permission_resolved': {
        const item = permissions.get(event.requestId)
        if (item) item.answer = event.answer
        break
      }
      case 'status':
        status = event.status
        waitingKind = event.waitingKind
        if (event.status === 'working' || event.status === 'waiting') suggestion = null
        break
      case 'prompt_suggestion':
        suggestion = { id: event.id, text: event.text }
        break
      case 'turn_result':
        suggestion = null
        items.push({
          kind: 'turn',
          success: event.success,
          costUsd: event.costUsd,
          durationMs: event.durationMs,
          errors: [...event.errors],
          at: event.at
        })
        break
      case 'notice':
        items.push({ kind: 'notice', level: event.level, text: event.text, at: event.at })
        break
      case 'compacted':
        items.push({ kind: 'compacted', at: event.at })
        break
      case 'codex_picture':
        items.push(pictureItem(event))
        break
      case 'copilot_picture':
        items.push(copilotPictureItem(event))
        break
      default:
        break // session_init and event types added later are not shown
    }
  }

  for (const [id, raw] of liveOutput) {
    const tool = tools.get(id)
    if (tool && tool.result === null) tool.liveOutput = lastLines(raw)
  }

  let pending: PermissionRequest | null = null
  if (!ENDED.has(status)) {
    for (const item of permissions.values()) {
      if (item.answer === null) {
        pending = item.request
        break
      }
    }
  }
  return { items, status, waitingKind, pending, suggestion }
}

/** Decision 702: how many lines of a running command's output a card shows. */
export const LIVE_OUTPUT_LINES = 200

/** The last 200 lines of `raw`; a cut puts `… (earlier output not shown)` first. */
export function lastLines(raw: string): string {
  const lines = raw.split('\n')
  const trailing = lines[lines.length - 1] === ''
  const body = trailing ? lines.slice(0, -1) : lines
  if (body.length <= LIVE_OUTPUT_LINES) return raw
  return `… (earlier output not shown)\n${body.slice(-LIVE_OUTPUT_LINES).join('\n')}${trailing ? '\n' : ''}`
}

/**
 * Appends a live event to the log the window keeps. The result of a command replaces the output streamed for it (as the main process does in its
 * own log), so a long command does not keep its output twice. Returns a new array.
 */
export function foldEvent(log: ChatEvent[], event: ChatEvent): ChatEvent[] {
  const replaces = event.type === 'tool_result' || (event.type === 'tool_output_delta' && event.replace === true)
  if (!replaces) return [...log, event]
  const toolUseId = event.type === 'tool_result' || event.type === 'tool_output_delta' ? event.toolUseId : ''
  return [...log.filter((e) => !(e.type === 'tool_output_delta' && e.toolUseId === toolUseId)), event]
}

/** Plain-data structural equality, for memoizing finished items between renders (the reducer builds fresh objects). */
export function itemsEqual(a: unknown, b: unknown): boolean {
  if (Object.is(a, b)) return true
  if (typeof a !== 'object' || typeof b !== 'object' || a === null || b === null) return false
  if (Array.isArray(a) !== Array.isArray(b)) return false
  const keysA = Object.keys(a)
  if (keysA.length !== Object.keys(b).length) return false
  const recordB = b as Record<string, unknown>
  return keysA.every((key) => Object.hasOwn(recordB, key) && itemsEqual((a as Record<string, unknown>)[key], recordB[key]))
}
