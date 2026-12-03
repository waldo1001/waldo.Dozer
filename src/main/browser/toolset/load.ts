import type { LoadResult, Page } from '../pages'
import { SIGN_IN_SCRIPT } from '../readPage'
import { PASSKEY_TEXT, SIGN_IN_TEXT, passkeyPage, signInHost } from '../signIn'
import { fail, type BrowserResult } from './types'

/** 148 (B1). */
export const STAY_TEXT = 'The page asks to stay: something on it is open or not saved. Close it first, or call this tool again with leave: true. Nothing was loaded.'
export const LEFT_LINE = 'The page asked to stay and was left.'
/** 148 (B1): the end of the descriptions of navigate, go_back, go_forward and reload. */
export const LEAVE_SENTENCE = ' leave: true leaves a page that asks to stay (what is not saved on it is lost).'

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
    const left = result.leftAsked === true ? `\n${LEFT_LINE}` : ''
    return { result: { text: `Opened ${result.url}\nTitle: ${result.title}${left}${signIn ? `\n${SIGN_IN_TEXT}` : ''}${passkeyPage(result.url) ? `\n${PASSKEY_TEXT}` : ''}` }, loaded: true, signIn }
  }
  if (result.kind === 'stayed') return { result: fail(STAY_TEXT), loaded: false, signIn: false }
  if (result.kind === 'failed') return { result: fail(`Could not open ${result.url}: ${result.description}`), loaded: false, signIn: false }
  return { result: { text: `Still loading after 30 s: ${result.url}` }, loaded: false, signIn: false }
}
