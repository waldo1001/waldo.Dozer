import { describe, expect, it } from 'vitest'
import { copilotConnectorViews, copilotContextView, creditsOf, usageInfoOf, withTools } from '../src/main/sessions/copilot/panel'
import { createFakeCopilotSessions } from './fakes/fakeCopilotSessions'
import { createHarness, makeAccount, makeProfile } from './fakes/sessionsHarness'

// Slice 81a, B3 and B4: what the right panel shows of a Copilot session. Pure functions, then the manager on the fake sessions.
const AT = '2026-11-17T12:00:00.000Z'
const info = (over: Partial<{ system: number | null; tools: number | null; conversation: number | null }> = {}) => ({ current: 12000, limit: 128000, system: 4000, tools: 3000, conversation: 5000, at: AT, ...over })

describe('copilotContextView (B3.3, P9)', () => {
  it('one bar with Copilot breakdown, no other row when the parts add up, and the credits', () => {
    const view = copilotContextView(info(), 1.25, true)!
    expect(view).toMatchObject({ percentage: 9, totalTokens: 12000, maxTokens: 128000, untilAutoCompact: null, mcpTools: [], memoryFiles: [], at: AT, live: true, aiCreditsUsed: 1.25 })
    expect(view.categories).toEqual([
      { id: 'system_prompt', name: 'System', tokens: 4000, kind: 'used' },
      { id: 'system_tools', name: 'Tools', tokens: 3000, kind: 'used' },
      { id: 'messages', name: 'Conversation', tokens: 5000, kind: 'used' },
      { id: 'free_space', name: 'Free', tokens: 116000, kind: 'free' }
    ])
  })

  it('a smaller conversation leaves an Other row', () => {
    const rows = copilotContextView(info({ conversation: 4000 }), null, true)!.categories
    expect(rows.find((r) => r.id === 'other')).toEqual({ id: 'other', name: 'Other', tokens: 1000, kind: 'used' })
  })

  it('without a breakdown it is one used row; without credits the field is left out; no info gives null', () => {
    const view = copilotContextView(info({ system: null, tools: null, conversation: null }), null, false)!
    expect(view.categories[0]).toEqual({ id: 'used', name: 'Used', tokens: 12000, kind: 'used' })
    expect(view.live).toBe(false)
    expect(view).not.toHaveProperty('aiCreditsUsed')
    expect(copilotContextView(null, 1, true)).toBeNull()
  })
})

describe('creditsOf and usageInfoOf (B3.1, B3.2)', () => {
  it('nano AIU become credits; anything else is null', () => {
    expect(creditsOf({ totalNanoAiu: 2_500_000_000 })).toBe(2.5)
    expect(creditsOf({ totalNanoAiu: 0 })).toBe(0)
    expect(creditsOf({})).toBeNull()
    expect(creditsOf({ totalNanoAiu: -1 })).toBeNull()
  })

  it('usage info needs finite tokens and a positive limit', () => {
    expect(usageInfoOf({ currentTokens: 5, tokenLimit: 0 }, AT)).toBeNull()
    expect(usageInfoOf({ currentTokens: 5 }, AT)).toBeNull()
    expect(usageInfoOf({ currentTokens: 5, tokenLimit: 10, systemTokens: 2, toolDefinitionsTokens: 'x' }, AT)).toEqual({ current: 5, limit: 10, system: 2, conversation: null, tools: null, at: AT })
  })
})

describe('copilotConnectorViews and withTools (B3.5, P10)', () => {
  it('maps the seven statuses and the six sources', () => {
    const statuses = ['connected', 'failed', 'needs-auth', 'pending', 'disabled', 'stopped', 'not_configured', 'weird']
    const rows = copilotConnectorViews({ servers: statuses.map((status, i) => ({ name: `s${i}`, status })) })
    expect(rows.map((r) => [r.name, r.state])).toEqual([
      ['s0', 'connected'],
      ['s1', 'failed'],
      ['s2', 'needs-auth'],
      ['s3', 'pending'],
      ['s4', 'disabled'],
      ['s5', 'not_started'],
      ['s7', 'pending']
    ])
    const sources = ['builtin', 'account', 'workspace', 'plugin', 'managed', 'user', undefined, 'other']
    const words = copilotConnectorViews({ servers: sources.map((source, i) => ({ name: `s${i}`, status: 'connected', source })) }).map((r) => r.source)
    expect(words).toEqual(['Copilot built-in', 'GitHub account', 'project folder', 'plugin', 'managed', 'Copilot settings', null, null])
  })

  it('errors, tools, order and junk', () => {
    const rows = copilotConnectorViews({ servers: [{ name: 'a', status: 'failed', error: '' }, { name: 'b', status: 'failed', error: 'bad' }, { status: 'connected' }] })
    expect(rows).toEqual([
      { name: 'a', state: 'failed', source: null, tools: [], error: null },
      { name: 'b', state: 'failed', source: null, tools: [], error: 'bad' }
    ])
    expect(copilotConnectorViews(null)).toEqual([])
    expect(copilotConnectorViews({ servers: 'x' })).toEqual([])
    expect(withTools(rows, new Map([['b', ['t1', 't2']]])).map((r) => r.tools)).toEqual([[], ['t1', 't2']])
  })
})

