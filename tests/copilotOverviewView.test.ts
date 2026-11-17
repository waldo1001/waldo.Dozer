import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'
import type { ConnectorView, ContextUsageView, UsageWindow } from '../src/shared/contracts'

// `lib/api` reads `window` when imported; the markup is static, so no call is ever made.
vi.mock('../src/renderer/src/lib/api', () => ({
  api: {
    files: { reveal: vi.fn(), openInVsCode: vi.fn() },
    panel: { environment: vi.fn(), context: vi.fn(), connectors: vi.fn(), tasks: vi.fn() },
    on: () => () => undefined
  }
}))

import { copilotModelLine, creditsLine } from '../src/renderer/src/panel/overview/CopilotOverview'
import { canReconnect } from '../src/renderer/src/panel/overview/ConnectorsModel'
import { ContextView } from '../src/renderer/src/panel/overview/ContextView'
import { OverviewTab } from '../src/renderer/src/panel/overview/OverviewTab'
import { ringTitle, usageLabel, usageRows } from '../src/renderer/src/usage/usageModel'

// Slice 81b: the Overview of a Copilot session (Environment model line, Context with the credits line, Connectors) and the Premium window label.
const row = (over: Partial<ConnectorView>): ConnectorView => ({ name: 'github', state: 'failed', source: null, tools: [], error: null, ...over })

const overview = (props: { chat?: boolean } = {}): string =>
  renderToStaticMarkup(
    createElement(OverviewTab, {
      sessionId: 's1',
      projectPath: '/p/alpha',
      profileName: 'Test-P',
      accountLabel: 'Test-Copilot',
      accountConfigDir: null,
      copilot: true,
      copilotModel: 'claude-sonnet-5.5',
      copilotEffort: 'high',
      copilotMode: 'acceptEdits',
      ...props
    })
  )

const view = (over: Partial<ContextUsageView> = {}): ContextUsageView => ({
  percentage: 9,
  totalTokens: 12000,
  maxTokens: 128000,
  untilAutoCompact: null,
  categories: [
    { id: 'system_prompt', name: 'System', tokens: 4000, kind: 'used' },
    { id: 'free_space', name: 'Free', tokens: 116000, kind: 'free' }
  ],
  mcpTools: [],
  memoryFiles: [],
  at: '2026-11-17T10:00:00.000Z',
  live: true,
  ...over
})

describe('the environment line of a Copilot session (B5.1, P11)', () => {
  it('reads Model <model> · <effort> · <mode label>', () => {
    expect(copilotModelLine('claude-sonnet-5.5', 'high', 'acceptEdits')).toBe('Model claude-sonnet-5.5 · high · Accept edits')
  })

  it('names the defaults when there is no model, effort or mode (a missing mode is ask)', () => {
    expect(copilotModelLine(null, null, null)).toBe('Model Copilot default · default effort · Ask before changes')
  })
})

describe('the credits line (B5.1, P9)', () => {
  it('prints 0, "under 0.01" and two decimals', () => {
    expect(creditsLine(0)).toBe('AI credits used in this session: 0')
    expect(creditsLine(0.004)).toMatch(/under 0\.01$/)
    expect(creditsLine(1.256)).toMatch(/1\.26$/)
  })

  it('ContextView shows it under the bar when the view has aiCreditsUsed', () => {
    expect(renderToStaticMarkup(createElement(ContextView, { view: view({ aiCreditsUsed: 1.25 }) }))).toContain('AI credits used in this session: 1.25')
  })

  it('ContextView shows no credits line without the field (Claude, Codex)', () => {
    expect(renderToStaticMarkup(createElement(ContextView, { view: view() }))).not.toContain('AI credits')
  })
})

describe('the Overview tab of a Copilot session (B5.2)', () => {
  it('shows the model line, Context and Connectors, and not the note of slice 74c', () => {
    const html = overview()
    expect(html).toContain('Model claude-sonnet-5.5 · high · Accept edits')
    expect(html).toContain('<summary>Environment</summary>')
    expect(html).toContain('<summary>Context</summary>')
    expect(html).toContain('<summary>Connectors</summary>')
    expect(html).not.toContain('Context and connectors for Copilot sessions come with a later update.')
  })

  it('a Copilot chat shows Context and Connectors, no Environment and no model line', () => {
    const html = overview({ chat: true })
    expect(html).toContain('<summary>Context</summary>')
    expect(html).toContain('<summary>Connectors</summary>')
    expect(html).not.toContain('Environment')
    expect(html).not.toContain('Model claude-sonnet-5.5')
  })

  it('Reconnect is not offered for a failed Copilot connector (the tab passes the flag of Codex)', () => {
    expect(canReconnect(row({ state: 'failed' }), true)).toBe(false)
    expect(canReconnect(row({ state: 'failed' }))).toBe(true)
  })
})

describe('the Premium requests window (B5.5, P1)', () => {
  const w: UsageWindow = { key: 'copilot_premium', label: 'Premium', percent: 3, resetsAt: null }

  it('is Premium requests in rows, the ring tooltip and the aria label', () => {
    expect(usageLabel(w)).toBe('Premium requests')
    expect(ringTitle(w)).toMatch(/^Premium requests: 3%/)
    expect(usageRows({ windows: [w] } as never, 0)[0]?.label).toBe('Premium requests')
  })

  it('other windows keep their labels', () => {
    expect(usageLabel({ key: 'five_hour', label: 'x', percent: 1, resetsAt: null })).toBe('5-hour')
    expect(usageLabel({ key: 'codex_primary', label: 'Monthly', percent: 1, resetsAt: null })).toBe('Monthly')
  })
})
