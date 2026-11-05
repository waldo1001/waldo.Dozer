/**
 * A scripted stand-in for the Agent SDK. Each `start()` becomes a FakeRun the test drives:
 * push messages, trigger a permission request through the real `canUseTool` option, end the stream.
 * Message builders produce the minimal shape the session manager reads; they are cast, so keep
 * the fields the manager uses in sync with docs/SDK-FACTS.md ("Message shapes").
 */
import type { Options, PermissionResult, SDKMessage, SDKUserMessage } from '@anthropic-ai/claude-agent-sdk'
import type { SdkClient, SdkQueryHandle, SdkStartParams } from '../../src/main/sessions/sdkClient'

type Resolver = (value: IteratorResult<SDKMessage>) => void

export class FakeRun implements SdkQueryHandle {
  readonly options: Options
  readonly sentPrompts: SDKUserMessage[] = []
  readonly calls: string[] = []
  closed = false
  private readonly queue: SDKMessage[] = []
  private readonly waiting: Resolver[] = []
  private ended = false

  constructor(params: SdkStartParams) {
    this.options = params.options
    void this.drain(params.prompt)
  }

  private async drain(prompt: AsyncIterable<SDKUserMessage>): Promise<void> {
    for await (const message of prompt) this.sentPrompts.push(message)
  }

  readonly messages: AsyncIterable<SDKMessage> = {
    [Symbol.asyncIterator]: () => ({
      next: (): Promise<IteratorResult<SDKMessage>> => {
        const queued = this.queue.shift()
        if (queued) return Promise.resolve({ value: queued, done: false })
        if (this.ended) return Promise.resolve({ value: undefined, done: true })
        return new Promise((resolve) => this.waiting.push(resolve))
      }
    })
  }

  /** Delivers one SDK message to the consumer. */
  emit(message: SDKMessage): void {
    const resolver = this.waiting.shift()
    if (resolver) resolver({ value: message, done: false })
    else this.queue.push(message)
  }

  /** Ends the message stream, as the CLI does when a turn completes and the input stream is closed. */
  end(): void {
    this.ended = true
    for (const resolver of this.waiting.splice(0)) resolver({ value: undefined, done: true })
  }

  /** Calls the session manager's canUseTool exactly as the SDK would. */
  requestPermission(toolName: string, input: Record<string, unknown>, extra: { suggestions?: boolean; toolUseID?: string } = {}): Promise<PermissionResult | null> {
    const canUseTool = this.options.canUseTool
    if (!canUseTool) throw new Error('fake SDK: no canUseTool option was passed')
    return canUseTool(toolName, input, {
      signal: new AbortController().signal,
      requestId: `req_${Math.random().toString(36).slice(2)}`,
      toolUseID: extra.toolUseID ?? `toolu_${Math.random().toString(36).slice(2)}`,
      suggestions: extra.suggestions ? [{ type: 'addRules', rules: [{ toolName }], behavior: 'allow', destination: 'session' }] : undefined
    })
  }

  async interrupt(): Promise<void> {
    this.calls.push('interrupt')
  }
  async setPermissionMode(mode: string): Promise<void> {
    this.calls.push(`setPermissionMode:${mode}`)
  }
  async setModel(model?: string): Promise<void> {
    this.calls.push(`setModel:${model ?? ''}`)
  }
  async supportedModels(): Promise<[]> {
    return []
  }
  close(): void {
    this.closed = true
    this.end()
  }
}

export function createFakeSdk(): { client: SdkClient; runs: FakeRun[] } {
  const runs: FakeRun[] = []
  return {
    runs,
    client: {
      start(params) {
        const run = new FakeRun(params)
        runs.push(run)
        return run
      }
    }
  }
}

// ---- message builders (minimal shapes, see docs/SDK-FACTS.md "Message shapes") ----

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

export function assistantText(sessionId: string, text: string, messageId = `msg_${uuid()}`): SDKMessage {
  return {
    type: 'assistant',
    session_id: sessionId,
    uuid: uuid(),
    parent_tool_use_id: null,
    message: { id: messageId, role: 'assistant', model: 'claude-sonnet-5-5', content: [{ type: 'text', text }] }
  } as unknown as SDKMessage
}

export function assistantToolUse(sessionId: string, toolUseId: string, name: string, input: Record<string, unknown>): SDKMessage {
  return {
    type: 'assistant',
    session_id: sessionId,
    uuid: uuid(),
    parent_tool_use_id: null,
    message: { id: `msg_${uuid()}`, role: 'assistant', model: 'claude-sonnet-5-5', content: [{ type: 'tool_use', id: toolUseId, name, input }] }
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

export function resultSuccess(sessionId: string, extra: Partial<{ numTurns: number; costUsd: number }> = {}): SDKMessage {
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
