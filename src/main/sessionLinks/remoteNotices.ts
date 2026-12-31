import { REMOTE_NOTICES_MAX, type RemoteLinksPort, type RemoteNotice } from '../../shared/remoteLinks'
import type { log } from '../platform/log'

/**
 * Slice 258b (B4.6, decision 2801): the notices a computer has for the senders on another one. Memory only: kept until that computer says it
 * took them, lost when Dozer quits.
 */
export interface RemoteNoticeStore {
  /** Keeps the notice and sends what waits for `peer`. */
  push(peer: string, notice: RemoteNotice): void
  /**
   * One `links:notices` call per peer at a time; one asked for meanwhile runs once more after it. Never rejects. With `switched` (decision
   * 2819: the connection to `peer` changed) a new call is made at once, and the one still waiting on the old connection no longer counts.
   */
  flush(peer: string, switched?: boolean): Promise<void>
  waiting(peer: string): number
}

export function createRemoteNoticeStore(deps: { call: RemoteLinksPort['call']; log: typeof log }): RemoteNoticeStore {
  /** By lower-cased name. */
  const lists = new Map<string, RemoteNotice[]>()
  /** The run in charge of each peer: a superseded one is no longer in here. */
  const running = new Map<string, { done: Promise<void> }>()
  const again = new Set<string>()

  async function send(peer: string, key: string): Promise<void> {
    const notices = [...(lists.get(key) ?? [])]
    if (notices.length === 0) return
    try {
      const answer = (await deps.call(peer, 'notices', { notices })) as { taken?: unknown } | null
      const taken = new Set(Array.isArray(answer?.taken) ? answer.taken : [])
      lists.set(key, (lists.get(key) ?? []).filter((n) => !taken.has(n.id)))
    } catch {
      // the computer is away or did not answer: everything waits for the next flush
    }
  }

  function flush(peer: string, switched = false): Promise<void> {
    const key = peer.toLowerCase()
    const current = running.get(key)
    if (current && !switched) {
      again.add(key)
      return current.done
    }
    // A late answer of a superseded run still removes what was taken (ids only); it starts no further call and leaves this entry alone.
    const mine = { done: Promise.resolve() }
    const inCharge = (): boolean => running.get(key) === mine
    running.set(key, mine)
    mine.done = (async () => {
      try {
        do {
          again.delete(key)
          await send(peer, key)
        } while (inCharge() && again.has(key))
      } finally {
        if (inCharge()) running.delete(key)
      }
    })()
    return mine.done
  }

  return {
    push(peer, notice) {
      const key = peer.toLowerCase()
      const list = [...(lists.get(key) ?? []), notice]
      if (list.length > REMOTE_NOTICES_MAX) {
        list.shift()
        deps.log('warn', 'remote', 'a notice for another computer was dropped', { peer })
      }
      lists.set(key, list)
      void flush(peer)
    },
    flush,
    waiting: (peer) => lists.get(peer.toLowerCase())?.length ?? 0
  }
}
