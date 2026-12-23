import { openableUrl } from '../../../shared/browser'
import type { BrowserBounds, BrowserBoundsResult, BrowserPlacement } from '../../../shared/contracts'
import type { PanelTab } from '../panel/panelState'

/** Slice 112b (B7): the pure rules of the Browser tab. No React and no DOM here, so the tests need neither. */

export const NO_PAGE_TEXT = 'No page yet. Type an address above, or ask Claude to open one.'
export const TOO_NARROW_TEXT = 'The panel is too narrow to show the browser. Widen it, or open the browser in a window.'
export const ELSEWHERE_TEXT = 'The browser of this session is open in its own window.'
export const ADDRESS_ERROR = 'Only http and https addresses can be opened.'

/**
 * B7.1: the tabs the right panel offers. A chat has Overview, and Browser when it runs on Claude; any other session has the three it had, Browser
 * when it runs on Claude and its profile has the switch on, and Schedules (slice 209) when asked for. A conversation of an operator whose `showFiles` is off (slice 210, P7) has neither Files nor Terminal. `terminal` does not change the list: the tab bodies say what is missing.
 */
export function panelTabsFor(input: { chat: boolean; claude: boolean; terminal: boolean; browserEnabled: boolean; schedules?: boolean; operator?: { showFiles: boolean } }): PanelTab[] {
  if (input.chat) return input.claude ? ['overview', 'browser'] : ['overview']
  const tabs: PanelTab[] = input.operator?.showFiles === false ? ['overview'] : ['overview', 'files', 'terminal']
  if (input.claude && input.browserEnabled) tabs.push('browser')
  // Slice 209 (B2): the Schedules tab is the last one; a chat never has it.
  if (input.schedules === true) tabs.push('schedules')
  return tabs
}

/** B7.8: new browser activity lights the dot of the tab; showing the tab clears it. */
export function nextDot(_dot: boolean, event: 'activity' | 'shown'): boolean {
  return event === 'activity'
}

/** B7.6: the page is a native view above everything the renderer draws, so it steps aside while a dialog is open. */
export function surfaceHidden(doc: Document): boolean {
  return doc.querySelector('[role="dialog"]') !== null
}

export type BodyKind = 'no-page' | 'too-narrow' | 'elsewhere' | 'surface'

/** B7.2: what the body of the tab shows. The surface stays mounted when the panel is too narrow, so widening it is noticed; in its own window there is none. */
export function bodyKind(exists: boolean, result: BrowserBoundsResult | null): BodyKind {
  if (!exists) return 'no-page'
  if (result === 'elsewhere') return 'elsewhere'
  return result === 'too-narrow' ? 'too-narrow' : 'surface'
}

/**
 * B7.2, B8.4: the answer the tab acts on. A page in its own window is `elsewhere` whatever the last `setBounds` said (the tab may be opened after the
 * window, with no surface to ask); when the page is back, an old `elsewhere` is no answer any more, so the surface is drawn and asks again.
 */
export function effectiveResult(placement: BrowserPlacement, result: BrowserBoundsResult | null): BrowserBoundsResult | null {
  if (placement === 'window') return 'elsewhere'
  return result === 'elsewhere' ? null : result
}

/** B7.3: what Enter in the address field does with what is in it. */
export function submitAddress(value: string): { url: string } | { error: string } {
  const url = openableUrl(value)
  return url === null ? { error: ADDRESS_ERROR } : { url }
}

/** B7.3: the user's own typing (`draft`) wins over the page's address until Enter or blur; an error stays until the next keystroke. */
export interface AddressModel {
  draft: string | null
  error: string | null
}
export type AddressAction = { type: 'type'; value: string } | { type: 'blur' } | { type: 'submit'; shown: string }

export function addressStep(model: AddressModel, action: AddressAction): { model: AddressModel; navigate: string | null } {
  if (action.type === 'type') return { model: { draft: action.value, error: null }, navigate: null }
  if (action.type === 'blur') return { model: { draft: null, error: model.error }, navigate: null }
  const value = model.draft ?? action.shown
  const outcome = submitAddress(value)
  if ('error' in outcome) return { model: { draft: value, error: outcome.error }, navigate: null }
  return { model: { draft: null, error: null }, navigate: outcome.url }
}

export interface SurfaceSyncDeps {
  /** The surface's `getBoundingClientRect()` as x, y, width, height; null when it cannot be measured. */
  measure(): BrowserBounds | null
  /** The tab is the shown tab of a visible panel (or the window). */
  visible(): boolean
  /** `surfaceHidden(document)`. */
  hidden(): boolean
  send(rect: BrowserBounds | null): void
  /** `requestAnimationFrame`; returns what cancels the frame. */
  frame(callback: () => void): () => void
}

const sameRect = (a: BrowserBounds | null, b: BrowserBounds | null): boolean => (a === null || b === null ? a === b : a.x === b.x && a.y === b.y && a.width === b.width && a.height === b.height)

/**
 * B7.4: tells main where the surface is. `request` is called by every observer and coalesces to one send per animation frame, skipped when equal to the
 * last one sent; `dispose` always sends null (the page goes back to the parking window).
 */
export function createSurfaceSync(deps: SurfaceSyncDeps): { request(): void; dispose(): void } {
  let last: BrowserBounds | null | undefined
  let cancel: (() => void) | null = null
  return {
    request() {
      if (cancel !== null) return
      cancel = deps.frame(() => {
        cancel = null
        const rect = deps.visible() && !deps.hidden() ? deps.measure() : null
        if (last !== undefined && sameRect(last, rect)) return
        last = rect
        deps.send(rect)
      })
    },
    dispose() {
      cancel?.()
      cancel = null
      last = null
      deps.send(null)
    }
  }
}
