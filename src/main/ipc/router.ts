import { isApiChannel } from '../../shared/ipc'

export type ApiHandler = (...args: unknown[]) => unknown
/** Returns a promise to take the call, or `undefined` to leave it to the local handler. */
export type Forwarder = (channel: string, args: unknown[]) => Promise<unknown> | undefined

export interface ApiRouter {
  register(channel: string, handler: ApiHandler): void
  has(channel: string): boolean
  /** Runs the local handler. */
  dispatch(channel: string, args: unknown[]): Promise<unknown>
  /** What a window's call runs: the forwarder when it takes the call, else `dispatch`. */
  fromWindow(channel: string, args: unknown[]): Promise<unknown>
  setForwarder(forwarder: Forwarder | null): void
}

/** The one table of IPC handlers (slice 122, B1). A host socket and a forwarder to a host both sit on this seam. */
export function createApiRouter(): ApiRouter {
  const handlers = new Map<string, ApiHandler>()
  let forwarder: Forwarder | null = null

  const router: ApiRouter = {
    register(channel, handler) {
      if (handlers.has(channel)) throw new Error(`Handler registered twice: ${channel}`)
      handlers.set(channel, handler)
    },
    has: (channel) => handlers.has(channel),
    async dispatch(channel, args) {
      if (!isApiChannel(channel)) throw new Error(`Not an API channel: ${channel}`)
      const handler = handlers.get(channel)
      if (!handler) throw new Error(`No handler for ${channel}`)
      return handler(...args)
    },
    fromWindow(channel, args) {
      const taken = forwarder?.(channel, args)
      return taken ?? router.dispatch(channel, args)
    },
    setForwarder(next) {
      forwarder = next
    }
  }
  return router
}

export const apiRouter: ApiRouter = createApiRouter()
