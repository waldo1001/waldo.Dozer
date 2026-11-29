/** Slice 122 (decisions 1417-1441): remote hosts. The frames of the socket a host serves, and what the Settings card shows. */

export const REMOTE_PROTOCOL = 1
export const MAX_FRAME_BYTES = 32 * 1024 * 1024
export const MAX_REMOTE_CLIENTS = 4

export type RefusedReason = 'versions differ' | 'too many clients' | 'test copy'
export type RemoteFrame =
  | { t: 'hello'; protocol: number; appVersion: string; name: string; testCopy: boolean }
  | { t: 'refused'; reason: RefusedReason; appVersion: string }
  | { t: 'invoke'; id: number; channel: string; args: unknown[] }
  | { t: 'result'; id: number; ok: true; value: unknown }
  | { t: 'result'; id: number; ok: false; error: string }
  | { t: 'event'; event: string; payload: unknown }
  | { t: 'ping' }
  | { t: 'bye'; reason: 'host quit' | 'slow client' }

/** B2.10: what `remote.serving()` and `remote:serving` say. `target` is `<user>@<name>`, what another Mac types to attach. */
export interface RemoteServing {
  supported: boolean
  on: boolean
  listening: boolean
  testCopy: boolean
  clients: number
  error: string | null
  target: string
}
