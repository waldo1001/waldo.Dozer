import { describe, expect, it } from 'vitest'
import { decideNavigation, decideWindowOpen, isExternalHref } from '../src/shared/externalUrl'

describe('decideWindowOpen', () => {
  it('opens http and https URLs outside the app and never opens a window', () => {
    expect(decideWindowOpen('https://example.com/a?b=1')).toEqual({ openExternal: 'https://example.com/a?b=1' })
    expect(decideWindowOpen('http://example.com')).toEqual({ openExternal: 'http://example.com/' })
  })

  it('refuses everything else', () => {
    for (const url of ['javascript:alert(1)', 'file:///etc/passwd', 'mailto:a@b.c', 'data:text/html,x', 'ftp://x.y', 'claude://x', 'not a url', '']) {
      expect(decideWindowOpen(url)).toEqual({ openExternal: null })
    }
  })
})

describe('decideNavigation', () => {
  const app = 'http://localhost:5173/index.html?fixture=chat'

  it('lets the app navigate to itself (a reload, a query change)', () => {
    expect(decideNavigation('http://localhost:5173/index.html', app)).toEqual({ allow: true, openExternal: null })
    expect(decideNavigation('http://localhost:5173/index.html?x=1', app)).toEqual({ allow: true, openExternal: null })
  })

  it('lets a packaged app reload its own file', () => {
    const file = 'file:///Applications/Claunes%20Agents.app/Contents/Resources/app.asar/out/renderer/index.html'
    expect(decideNavigation(file + '?fixture=chat', file)).toEqual({ allow: true, openExternal: null })
    expect(decideNavigation('file:///etc/passwd', file)).toEqual({ allow: false, openExternal: null })
  })

  it('blocks leaving the app and hands http(s) targets to the system browser', () => {
    expect(decideNavigation('https://example.com/x', app)).toEqual({ allow: false, openExternal: 'https://example.com/x' })
    expect(decideNavigation('http://localhost:9999/', app)).toEqual({ allow: false, openExternal: 'http://localhost:9999/' })
  })

  it('blocks and ignores every other scheme', () => {
    for (const url of ['javascript:alert(1)', 'mailto:a@b.c', 'file:///etc/passwd', 'garbage']) {
      expect(decideNavigation(url, app)).toEqual({ allow: false, openExternal: null })
    }
  })
})

describe('isExternalHref', () => {
  it('is true for http and https only', () => {
    expect(isExternalHref('https://example.com')).toBe(true)
    expect(isExternalHref('http://example.com')).toBe(true)
    expect(isExternalHref('mailto:a@b.c')).toBe(false)
    expect(isExternalHref('#anchor')).toBe(false)
    expect(isExternalHref('/relative')).toBe(false)
    expect(isExternalHref(undefined)).toBe(false)
  })
})