// ---- the manager (B4) ----
const copilot = makeAccount({ id: 'k1', label: 'Test-Copilot', configDir: '/tmp/claunes-test/accounts/k1/copilot', provider: 'copilot', lastAuthState: 'logged_in' })
const profiles = [makeProfile({ id: 'pk', name: 'Test-Copilot-Profile', accountId: 'k1' })]
async function until(condition: () => boolean, what: string): Promise<void> {
  for (let i = 0; i < 400; i++) {
    if (condition()) return
    await new Promise((resolve) => setTimeout(resolve, 5))
  }
  throw new Error(`Timed out waiting for ${what}`)
}
const MCP = { list: { servers: [{ name: 'github', status: 'connected', source: 'builtin' }, { name: 'fake-broken', status: 'failed', source: 'user', error: 'fake failure' }] }, tools: { github: ['get_me', 'search_code'] } }

describe('the manager panel of a Copilot session (B4)', () => {
  it('Context is null and Connectors empty before the first message', async () => {
    const fake = createFakeCopilotSessions({ mcp: MCP })
    const h = createHarness(profiles, [copilot], { openCopilot: fake.open })
    const started = await h.manager.start({ profileId: 'pk', projectPath: '/tmp/p' })
    expect(await h.manager.panelContext(started.id)).toBeNull()
    expect(await h.manager.panelConnectors(started.id)).toEqual([])
  })

  it('after a turn the context has the credits and is live; after Done it is kept, not live', async () => {
    const fake = createFakeCopilotSessions({ mcp: MCP })
    const h = createHarness(profiles, [copilot], { openCopilot: fake.open })
    const started = await h.manager.start({ profileId: 'pk', projectPath: '/tmp/p', firstMessage: 'hello' })
    await until(() => h.manager.list().find((s) => s.id === started.id)?.turns === 1, 'the first turn')
    const session = fake.sessions[0]!
    session.emit('session.usage_info', { currentTokens: 12000, tokenLimit: 128000, systemTokens: 4000, toolDefinitionsTokens: 3000, conversationTokens: 5000, messagesLength: 2 })
    session.emit('session.usage_checkpoint', { totalNanoAiu: 1_250_000_000 })
    const live = (await h.manager.panelContext(started.id))!
    expect(live).toMatchObject({ live: true, aiCreditsUsed: 1.25, percentage: 9 })
    expect(live.categories.filter((c) => c.kind === 'used')).toHaveLength(3)
    await h.manager.markDone(started.id)
    expect(await h.manager.panelContext(started.id)).toMatchObject({ live: false, aiCreditsUsed: 1.25 })
  })

  it('Connectors list github with its tools and the broken server with its error; a failing list rejects; Reconnect calls no mcp method', async () => {
    const fake = createFakeCopilotSessions({ mcp: MCP })
    const h = createHarness(profiles, [copilot], { openCopilot: fake.open })
    const started = await h.manager.start({ profileId: 'pk', projectPath: '/tmp/p', firstMessage: 'hello' })
    await until(() => h.manager.list().find((s) => s.id === started.id)?.turns === 1, 'the first turn')
    expect(await h.manager.panelConnectors(started.id)).toEqual([
      { name: 'github', state: 'connected', source: 'Copilot built-in', tools: ['get_me', 'search_code'], error: null },
      { name: 'fake-broken', state: 'failed', source: 'Copilot settings', tools: [], error: 'fake failure' }
    ])
    const before = fake.sessions[0]!.calls.length
    await h.manager.panelReconnect(started.id, 'github')
    expect(fake.sessions[0]!.calls.length).toBe(before)

    const broken = createFakeCopilotSessions({ mcp: { fail: true } })
    const h2 = createHarness(profiles, [copilot], { openCopilot: broken.open })
    const s2 = await h2.manager.start({ profileId: 'pk', projectPath: '/tmp/p', firstMessage: 'hello' })
    await until(() => h2.manager.list().find((s) => s.id === s2.id)?.turns === 1, 'the first turn')
    await expect(h2.manager.panelConnectors(s2.id)).rejects.toThrow('The MCP servers could not be read right now.')
  })
})
