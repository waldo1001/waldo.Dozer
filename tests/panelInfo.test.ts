import { describe, expect, it } from 'vitest'
import type { SDKControlGetContextUsageResponse, McpServerStatus } from '@anthropic-ai/claude-agent-sdk'
import { toConnectorView, toContextUsageView } from '../src/main/sessions/panelInfo'
import { sortConnectors } from '../src/renderer/src/panel/overview/ConnectorsModel'
import type { ConnectorView } from '../src/shared/contracts'

const AT = '2026-11-06T10:00:00.000Z'

type Row = SDKControlGetContextUsageResponse['categories'][number]
const row = (over: Partial<Row>): Row => ({ name: 'Row', tokens: 10, color: 'x', kind: 'used', ...over })

function response(over: Partial<SDKControlGetContextUsageResponse> = {}): SDKControlGetContextUsageResponse {
  return {
    categories: [],
    totalTokens: 40,
    maxTokens: 900,
    rawMaxTokens: 1000,
    percentage: 4,
    gridRows: [[{ color: 'x', isFilled: true, categoryName: 'x', tokens: 1, percentage: 1, squareFullness: 1 }]],
    model: 'm',
    memoryFiles: [],
    mcpTools: [],
    agents: [],
    isAutoCompactEnabled: true,
    autoCompactThreshold: 100,
    ...over
  } as unknown as SDKControlGetContextUsageResponse
}

describe('toContextUsageView', () => {
  it('context rows: keeps a deferred row with its kind, drops a zero-token row, keeps an unknown id', () => {
    const view = toContextUsageView(
      response({
        categories: [
          row({ id: 'system_tools', name: 'System tools', tokens: 13000 }),
          row({ id: 'system_tools_deferred', name: 'Deferred', tokens: 19900, kind: 'deferred', isDeferred: true }),
          row({ id: 'skills', name: 'Skills', tokens: 0 }),
          row({ id: 'brand_new' as unknown as Row['id'], name: 'Newer row', tokens: 7 }),
          row({ name: 'No id', tokens: 3, kind: 'free' })
        ]
      }),
      AT
    )
    expect(view.categories).toEqual([
      { id: 'system_tools', name: 'System tools', tokens: 13000, kind: 'used' },
      { id: 'system_tools_deferred', name: 'Deferred', tokens: 19900, kind: 'deferred' },
      { id: 'brand_new', name: 'Newer row', tokens: 7, kind: 'used' },
      { id: null, name: 'No id', tokens: 3, kind: 'free' }
    ])
    expect(view).toMatchObject({ percentage: 4, totalTokens: 40, maxTokens: 1000, at: AT })
  })

  it('does not carry the SDK color or the grid', () => {
    const text = JSON.stringify(toContextUsageView(response({ categories: [row({ id: 'skills', color: 'COLOR-X' })] }), AT))
    expect(text).not.toContain('COLOR-X')
    expect(text).not.toContain('gridRows')
  })

  it('until compact: no threshold is null; 100 and 40 is 60; over the threshold is 0; disabled is null', () => {
    expect(toContextUsageView(response({ autoCompactThreshold: undefined }), AT).untilAutoCompact).toBeNull()
    expect(toContextUsageView(response({ autoCompactThreshold: 100, totalTokens: 40 }), AT).untilAutoCompact).toBe(60)
    expect(toContextUsageView(response({ autoCompactThreshold: 100, totalTokens: 150 }), AT).untilAutoCompact).toBe(0)
    expect(toContextUsageView(response({ isAutoCompactEnabled: false }), AT).untilAutoCompact).toBeNull()
  })

  it('over the limit: totalTokens above rawMaxTokens is passed through unchanged', () => {
    const view = toContextUsageView(response({ totalTokens: 1200, rawMaxTokens: 1000, maxTokens: 800, percentage: 120 }), AT)
    expect(view).toMatchObject({ totalTokens: 1200, maxTokens: 1000, percentage: 120 })
  })

  it('groups MCP tools by server (count, summed tokens) and keeps memory files as they are', () => {
    const view = toContextUsageView(
      response({
        mcpTools: [
          { name: 'a', serverName: 's1', tokens: 5 },
          { name: 'b', serverName: 's1', tokens: 7 },
          { name: 'c', serverName: 's2', tokens: 2 }
        ],
        memoryFiles: [{ path: '/p/CLAUDE.md', type: 'Project', tokens: 12 }]
      }),
      AT
    )
    expect(view.mcpTools).toEqual([
      { serverName: 's1', count: 2, tokens: 12 },
      { serverName: 's2', count: 1, tokens: 2 }
    ])
    expect(view.memoryFiles).toEqual([{ path: '/p/CLAUDE.md', type: 'Project', tokens: 12 }])
  })

  it('is live; the manager marks an old snapshot as not live', () => {
    expect(toContextUsageView(response(), AT).live).toBe(true)
  })
})

function status(over: Partial<McpServerStatus> = {}): McpServerStatus {
  return { name: 'srv', status: 'connected', ...over } as McpServerStatus
}

describe('toConnectorView', () => {
  it('config dropped: a secret in config.env and config.headers never reaches the view', () => {
    const view = toConnectorView(
      status({
        config: { type: 'http', url: 'https://x', headers: { Authorization: 'Bearer SECRET' }, env: { TOKEN: 'SECRET' } } as unknown as McpServerStatus['config'],
        tools: [{ name: 't1' }, { name: 't2' }]
      }),
      new Set()
    )
    expect(JSON.stringify(view)).not.toContain('SECRET')
    expect(view).toEqual({ name: 'srv', state: 'connected', source: null, tools: ['t1', 't2'], error: null })
  })

  it('account source: a name in accountServerNames is "this account", also when the status has its own source', () => {
    expect(toConnectorView(status({ name: 'mine', source: 'user' }), new Set(['mine'])).source).toBe('this account')
    expect(toConnectorView(status({ name: 'other', source: 'user' }), new Set(['mine'])).source).toBe('user')
    expect(toConnectorView(status({ name: 'other' }), new Set(['mine'])).source).toBeNull()
  })

  it('copies the state and the error', () => {
    expect(toConnectorView(status({ status: 'failed', error: 'Connection closed' }), new Set())).toMatchObject({ state: 'failed', error: 'Connection closed', tools: [] })
    expect(toConnectorView(status({ status: 'needs-auth' }), new Set()).state).toBe('needs-auth')
  })
})

describe('sortConnectors', () => {
  it('connector order: needs-auth, failed, pending, connected, disabled, then by name', () => {
    const c = (name: string, state: ConnectorView['state']): ConnectorView => ({ name, state, source: null, tools: [], error: null })
    const sorted = sortConnectors([c('b', 'connected'), c('z', 'disabled'), c('a', 'connected'), c('m', 'pending'), c('k', 'failed'), c('q', 'needs-auth'), c('c', 'failed')])
    expect(sorted.map((r) => r.name)).toEqual(['q', 'c', 'k', 'm', 'a', 'b', 'z'])
  })
  it('does not change its input', () => {
    const input: ConnectorView[] = [
      { name: 'b', state: 'connected', source: null, tools: [], error: null },
      { name: 'a', state: 'failed', source: null, tools: [], error: null }
    ]
    sortConnectors(input)
    expect(input[0]!.name).toBe('b')
  })
})
