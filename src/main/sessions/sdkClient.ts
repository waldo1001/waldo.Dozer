import {
  query,
  type McpServerStatus,
  type ModelInfo,
  type Options,
  type PermissionMode,
  type SDKControlGetContextUsageResponse,
  type SDKMessage,
  type SDKUserMessage,
  type SlashCommand
} from '@anthropic-ai/claude-agent-sdk'

/**
 * The narrow part of the SDK the session manager uses. Production code gets `realSdkClient`;
 * tests get `createFakeSdk()` from tests/fakes/fakeSdk.ts. Add a method here when a slice needs one.
 */
export interface SdkQueryHandle {
  messages: AsyncIterable<SDKMessage>
  interrupt(): Promise<void>
  setPermissionMode(mode: PermissionMode): Promise<void>
  setModel(model?: string): Promise<void>
  supportedModels(): Promise<ModelInfo[]>
  close(): void
  /** Slice 17c: what fills the context window. The panel asks for `summary` only (P-1: it fills the rows; `full` costs more and is never used). */
  getContextUsage(opts?: { detail?: 'summary' | 'full' }): Promise<SDKControlGetContextUsageResponse>
  /** Slice 17c: one status per MCP server of the run. Its `config` can hold secrets: map it through `toConnectorView`. */
  mcpServerStatus(): Promise<McpServerStatus[]>
  reconnectMcpServer(name: string): Promise<void>
  /** An unknown id resolves (P-2). `toggleMcpServer` is deliberately absent: it writes the account's `.claude.json` (decision 196). */
  stopTask(taskId: string): Promise<void>
  /** Slice 42: what `/` can run in this run (skills, commands, plugin commands, MCP prompts, built-ins). Answers on a process that never got a prompt. */
  supportedCommands(): Promise<SlashCommand[]>
  /** Slice 27: the plan usage of the run's login (`get_usage`, experimental). Optional: handles without it show no band. */
  usage?(): Promise<unknown>
}

export interface SdkStartParams {
  prompt: AsyncIterable<SDKUserMessage>
  options: Options
}

export interface SdkClient {
  start(params: SdkStartParams): SdkQueryHandle
}

export const realSdkClient: SdkClient = {
  start({ prompt, options }) {
    const q = query({ prompt, options })
    return {
      messages: q,
      interrupt: async () => {
        await q.interrupt()
      },
      // SDK 0.3.332+ answers `{ mode }` (the mode now in effect); the handle drops it (decision 2061).
      setPermissionMode: async (mode) => {
        await q.setPermissionMode(mode)
      },
      setModel: (model) => q.setModel(model),
      supportedModels: () => q.supportedModels(),
      close: () => q.close(),
      getContextUsage: (opts) => q.getContextUsage(opts),
      mcpServerStatus: () => q.mcpServerStatus(),
      reconnectMcpServer: (name) => q.reconnectMcpServer(name),
      stopTask: (taskId) => q.stopTask(taskId),
      supportedCommands: () => q.supportedCommands(),
      usage: () => q.usage_EXPERIMENTAL_MAY_CHANGE_DO_NOT_RELY_ON_THIS_API_YET({ skipBehaviors: true })
    }
  }
}
