import { useEffect, useState } from 'react'
import { api } from '../lib/api'

/** Slice 150b (P7): the app-wide switch `promptSuggestions`, live. False until main has answered; follows `settings:changed`. */
export function useSuggestionsOn(): boolean {
  const [on, setOn] = useState(false)
  useEffect(() => {
    let current = true
    let heard = false // a change event that arrived before the answer of get() is newer than it
    const off = api.on('settings:changed', (next) => {
      heard = true
      setOn(next.promptSuggestions === true)
    })
    void api.settings
      .get()
      .then((next) => {
        if (current && !heard) setOn(next.promptSuggestions === true)
      })
      .catch(() => undefined)
    return () => {
      current = false
      off()
    }
  }, [])
  return on
}
