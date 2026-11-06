import { useEffect, useRef, useState } from 'react'
import type { CommandList } from '../../../shared/contracts'

const EMPTY: CommandList = { state: 'loading', commands: [] }

/**
 * Slice 42 (B14): what `/` can run in this chat. Each false-to-true change of `open` asks main with `opening: true` (which may start a
 * list-only process); while open, every `sessions:commands-changed` asks again with `opening: false`, and an answer older than the
 * newest request is ignored. A rejected call reads as `failed` (the chat fixture has a draft key, not a session id). The last rows
 * stay after closing, for the argument hint line.
 */
export function useCommands(draftKey: string, open: boolean): CommandList {
  const [list, setList] = useState<CommandList>(EMPTY)
  const newest = useRef(0)

  useEffect(() => {
    setList(EMPTY)
  }, [draftKey])

  useEffect(() => {
    if (!open) return
    // `window.claunes` is `api` (lib/api.ts); read at call time so a module that only renders the composer loads without the bridge.
    const api = window.claunes
    let live = true
    const ask = (opening: boolean): void => {
      const request = ++newest.current
      void Promise.resolve()
        .then(() => api.sessions.commands(draftKey, opening))
        .then(
          (answer) => {
            if (live && request === newest.current) setList(answer)
          },
          () => {
            if (live && request === newest.current) setList((before) => ({ state: 'failed', commands: before.commands }))
          }
        )
    }
    const off = api.on('sessions:commands-changed', () => ask(false))
    ask(true)
    return () => {
      live = false
      off()
    }
  }, [draftKey, open])

  return list
}
