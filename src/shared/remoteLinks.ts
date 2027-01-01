/** Slice 258a (decisions 2794-2814): link calls between connected computers. Pure. */

import { SPACES_MAX } from './assistant'
import { REMOTE_PATH_MAX, showableRemote } from './operatorReach'

export const LINK_CALL_PREFIX = 'links:'
export const LINK_CALL_TIMEOUT_MS = 30_000
export const REMOTE_WAIT_POLL_MS = 2_000
export const REMOTE_NOTICES_MAX = 200
/** The title a sender on another computer brings is cut at this many characters on arrival (decision 2820). */
export const REMOTE_TITLE_MAX = 200

/** At most this many sessions started from other computers work here at the same time, all computers together (slice 258g, decision 2830). */
export const REMOTE_WORKING_MAX = 10
/** The starter ids one `links:countStarted` counts: the sessions of an operator's folder (slice 258g, B10.5). */
export const REMOTE_STARTERS_MAX = 500

export const LINK_METHODS = ['list', 'peek', 'send', 'notices', 'read', 'waitCheck', 'spaces', 'profiles', 'target', 'start', 'countStarted', 'markDone'] as const
export type LinkMethod = (typeof LINK_METHODS)[number]
export type LinkReply = { text: string; isError: boolean }

export interface LinkComputer {
  name: string
  connected: boolean
  note: string | null
}

export interface RemoteNotice {
  id: string
  senderId: string
  kind: 'turn' | 'info'
  text: string
}

export interface RemoteLinksPort {
  computers(): LinkComputer[]
  find(name: string): string | null
  /** Rejects with a text for the user; the value `{ off: true }` is already turned into a rejection with the text of B3.7. */
  call(name: string, method: LinkMethod, payload: unknown): Promise<unknown>
  onUp(listener: (name: string) => void): () => void
}

/** Slice 258g (B10.7): the rows of a `links:spaces` answer. Another computer wrote them: what cannot be shown as it is, is left out. */
export function remoteSpaceRows(answer: unknown): Array<{ name: string; path: string }> {
  const { rows, text, isError } = (typeof answer === 'object' && answer !== null ? answer : {}) as { rows?: unknown; text?: unknown; isError?: unknown }
  if (isError === true && showableRemote(text, REMOTE_PATH_MAX)) throw new Error(text)
  if (!Array.isArray(rows)) throw new Error('The answer could not be read.')
  return rows
    .flatMap((row: unknown) => {
      const { name, path } = (typeof row === 'object' && row !== null ? row : {}) as { name?: unknown; path?: unknown }
      return showableRemote(name, REMOTE_PATH_MAX) && showableRemote(path, REMOTE_PATH_MAX) ? [{ name, path }] : []
    })
    .slice(0, SPACES_MAX)
}

/** Slice 258g (B10.7): a check that calls `changed` with the list only when it differs from the one seen last (at first: now). */
export function whenChanged(read: () => LinkComputer[], changed: (list: LinkComputer[]) => void): () => void {
  let seen = JSON.stringify(read())
  return () => {
    const list = read()
    const text = JSON.stringify(list)
    if (text === seen) return
    seen = text
    changed(list)
  }
}
