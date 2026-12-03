import { describe, expect, it } from 'vitest'
import { SIGN_IN_TEXT, signInHost } from '../src/main/browser/signIn'

// Slice 139 (B2): which addresses are a sign-in page.

describe('signInHost (T1)', () => {
  it('is true for the sign-in hosts and the github login path', () => {
    for (const url of [
      'https://login.microsoftonline.com/x/oauth2/authorize',
      'https://login.live.com/',
      'https://login.windows.net/a',
      'https://login.microsoft.com/t/bridge/fido?x=1',
      'https://accounts.google.com/signin',
      'https://github.com/login?return_to=x'
    ]) {
      expect(signInHost(url), url).toBe(true)
    }
  })

  it('is false for other pages and for what is not an address', () => {
    for (const url of ['https://github.com/waldo1001', 'https://example.com/login', 'not a url', '']) {
      expect(signInHost(url), url).toBe(false)
    }
  })

  it('has the hint the model sees', () => {
    expect(SIGN_IN_TEXT).toBe('Sign-in: this page asks for a sign-in. Ask the user to sign in in the Browser tab, then continue. Do not type a password.')
  })
})
