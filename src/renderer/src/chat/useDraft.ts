import { useCallback, useSyncExternalStore } from 'react'
import { draftStore, type Draft } from './drafts'

/** The draft of one chat, live. `key` is the session id the component was mounted with (B6). */
export function useDraft(key: string): Draft {
  // Third argument: the same snapshot for renderToStaticMarkup, which throws without it.
  const subscribe = useCallback((listener: () => void) => draftStore.subscribe(key, listener), [key])
  const snapshot = useCallback(() => draftStore.get(key), [key])
  return useSyncExternalStore(subscribe, snapshot, snapshot)
}
