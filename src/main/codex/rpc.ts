import { log } from '../platform/log'

/**
 * A JSON-RPC peer for `codex app-server` over any line transport (decisions 5, 80). One message is one line of JSON, and no
 * message carries a "jsonrpc" member. The peer never logs params, results or error data: they hold prompts, files and tokens.
 */
export interface RpcTransport {
  write(line: string): void
  onLine(listener: (line: string) => void): void
  onClose(listener: (reason: string) => void): void
  close(): void
}

export class RpcError extends Error {
  readonly code: number
  readonly data: unknown
  constructor(code: number, message: string, data?: unknown) {
    super(message)
    this.name = 'RpcError'
    this.code = code
    this.data = data
  }
}

export class RpcTimeoutError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'RpcTimeoutError'
  }
}

export class RpcClosedError extends Error {
  constructor(reason: string) {
    super(`Codex stopped: ${reason}`)
    this.name = 'RpcClosedError'
  }
}

export interface RpcPeer {
  request<T = unknown>(method: string, params?: unknown, options?: { timeoutMs?: number }): Promise<T>
  notify(method: string, params?: unknown): void
  onNotification(handler: (method: string, params: unknown) => void): void
  /** One handler; a second call replaces the first. */
  onRequest(handler: (method: string, params: unknown) => Promise<unknown>): void
  close(): void
  readonly closed: Promise<string>
}

const DEFAULT_TIMEOUT_MS = 30_000

interface Pending {
  resolve: (value: unknown) => void
  reject: (error: Error) => void
  timer: ReturnType<typeof setTimeout>
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

export function createRpcPeer(transport: RpcTransport, options: { defaultTimeoutMs?: number } = {}): RpcPeer {
  const defaultTimeoutMs = options.defaultTimeoutMs ?? DEFAULT_TIMEOUT_MS
  const pending = new Map<number, Pending>()
  const notificationHandlers: Array<(method: string, params: unknown) => void> = []
  let requestHandler: ((method: string, params: unknown) => Promise<unknown>) | undefined
  let nextId = 1
  let closedReason: string | undefined
  let resolveClosed: (reason: string) => void = () => undefined
  const closed = new Promise<string>((resolve) => {
    resolveClosed = resolve
  })

  const send = (message: Record<string, unknown>): void => {
    if (closedReason !== undefined) return
    transport.write(JSON.stringify(message))
  }

  const handleRequest = async (id: unknown, method: string, params: unknown): Promise<void> => {
    if (!requestHandler) {
      send({ id, error: { code: -32601, message: 'Method not found' } })
      return
    }
    try {
      const result = await requestHandler(method, params)
      send({ id, result: result ?? null })
    } catch (error) {
      send({ id, error: { code: error instanceof RpcError ? error.code : -32603, message: error instanceof Error ? error.message : String(error) } })
    }
  }

  const handleLine = (line: string): void => {
    let message: unknown
    try {
      message = JSON.parse(line)
    } catch {
      message = undefined
    }
    if (!isObject(message)) {
      log('debug', 'codex', 'unreadable line', { length: line.length })
      return
    }
    const { id, method } = message
    if (typeof method === 'string' && id !== undefined) {
      void handleRequest(id, method, message['params'])
    } else if (typeof method === 'string') {
      for (const handler of [...notificationHandlers]) {
        try {
          handler(method, message['params'])
        } catch {
          log('warn', 'codex', 'notification handler failed', { method })
        }
      }
    } else if (typeof id === 'number') {
      const entry = pending.get(id)
      if (!entry) return
      pending.delete(id)
      clearTimeout(entry.timer)
      const error = message['error']
      if (isObject(error)) {
        const code = typeof error['code'] === 'number' ? error['code'] : -32603
        entry.reject(new RpcError(code, typeof error['message'] === 'string' ? error['message'] : 'Unknown error', error['data']))
      } else {
        entry.resolve(message['result'])
      }
    }
  }

  transport.onLine(handleLine)
  transport.onClose((reason) => {
    if (closedReason !== undefined) return
    closedReason = reason
    for (const [id, entry] of pending) {
      pending.delete(id)
      clearTimeout(entry.timer)
      entry.reject(new RpcClosedError(reason))
    }
    resolveClosed(reason)
  })

  return {
    request<T>(method: string, params?: unknown, requestOptions: { timeoutMs?: number } = {}): Promise<T> {
      if (closedReason !== undefined) return Promise.reject(new RpcClosedError(closedReason))
      const id = nextId++
      const timeoutMs = requestOptions.timeoutMs ?? defaultTimeoutMs
      return new Promise<T>((resolve, reject) => {
        const timer = setTimeout(() => {
          pending.delete(id)
          reject(new RpcTimeoutError(`Codex did not answer ${method} within ${timeoutMs} ms`))
        }, timeoutMs)
        pending.set(id, { resolve: resolve as (value: unknown) => void, reject, timer })
        send(params === undefined ? { id, method } : { id, method, params })
      })
    },
    notify(method, params) {
      send(params === undefined ? { method } : { method, params })
    },
    onNotification(handler) {
      notificationHandlers.push(handler)
    },
    onRequest(handler) {
      requestHandler = handler
    },
    close() {
      transport.close()
    },
    closed
  }
}

export interface CodexInitializeResult {
  userAgent: string
  codexHome: string
  platformFamily?: string
  platformOs?: string
}

/** `initialize`, then the `initialized` notification. Until both are sent every other request fails with `Not initialized`. */
export async function codexHandshake(
  peer: RpcPeer,
  client: { version: string; experimentalApi?: boolean }
): Promise<CodexInitializeResult> {
  const result = await peer.request<CodexInitializeResult>('initialize', {
    clientInfo: { name: 'claunes_agents', title: 'Claunes Agents', version: client.version },
    capabilities: { experimentalApi: client.experimentalApi ?? false }
  })
  peer.notify('initialized')
  return result
}
