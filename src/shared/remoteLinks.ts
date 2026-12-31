/** Slice 258a (decisions 2794-2814): link calls between connected computers. Pure. */

export const LINK_CALL_PREFIX = 'links:'
export const LINK_CALL_TIMEOUT_MS = 30_000
export const REMOTE_WAIT_POLL_MS = 2_000
export const REMOTE_NOTICES_MAX = 200
/** The title a sender on another computer brings is cut at this many characters on arrival (decision 2820). */
export const REMOTE_TITLE_MAX = 200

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
