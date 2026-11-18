import { PINNED_COPILOT_RUNTIME_VERSION } from '../../src/main/copilot/runtime'

/**
 * A fake `CopilotClient` for the Copilot slices' tests (slice 69a, B4). `Client` has the constructor signature of the SDK's class;
 * `createCopilotClient` takes it as `input.Client`. Each instance records its options and the names of the methods called.
 */
export interface FakeCopilotOptions {
  /** Overrides a default answer by method name (`getStatus`, `getAuthStatus`, `listModels`, `stop`, ...). An Error value is thrown. */
  answers?: Record<string, unknown>
  /** `stop()` never resolves. */
  hangOnStop?: boolean
  sessions?: { create?: (config: unknown) => unknown; resume?: (id: string, config: unknown) => unknown }
}

export interface FakeCopilotInstance {
  options: unknown
  calls: string[]
}

export function createFakeCopilot(options: FakeCopilotOptions = {}): { Client: new (options: unknown) => unknown; instances: FakeCopilotInstance[] } {
  const instances: FakeCopilotInstance[] = []

  class FakeCopilotClient implements FakeCopilotInstance {
    readonly calls: string[] = []

    constructor(readonly options: unknown) {
      instances.push(this)
    }

    private answer(method: string, fallback: unknown): Promise<unknown> {
      this.calls.push(method)
      const value = options.answers && method in options.answers ? options.answers[method] : fallback
      return value instanceof Error ? Promise.reject(value) : Promise.resolve(value)
    }

    start(): Promise<unknown> {
      return this.answer('start', undefined)
    }

    stop(): Promise<unknown> {
      if (options.hangOnStop) {
        this.calls.push('stop')
        return new Promise<never>(() => {})
      }
      return this.answer('stop', [])
    }

    forceStop(): Promise<unknown> {
      return this.answer('forceStop', undefined)
    }

    getStatus(): Promise<unknown> {
      return this.answer('getStatus', { version: PINNED_COPILOT_RUNTIME_VERSION, protocolVersion: 3 })
    }

    getAuthStatus(): Promise<unknown> {
      return this.answer('getAuthStatus', { isAuthenticated: false })
    }

    listModels(): Promise<unknown> {
      return this.answer('listModels', [])
    }

    async createSession(config?: unknown): Promise<unknown> {
      this.calls.push('createSession')
      if (!options.sessions?.create) throw new Error('fake: not scripted')
      return options.sessions.create(config)
    }

    async resumeSession(id: string, config?: unknown): Promise<unknown> {
      this.calls.push('resumeSession')
      if (!options.sessions?.resume) throw new Error('fake: not scripted')
      return options.sessions.resume(id, config)
    }
  }

  return { Client: FakeCopilotClient, instances }
}
