import { afterEach, describe, expect, it, vi } from 'vitest'
import type { SDKMessage } from '@anthropic-ai/claude-agent-sdk'
import type { ClaunesEvents } from '../src/shared/contracts'
import { resultSuccess, systemInit } from './fakes/fakeSdk'
import { createHarness, flush, makeProfile } from './fakes/sessionsHarness'

const usage = (total: number): unknown => ({
  categories: [{ id: 'messages', name: 'Messages', tokens: total, color: 'x', kind: 'used' }],
  totalTokens: total,
  maxTokens: 1000,
  rawMaxTokens: 1000,
  percentage: 1,
  gridRows: [],
  model: 'm',
  memoryFiles: [],
  mcpTools: [],
  agents: [],
  isAutoCompactEnabled: true,
  autoCompactThreshold: 900
})

const frame = (subtype: string, over: Record<string, unknown>): SDKMessage => ({ type: 'system', subtype, uuid: 'u', session_id: 's', ...over }) as unknown as SDKMessage

async function started(harness = createHarness()) {
  const summary = await harness.manager.start({ profileId: 'p1', projectPath: '/tmp/project', firstMessage: 'hi' })
  const run = harness.runs[harness.runs.length - 1]!
  run.emit(systemInit(summary.id))
  await flush()
  return { ...harness, id: summary.id, run }
}

afterEach(() => vi.useRealTimers())

describe('panel context', () => {
  it('with a process: asks the SDK for the summary only, answers live', async () => {
    const h = await started()
    h.run.contextUsage = usage(40)
    const view = await h.manager.panelContext(h.id)
    expect(h.run.calls).toContain('getContextUsage:summary')
    expect(h.run.calls.filter((c) => c.startsWith('getContextUsage')).every((c) => c === 'getContextUsage:summary')).toBe(true)
    expect(view).toMatchObject({ totalTokens: 40, live: true })
  })

  it('no process: no SDK call, the last snapshot with live false', async () => {
    const h = await started()
    h.run.contextUsage = usage(40)
    await h.manager.panelContext(h.id)
    h.run.emit(resultSuccess(h.id))
    await flush()
    await h.manager.markDone(h.id) // closes the run
    const before = h.run.calls.filter((c) => c.startsWith('getContextUsage')).length
    const view = await h.manager.panelContext(h.id)
    expect(h.run.calls.filter((c) => c.startsWith('getContextUsage')).length).toBe(before)
    expect(view).toMatchObject({ totalTokens: 40, live: false })
  })

  it('an empty session has nothing yet: null', async () => {
    const h = createHarness()
    const s = await h.manager.start({ profileId: 'p1', projectPath: '/tmp/project' })
    expect(await h.manager.panelContext(s.id)).toBeNull()
    expect(h.runs).toHaveLength(0)
  })

  it('rejecting: the SDK refuses, the last snapshot comes back with live false; before any snapshot it is null', async () => {
    const h = await started()
    h.run.contextUsage = null
    expect(await h.manager.panelContext(h.id)).toBeNull()
    h.run.contextUsage = usage(40)
    expect(await h.manager.panelContext(h.id)).toMatchObject({ live: true })
    h.run.contextUsage = null
    expect(await h.manager.panelContext(h.id)).toMatchObject({ totalTokens: 40, live: false })
  })

  it('gives up on a call that does not answer within 10 s', async () => {
    const h = await started()
    h.run.contextUsage = usage(40)
    await h.manager.panelContext(h.id)
    h.run.contextGate = new Promise(() => undefined)
    vi.useFakeTimers()
    const pending = h.manager.panelContext(h.id)
    await vi.advanceTimersByTimeAsync(10_001)
    expect(await pending).toMatchObject({ totalTokens: 40, live: false })
  })
})

