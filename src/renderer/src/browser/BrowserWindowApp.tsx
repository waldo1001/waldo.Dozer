import type { BrowserState, SessionId } from '../../../shared/contracts'
import { api } from '../lib/api'
import { BrowserSurface } from './BrowserSurface'
import { BrowserTabStrip } from './BrowserTabStrip'
import { BrowserToolbar } from './BrowserToolbar'
import { DownloadBar } from './DownloadBar'
import { PasskeyHintBar } from './PasskeyHintBar'
import { TabLimitBar } from './TabLimitBar'
import { useTabNotice } from './tabNotice'
import { useBrowser } from './useBrowser'
import './browser.css'

interface BrowserWindowViewProps {
  sessionId: SessionId
  state: BrowserState
  /** Slice 254b: what the tab strip had to say, shown under the toolbar, and where the strip says it. */
  notice?: string | null
  onNotice?: (message: string | null) => void
}

/** B8.3: the tab strip (254b), the toolbar with `Back to panel`, the bars, and a surface of the window host that is always visible. Pure in its inputs, so a test reads it. */
export function BrowserWindowAppView({ sessionId, state, notice = null, onNotice = () => undefined }: BrowserWindowViewProps): React.JSX.Element {
  const oldest = state.downloads[0]
  const tabs = state.tabs ?? []
  return (
    <div className="browser-tab browser-window">
      {state.exists ? <BrowserTabStrip sessionId={sessionId} tabs={tabs} onNotice={onNotice} /> : null}
      <BrowserToolbar key={tabs.find((tab) => tab.shown)?.id ?? 0} sessionId={sessionId} state={state} notice={notice} windowButton={{ label: 'Back to panel', onClick: () => void api.browser.bringBack(sessionId).catch(() => undefined) }} />
      {state.passkeyHint ? <PasskeyHintBar onDismiss={() => void api.browser.dismissPasskeyHint(sessionId).catch(() => undefined)} /> : null}
      {state.tabLimitHint === true ? <TabLimitBar onDismiss={() => void api.browser.dismissTabLimitHint(sessionId).catch(() => undefined)} /> : null}
      {oldest ? <DownloadBar download={oldest} onAnswer={(answer) => void api.browser.answerDownload(sessionId, oldest.id, answer).catch(() => undefined)} /> : null}
      <BrowserSurface sessionId={sessionId} host="window" visible onResult={() => undefined} />
    </div>
  )
}

/** The renderer of a browser window (`?view=browser&session=<id>`): the same page as the Browser tab, in a window of its own. */
export function BrowserWindowApp({ sessionId }: { sessionId: SessionId }): React.JSX.Element {
  const state = useBrowser(sessionId)
  const [notice, setNotice] = useTabNotice(state.tabs?.length ?? 0)
  return <BrowserWindowAppView sessionId={sessionId} state={state} notice={notice} onNotice={setNotice} />
}
