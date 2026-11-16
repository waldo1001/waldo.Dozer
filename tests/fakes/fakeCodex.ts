/**
 * A scripted `codex app-server` on an in-memory transport, for the Codex slices' tests (spec 65, B6). It follows the real
 * server's rule that nothing but `initialize` works before `initialize` and `initialized` have both arrived.
 */
import { RpcError, type RpcTransport } from '../../src/main/codex/rpc'

export interface FakeCodexMessage {
  kind: 'request' | 'notification' | 'response'
  id?: number
  method?: string
  params?: unknown
  result?: unknown
  error?: { code: number; message: string }
}

export interface FakeCodex {
  transport: RpcTransport
  received: FakeCodexMessage[]
  on(method: string, handler: (params: unknown) => unknown): void
  notify(method: string, params?: unknown): void
  ask(method: string, params?: unknown): Promise<unknown>
  raw(line: string): void
  end(reason?: string): void
}

export function createFakeCodex(options: { skipHandshake?: boolean } = {}): FakeCodex {
  const received: FakeCodexMessage[] = []
  const handlers = new Map<string, (params: unknown) => unknown>()
  const lineListeners: Array<(line: string) => void> = []
  const closeListeners: Array<(reason: string) => void> = []
  const asked = new Map<number, { resolve: (value: unknown) => void; reject: (error: Error) => void }>()
  let nextServerId = 1
  let closed = false
  let sawInitialize = options.skipHandshake === true
  let sawInitialized = options.skipHandshake === true

  handlers.set('initialize', () => ({ userAgent: 'fake', codexHome: '<fake>', platformFamily: 'unix', platformOs: 'macos' }))

  const emit = (line: string): void => {
    if (closed) return
    for (const listener of [...lineListeners]) listener(line)
  }
  const reply = (id: number, body: { result: unknown } | { error: { code: number; message: string } }): void =>
    emit(JSON.stringify({ id, ...body }))

  const answer = async (id: number, method: string, params: unknown): Promise<void> => {
    if (method !== 'initialize' && !(sawInitialize && sawInitialized)) {
      reply(id, { error: { code: -32600, message: 'Not initialized' } })
      return
    }
    const handler = handlers.get(method)
    if (!handler) {
      reply(id, { error: { code: -32601, message: `Method not found: ${method}` } })
      return
    }
    try {
      reply(id, { result: (await handler(params)) ?? null })
    } catch (error) {
      const code = error instanceof RpcError ? error.code : -32603
      reply(id, { error: { code, message: error instanceof Error ? error.message : String(error) } })
    }
  }

  const receive = (line: string): void => {
    if (closed) return
    const message = JSON.parse(line) as Record<string, unknown>
    const method = message['method']
    const id = message['id']
    if (typeof method === 'string' && typeof id === 'number') {
      received.push({ kind: 'request', id, method, params: message['params'] })
      if (method === 'initialize') sawInitialize = true
      void answer(id, method, message['params'])
    } else if (typeof method === 'string') {
      received.push({ kind: 'notification', method, ...(message['params'] === undefined ? {} : { params: message['params'] }) })
      if (method === 'initialized') sawInitialized = true
    } else if (typeof id === 'number') {
      const error = message['error'] as { code: number; message: string } | undefined
      received.push({ kind: 'response', id, ...(error ? { error } : { result: message['result'] }) })
      const waiting = asked.get(id)
      if (!waiting) return
      asked.delete(id)
      if (error) waiting.reject(new RpcError(error.code, error.message))
      else waiting.resolve(message['result'])
    }
  }

  const end = (reason = 'exit 0'): void => {
    if (closed) return
    closed = true
    for (const [id, waiting] of asked) {
      asked.delete(id)
      waiting.reject(new Error(`Fake Codex ended: ${reason}`))
    }
    for (const listener of [...closeListeners]) listener(reason)
  }

  return {
    transport: {
      write: receive,
      onLine: (listener) => void lineListeners.push(listener),
      onClose: (listener) => void closeListeners.push(listener),
      close: () => end('closed')
    },
    received,
    on: (method, handler) => void handlers.set(method, handler),
    notify: (method, params) => emit(JSON.stringify(params === undefined ? { method } : { method, params })),
    ask: (method, params) =>
      new Promise((resolve, reject) => {
        const id = nextServerId++
        asked.set(id, { resolve, reject })
        emit(JSON.stringify(params === undefined ? { id, method } : { id, method, params }))
      }),
    raw: (line) => emit(line),
    end
  }
}
