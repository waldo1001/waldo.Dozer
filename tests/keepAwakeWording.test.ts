import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, describe, expect, it, vi } from 'vitest'

vi.mock('../src/renderer/src/lib/api', () => ({ api: { settings: { get: vi.fn(), update: vi.fn() }, on: () => () => undefined, diagnostics: { get: vi.fn() } } }))
vi.mock('../src/renderer/src/shell/ShellProvider', () => ({ useShell: () => ({ select: vi.fn() }) }))

import { KeepAwakeCard } from '../src/renderer/src/shell/SettingsScreen'

const WIN = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/140.0.0.0 Electron/45.2.3 Safari/537.36'
const MAC = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 Chrome/140.0.0.0 Electron/45.2.3 Safari/537.36'
const render = (userAgent: string): string => {
  vi.stubGlobal('navigator', { userAgent })
  return renderToStaticMarkup(createElement(KeepAwakeCard))
}

describe('Keep awake wording (slice 119a, B4, P6)', () => {
  afterEach(() => vi.unstubAllGlobals())
  it('Windows says PC', () => {
    const out = render(WIN)
    expect(out).toContain('aria-label="Keep PC awake"')
    expect(out).toContain('title="Keep PC awake"')
    expect(out).toContain('<h3>Keep PC awake</h3>')
    expect(out).toContain('Keeps this PC from going to sleep while a session or subagent is working, so the work finishes. It may sleep again 30 seconds after everything is done or waiting for you. The screen still turns off as usual, and closing the lid can still put the PC to sleep.')
    expect(out).toContain('Keep this PC awake while sessions work')
    expect(out).not.toContain('Mac')
  })
  it('the Mac keeps its strings', () => {
    const out = render(MAC)
    expect(out).toContain('aria-label="Keep Mac awake"')
    expect(out).toContain('Keep this Mac awake while sessions work')
    expect(out).toContain('closing the lid can still put the Mac to sleep.')
    expect(out).not.toContain('PC')
  })
})
