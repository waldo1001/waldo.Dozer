import { describe, expect, it } from 'vitest'
import type { SDKMessage } from '@anthropic-ai/claude-agent-sdk'
import type { SessionSummary } from '../src/shared/contracts'
import { assistantText, resultError, resultSuccess, systemInit, textDelta } from './fakes/fakeSdk'
import { createHarness, flush } from './fakes/sessionsHarness'

const frame = (subtype: string, over: Record<string, unknown>): SDKMessage => ({ type: 'system', subtype, uuid: 'u', session_id: 's', ...over }) as unknown as SDKMessage
const current = (h: { manager: { list(): SessionSummary[] } }, id: string): SessionSummary => h.manager.list().find((s) => s.id === id)!

/** A session that ended its main turn while a background subagent still runs: idle, one running task. */
async function idleWithTask() {
  const h = createHarness()
  const summary = await h.manager.start({ profileId: 'p1', projectPath: '/tmp/project', firstMessage: 'hi' })
  const run = h.runs[h.runs.length - 1]!
  run.emit(systemInit(summary.id))
  run.emit(frame('task_started', { task_id: 'A', description: 'inner', task_type: 'local_agent', subagent_type: 'inner' }))
  run.emit(resultSuccess(summary.id))
  await flush()
  return { ...h, id: summary.id, run }
}

describe('slice 98a: the SDK follow-up turn (B2)', () => {
  it('a top-level stream_event while idle moves to working; its result goes idle with unread, needsMeSince and turns + 1', async () => {
    const h = await idleWithTask()
    const before = current(h, h.id)
    expect(before).toMatchObject({ status: 'idle', turns: 1 })
    h.run.emit(textDelta(h.id, 'The subagent finished'))
    await flush()
    expect(current(h, h.id)).toMatchObject({ status: 'working' })
    h.run.emit(resultSuccess(h.id))
    await flush()
    const after = current(h, h.id)
    expect(after).toMatchObject({ status: 'idle', unread: true, turns: 2 })
    expect(after.needsMeSince).not.toBeNull()
  })

  it('a top-level assistant frame while idle also starts the turn', async () => {
    const h = await idleWithTask()
    h.run.emit(assistantText(h.id, 'The subagent finished'))
    await flush()
    expect(current(h, h.id).status).toBe('working')
  })

  it('an assistant frame with parent_tool_use_id set does not start a turn', async () => {
    const h = await idleWithTask()
    h.run.emit({ ...(assistantText(h.id, 'inside') as object), parent_tool_use_id: 'toolu_1' } as unknown as SDKMessage)
    await flush()
    expect(current(h, h.id).status).toBe('idle')
  })

  it('a task_notification and a bare result while idle stay dropped: idle, turns unchanged', async () => {
    const h = await idleWithTask()
    h.run.emit(frame('task_notification', { task_id: 'A', status: 'completed', summary: 'done', output_file: '/x' }))
    h.run.emit(resultSuccess(h.id))
    await flush()
    expect(current(h, h.id)).toMatchObject({ status: 'idle', turns: 1 })
  })

  it('leftover frames of a stopped turn (staleResults > 0) do not start a turn', async () => {
    const h = createHarness()
    const summary = await h.manager.start({ profileId: 'p1', projectPath: '/tmp/project', firstMessage: 'hi' })
    const run = h.runs[h.runs.length - 1]!
    run.emit(systemInit(summary.id))
    await flush()
    await h.manager.stop(summary.id)
    expect(current(h, summary.id).status).toBe('idle')
    run.emit(assistantText(summary.id, 'leftover of the stopped turn'))
    await flush()
    expect(current(h, summary.id).status).toBe('idle')
  })

  it('an error session stays error on a top-level assistant frame (P10: idle only)', async () => {
    const h = createHarness()
    const summary = await h.manager.start({ profileId: 'p1', projectPath: '/tmp/project', firstMessage: 'hi' })
    const run = h.runs[h.runs.length - 1]!
    run.emit(systemInit(summary.id))
    run.emit(resultError(summary.id, ['boom']))
    await flush()
    expect(current(h, summary.id).status).toBe('error')
    run.emit(assistantText(summary.id, 'late'))
    await flush()
    expect(current(h, summary.id).status).toBe('error')
  })
})
