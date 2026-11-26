import { useEffect, useState } from 'react'
import type { BrowserState, SessionId } from '../../../shared/contracts'
import { api } from '../lib/api'
import { nextDot } from './browserModel'

const NO_PAGE: BrowserState = { exists: false, url: '', title: '', loading: false, canGoBack: false, canGoForward: false, placement: 'parked', downloads: [] }

/** B7.5: the state of the page of one session: read once, then every `browser:state` of that session replaces it. */
export function useBrowser(sessionId: SessionId): BrowserState {
  const [state, setState] = useState<BrowserState>(NO_PAGE)
  useEffect(() => {
    let gone = false
    let followed = false
    setState(NO_PAGE)
    const off = api.on('browser:state', (event) => {
      if (event.sessionId !== sessionId || gone) return
      followed = true
      setState(event.state)
    })
    void api.browser
      .state(sessionId)
      .then((initial) => {
        // An event that arrived first is newer than the answer.
        if (!gone && !followed) setState(initial)
      })
      .catch(() => undefined)
    return () => {
      gone = true
      off()
    }
  }, [sessionId])
  return state
}

/**
 * B7.8: the dot of the Browser tab. `browser:activity` of this session lights it unless the Browser tab is the shown tab of a visible panel; showing
 * that tab clears it. `reveal` asks the panel to open on the Browser tab (`onReveal`).
 */
export function useBrowserActivity(sessionId: SessionId, shown: boolean, onReveal: () => void): boolean {
  const [dot, setDot] = useState(false)
  useEffect(() => {
    setDot(false)
  }, [sessionId])
  useEffect(() => {
    if (shown) setDot((current) => nextDot(current, 'shown'))
  }, [shown])
  useEffect(
    () =>
      api.on('browser:activity', (event) => {
        if (event.sessionId !== sessionId) return
        if (event.reveal) onReveal()
        else if (!shown) setDot((current) => nextDot(current, 'activity'))
      }),
    [sessionId, shown, onReveal]
  )
  return dot
}
