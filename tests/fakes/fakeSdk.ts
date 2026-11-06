/**
 * A scripted stand-in for the Agent SDK. Each `start()` becomes a FakeRun the test drives:
 * push messages, trigger a permission request through the real `canUseTool` option, end the stream.
 * Message builders produce the minimal shape the session manager reads; they are cast, so keep
 * the fields the manager uses in sync with docs/SDK-FACTS.md ("Message shapes").
 */
import type { McpServerStatus, Options, PermissionResult, SDKControlGetContextUsageResponse, SDKMessage, SDKUserMessage, SlashCommand } from '@anthropic-ai/claude-agent-sdk'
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
  /** What `supportedModels()` answers (slice 12); empty like the SDK before it has anything to say. */
  models: { value: string; displayName: string; description: string }[] = []
  /** How often `supportedModels()` was asked (kept out of `calls`, which tests compare exactly). */
  modelQueries = 0
  /** When set, `supportedModels()` rejects with it. */
  modelsError: Error | null = null
  async supportedModels(): Promise<{ value: string; displayName: string; description: string }[]> {
    this.modelQueries += 1
    if (this.modelsError) throw this.modelsError
    return this.models
  }
  /** Slice 42: what `supportedCommands()` answers, how often it was asked, a failure to throw, and a gate to hold the answer. Not in `calls`. */
  commands: SlashCommand[] = []
  commandsCalls = 0
  commandsError: Error | null = null
  commandsGate: Promise<void> | null = null
  async supportedCommands(): Promise<SlashCommand[]> {
    this.commandsCalls += 1
    if (this.commandsGate) await this.commandsGate
    if (this.commandsError) throw this.commandsError
    return this.commands
  }
  /** Slice 27: what `usage()` answers, how often it was asked, a failure to throw, and a gate to hold the answer. Not in `calls`. */
  usageResponse: unknown = null
  usageQueries = 0
  usageError: Error | null = null
  usageGate: Promise<void> | null = null
  async usage(): Promise<unknown> {
    this.usageQueries += 1
    if (this.usageGate) await this.usageGate
    if (this.usageError) throw this.usageError
    return this.usageResponse
  }
  /**
   * Slice 17c: what `getContextUsage` answers (`null` rejects, like a CLI that cannot answer mid-turn), `contextGate` holds the answer, and
   * `mcpStatuses` is what `mcpServerStatus` answers. The calls go into `calls` as `getContextUsage:<detail>`, `mcpServerStatus`,
   * `reconnectMcpServer:<name>` and `stopTask:<id>`.
   */
  contextUsage: unknown = null
  contextGate: Promise<void> | null = null
  mcpStatuses: McpServerStatus[] = []
  async getContextUsage(opts?: { detail?: 'summary' | 'full' }): Promise<SDKControlGetContextUsageResponse> {
    this.calls.push(`getContextUsage:${opts?.detail ?? 'summary'}`)
    if (this.contextGate) await this.contextGate
    if (this.contextUsage === null) throw new Error('fake SDK: no context usage to answer')
    return this.contextUsage as SDKControlGetContextUsageResponse
  }
  async mcpServerStatus(): Promise<McpServerStatus[]> {
    this.calls.push('mcpServerStatus')
    return this.mcpStatuses
  }
  async reconnectMcpServer(name: string): Promise<void> {
    this.calls.push(`reconnectMcpServer:${name}`)
  }
  async stopTask(taskId: string): Promise<void> {
    this.calls.push(`stopTask:${taskId}`)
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

export * from '../../src/main/sessions/fakeMessages'
