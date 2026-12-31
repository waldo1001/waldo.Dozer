import { useState } from 'react'
import type { BrowserBoundsResult, BrowserState, SessionId } from '../../../shared/contracts'
import { api } from '../lib/api'
import { useRemote } from '../remote/useRemote'
import { ELSEWHERE_TEXT, NO_PAGE_TEXT, TOO_NARROW_TEXT, bodyKind, effectiveResult } from './browserModel'
import { BrowserSurface } from './BrowserSurface'
import { BrowserTabStrip } from './BrowserTabStrip'
import { BrowserToolbar } from './BrowserToolbar'
import { DownloadBar } from './DownloadBar'
import { PasskeyHintBar } from './PasskeyHintBar'
import { TabLimitBar } from './TabLimitBar'
import { useTabNotice } from './tabNotice'
import { useBrowser } from './useBrowser'
import './browser.css'

interface BrowserTabViewProps {
  sessionId: SessionId
  state: BrowserState
  /** The answer of the last `setBounds`; null before the first. */
  result: BrowserBoundsResult | null
  visible: boolean
  onResult: (result: BrowserBoundsResult) => void
  /** Slice 254b: what the tab strip had to say, shown under the toolbar, and where the strip says it. */
  notice?: string | null
  onNotice?: (message: string | null) => void
}

/** B7.2: the tab strip when there is a page (254b), the toolbar, the bars when they apply, then the body. Pure in its inputs, so a static render shows each state. */
export function BrowserTabView({ sessionId, state, result, visible, onResult, notice = null, onNotice = () => undefined }: BrowserTabViewProps): React.JSX.Element {
  const kind = bodyKind(state.exists, result)
  const oldest = state.downloads[0]
  const tabs = state.tabs ?? []
  return (
    <div className="browser-tab">
      {state.exists ? <BrowserTabStrip sessionId={sessionId} tabs={tabs} onNotice={onNotice} /> : null}
      <BrowserToolbar key={tabs.find((tab) => tab.shown)?.id ?? 0} sessionId={sessionId} state={state} notice={notice} windowButton={{ label: 'Open in window', onClick: () => void api.browser.popOut(sessionId).catch(() => undefined) }} />
      {state.passkeyHint ? <PasskeyHintBar onDismiss={() => void api.browser.dismissPasskeyHint(sessionId).catch(() => undefined)} /> : null}
      {state.tabLimitHint === true ? <TabLimitBar onDismiss={() => void api.browser.dismissTabLimitHint(sessionId).catch(() => undefined)} /> : null}
      {oldest ? <DownloadBar download={oldest} onAnswer={(answer) => void api.browser.answerDownload(sessionId, oldest.id, answer).catch(() => undefined)} /> : null}
      {kind === 'no-page' ? (
        <p className="browser-note">{NO_PAGE_TEXT}</p>
      ) : kind === 'elsewhere' ? (
        <div className="browser-note">
          <p>{ELSEWHERE_TEXT}</p>
          <button className="button small" onClick={() => void api.browser.bringBack(sessionId).catch(() => undefined)}>
            Bring back
          </button>
        </div>
      ) : (
        <BrowserSurface sessionId={sessionId} host="panel" visible={visible} onResult={onResult}>
          {kind === 'too-narrow' ? <p className="browser-note">{TOO_NARROW_TEXT}</p> : null}
        </BrowserSurface>
      )}
    </div>
  )
}

/** The Browser tab of the right panel (B7.2). `active`: this is the shown tab; `visible`: and the panel itself is shown. */
export function BrowserTab(props: { sessionId: SessionId; active: boolean; panelVisible: boolean }): React.JSX.Element {
  // Slice 122e (P10): while the window shows a host the page runs there and every browser call is refused here, so nothing of the tab mounts.
  const { status } = useRemote()
  if (status.showsHost) return <p className="browser-note">The built-in browser of this session runs on {status.name ?? 'the host'}.</p>
  return <LocalBrowserTab {...props} />
}

function LocalBrowserTab({ sessionId, active, panelVisible }: { sessionId: SessionId; active: boolean; panelVisible: boolean }): React.JSX.Element {
  const state = useBrowser(sessionId)
  const [result, setResult] = useState<BrowserBoundsResult | null>(null)
  const [notice, setNotice] = useTabNotice(state.tabs?.length ?? 0)
  return (
    <BrowserTabView
      sessionId={sessionId}
      state={state}
      result={effectiveResult(state.placement, result)}
      visible={active && panelVisible}
      onResult={setResult}
      notice={notice}
      onNotice={setNotice}
    />
  )
}
