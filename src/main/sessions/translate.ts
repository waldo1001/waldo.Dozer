import type { SDKMessage } from '@anthropic-ai/claude-agent-sdk'
import { claudeTokens } from '../brain/tokens'
import { cleanSuggestion } from '../../shared/promptSuggestion'
import { PERMISSION_MODES, type ChatEvent, type ContentBlock, type PermissionMode } from '../../shared/contracts'

/**
 * Pure translation of one SDK message into chat events (docs/SDK-FACTS.md, "Message shapes the session manager reads").
 * Unknown types and subtypes translate to nothing, so a newer CLI cannot break a session.
 * Messages are read defensively: the SDK union is large and grows with every CLI release.
 */

/** Remembers the id of the message being streamed, because `content_block_delta` events do not carry it. */
export interface TranslateContext {
  streamMessageId: Map<string, string>
}

export function createTranslateContext(): TranslateContext {
  return { streamMessageId: new Map() }
}

type Loose = Record<string, unknown>
const isObject = (value: unknown): value is Loose => typeof value === 'object' && value !== null
const asString = (value: unknown, fallback = ''): string => (typeof value === 'string' ? value : fallback)
const asNumber = (value: unknown, fallback = 0): number => (typeof value === 'number' ? value : fallback)

export function translate(message: SDKMessage, ctx: TranslateContext = createTranslateContext(), now: () => Date = () => new Date()): ChatEvent[] {
  const m = message as unknown as Loose
  const at = (): string => now().toISOString()
  const parent = typeof m['parent_tool_use_id'] === 'string' ? (m['parent_tool_use_id'] as string) : null

  switch (m['type']) {
    case 'system':
      if (m['subtype'] === 'compact_boundary') {
        // Slice 17c (P8): the CLI compacted the context. `compact_metadata.pre_tokens` is always there, `post_tokens` only sometimes.
        const meta = isObject(m['compact_metadata']) ? m['compact_metadata'] : {}
        return [{ type: 'compacted', preTokens: asNumber(meta['pre_tokens']), postTokens: typeof meta['post_tokens'] === 'number' ? meta['post_tokens'] : null, at: at() }]
      }
      if (m['subtype'] !== 'init') return []
      return [
        {
          type: 'session_init',
          claudeSessionId: asString(m['session_id']),
          model: asString(m['model']),
          tools: Array.isArray(m['tools']) ? m['tools'].filter((t): t is string => typeof t === 'string') : [],
          claudeCodeVersion: asString(m['claude_code_version'])
        }
      ]

    case 'stream_event': {
      const event = m['event']
      if (!isObject(event)) return []
      const streamKey = parent ?? ''
      if (event['type'] === 'message_start') {
        const started = event['message']
        if (isObject(started) && typeof started['id'] === 'string') ctx.streamMessageId.set(streamKey, started['id'])
        return []
      }
      if (event['type'] !== 'content_block_delta') return []
      const delta = event['delta']
      if (!isObject(delta)) return []
      const messageId = ctx.streamMessageId.get(streamKey) ?? 'stream'
      const blockIndex = asNumber(event['index'])
      if (delta['type'] === 'text_delta') return [{ type: 'text_delta', messageId, blockIndex, text: asString(delta['text']), parentToolUseId: parent }]
      if (delta['type'] === 'thinking_delta') return [{ type: 'thinking_delta', messageId, blockIndex, text: asString(delta['thinking']), parentToolUseId: parent }]
      return []
    }

    case 'assistant': {
      const body = m['message']
      if (!isObject(body)) return []
      const blocks: ContentBlock[] = []
      for (const block of Array.isArray(body['content']) ? body['content'] : []) {
        if (!isObject(block)) continue
        if (block['type'] === 'text') blocks.push({ type: 'text', text: asString(block['text']) })
        else if (block['type'] === 'thinking') blocks.push({ type: 'thinking', text: asString(block['thinking']) })
        else if (block['type'] === 'tool_use') {
          blocks.push({ type: 'tool_use', id: asString(block['id']), name: asString(block['name']), input: isObject(block['input']) ? block['input'] : {} })
        }
      }
      return [{ type: 'assistant_message', messageId: asString(body['id']), blocks, model: asString(body['model']), at: at(), parentToolUseId: parent }]
    }

    case 'user': {
      const body = m['message']
      if (!isObject(body) || !Array.isArray(body['content'])) return []
      const events: ChatEvent[] = []
      for (const block of body['content']) {
        if (!isObject(block) || block['type'] !== 'tool_result') continue
        events.push({
          type: 'tool_result',
          toolUseId: asString(block['tool_use_id']),
          content: toolResultText(block['content']),
          isError: block['is_error'] === true,
          at: at(),
          parentToolUseId: parent
        })
      }
      return events
    }

    case 'result': {
      const success = m['subtype'] === 'success' && m['is_error'] !== true
      let errors = Array.isArray(m['errors']) ? m['errors'].filter((e): e is string => typeof e === 'string') : []
      if (!success && errors.length === 0) errors = [asString(m['result'], asString(m['subtype'], 'error'))]
      const tokens = claudeTokens(m['modelUsage']) // slice 97 (B1.2)
      return [
        {
          type: 'turn_result',
          success,
          numTurns: asNumber(m['num_turns']),
          costUsd: asNumber(m['total_cost_usd']),
          durationMs: asNumber(m['duration_ms']),
          errors: success ? [] : errors,
          at: at(),
          ...(tokens === null ? {} : { tokens })
        }
      ]
    }

    case 'prompt_suggestion': {
      // Slice 150 (rule 7): the SDK's predicted next message; an empty or over-long one is dropped.
      const text = cleanSuggestion(m['suggestion'])
      return text === null ? [] : [{ type: 'prompt_suggestion', id: asString(m['uuid'], at()), text, at: at() }]
    }

    default:
      return []
  }
}

function toolResultText(content: unknown): string {
  if (typeof content === 'string') return content
  if (!Array.isArray(content)) return ''
  return content
    .map((part) => (isObject(part) && part['type'] === 'text' ? asString(part['text']) : isObject(part) && part['type'] === 'image' ? '[image]' : ''))
    .filter((part) => part !== '')
    .join('\n')
}

/** `system/status` carries the current permission mode; the manager keeps the summary in step with it. */
export function permissionModeOf(message: SDKMessage): PermissionMode | undefined {
  const m = message as unknown as Loose
  if (m['type'] !== 'system' || m['subtype'] !== 'status') return undefined
  const mode = m['permissionMode']
  return typeof mode === 'string' && (PERMISSION_MODES as readonly string[]).includes(mode) ? (mode as PermissionMode) : undefined
}
