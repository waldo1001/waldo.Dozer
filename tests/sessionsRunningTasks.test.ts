import { describe, expect, it } from 'vitest'
import type { SDKMessage } from '@anthropic-ai/claude-agent-sdk'
import { resultSuccess, systemInit } from './fakes/fakeSdk'
import { createHarness, flush } from './fakes/sessionsHarness'

const frame = (subtype: string, over: Record<string, unknown>): SDKMessage => ({ type: 'system', subtype, uuid: 'u', session_id: 's', ...over }) as unknown as SDKMessage

async function started() {
  const h = createHarness()
  const summary = await h.manager.start({ profileId: 'p1', projectPath: '/tmp/project', firstMessage: 'hi' })
  const run = h.runs[h.runs.length - 1]!
  run.emit(systemInit(summary.id))
  await flush()
  return { ...h, id: summary.id, run }
}

const subagent = (id: string): SDKMessage => frame('task_started', { task_id: id, description: 'inner', task_type: 'local_agent', subagent_type: 'inner' })
const shell = (id: string): SDKMessage => frame('task_started', { task_id: id, description: 'sleep', task_type: 'local_bash' })

describe('slice 98a: runningTasks on the summary', () => {
  it('a running subagent after the turn result: idle with runningTasks 1', async () => {
    const h = await started()
    h.run.emit(subagent('A'))
    h.run.emit(resultSuccess(h.id))
    await flush()
    expect(h.summaries(h.id).at(-1)).toMatchObject({ status: 'idle', runningTasks: 1 })
  })

  it('every task type counts (P2): a local_bash task without subagentType makes it 2', async () => {
    const h = await started()
    h.run.emit(subagent('A'))
    h.run.emit(shell('B'))
    h.run.emit(resultSuccess(h.id))
    await flush()
    expect(h.summaries(h.id).at(-1)).toMatchObject({ status: 'idle', runningTasks: 2 })
  })

  it('a task_notification completed brings it back to 0, without a new status chat event', async () => {
    const h = await started()
    h.run.emit(subagent('A'))
    h.run.emit(resultSuccess(h.id))
    await flush()
    expect(h.summaries(h.id).at(-1)).toMatchObject({ runningTasks: 1 })
    const statusEvents = (): number => h.manager.events(h.id).filter((e) => e.type === 'status').length
    const before = statusEvents()
    h.run.emit(frame('task_notification', { task_id: 'A', status: 'completed', summary: 'done', output_file: '/x' }))
    await flush()
    expect(h.summaries(h.id).at(-1)).toMatchObject({ runningTasks: 0 })
    expect(statusEvents()).toBe(before)
  })

  it('a task_progress that leaves the count unchanged emits no extra session:summary', async () => {
    const h = await started()
    h.run.emit(subagent('A'))
    h.run.emit(resultSuccess(h.id))
    await flush()
    const before = h.summaries(h.id).length
    h.run.emit(frame('task_progress', { task_id: 'A', description: 'step', usage: { total_tokens: 1, tool_uses: 0, duration_ms: 1 } }))
    await flush()
    expect(h.summaries(h.id).length).toBe(before)
  })

  it('the end of the run while a task runs resets the count to 0', async () => {
    const h = await started()
    h.run.emit(subagent('A'))
    h.run.emit(resultSuccess(h.id))
    await flush()
    expect(h.summaries(h.id).at(-1)).toMatchObject({ runningTasks: 1 })
    h.run.end()
    await flush()
    expect(h.summaries(h.id).at(-1)).toMatchObject({ runningTasks: 0 })
  })

  it('linkSubject.runningSubagents (slice 48 B9) still counts subagents only: a running shell gives 0, a running subagent 1', async () => {
    const h = await started()
    h.run.emit(shell('B'))
    h.run.emit(resultSuccess(h.id))
    await flush()
    expect(h.summaries(h.id).at(-1)).toMatchObject({ runningTasks: 1 })
    expect(h.manager.linkSubject(h.id)).toMatchObject({ runningSubagents: 0 })
    h.run.emit(subagent('A'))
    await flush()
    expect(h.manager.linkSubject(h.id)).toMatchObject({ runningSubagents: 1 })
  })
})
