import type { CopilotAccountClient } from '../../src/main/copilot/connection'

/**
 * Slice 74a, B13.1: a fake Copilot client whose `createSession` and `resumeSession` return a scripted session, for the runner and the
 * manager tests. A session's `send` answers the way the real runtime does: the reply streams, then `session.idle`. It records every call.
 * No runtime, no login, no network.
 */
export type FakeEvent = { type: string; data?: unknown; timestamp?: string }
export type FakeHandler = (event: FakeEvent) => void

export interface FakeSessionOptions {
  /** The text of the reply to a prompt (default: `Fake Copilot reply to: <prompt>`). */
  reply?: (prompt: string) => string
  /** `send` never ends the turn by itself: the test ends it with `idle()`. */
  hold?: boolean
  /** Slice 81a (B6.1): the answer of `client.rpc.account.getQuota` (an `Error` value makes it reject). Default: an unmetered answer with no snapshots. */
  quota?: unknown
  /** Slice 81a (B6.1): what a session's `rpc.mcp.list` answers, the tool names `rpc.mcp.listTools` answers per server, and `fail` makes `list` reject. */
  mcp?: { list?: unknown; tools?: Record<string, string[]>; fail?: boolean }
  /** Slice 82b (B6.1): what `rpc.skills.list` answers (default `{ skills: [] }`); `failSkills` makes it reject (read at call time, so a test can clear it). */
  skills?: unknown
  failSkills?: Error
  /** Slice 82b (B6.1): what `rpc.commands.list` answers (the built-ins; default `{ commands: [] }`); an `Error` value makes it reject. */
  builtins?: unknown
  /** Slice 82b (B6.1): what `rpc.commands.invoke` answers (default an `agent-prompt` for the skill); may emit events itself. */
  invoke?: (params: { name: string; input?: string }) => unknown
}

export interface FakeSession {
  sessionId: string
  config: Record<string, unknown>
  sent: Array<Record<string, unknown>>
  calls: Array<{ method: string; args: unknown[] }>
  disconnected: boolean
  /** Rejects the next `send` with this error (once). */
  rejectNextSend(error: Error): void
  /** Rejects every call that reaches the runtime, as a runtime that ended does. */
  crash(): void
  emit(type: string, data?: unknown): void
  idle(aborted?: boolean): void
  /** Calls the permission handler of the session config, as the runtime does, and resolves with its answer. */
  request(kind: string, fields?: Record<string, unknown>): Promise<Record<string, unknown>>
  ask(question: string, choices?: string[]): Promise<{ answer: string; wasFreeform: boolean }>
  planExit(fields?: Record<string, unknown>): Promise<Record<string, unknown>>
  error(fields: { message: string; errorType?: string; errorCode?: string; statusCode?: number }): void
  /** A shell tool that starts and prints this text. */
  shell(text: string, toolCallId?: string): void
  getEvents(): Promise<FakeEvent[]>
  on(handler: FakeHandler): () => void
  /**
   * Slice 83a (B5.1): calls the handler of the `config.tools` entry with that name, as the SDK does for `external_tool.requested`, and resolves with
   * its result. Rejects `No tool <name>` when the config has none.
   */
  callTool(name: string, args: unknown, signal?: AbortSignal): Promise<unknown>
}

export interface FakeCopilotSessions {
  /** The client of `open(account)`, as the manager and the runner see it. */
  client: CopilotAccountClient
  open: (account: unknown) => CopilotAccountClient
  opened: number
  started: number
  stopped: number
  sessions: FakeSession[]
  /** The calls of the client in order: `start`, `createSession`, `resumeSession`, `getQuota`, `stop`. */
  clientCalls: string[]
  /** `start()` rejects with this error. */
  failStart(error: Error): void
  crashAll(): void
  /** Slice 74b (B13): what `resumeSession(id)` reads with `getEvents()`: the events the runtime kept of that session. */
  history: Map<string, FakeEvent[]>
  /** `resumeSession` rejects with this error (once). */
  failResume(error: Error): void
  /** What `listModels()` answers (default: none). */
  models: unknown[]
  /** Slice 83a (B5.1): the next `createSession` or `resumeSession` whose config has `tools` rejects with this error (once). */
  rejectTools(error: Error): void
}

