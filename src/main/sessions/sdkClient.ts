import { query, type Options, type SDKMessage, type SDKUserMessage, type ModelInfo, type PermissionMode } from '@anthropic-ai/claude-agent-sdk'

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
      setPermissionMode: (mode) => q.setPermissionMode(mode),
      setModel: (model) => q.setModel(model),
      supportedModels: () => q.supportedModels(),
      close: () => q.close(),
      usage: () => q.usage_EXPERIMENTAL_MAY_CHANGE_DO_NOT_RELY_ON_THIS_API_YET({ skipBehaviors: true })
    }
  }
}
