/**
 * Minimal SDK message shapes the session manager reads (docs/SDK-FACTS.md, "Message shapes"). Shared by the
 * test fake (tests/fakes/fakeSdk.ts) and the dev fake SDK (devFakeSdk.ts). They are cast, so keep the fields the
 * manager uses in sync with the facts file.
 */
import type { SDKMessage } from '@anthropic-ai/claude-agent-sdk'

const uuid = (): string => `${Math.random().toString(16).slice(2)}-fake`

export function systemInit(sessionId: string, extra: Partial<{ model: string; tools: string[] }> = {}): SDKMessage {
  return {
    type: 'system',
    subtype: 'init',
    session_id: sessionId,
    uuid: uuid(),
    model: extra.model ?? 'claude-sonnet-5-5',
    tools: extra.tools ?? ['Bash', 'Read', 'Edit'],
    claude_code_version: '2.1.318',
    cwd: '/tmp',
    mcp_servers: [],
    slash_commands: [],
    permissionMode: 'default',
    apiKeySource: 'none',
    output_style: 'default',
    skills: [],
    plugins: []
  } as unknown as SDKMessage
}

export function assistantText(sessionId: string, text: string, messageId = `msg_${uuid()}`, model = 'claude-sonnet-5-5'): SDKMessage {
  return {
    type: 'assistant',
    session_id: sessionId,
    uuid: uuid(),
    parent_tool_use_id: null,
    message: { id: messageId, role: 'assistant', model, content: [{ type: 'text', text }] }
  } as unknown as SDKMessage
}

/** `parent` (slice 17c): the `Agent` tool_use this one runs inside, as a subagent's tool use carries it; `null` for the main thread. */
export function assistantToolUse(
  sessionId: string,
  toolUseId: string,
  name: string,
  input: Record<string, unknown>,
  model = 'claude-sonnet-5-5',
  parent: string | null = null
): SDKMessage {
  return {
    type: 'assistant',
    session_id: sessionId,
    uuid: uuid(),
    parent_tool_use_id: parent,
    message: { id: `msg_${uuid()}`, role: 'assistant', model, content: [{ type: 'tool_use', id: toolUseId, name, input }] }
  } as unknown as SDKMessage
}

export function toolResult(sessionId: string, toolUseId: string, content: string, isError = false): SDKMessage {
  return {
    type: 'user',
    session_id: sessionId,
    uuid: uuid(),
    parent_tool_use_id: null,
    message: { role: 'user', content: [{ type: 'tool_result', tool_use_id: toolUseId, content, is_error: isError }] }
  } as unknown as SDKMessage
}

export function textDelta(sessionId: string, text: string, index = 0): SDKMessage {
  return {
    type: 'stream_event',
    session_id: sessionId,
    uuid: uuid(),
    parent_tool_use_id: null,
    event: { type: 'content_block_delta', index, delta: { type: 'text_delta', text } }
  } as unknown as SDKMessage
}

export function resultSuccess(sessionId: string, extra: Partial<{ numTurns: number; costUsd: number; modelUsage: Record<string, Record<string, number>> }> = {}): SDKMessage {
  return {
    type: 'result',
    subtype: 'success',
    session_id: sessionId,
    uuid: uuid(),
    is_error: false,
    num_turns: extra.numTurns ?? 1,
    total_cost_usd: extra.costUsd ?? 0.01,
    duration_ms: 1200,
    duration_api_ms: 1000,
    result: 'done',
    stop_reason: 'end_turn',
    usage: { input_tokens: 1, output_tokens: 1 },
    // Slice 97: cumulative per model, like the SDK's `modelUsage`; the default is 200 input + output tokens (cache fields are never counted).
    modelUsage: extra.modelUsage ?? { 'fake-model': { inputTokens: 120, outputTokens: 80, cacheReadInputTokens: 0, cacheCreationInputTokens: 0 } },
    permission_denials: [],
    errors: []
  } as unknown as SDKMessage
}

export function resultError(sessionId: string, errors: string[] = ['boom']): SDKMessage {
  return {
    type: 'result',
    subtype: 'error_during_execution',
    session_id: sessionId,
    uuid: uuid(),
    is_error: true,
    num_turns: 1,
    total_cost_usd: 0,
    duration_ms: 10,
    duration_api_ms: 0,
    stop_reason: null,
    usage: { input_tokens: 0, output_tokens: 0 },
    permission_denials: [],
    errors
  } as unknown as SDKMessage
}

