import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { matchShortcut } from '../src/renderer/src/overview/shortcuts'

const ROOT = join(__dirname, '../src/renderer/src')
const strip = (text: string): string => text.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '')

const ev = (extra: Partial<{ key: string; metaKey: boolean; ctrlKey: boolean; shiftKey: boolean; altKey: boolean }> = {}) => ({ key: 'r', metaKey: false, ctrlKey: true, shiftKey: false, altKey: false, ...extra })

describe('Ctrl+R (slice 157, P18)', () => {
  it('matches on macOS and on Windows', () => {
    expect(matchShortcut(ev(), false)).toEqual({ type: 'spaces-filter' })
    expect(matchShortcut(ev(), true)).toEqual({ type: 'spaces-filter' })
    expect(matchShortcut(ev({ key: 'R' }), true)).toEqual({ type: 'spaces-filter' })
  })

  it('Cmd+R (Reload) and Ctrl+Shift+R are not matched', () => {
    expect(matchShortcut(ev({ ctrlKey: false, metaKey: true }), false)).toBeNull()
    expect(matchShortcut(ev({ shiftKey: true }), false)).toBeNull()
    expect(matchShortcut(ev({ shiftKey: true }), true)).toBeNull()
  })
})

describe('OverviewProvider handling (P13, P20)', () => {
  const source = strip(readFileSync(join(ROOT, 'overview/OverviewProvider.tsx'), 'utf8'))
  it('skips an open dialog and a terminal before preventDefault, then dispatches the focus event', () => {
    const at = source.indexOf("'spaces-filter'")
    expect(at).toBeGreaterThan(-1)
    const block = source.slice(at, at + 700)
    expect(block).toContain('dialog !== null')
    expect(block).toContain("closest?.('.xterm')")
    expect(block).toContain('SPACES_FILTER_FOCUS_EVENT')
    expect(block.indexOf('closest?.')).toBeLessThan(block.indexOf('preventDefault'))
  })

  it('also skips any sheet or alert dialog on screen (decision 1812), before preventDefault', () => {
    const at = source.indexOf("'spaces-filter'")
    const block = source.slice(at, at + 900)
    expect(block).toContain(`document.querySelector('[role="dialog"], [role="alertdialog"]') !== null`)
    expect(block.indexOf('[role="alertdialog"]')).toBeLessThan(block.indexOf('preventDefault'))
  })
})
