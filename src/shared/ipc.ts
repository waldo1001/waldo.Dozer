import type { ClaunesApi } from './contracts'

/** Groups of ClaunesApi that travel over IPC as "<group>:<method>". `on` is handled separately. */
export const API_GROUPS = ['diagnostics', 'profiles', 'auth', 'mcp', 'sessions', 'archive'] as const satisfies readonly (keyof ClaunesApi)[]
export type ApiGroup = (typeof API_GROUPS)[number]

export const EVENT_CHANNEL_PREFIX = 'event:'

export function channelFor(group: ApiGroup, method: string): string {
  return `${group}:${method}`
}