/** `message_start` stream event: tells the translator which message the following deltas belong to. */
export function messageStart(sessionId: string, messageId: string): SDKMessage {
  return {
    type: 'stream_event',
    session_id: sessionId,
    uuid: uuid(),
    parent_tool_use_id: null,
    event: { type: 'message_start', message: { id: messageId } }
  } as unknown as SDKMessage
}

/** `system/status` carries the current permission mode (docs/SDK-FACTS.md, "Message shapes"); the CLI sends it when the mode changes. */
export function statusMessage(sessionId: string, permissionMode: string): SDKMessage {
  return { type: 'system', subtype: 'status', session_id: sessionId, uuid: uuid(), status: null, permissionMode } as unknown as SDKMessage
}

/** Slice 22: `rate_limit_event` (docs/SDK-FACTS.md, "Continuing a session on another account"). `resetsAt` is unix seconds. */
export function rateLimitEvent(
  sessionId: string,
  info: { status: 'allowed' | 'allowed_warning' | 'rejected'; resetsAt?: number; rateLimitType?: string; overageDisabledReason?: string; overageStatus?: string }
): SDKMessage {
  return { type: 'rate_limit_event', session_id: sessionId, uuid: uuid(), rate_limit_info: { ...info } } as unknown as SDKMessage
}

export interface FakeWindow {
  utilization: number | null
  resets_at: string | null
}
export interface FakeRateLimits {
  five_hour?: FakeWindow | null
  seven_day?: FakeWindow | null
  model_scoped?: (FakeWindow & { display_name: string })[]
}

/** Slice 27: the answer of the SDK's usage call (shape from `sdk.d.ts`, SDKControlGetUsageResponse). `null` = plan limits do not apply. */
export function usageResponse(rateLimits: FakeRateLimits | null): unknown {
  return {
    session: { total_cost_usd: 0, total_api_duration_ms: 0, total_duration_ms: 0, total_lines_added: 0, total_lines_removed: 0, model_usage: {} },
    subscription_type: rateLimits ? 'max' : null,
    rate_limits_available: rateLimits !== null,
    rate_limits: rateLimits,
    behaviors: null
  }
}

/** Slice 17c: `system/compact_boundary` (`sdk.d.ts` SDKCompactBoundaryMessage). `post` absent models a CLI that does not say. */
export function compactBoundary(sessionId: string, pre: number, post?: number): SDKMessage {
  return {
    type: 'system',
    subtype: 'compact_boundary',
    session_id: sessionId,
    uuid: uuid(),
    compact_metadata: { trigger: 'auto', pre_tokens: pre, ...(post === undefined ? {} : { post_tokens: post }) }
  } as unknown as SDKMessage
}

type Fields = Record<string, unknown>
const taskFrame = (subtype: string, sessionId: string, fields: Fields): SDKMessage => ({ type: 'system', subtype, session_id: sessionId, uuid: uuid(), ...fields }) as unknown as SDKMessage

/** Slice 17c: the task frames (`sdk.d.ts` 6401-6511, docs/SDK-FACTS.md "Observed in slice 17a"). `fields` are the frame's own, snake_case. */
export const taskStarted = (sessionId: string, fields: Fields): SDKMessage => taskFrame('task_started', sessionId, { description: 'task', task_type: 'local_agent', ...fields })
export const taskProgress = (sessionId: string, fields: Fields): SDKMessage =>
  taskFrame('task_progress', sessionId, { description: 'task', usage: { total_tokens: 0, tool_uses: 0, duration_ms: 0 }, ...fields })
export const taskUpdated = (sessionId: string, taskId: string, patch: Fields): SDKMessage => taskFrame('task_updated', sessionId, { task_id: taskId, patch })
export const taskNotification = (sessionId: string, fields: Fields): SDKMessage => taskFrame('task_notification', sessionId, { status: 'completed', summary: 'done', output_file: '/dev/null', ...fields })
export const backgroundTasksChanged = (sessionId: string, tasks: Fields[]): SDKMessage => taskFrame('background_tasks_changed', sessionId, { tasks })

/** Slice 150: the SDK's `prompt_suggestion` message, sent after a turn when `promptSuggestions` is on. */
export function promptSuggestion(sessionId: string, suggestion: string, id: string = uuid()): SDKMessage {
  return { type: 'prompt_suggestion', suggestion, uuid: id, session_id: sessionId } as unknown as SDKMessage
}
