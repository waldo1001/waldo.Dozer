import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'

// `lib/api` reads `window` when imported; the markup is static, so no call is ever made.
vi.mock('../src/renderer/src/lib/api', () => ({
  api: {
    files: { reveal: vi.fn(), openInVsCode: vi.fn() },
    panel: { environment: vi.fn(), context: vi.fn(), connectors: vi.fn(), tasks: vi.fn() },
    on: () => () => undefined
  }
}))

import { OverviewTab } from '../src/renderer/src/panel/overview/OverviewTab'

function overview(chat?: boolean): string {
  return renderToStaticMarkup(
    createElement(OverviewTab, {
      sessionId: 's1',
      projectPath: '/p/alpha',
      profileName: 'Test-VsCode',
      accountLabel: 'Test-VsCode-Acc',
      accountConfigDir: null,
      chat
    })
  )
}

describe('Overview tab: VS Code button (slice 47)', () => {
  it('shows VS Code with its tooltip, after Reveal', () => {
    const html = overview()
    expect(html).toContain('title="Open this folder in VS Code"')
    const reveal = html.indexOf('aria-label="Show in Finder"')
    const vscode = html.indexOf('aria-label="Open this folder in VS Code"')
    expect(reveal).toBeGreaterThanOrEqual(0)
    expect(vscode).toBeGreaterThan(reveal)
    expect(html).toMatch(/aria-label="Show in Finder"[^>]*>\s*<svg/)
    expect(html).toMatch(/aria-label="Open this folder in VS Code"[^>]*>\s*<svg/)
  })
  it('a chat has neither VS Code nor Reveal', () => {
    const html = overview(true)
    expect(html).not.toContain('Open this folder in VS Code')
    expect(html).not.toContain('Show in Finder')
    expect(html).not.toContain('<svg')
  })
})
