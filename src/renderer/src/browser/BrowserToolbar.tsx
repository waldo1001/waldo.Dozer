import { useState } from 'react'
import type { BrowserState, SessionId } from '../../../shared/contracts'
import { api } from '../lib/api'
import { addressStep, type AddressModel } from './browserModel'

export const REMOTE_PREFIX = /^Error invoking remote method '[^']+': (Error: )?/

/** B7.3: Enter in the address field. A refused address never reaches main; an address main refuses anyway is shown with the same alert. */
export function submitFromToolbar(sessionId: SessionId, model: AddressModel, shown: string, onFailure: (message: string) => void = () => undefined): { model: AddressModel } {
  const step = addressStep(model, { type: 'submit', shown })
  if (step.navigate !== null) {
    api.browser.navigate(sessionId, step.navigate).catch((error: unknown) => onFailure((error instanceof Error ? error.message : String(error)).replace(REMOTE_PREFIX, '')))
  }
  return { model: step.model }
}

/** B7.3, B8: the one more button after the address field: `Open in window` in the tab, `Back to panel` in the window. */
export interface WindowButton {
  label: string
  onClick: () => void
}

interface ToolbarViewProps {
  state: BrowserState
  windowButton?: WindowButton
  /** What the field shows: the user's own typing, else the page's address. */
  address: string
  error: string | null
  onType: (value: string) => void
  onSubmit: () => void
  onBlur: () => void
  onBack: () => void
  onForward: () => void
  onReload: () => void
}

/** B7.3: three icon buttons, the address field and, under them, the one-line alert. Pure: the handlers are props. */
export function BrowserToolbarView({ state, windowButton, address, error, onType, onSubmit, onBlur, onBack, onForward, onReload }: ToolbarViewProps): React.JSX.Element {
  return (
    <div className="browser-toolbar-wrap">
      <div className="browser-toolbar">
        <button className="browser-icon" title="Back" aria-label="Back" disabled={!state.canGoBack} onClick={onBack}>
          <svg viewBox="0 0 16 16" width="14" height="14" aria-hidden>
            <path d="M10 3 5 8l5 5" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
        </button>
        <button className="browser-icon" title="Forward" aria-label="Forward" disabled={!state.canGoForward} onClick={onForward}>
          <svg viewBox="0 0 16 16" width="14" height="14" aria-hidden>
            <path d="m6 3 5 5-5 5" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
        </button>
        <button className={`browser-icon${state.loading ? ' loading' : ''}`} title="Reload" aria-label="Reload" disabled={!state.exists} onClick={onReload}>
          <svg viewBox="0 0 16 16" width="14" height="14" aria-hidden>
            <path d="M13 8a5 5 0 1 1-1.6-3.7M13 2.5v3h-3" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
        </button>
        <input
          type="text"
          className="browser-address"
          aria-label="Address"
          placeholder="Address"
          spellCheck={false}
          value={address}
          onChange={(e) => onType(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') onSubmit()
          }}
          onBlur={onBlur}
        />
        {windowButton ? (
          <button className="browser-icon" title={windowButton.label} aria-label={windowButton.label} onClick={windowButton.onClick}>
            <svg viewBox="0 0 16 16" width="14" height="14" aria-hidden>
              {windowButton.label === 'Back to panel' ? (
                <path d="M2.5 3.5h11v9h-11zM9.5 3.5v9" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinejoin="round" />
              ) : (
                <path d="M9 2.5h4.5V7M13.5 2.5 7.5 8.5M6.5 3.5h-3a1 1 0 0 0-1 1v8a1 1 0 0 0 1 1h8a1 1 0 0 0 1-1v-3" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
              )}
            </svg>
          </button>
        ) : null}
      </div>
      {error !== null ? (
        <div className="browser-error" role="alert">
          {error}
        </div>
      ) : null}
    </div>
  )
}

/** Slice 254b (B1.3): the one line under the toolbar: an error of the address field, else what the tab strip had to say. */
export function toolbarAlert(own: string | null, notice: string | null | undefined): string | null {
  return own ?? notice ?? null
}

/** B7.3: the toolbar of one session's page. `notice`: what the tab strip had to say (254b). */
export function BrowserToolbar({ sessionId, state, windowButton, notice }: { sessionId: SessionId; state: BrowserState; windowButton?: WindowButton; notice?: string | null }): React.JSX.Element {
  const [model, setModel] = useState<AddressModel>({ draft: null, error: null })
  const ignore = (): void => undefined
  return (
    <BrowserToolbarView
      state={state}
      {...(windowButton ? { windowButton } : {})}
      address={model.draft ?? state.url}
      error={toolbarAlert(model.error, notice)}
      onType={(value) => setModel(addressStep(model, { type: 'type', value }).model)}
      onSubmit={() => {
        const next = submitFromToolbar(sessionId, model, state.url, (message) => setModel((current) => ({ ...current, error: message })))
        setModel(next.model)
      }}
      onBlur={() => setModel(addressStep(model, { type: 'blur' }).model)}
      onBack={() => void api.browser.back(sessionId).catch(ignore)}
      onForward={() => void api.browser.forward(sessionId).catch(ignore)}
      onReload={() => void api.browser.reload(sessionId).catch(ignore)}
    />
  )
}
