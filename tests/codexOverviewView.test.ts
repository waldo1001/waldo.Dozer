import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'
import type { ConnectorView, UsageWindow } from '../src/shared/contracts'

// `lib/api` reads `window` when imported; the markup is static, so no call is ever made.
vi.mock('../src/renderer/src/lib/api', () => ({
  api: {
    files: { reveal: vi.fn(), openInVsCode: vi.fn() },
    panel: { environment: vi.fn(), context: vi.fn(), connectors: vi.fn(), tasks: vi.fn() },
    on: () => () => undefined
  }
}))

import { codexModelLine } from '../src/renderer/src/panel/overview/CodexOverview'
import { canReconnect, connectorHint, NEEDS_AUTH_CODEX } from '../src/renderer/src/panel/overview/ConnectorsModel'
import { OverviewTab } from '../src/renderer/src/panel/overview/OverviewTab'
import { usageLabel } from '../src/renderer/src/usage/usageModel'

// Slice 76b: the Overview of a Codex session (Context, Connectors, Environment with the model line), as pure functions and static markup.
const row = (over: Partial<ConnectorView>): ConnectorView => ({ name: 'fx', state: 'connected', source: null, tools: [], error: null, ...over })

const overview = (props: { chat?: boolean; codexModel?: string | null; codexEffort?: string | null; codexMode?: 'workspace' | 'readOnly' | 'plan' | null } = {}): string =>
  renderToStaticMarkup(
    createElement(OverviewTab, { sessionId: 's1', projectPath: '/p/alpha', profileName: 'Test-P', accountLabel: 'Test-Codex', accountConfigDir: null, codex: true, ...props })
  )

describe('the environment line of a Codex session (B4.2, P8)', () => {
  it('reads Model <model> · <effort> · <mode label>', () => {
    expect(codexModelLine('fake-codex-small', 'high', 'workspace')).toBe('Model fake-codex-small · high · Edit in folder')
    expect(codexModelLine('gpt-x', 'low', 'plan')).toBe('Model gpt-x · low · Plan')
  })

  it('names the defaults (Codex default, default effort) when there is no model or effort, and treats a missing mode as workspace', () => {
    expect(codexModelLine(null, null, null)).toBe('Model Codex default · default effort · Edit in folder')
  })

  it('the Overview of a Codex session shows the line, Context and Connectors, and no note', () => {
    const html = overview({ codexModel: 'fake-codex-small', codexEffort: 'high', codexMode: 'workspace' })
    expect(html).toContain('Model fake-codex-small · high · Edit in folder')
    expect(html).toContain('<summary>Environment</summary>')
    expect(html).toContain('<summary>Context</summary>')
    expect(html).toContain('<summary>Connectors</summary>')
    expect(html).not.toContain('come with a later update')
  })

  it('a Codex chat shows Context and Connectors, no Environment and no model line', () => {
    const html = overview({ chat: true, codexModel: 'fake-codex-small', codexEffort: 'high', codexMode: 'workspace' })
    expect(html).toContain('<summary>Context</summary>')
    expect(html).toContain('<summary>Connectors</summary>')
    expect(html).not.toContain('Environment')
    expect(html).not.toContain('Model fake-codex-small')
  })
})

describe('connectors of a Codex session (B4.2, P7)', () => {
  it('Reconnect is never offered for a Codex connector, whatever its state', () => {
    for (const state of ['failed', 'needs-auth', 'pending', 'connected', 'disabled', 'not_started'] as const) expect(canReconnect(row({ state }), true)).toBe(false)
  })

  it('a Claude connector keeps its Reconnect on failed and needs-auth', () => {
    expect(canReconnect(row({ state: 'failed' }))).toBe(true)
    expect(canReconnect(row({ state: 'needs-auth' }))).toBe(true)
    expect(canReconnect(row({ state: 'connected' }))).toBe(false)
  })

  it('a Codex needs-auth row never gets the claude.ai hint or the claude commands', () => {
    const hint = connectorHint(row({ state: 'needs-auth', source: 'claudeai' }), '/cfg', 'a@b.c', true)
    expect(hint).toBe(NEEDS_AUTH_CODEX)
    expect(connectorHint(row({ state: 'needs-auth', source: 'this account' }), '/cfg', null, true)).toBe(NEEDS_AUTH_CODEX)
    expect(connectorHint(row({ state: 'connected' }), '/cfg', null, true)).toBeNull()
  })
})

describe('the usage window of a Codex account (B4.1)', () => {
  it('shows a Codex window label as given', () => {
    const w: UsageWindow = { key: 'codex_primary', label: 'Monthly', percent: 2, resetsAt: null }
    expect(usageLabel(w)).toBe('Monthly')
  })
})
