import type { Page } from '../pages'
import type { BrowserResult } from './types'

/** Slice 142 fills this in: what a click, a typed text or a key did (a new address, a dialog, a checked box). Until then the action runs as it is. */
export function withEffects(_page: Page, _input: Record<string, unknown>, action: () => Promise<BrowserResult>): Promise<BrowserResult> {
  return action()
}
