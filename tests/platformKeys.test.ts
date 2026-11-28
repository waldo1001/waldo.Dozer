import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, describe, expect, it, vi } from 'vitest'

vi.mock('../src/renderer/src/shell/ShellProvider', () => ({ useShell: () => ({ select: vi.fn(), openLogin: vi.fn() }) }))

import { NeedsMe } from '../src/renderer/src/overview/NeedsMe'
import { summary } from './overviewHelpers'
import { profile } from './schedulesHelpers'
import { isWindowsRenderer, primaryKey, shortcutLabel } from '../src/renderer/src/lib/platformKeys'
import { codeBlockHint, CODE_BLOCK_HINT } from '../src/renderer/src/chat/backticks'

describe('platformKeys (slice 119a, B1 B2)', () => {
  it('isWindowsRenderer reads the user agent', () => {
    expect(isWindowsRenderer('Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Electron/45.2.3 Safari/537.36')).toBe(true)
    expect(isWindowsRenderer('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Electron/45.2.3 Safari/537.36')).toBe(false)
  })

  it('primaryKey is Ctrl on Windows and Cmd elsewhere', () => {
    expect(primaryKey({ metaKey: false, ctrlKey: true }, true)).toBe(true)
    expect(primaryKey({ metaKey: true, ctrlKey: false }, true)).toBe(false)
    expect(primaryKey({ metaKey: true, ctrlKey: false }, false)).toBe(true)
    expect(primaryKey({ metaKey: false, ctrlKey: true }, false)).toBe(false)
  })

  it('shortcutLabel joins with symbols on the Mac and with + on Windows', () => {
    expect(shortcutLabel(['primary', 'shift', 'N'], false)).toBe('⌘⇧N')
    expect(shortcutLabel(['primary', 'shift', 'N'], true)).toBe('Ctrl+Shift+N')
    expect(shortcutLabel(['primary', '\\'], true)).toBe('Ctrl+\\')
    expect(shortcutLabel(['primary', '\\'], false)).toBe('⌘\\')
  })

  it('CODE_BLOCK_HINT resolves per platform', () => {
    expect(codeBlockHint(true)).toBe('Code block: Enter adds a line, Ctrl+Enter sends')
    expect(codeBlockHint(false)).toBe(CODE_BLOCK_HINT)
  })

  describe('Needs me key hint', () => {
    afterEach(() => vi.unstubAllGlobals())
    const render = (userAgent: string): string => {
      vi.stubGlobal('navigator', { userAgent })
      return renderToStaticMarkup(createElement(NeedsMe, { sessions: [summary({ unread: true })], profiles: [profile()], loginAccounts: [], selectedId: null, onSelect: () => undefined }))
    }
    it('reads Ctrl+1 on Windows and ⌘1 on the Mac', () => {
      expect(render('Mozilla/5.0 (Windows NT 10.0; Win64; x64)')).toContain('>Ctrl+1</kbd>')
      expect(render('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)')).toContain('>⌘1</kbd>')
    })
  })
})
