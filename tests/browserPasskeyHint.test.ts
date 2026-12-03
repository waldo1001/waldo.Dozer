import { afterEach, describe, expect, it, vi } from 'vitest'
import { PASSKEY_TEXT, SIGN_IN_TEXT, passkeyPage } from '../src/main/browser/signIn'
import { loadOutcome } from '../src/main/browser/toolset/load'
import { READ_PAGE_SCRIPT, SIGN_IN_SCRIPT, type ReadValue } from '../src/main/browser/readPage'
import { setup } from './fakes/browserToolKit'
import { createBrowserKit } from './fakes/fakeBrowserHost'

// Slice 146: the passkey hint of the built-in browser (B2 to B5).

const FIDO = 'https://login.microsoft.com/3af0/bridge/fido?cancelUrl=x'

afterEach(() => vi.useRealTimers())

describe('passkeyPage (T2)', () => {
  it('is true only for the FIDO path on login.microsoft.com', () => {
    expect(passkeyPage(FIDO)).toBe(true)
    for (const url of [
      'https://login.microsoft.com/3af0/oauth2/authorize',
      'https://login.microsoftonline.com/3af0/bridge/fido',
      'https://example.com/bridge/fido',
      'not a url',
      ''
    ]) {
      expect(passkeyPage(url), url).toBe(false)
    }
  })

  it('has the text the model sees', () => {
    expect(PASSKEY_TEXT).toBe(
      'Passkey: this page waits for a passkey, and this browser cannot use passkeys for this site. Ask the user to choose another sign-in method in the Browser tab.'
    )
  })
})

describe('loadOutcome (T4)', () => {
  it('adds the passkey line after the sign-in line on a FIDO page, and only there', async () => {
    const { pages, view } = await setup()
    view.evaluate(SIGN_IN_SCRIPT, false)
    const page = pages.peek('s1')!
    const fido = 'https://login.microsoft.com/t/bridge/fido'
    expect((await loadOutcome(page, { kind: 'loaded', url: fido, title: 'T' })).result).toEqual({ text: `Opened ${fido}\nTitle: T\n${SIGN_IN_TEXT}\n${PASSKEY_TEXT}` })
    const auth = 'https://login.microsoft.com/t/oauth2/authorize'
    expect((await loadOutcome(page, { kind: 'loaded', url: auth, title: 'T' })).result).toEqual({ text: `Opened ${auth}\nTitle: T\n${SIGN_IN_TEXT}` })
  })
})

describe('read_page (T5)', () => {
  it('carries the passkey line on a FIDO page, also after the bar was dismissed', async () => {
    const { pages, view, tools } = await setup()
    const v: ReadValue = {
      url: FIDO,
      title: 'Face, fingerprint, PIN or security key',
      password: false,
      dialogs: [],
      frames: [],
      texts: [],
      cut: false,
      elements: [],
      total: 0,
      grids: [],
      inert: 0
    }
    view.evaluate(READ_PAGE_SCRIPT, v)
    view.navigate(FIDO)
    pages.dismissPasskeyHint('s1')
    const lines = (await tools.read_page({})).text.split('\n')
    expect(lines[3]).toBe(SIGN_IN_TEXT)
    expect(lines[4]).toBe(PASSKEY_TEXT)
    expect(lines[5]).toBe('')
  })
})

describe('the passkey flag of a page (T6 to T9)', () => {
  const flags = (states: Array<{ state: { passkeyHint?: boolean } }>): Array<boolean | undefined> => states.map((s) => s.state.passkeyHint)

  it('T6: follows each navigation, one browser:state per navigation', async () => {
    vi.useFakeTimers()
    const { pages, states, viewOf } = createBrowserKit()
    const view = await viewOf('s1')
    await vi.advanceTimersByTimeAsync(500)
    expect(pages.state('s1').passkeyHint).toBe(false)
    let before = states('s1').length
    view.navigate(FIDO)
    await vi.advanceTimersByTimeAsync(200)
    expect(pages.state('s1').passkeyHint).toBe(true)
    expect(flags(states('s1').slice(before))).toEqual([true])
    before = states('s1').length
    view.navigate(FIDO + '&again=1')
    await vi.advanceTimersByTimeAsync(200)
    expect(pages.state('s1').passkeyHint).toBe(true)
    expect(states('s1')).toHaveLength(before + 1) // the navigation's own publish, no second one for the flag
    before = states('s1').length
    view.navigate('https://businesscentral.dynamics.com/')
    await vi.advanceTimersByTimeAsync(200)
    expect(pages.state('s1').passkeyHint).toBe(false)
    expect(flags(states('s1').slice(before))).toEqual([false])
  })

  it('T7: dismiss hides the bar once, and the next FIDO load shows it again', async () => {
    vi.useFakeTimers()
    const { pages, states, viewOf } = createBrowserKit()
    const view = await viewOf('s1')
    view.navigate(FIDO)
    await vi.advanceTimersByTimeAsync(500)
    let before = states('s1').length
    pages.dismissPasskeyHint('s1')
    await vi.advanceTimersByTimeAsync(200)
    expect(pages.state('s1').passkeyHint).toBe(false)
    expect(flags(states('s1').slice(before))).toEqual([false])
    before = states('s1').length
    pages.dismissPasskeyHint('s1')
    await vi.advanceTimersByTimeAsync(200)
    expect(states('s1')).toHaveLength(before)
    view.navigate(FIDO)
    await vi.advanceTimersByTimeAsync(200)
    expect(pages.state('s1').passkeyHint).toBe(true)
  })

  it('T8: a session without a page does nothing and its state says false', () => {
    const { pages, published } = createBrowserKit()
    expect(() => pages.dismissPasskeyHint('nobody')).not.toThrow()
    expect(pages.state('nobody').passkeyHint).toBe(false)
    expect(published).toHaveLength(0)
  })

  it('T9: no browser:activity for the hint', async () => {
    vi.useFakeTimers()
    const { pages, activity, viewOf } = createBrowserKit()
    const view = await viewOf('s1')
    await vi.advanceTimersByTimeAsync(500)
    const before = activity().length
    view.navigate(FIDO)
    pages.dismissPasskeyHint('s1')
    view.navigate(FIDO)
    await vi.advanceTimersByTimeAsync(500)
    expect(activity()).toHaveLength(before)
  })
})
