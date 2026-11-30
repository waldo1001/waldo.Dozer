/** Slice 122 (decisions 1417-1441): remote hosts. The frames of the socket a host serves, and what the Settings card shows. */

export const REMOTE_PROTOCOL = 1
export const MAX_FRAME_BYTES = 32 * 1024 * 1024
export const MAX_REMOTE_CLIENTS = 4
/** Slice 126a (decisions 1483, 1485): an answer over 1 MiB crosses in `result-part` frames of at most this many characters, up to `MAX_ANSWER_BYTES`. */
export const RESULT_PART_BYTES = 1024 * 1024
export const MAX_ANSWER_BYTES = 512 * 1024 * 1024

export type RefusedReason = 'versions differ' | 'too many clients' | 'test copy'
export type RemoteFrame =
  | { t: 'hello'; protocol: number; appVersion: string; name: string; testCopy: boolean }
  | { t: 'refused'; reason: RefusedReason; appVersion: string }
  | { t: 'invoke'; id: number; channel: string; args: unknown[] }
  | { t: 'result'; id: number; ok: true; value: unknown }
  | { t: 'result'; id: number; ok: false; error: string }
  | { t: 'result-part'; id: number; seq: number; total: number; data: string }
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

/** B3.1: one host the user added to the `Remote hosts` card. `target` is what `ssh` gets, like `waldo@macmini`. */
export interface RemoteHostEntry {
  id: string
  name: string
  target: string
}

/** B3.4: what a window knows about the client side. */
export type RemoteState = 'detached' | 'connecting' | 'attached' | 'reconnecting' | 'failed'

/** B3.4: `showsHost` is true while the window shows the host (`attached`, `reconnecting`). `detail` is the last stderr line of ssh. */
export interface RemoteStatus {
  supported: boolean
  state: RemoteState
  showsHost: boolean
  hostId: string | null
  name: string | null
  error: string | null
  detail: string | null
  localWaiting: number
}
