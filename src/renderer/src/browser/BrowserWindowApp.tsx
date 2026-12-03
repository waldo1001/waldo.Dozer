import type { BrowserState, SessionId } from '../../../shared/contracts'
import { api } from '../lib/api'
import { BrowserSurface } from './BrowserSurface'
import { BrowserToolbar } from './BrowserToolbar'
import { DownloadBar } from './DownloadBar'
import { PasskeyHintBar } from './PasskeyHintBar'
import { useBrowser } from './useBrowser'
import './browser.css'

/** B8.3: the toolbar with `Back to panel`, the download bar, and a surface of the window host that is always visible. Pure in its inputs, so a test reads it. */
export function BrowserWindowAppView({ sessionId, state }: { sessionId: SessionId; state: BrowserState }): React.JSX.Element {
  const oldest = state.downloads[0]
  return (
    <div className="browser-tab browser-window">
      <BrowserToolbar sessionId={sessionId} state={state} windowButton={{ label: 'Back to panel', onClick: () => void api.browser.bringBack(sessionId).catch(() => undefined) }} />
      {state.passkeyHint ? <PasskeyHintBar onDismiss={() => void api.browser.dismissPasskeyHint(sessionId).catch(() => undefined)} /> : null}
      {oldest ? <DownloadBar download={oldest} onAnswer={(answer) => void api.browser.answerDownload(sessionId, oldest.id, answer).catch(() => undefined)} /> : null}
      <BrowserSurface sessionId={sessionId} host="window" visible onResult={() => undefined} />
    </div>
  )
}

/** The renderer of a browser window (`?view=browser&session=<id>`): the same page as the Browser tab, in a window of its own. */
export function BrowserWindowApp({ sessionId }: { sessionId: SessionId }): React.JSX.Element {
  const state = useBrowser(sessionId)
  return <BrowserWindowAppView sessionId={sessionId} state={state} />
}
