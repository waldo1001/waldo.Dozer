import { describe, expect, it } from 'vitest'
import { connectorViews, contextView } from '../src/main/sessions/codex/panel'
import { codexHarness, until } from './fakes/codexHarness'

// Slice 76a, B2 and B3 (decisions 803-805): the Context and Connectors of a Codex session. Fixtures and the fake Codex only.
describe('contextView', () => {
  it('25,840 of 258,400 tokens is 10 percent, with a used and a free row', () => {
    const view = contextView({ used: 25840, max: 258400, at: '2026-11-16T10:00:00.000Z' }, true)
    expect(view).toEqual({
      percentage: 10,
      totalTokens: 25840,
      maxTokens: 258400,
      untilAutoCompact: null,
      categories: [
        { id: 'used', name: 'Used', tokens: 25840, kind: 'used' },
        { id: 'free', name: 'Free', tokens: 232560, kind: 'free' }
      ],
      mcpTools: [],
      memoryFiles: [],
      at: '2026-11-16T10:00:00.000Z',
      live: true
    })
  })

  it('is null before a report, and live follows the process', () => {
    expect(contextView(null, true)).toBeNull()
    expect(contextView({ used: 1, max: 100, at: 'x' }, false)?.live).toBe(false)
  })
})

describe('connectorViews', () => {
  const entry = (extra: Record<string, unknown>): Record<string, unknown> => ({ runtimeStatus: 'connected', authStatus: 'unsupported', tools: {}, toolsError: null, httpOrigin: null, ...extra })

  it('maps the X-9 shape: a connected server with its tools, codex_apps from ChatGPT, a failed one with its error', () => {
    const views = connectorViews(
      { data: [entry({ name: 'fx', tools: { fx_echo: {} } }), entry({ name: 'codex_apps' }), entry({ name: 'bad', runtimeStatus: 'failed', toolsError: 'spawn failed' }), entry({ name: 'acct', tools: [{ name: 'a_t' }] })], nextCursor: null },
      { profile: ['fx', 'bad'], account: ['acct'] }
    )
    expect(views).toEqual([
      { name: 'fx', state: 'connected', source: null, tools: ['fx_echo'], error: null },
      { name: 'codex_apps', state: 'connected', source: 'ChatGPT', tools: [], error: null },
      { name: 'bad', state: 'failed', source: null, tools: [], error: 'spawn failed' },
      { name: 'acct', state: 'connected', source: 'this account', tools: ['a_t'], error: null }
    ])
  })

  it('maps starting, ready, cancelled and a login need', () => {
    const state = (extra: Record<string, unknown>): string | undefined => connectorViews({ data: [entry({ name: 'n', ...extra })] }, { profile: [], account: [] })[0]?.state
    expect(state({ runtimeStatus: 'starting' })).toBe('pending')
    expect(state({ runtimeStatus: 'ready' })).toBe('connected')
    expect(state({ runtimeStatus: 'cancelled' })).toBe('failed')
    expect(state({ runtimeStatus: 'connected', authStatus: 'notLoggedIn' })).toBe('needs-auth')
    expect(state({ runtimeStatus: 'connected', authStatus: 'oAuth' })).toBe('connected')
  })

  it('without an answer the configured servers are not_started, the account ones marked', () => {
    expect(connectorViews(null, { profile: ['p1'], account: ['a1'] })).toEqual([
      { name: 'p1', state: 'not_started', source: null, tools: [], error: null },
      { name: 'a1', state: 'not_started', source: 'this account', tools: [], error: null }
    ])
  })
})

describe('the manager answers Context and Connectors for a Codex session', () => {
  it('panelContext is null before the first turn and filled after thread/tokenUsage/updated; it is kept, not live, once the process ends', async () => {
    const h = codexHarness({ script: { hold: true } })
    const s = await h.manager.start({ profileId: 'px', projectPath: '/tmp/project' })
    await expect(h.manager.panelContext(s.id)).resolves.toBeNull()
    await h.manager.send(s.id, 'hello')
    await until(() => h.fakes[0]?.threads.activeTurnId() != null, 'the turn')
    h.fakes[0]!.threads.tokenUsage(25840, 258400)
    let view = await h.manager.panelContext(s.id)
    for (let i = 0; i < 200 && view === null; i++) {
      await new Promise((resolve) => setTimeout(resolve, 5))
      view = await h.manager.panelContext(s.id)
    }
    expect(view).toMatchObject({ percentage: 10, totalTokens: 25840, maxTokens: 258400, live: true })
    h.fakes[0]!.threads.finishTurn()
    await until(() => h.current(s.id).status === 'idle', 'the turn end')
    await h.manager.markDone(s.id)
    await until(() => h.fakes[0]!.stopped, 'the process end')
    expect(await h.manager.panelContext(s.id)).toMatchObject({ percentage: 10, live: false })
  })

  it('panelConnectors before the first message lists the configured servers as not_started, and starts no process', async () => {
    const h = codexHarness({
      profiles: [{ ...codexHarness().profiles[0]!, mcpServerNames: ['fx'] }],
      extra: { readMcpServerConfigs: (names) => Object.fromEntries(names.map((n) => [n, { type: 'stdio', command: 'node', args: ['fx.js'] }])) }
    })
    const s = await h.manager.start({ profileId: 'px', projectPath: '/tmp/project' })
    await expect(h.manager.panelConnectors(s.id)).resolves.toEqual([{ name: 'fx', state: 'not_started', source: null, tools: [], error: null }])
    expect(h.fakes).toHaveLength(0)
  })

  it('panelConnectors after the first message asks mcpServerStatus/list of the thread and shows codex_apps as ChatGPT', async () => {
    const h = codexHarness()
    const s = await h.manager.start({ profileId: 'px', projectPath: '/tmp/project', firstMessage: 'hi' })
    await until(() => h.fakes[0]?.threads.threadStarts.length === 1, 'the thread')
    const views = await h.manager.panelConnectors(s.id)
    expect(h.fakes[0]!.threads.mcpStatusAsks).toEqual([{ threadId: 'thr-1' }])
    expect(views.map((v) => [v.name, v.state, v.source])).toEqual([['fx', 'connected', null], ['codex_apps', 'connected', 'ChatGPT']])
    expect(views[0]!.tools).toEqual(['fx_echo'])
  })

  it('Reconnect stays a no-op for Codex', async () => {
    const h = codexHarness()
    const s = await h.manager.start({ profileId: 'px', projectPath: '/tmp/project' })
    await expect(h.manager.panelReconnect(s.id, 'fx')).resolves.toBeUndefined()
  })
})
