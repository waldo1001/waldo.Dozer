import { describe, expect, it } from 'vitest'
import { BROWSER_ACTION_TOOLS, BROWSER_READ_TOOLS, BROWSER_SERVER, DOWNLOAD_MAX_BYTES, PAGE_HEIGHT, PAGE_MIN_WIDTH, PAGE_WIDTH, browserToolName, fitPage, formatBytes, openableUrl } from '../src/shared/browser'

// Slice 112a, B2.5, B3.2, B6.9: the pure rules of the built-in browser.

describe('openableUrl (T1)', () => {
  it.each([
    ['example.com', 'https://example.com/'],
    ['localhost:3000/x', 'http://localhost:3000/x'],
    ['127.0.0.1', 'http://127.0.0.1/'],
    ['  example.com/a?b=1  ', 'https://example.com/a?b=1'],
    ['http://a.b', 'http://a.b/'],
    ['HTTPS://A.B/c', 'https://a.b/c']
  ])('%j opens as %j', (input, expected) => {
    expect(openableUrl(input)).toBe(expected)
  })

  it.each(['file:///etc/hosts', 'javascript:alert(1)', 'chrome://settings', 'about:blank', 'ftp://x', 'data:text/html,hi', '', '   ', `https://a.example/${'x'.repeat(2040)}`])('%j is refused', (input) => {
    expect(openableUrl(input)).toBeNull()
  })

  it('2,048 characters are still fine, 2,049 are not', () => {
    const base = 'https://a.example/'
    expect(openableUrl(base + 'x'.repeat(2048 - base.length))).not.toBeNull()
    expect(openableUrl(base + 'x'.repeat(2049 - base.length))).toBeNull()
    expect(openableUrl('a'.repeat(2049))).toBeNull()
  })

  it('a host with a port that localhost or 127.0.0.1 starts with gets http, not https', () => {
    expect(openableUrl('localhost')).toBe('http://localhost/')
    expect(openableUrl('localhost?x=1')).toBe('http://localhost/?x=1')
    expect(openableUrl('localhost.example.com')).toBe('https://localhost.example.com/')
  })

  it('an address that does not parse gives null', () => {
    expect(openableUrl('http://')).toBeNull()
    expect(openableUrl('https://[')).toBeNull()
  })
})

describe('fitPage (T2)', () => {
  it('fits a tall box by its width', () => {
    expect(fitPage(640, 2000)).toEqual({ width: 640, height: 400, zoom: 0.5 })
  })
  it('fits a wide box by its height', () => {
    expect(fitPage(2000, 500)).toEqual({ width: 800, height: 500, zoom: 0.625 })
  })
  it('is null under 320 wide', () => {
    expect(fitPage(319, 900)).toBeNull()
    expect(fitPage(900, 199)).toBeNull()
  })
  it('keeps the smallest size, 320x200 at zoom 0.25', () => {
    expect(fitPage(320, 200)).toEqual({ width: 320, height: 200, zoom: 0.25 })
  })
  it('1280x800 is the page at zoom 1', () => {
    expect(fitPage(1280, 800)).toEqual({ width: 1280, height: 800, zoom: 1 })
  })
})

describe('formatBytes (T3)', () => {
  it('says so when the size is unknown', () => {
    expect(formatBytes(null)).toBe('size unknown')
  })
  it('rounds kilobytes up, at least 1', () => {
    expect(formatBytes(1)).toBe('1 KB')
    expect(formatBytes(0)).toBe('1 KB')
    expect(formatBytes(1_048_575)).toBe('1024 KB')
  })
  it('one decimal of megabytes from 1,048,576', () => {
    expect(formatBytes(1_048_576)).toBe('1.0 MB')
    expect(formatBytes(13_002_342)).toBe('12.4 MB')
  })
})

describe('constants', () => {
  it('names the server, the tools and the page', () => {
    expect(BROWSER_SERVER).toBe('claunes-browser')
    expect([...BROWSER_READ_TOOLS]).toEqual(['screenshot', 'read_page', 'read_console'])
    expect([...BROWSER_ACTION_TOOLS]).toEqual(['navigate', 'go_back', 'go_forward', 'reload', 'click', 'type', 'press_key', 'scroll', 'run_javascript'])
    expect(browserToolName('click')).toBe('mcp__claunes-browser__click')
    expect([PAGE_WIDTH, PAGE_HEIGHT, PAGE_MIN_WIDTH, DOWNLOAD_MAX_BYTES]).toEqual([1280, 800, 320, 524_288_000])
  })
})
