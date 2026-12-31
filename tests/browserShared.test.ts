import { describe, expect, it } from 'vitest'
import * as shared from '../src/shared/browser'
import { BROWSER_ACTION_TOOLS, BROWSER_READ_TOOLS, BROWSER_SERVER, DOWNLOAD_MAX_BYTES, PAGE_DEFAULT_HEIGHT, PAGE_MAX_HEIGHT, PAGE_MIN_HEIGHT, PAGE_WIDTH, ZOOM_MIN, browserToolName, fitPage, formatBytes, openableUrl } from '../src/shared/browser'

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

describe('fitPage (T1 to T4 are in browserFit.test.ts)', () => {
  it('the constants of the fit exist and the 16:10 ones are gone', () => {
    expect([PAGE_WIDTH, PAGE_MIN_HEIGHT, PAGE_MAX_HEIGHT, PAGE_DEFAULT_HEIGHT, ZOOM_MIN]).toEqual([1280, 400, 1600, 800, 0.25])
    expect('PAGE_HEIGHT' in shared).toBe(false)
    expect('PAGE_MIN_WIDTH' in shared).toBe(false)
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

describe('tabs (T19, 254a)', () => {
  it('labels a tab by its title, else its host, else New tab', () => {
    expect(shared.tabLabel({ title: ' Moore You ', url: 'https://x.example/a' })).toBe('Moore You')
    expect(shared.tabLabel({ title: '', url: 'https://x.example:8443/a' })).toBe('x.example:8443')
    expect(shared.tabLabel({ title: '  ', url: '' })).toBe('New tab')
    expect(shared.tabLabel({ title: '', url: 'not a url' })).toBe('New tab')
  })
  it('takes the placeholder title Electron gives an empty page as no title', () => {
    expect(shared.tabLabel({ title: 'about:blank', url: '' })).toBe('New tab')
  })
  it('allows 8 tabs and says so', () => {
    expect(shared.TAB_LIMIT).toBe(8)
    expect(shared.TAB_LIMIT_TEXT).toBe('This session has 8 tabs, the most it can have. Close one first.')
    expect(shared.TAB_LIMIT_BAR_TEXT).toBe('A page wanted to open a new tab, but this session already has 8. Close one first.')
  })
  it('has the two texts Claude gets at the limit (254c)', () => {
    expect(shared.TAB_LIMIT_TOOL_TEXT).toBe('This session has 8 tabs, the most it can have. Close one with close_tab first.')
    expect(shared.TAB_LIMIT_NOTE).toBe('The page wanted to open a new tab, but this session already has 8. Close one with close_tab first.')
  })
})

describe('constants', () => {
  it('names the server, the tools and the page', () => {
    expect(BROWSER_SERVER).toBe('dozer-browser')
    expect([...BROWSER_READ_TOOLS]).toEqual(['screenshot', 'read_page', 'read_console', 'wait_for', 'read_table', 'list_tabs', 'switch_tab'])
    expect([...BROWSER_ACTION_TOOLS]).toEqual(['navigate', 'go_back', 'go_forward', 'reload', 'click', 'type', 'press_key', 'scroll', 'run_javascript', 'new_tab', 'close_tab'])
    expect(browserToolName('click')).toBe('mcp__dozer-browser__click')
    expect([PAGE_WIDTH, PAGE_DEFAULT_HEIGHT, DOWNLOAD_MAX_BYTES]).toEqual([1280, 800, 524_288_000])
  })
})