export function createFakeCopilotSessions(options: FakeSessionOptions = {}): FakeCopilotSessions {
  const sessions: FakeSession[] = []
  const clientCalls: string[] = []
  let startError: Error | undefined
  let resumeError: Error | undefined
  let toolsError: Error | undefined
  let toolCalls = 0
  let counter = 0
  const history = new Map<string, FakeEvent[]>()

  function makeSession(config: Record<string, unknown>, id?: string): FakeSession {
    const handlers = new Set<FakeHandler>()
    const events: FakeEvent[] = id ? [...(history.get(id) ?? [])] : []
    let sendError: Error | undefined
    let crashed = false
    const state = { calls: [] as FakeSession['calls'] }
    const emit = (type: string, data?: unknown): void => {
      const event: FakeEvent = { type, data, timestamp: '2026-11-16T10:00:00.000Z' }
      events.push(event)
      for (const handler of [...handlers]) handler(event)
    }
    const session: FakeSession = {
      sessionId: id ?? `fake-sess-${++counter}`,
      config,
      sent: [],
      calls: state.calls,
      disconnected: false,
      rejectNextSend: (error) => {
        sendError = error
      },
      crash: () => {
        crashed = true
      },
      emit,
      idle: (aborted) => emit('session.idle', aborted ? { aborted: true } : {}),
      request: async (kind, fields = {}) => {
        const handler = config['onPermissionRequest'] as (request: unknown, invocation: unknown) => Promise<Record<string, unknown>>
        return handler({ kind, ...fields }, { sessionId: session.sessionId })
      },
      ask: async (question, choices) => {
        const handler = config['onUserInputRequest'] as (request: unknown, invocation: unknown) => Promise<{ answer: string; wasFreeform: boolean }>
        return handler({ question, ...(choices ? { choices } : {}), allowFreeform: true }, { sessionId: session.sessionId })
      },
      planExit: async (fields = {}) => {
        const handler = config['onExitPlanModeRequest'] as (request: unknown, invocation: unknown) => Promise<Record<string, unknown>>
        return handler({ summary: 'The plan', planContent: 'Step 1', actions: ['interactive', 'autopilot', 'exit_only'], recommendedAction: 'interactive', ...fields }, { sessionId: session.sessionId })
      },
      error: (fields) => emit('session.error', { errorType: 'query', ...fields }),
      shell: (text, toolCallId = 'tc-shell') => {
        emit('tool.execution_start', { toolCallId, toolName: 'bash', arguments: { command: 'echo' }, shellToolInfo: { displayCommand: 'echo', hasWriteFileRedirection: false, possiblePaths: [] } })
        emit('tool.shell_output', { toolCallId, text, stream: 'stdout', sequence: 1 })
      },
      getEvents: async () => [...events],
      on: (handler) => {
        handlers.add(handler)
        return () => handlers.delete(handler)
      },
      callTool: async (name, args, signal) => {
        const tools = (config['tools'] as Array<{ name: string; handler?: (args: unknown, invocation: unknown) => Promise<unknown> }> | undefined) ?? []
        const tool = tools.find((t) => t.name === name)
        if (!tool || !tool.handler) throw new Error(`No tool ${name}`)
        return tool.handler(args, { sessionId: session.sessionId, toolCallId: `tc-tool-${++toolCalls}`, toolName: name, arguments: args, ...(signal ? { signal } : {}) })
      }
    }
    const record = (method: string, args: unknown[]): void => {
      state.calls.push({ method, args })
    }
    const api = session as unknown as Record<string, unknown>
    api['send'] = async (message: string | Record<string, unknown>): Promise<string> => {
      const options_ = typeof message === 'string' ? { prompt: message } : message
      record('send', [options_])
      if (crashed) throw new Error('Connection is closed')
      if (sendError) {
        const error = sendError
        sendError = undefined
        throw error
      }
      session.sent.push(options_)
      if (!options.hold) {
        const prompt = String(options_['prompt'] ?? '')
        setTimeout(() => {
          const text = (options.reply ?? ((p: string) => `Fake Copilot reply to: ${p}`))(prompt)
          emit('assistant.message_delta', { messageId: `m${session.sent.length}`, deltaContent: text })
          emit('assistant.message', { messageId: `m${session.sent.length}`, content: text })
          emit('session.idle', {})
        }, 0)
      }
      return `msg-${session.sent.length}`
    }
    api['abort'] = async (): Promise<void> => {
      record('abort', [])
      if (crashed) throw new Error('Connection is closed')
      setTimeout(() => emit('session.idle', { aborted: true }), 0)
    }
    api['setModel'] = async (...args: unknown[]): Promise<void> => {
      record('setModel', args)
    }
    api['rpc'] = {
      skills: {
        list: async (): Promise<unknown> => {
          record('skills.list', [])
          if (options.failSkills) throw options.failSkills
          return options.skills ?? { skills: [] }
        }
      },
      commands: {
        list: async (params: unknown): Promise<unknown> => {
          record('commands.list', [params])
          if (options.builtins instanceof Error) throw options.builtins
          return options.builtins ?? { commands: [] }
        },
        invoke: async (params: { name: string; input?: string }): Promise<unknown> => {
          record('commands.invoke', [params])
          if (options.invoke) return options.invoke(params)
          const input = params.input ?? ''
          return { kind: 'agent-prompt', prompt: `Use the skill ${params.name}: ${input}`, displayPrompt: `/${params.name} ${input}`.trim() }
        }
      },
      mcp: {
        list: async (): Promise<unknown> => {
          record('mcp.list', [])
          if (options.mcp?.fail) throw new Error('mcp list failed')
          return options.mcp?.list ?? { servers: [] }
        },
        listTools: async (params: { serverName: string }): Promise<unknown> => {
          record('mcp.listTools', [params])
          const names = options.mcp?.tools?.[params.serverName]
          if (!names) throw new Error(`Server ${params.serverName} is not connected`)
          return { tools: names.map((name) => ({ name })) }
        }
      }
    }
    api['disconnect'] = async (): Promise<void> => {
      record('disconnect', [])
      session.disconnected = true
    }
    sessions.push(session)
    return session
  }

  const takeToolsError = (config: Record<string, unknown>): void => {
    if (toolsError && config['tools'] !== undefined) {
      const error = toolsError
      toolsError = undefined
      throw error
    }
  }

  const clientObject = {
    start: async (): Promise<void> => {
      clientCalls.push('start')
      fake.started += 1
      if (startError) throw startError
    },
    stop: async (): Promise<Error[]> => {
      clientCalls.push('stop')
      fake.stopped += 1
      return []
    },
    forceStop: async (): Promise<void> => {
      clientCalls.push('forceStop')
    },
    getAuthStatus: async () => ({ isAuthenticated: true }),
    createSession: async (config: Record<string, unknown>): Promise<FakeSession> => {
      clientCalls.push('createSession')
      takeToolsError(config)
      return makeSession(config)
    },
    resumeSession: async (id: string, config: Record<string, unknown>): Promise<FakeSession> => {
      clientCalls.push('resumeSession')
      takeToolsError(config)
      if (resumeError) {
        const error = resumeError
        resumeError = undefined
        throw error
      }
      return makeSession(config, id)
    },
    listModels: async () => fake.models,
    rpc: {
      account: {
        getQuota: async (params: unknown): Promise<unknown> => {
          clientCalls.push('getQuota')
          if (options.quota instanceof Error) throw options.quota
          void params
          return options.quota ?? { quotaSnapshots: {} }
        }
      }
    }
  }

  const fake: FakeCopilotSessions = {
    client: clientObject as unknown as CopilotAccountClient,
    open: () => {
      fake.opened += 1
      return Object.create(fake.client) as CopilotAccountClient // one object per open, as a real client is (stopCopilotClient keeps one stop per client object)
    },
    opened: 0,
    started: 0,
    stopped: 0,
    sessions,
    clientCalls,
    failStart: (error) => {
      startError = error
    },
    crashAll: () => {
      for (const session of sessions) session.crash()
    },
    history,
    failResume: (error) => {
      resumeError = error
    },
    rejectTools: (error) => {
      toolsError = error
    },
    models: []
  }
  return fake
}