describe('panel connectors', () => {
  it('with a process: one view per server, no config, the account servers marked', async () => {
    const h = createHarness([makeProfile()], undefined, { readAccountMcpServers: () => ({ mine: { type: 'http', url: 'https://x' } }) })
    const s = await h.manager.start({ profileId: 'p1', projectPath: '/tmp/project', firstMessage: 'hi' })
    const run = h.runs[0]!
    run.mcpStatuses = [
      { name: 'mine', status: 'needs-auth', config: { type: 'http', url: 'https://x', headers: { A: 'SECRET' } } },
      { name: 'other', status: 'connected', source: 'user', tools: [{ name: 't' }] }
    ] as unknown as typeof run.mcpStatuses
    const rows = await h.manager.panelConnectors(s.id)
    expect(JSON.stringify(rows)).not.toContain('SECRET')
    expect(rows).toEqual([
      { name: 'mine', state: 'needs-auth', source: 'this account', tools: [], error: null },
      { name: 'other', state: 'connected', source: 'user', tools: ['t'], error: null }
    ])
  })

  it('no process: the profile servers and the account servers, not_started; the account wins a clash', async () => {
    const h = createHarness([makeProfile({ mcpServerNames: ['both', 'prof'] })], undefined, { readAccountMcpServers: () => ({ both: {}, acct: {} }) })
    const s = await h.manager.start({ profileId: 'p1', projectPath: '/tmp/project' })
    const rows = await h.manager.panelConnectors(s.id)
    expect(rows.map((r) => [r.name, r.state, r.source]).sort()).toEqual([
      ['acct', 'not_started', 'this account'],
      ['both', 'not_started', 'this account'],
      ['prof', 'not_started', null]
    ])
  })

  it('a corrupt account file leaves the account servers out and does not throw', async () => {
    const h = createHarness([makeProfile({ mcpServerNames: ['prof'] })], undefined, {
      readAccountMcpServers: () => {
        throw new Error('corrupt')
      }
    })
    const s = await h.manager.start({ profileId: 'p1', projectPath: '/tmp/project' })
    expect((await h.manager.panelConnectors(s.id)).map((r) => r.name)).toEqual(['prof'])
  })

  it('reconnect reaches the SDK by name; stopTask by id; both refuse without a process', async () => {
    const h = await started()
    await h.manager.panelReconnect(h.id, 'srv')
    await h.manager.panelStopTask(h.id, 'task-1')
    expect(h.run.calls).toContain('reconnectMcpServer:srv')
    expect(h.run.calls).toContain('stopTask:task-1')
    const empty = createHarness()
    const s = await empty.manager.start({ profileId: 'p1', projectPath: '/tmp/project' })
    await expect(empty.manager.panelReconnect(s.id, 'srv')).rejects.toThrow()
    await expect(empty.manager.panelStopTask(s.id, 't')).rejects.toThrow()
  })
})

describe('panel tasks', () => {
  const tasksEvents = (h: { emitted: { event: keyof ClaunesEvents }[] }): number => h.emitted.filter((e) => e.event === 'session:tasks').length

  it('the manager feeds the tracker before translate: panelTasks lists the task, the chat log is untouched', async () => {
    const h = await started()
    const before = h.manager.events(h.id).length
    h.run.emit(frame('task_started', { task_id: 'A', description: 'inner', tool_use_id: 't1', subagent_type: 'inner' }))
    await flush()
    expect(await h.manager.panelTasks(h.id)).toMatchObject([{ id: 'A', description: 'inner', state: 'running', toolUseId: 't1', subagentType: 'inner' }])
    expect(h.manager.events(h.id).length).toBe(before)
  })

  it('emission: ten frames in 100 ms give one session:tasks at once and one trailing at 500 ms', async () => {
    const h = await started()
    vi.useFakeTimers()
    for (let i = 0; i < 10; i++) {
      h.run.emit(frame('task_progress', { task_id: 'A', description: `step ${i}`, usage: { total_tokens: i, tool_uses: 0, duration_ms: 1 } }))
      await vi.advanceTimersByTimeAsync(10)
    }
    expect(tasksEvents(h)).toBe(1)
    await vi.advanceTimersByTimeAsync(500)
    expect(tasksEvents(h)).toBe(2)
    const last = h.emitted.filter((e) => e.event === 'session:tasks').at(-1)!.payload as ClaunesEvents['session:tasks']
    expect(last.sessionId).toBe(h.id)
    expect(last.tasks[0]).toMatchObject({ description: 'step 9' })
    await vi.advanceTimersByTimeAsync(2000)
    expect(tasksEvents(h)).toBe(2)
  })

  it('the end of the run ends the running tasks', async () => {
    const h = await started()
    h.run.emit(frame('task_started', { task_id: 'A', description: 'x' }))
    await flush()
    h.run.end()
    await flush()
    expect((await h.manager.panelTasks(h.id))[0]).toMatchObject({ state: 'ended_with_session' })
  })
})

describe('compacted', () => {
  it('a compact_boundary frame is logged as a compacted event', async () => {
    const h = await started()
    h.run.emit(frame('compact_boundary', { compact_metadata: { trigger: 'auto', pre_tokens: 9, post_tokens: 3 } }))
    await flush()
    expect(h.manager.events(h.id).some((e) => e.type === 'compacted' && e.preTokens === 9 && e.postTokens === 3)).toBe(true)
  })
})
