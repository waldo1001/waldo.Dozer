import type { LoadResult, Page } from '../pages'
import { SIGN_IN_SCRIPT } from '../readPage'
import { SIGN_IN_TEXT, signInHost } from '../signIn'
import { fail, type BrowserResult } from './types'

export interface LoadOutcome {
  result: BrowserResult
  loaded: boolean
  /** 139 (B4): the page asks for a sign-in. */
  signIn: boolean
}

/** 139 (B4): a password field on the page or a sign-in address; a rejection or an exception of the script counts as no. */
async function asksForSignIn(page: Page, url: string): Promise<boolean> {
  const value = await page.view
    .send('Runtime.evaluate', { expression: SIGN_IN_SCRIPT, returnByValue: true })
    .then((answer) => (answer?.exceptionDetails ? undefined : answer?.result?.value))
    .catch(() => undefined)
  return value === true || signInHost(url)
}

/** B4.2: what a load answers the model, with the sign-in hint (139) after a load that finished. */
export async function loadOutcome(page: Page, result: LoadResult): Promise<LoadOutcome> {
  if (result.kind === 'loaded') {
    const signIn = await asksForSignIn(page, result.url)
    return { result: { text: `Opened ${result.url}\nTitle: ${result.title}${signIn ? `\n${SIGN_IN_TEXT}` : ''}` }, loaded: true, signIn }
  }
  if (result.kind === 'failed') return { result: fail(`Could not open ${result.url}: ${result.description}`), loaded: false, signIn: false }
  return { result: { text: `Still loading after 30 s: ${result.url}` }, loaded: false, signIn: false }
}
