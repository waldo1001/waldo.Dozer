import { useEffect, useState } from 'react'
import type { AccountId, ModelList, ProfileId } from '../../../../shared/contracts'
import { api } from '../../lib/api'

/**
 * The model list for a profile (null: no profile yet). Reloads when the profile changes and when `refreshKey`
 * changes, for example after a turn, because the SDK's own list may be cached by then. Null while loading.
 * Slice 45b (P13): a chat has no profile; with `chatAccountId` the list is the account's (`sessions.chatModels`).
 * Slice 128b (FIX 3): with `skip` nothing is asked and the list stays null (a session of another Mac: its profile is not on the side this window shows).
 */
export function useModels(profileId: ProfileId | null, refreshKey: unknown = null, chatAccountId: AccountId | null = null, skip = false): ModelList | null {
  const [list, setList] = useState<ModelList | null>(null)
  useEffect(() => {
    if (skip) {
      setList(null)
      return
    }
    let current = true
    const request = chatAccountId !== null ? api.sessions.chatModels(chatAccountId) : api.sessions.models(profileId)
    void request
      .then((next) => {
        if (current) setList(next)
      })
      .catch(() => {
        // The pickers still work without the list: the current value stays selectable.
      })
    return () => {
      current = false
    }
  }, [profileId, refreshKey, chatAccountId, skip])
  return list
}
