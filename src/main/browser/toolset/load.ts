import type { LoadResult, Page } from '../pages'
import { fail, type BrowserResult } from './types'

export interface LoadOutcome {
  result: BrowserResult
  loaded: boolean
  /** False until slice 139. */
  signIn: boolean
}

/** B4.2: what a load answers the model. `page` is for the slices that look at the page after a load (139). */
export async function loadOutcome(_page: Page, result: LoadResult): Promise<LoadOutcome> {
  if (result.kind === 'loaded') return { result: { text: `Opened ${result.url}\nTitle: ${result.title}` }, loaded: true, signIn: false }
  if (result.kind === 'failed') return { result: fail(`Could not open ${result.url}: ${result.description}`), loaded: false, signIn: false }
  return { result: { text: `Still loading after 30 s: ${result.url}` }, loaded: false, signIn: false }
}
