import { useEffect, useRef } from 'react'
import { tabLabel } from '../../../shared/browser'
import type { BrowserTabInfo, SessionId } from '../../../shared/contracts'
import { api } from '../lib/api'
import { REMOTE_PREFIX } from './BrowserToolbar'

const CLAUDE_TAB_TEXT = 'Claude works in this tab'

interface TabStripViewProps {
  tabs: BrowserTabInfo[]
  onSelect: (tabId: number) => void
  onClose: (tabId: number) => void
  onNew: () => void
}

/** Slice 254b (B2.1 to B2.3): one item per tab, then `+`. Pure: the handlers are props. */
export function BrowserTabStripView({ tabs, onSelect, onClose, onNew }: TabStripViewProps): React.JSX.Element {
  return (
    <div className="browser-tabstrip" role="tablist" aria-label="Browser tabs">
      {tabs.map((tab) => {
        const label = tabLabel(tab)
        return (
          <div key={tab.id} className={`browser-tabitem${tab.shown ? ' shown' : ''}${tab.loading ? ' loading' : ''}`}>
            <button className="browser-tabitem-main" role="tab" aria-selected={tab.shown} title={label} onClick={() => onSelect(tab.id)}>
              {tab.claude ? <span className="browser-tab-claude" title={CLAUDE_TAB_TEXT} aria-label={CLAUDE_TAB_TEXT} /> : null}
              <span className="browser-tabitem-label">{label}</span>
            </button>
            <button className="browser-tabitem-close" title="Close tab" aria-label="Close tab" onClick={() => onClose(tab.id)}>
              <svg viewBox="0 0 16 16" width="10" height="10" aria-hidden>
                <path d="m3.5 3.5 9 9m0-9-9 9" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
              </svg>
            </button>
          </div>
        )
      })}
      <button className="browser-icon" title="New tab" aria-label="New tab" onClick={onNew}>
        <svg viewBox="0 0 16 16" width="14" height="14" aria-hidden>
          <path d="M8 3v10M3 8h10" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
        </svg>
      </button>
    </div>
  )
}

/** B2.7: the shown item into view, also one far to the right of the strip. */
export function scrollShownIntoView(root: HTMLElement | null): void {
  root?.querySelector('.browser-tabitem.shown')?.scrollIntoView({ block: 'nearest', inline: 'nearest' })
}

/** 255 (B3.2): scrolls to the shown tab whenever the strip gets a size: back from a hidden pane, or resized. */
export function keepShownInView(root: HTMLElement | null, Observer: typeof ResizeObserver = ResizeObserver): () => void {
  if (!root) return () => undefined
  const observer = new Observer(() => {
    if (root.clientWidth > 0) scrollShownIntoView(root)
  })
  observer.observe(root)
  return () => observer.disconnect()
}

/** Slice 254b (B2.5): the strip of one session's browser. `onNotice` gets the refusal of a new tab, and null after a call that went through. */
export function BrowserTabStrip({ sessionId, tabs, onNotice }: { sessionId: SessionId; tabs: BrowserTabInfo[]; onNotice: (message: string | null) => void }): React.JSX.Element {
  const box = useRef<HTMLDivElement>(null)
  const shownId = tabs.find((tab) => tab.shown)?.id
  useEffect(() => scrollShownIntoView(box.current), [shownId])
  useEffect(() => keepShownInView(box.current), [])
  const resolved = (): void => onNotice(null)
  // A select or close that is refused is for a tab that is gone already.
  const ignore = (): void => undefined
  return (
    <div className="browser-tabstrip-wrap" ref={box}>
      <BrowserTabStripView
        tabs={tabs}
        onSelect={(tabId) => void api.browser.selectTab(sessionId, tabId).then(resolved, ignore)}
        onClose={(tabId) => void api.browser.closeTab(sessionId, tabId).then(resolved, ignore)}
        onNew={() =>
          void api.browser.newTab(sessionId).then(resolved, (error: unknown) => onNotice((error instanceof Error ? error.message : String(error)).replace(REMOTE_PREFIX, '')))
        }
      />
    </div>
  )
}
