import { useEffect, useState } from 'react'
import type { ModelList, ProfileId } from '../../../../shared/contracts'
import { api } from '../../lib/api'

/**
 * The model list for a profile (null: no profile yet). Reloads when the profile changes and when `refreshKey`
 * changes, for example after a turn, because the SDK's own list may be cached by then. Null while loading.
 */
export function useModels(profileId: ProfileId | null, refreshKey: unknown = null): ModelList | null {
  const [list, setList] = useState<ModelList | null>(null)
  useEffect(() => {
    let current = true
    void api.sessions
      .models(profileId)
      .then((next) => {
        if (current) setList(next)
      })
      .catch(() => {
        // The pickers still work without the list: the current value stays selectable.
      })
    return () => {
      current = false
    }
  }, [profileId, refreshKey])
  return list
}
