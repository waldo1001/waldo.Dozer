import type { DozerApi } from './contracts'

/** Groups of DozerApi that travel over IPC as "<group>:<method>". `on` is handled separately. */
export const API_GROUPS = ['diagnostics', 'accounts', 'profiles', 'sessions', 'archive', 'settings', 'usage', 'updates', 'terminal', 'extensions', 'files', 'panel', 'git', 'schedules', 'operators', 'brain', 'browser', 'remote', 'help', 'app'] as const satisfies readonly (keyof DozerApi)[]
export type ApiGroup = (typeof API_GROUPS)[number]

export const EVENT_CHANNEL_PREFIX = 'event:'

export function channelFor(group: ApiGroup, method: string): string {
  return `${group}:${method}`
}

/** Guard used by the preload: the renderer can only reach API channels, never arbitrary IPC. */
export function isApiChannel(channel: string): boolean {
  const [group, method, ...rest] = channel.split(':')
  return rest.length === 0 && Boolean(method) && (API_GROUPS as readonly string[]).includes(group ?? '')
}

/** What the preload exposes. contextBridge cannot clone a Proxy, so the proxy lives in the renderer. */
export interface DozerBridge {
  invoke(channel: string, ...args: unknown[]): Promise<unknown>
  on(event: string, handler: (payload: unknown) => void): () => void
}

/** Builds the typed API: api.<group>.<method>(...args) invokes "<group>:<method>". New methods need no registration here. */
export function createApi(bridge: DozerBridge): DozerApi {
  const groups = Object.fromEntries(
    API_GROUPS.map((group) => [
      group,
      new Proxy({}, { get: (_t, method: string) => (...args: unknown[]) => bridge.invoke(channelFor(group, method), ...args) })
    ])
  )
  return { ...groups, on: (event: string, handler: (payload: never) => void) => bridge.on(event, handler as (payload: unknown) => void) } as unknown as DozerApi
}
