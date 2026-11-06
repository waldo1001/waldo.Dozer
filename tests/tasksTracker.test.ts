import { describe, expect, it } from 'vitest'
import type { SDKMessage } from '@anthropic-ai/claude-agent-sdk'
import { TaskTracker } from '../src/main/sessions/tasks'

const T0 = Date.parse('2026-11-06T10:00:00.000Z')
const iso = (ms: number): string => new Date(T0 + ms).toISOString()

function setup() {
  let t = 0
  const tracker = new TaskTracker(() => new Date(T0 + t))
  return { tracker, advance: (ms: number) => (t += ms) }
}

const msg = (subtype: string, over: Record<string, unknown>): SDKMessage => ({ type: 'system', subtype, uuid: 'u', session_id: 's', ...over }) as unknown as SDKMessage
const started = (over: Record<string, unknown> = {}): SDKMessage => msg('task_started', { task_id: 'A', description: 'agent', task_type: 'local_agent', ...over })
const progress = (over: Record<string, unknown> = {}): SDKMessage =>
  msg('task_progress', { task_id: 'A', description: 'working', usage: { total_tokens: 10, tool_uses: 1, duration_ms: 5 }, ...over })
const updated = (patch: Record<string, unknown>, over: Record<string, unknown> = {}): SDKMessage => msg('task_updated', { task_id: 'A', patch, ...over })
const notification = (over: Record<string, unknown> = {}): SDKMessage => msg('task_notification', { task_id: 'A', status: 'completed', summary: 'done', output_file: '/x', ...over })
const level = (tasks: Record<string, unknown>[]): SDKMessage => msg('background_tasks_changed', { tasks })
const entry = (over: Record<string, unknown> = {}): Record<string, unknown> => ({ task_id: 'A', task_type: 'local_agent', description: 'agent', ...over })

describe('task_started', () => {
  it('started fields: parent, tool_use_id and subagent_type are kept; prompt and spawn_depth are neither stored nor sent', () => {
    const { tracker } = setup()
    expect(tracker.apply(started({ parent_task_id: 'P', tool_use_id: 'tu1', subagent_type: 'inner', spawn_depth: 2, prompt: 'SECRET' }))).toBe(true)
    expect(tracker.list()).toEqual([
      {
        id: 'A',
        description: 'agent',
        state: 'running',
        startedAt: iso(0),
        endedAt: null,
        parentTaskId: 'P',
        toolUseId: 'tu1',
        subagentType: 'inner',
        lastToolName: null,
        summary: null,
        usage: null
      }
    ])
    const text = JSON.stringify(tracker.list())
    expect(text).not.toContain('SECRET')
    expect(text).not.toContain('spawn')
  })

  it('a second started for a known id overwrites the description and sets what it has; keeps state and startedAt', () => {
    const { tracker, advance } = setup()
    tracker.apply(started({ description: 'one' }))
    advance(1000)
    tracker.apply(started({ description: 'two', tool_use_id: 'tu1' }))
    expect(tracker.list()[0]).toMatchObject({ description: 'two', toolUseId: 'tu1', state: 'running', startedAt: iso(0) })
  })

  it('level before started: one row, startedAt unchanged, the id filled', () => {
    const { tracker, advance } = setup()
    tracker.apply(level([entry()]))
    advance(500)
    tracker.apply(started({ tool_use_id: 'tu1', subagent_type: 'inner' }))
    expect(tracker.list()).toHaveLength(1)
    expect(tracker.list()[0]).toMatchObject({ toolUseId: 'tu1', subagentType: 'inner', startedAt: iso(0), state: 'running' })
  })

  it('an identical frame twice is not a change the second time', () => {
    const { tracker } = setup()
    expect(tracker.apply(started())).toBe(true)
    expect(tracker.apply(started())).toBe(false)
  })

  it('ignores a message that is no task message', () => {
    const { tracker } = setup()
    expect(tracker.apply(msg('init', { task_id: 'A' }))).toBe(false)
    expect(tracker.apply({ type: 'assistant' } as unknown as SDKMessage)).toBe(false)
    expect(tracker.list()).toEqual([])
  })
})

describe('task_progress', () => {
  it('progress merges: usage, last tool and summary; state stays running; a frame without summary keeps it', () => {
    const { tracker } = setup()
    tracker.apply(started())
    tracker.apply(progress({ last_tool_name: 'Bash', summary: 'halfway', subagent_type: 'inner', tool_use_id: 'tu1' }))
    expect(tracker.list()[0]).toMatchObject({
      state: 'running',
      description: 'working',
      usage: { totalTokens: 10, toolUses: 1, durationMs: 5 },
      lastToolName: 'Bash',
      summary: 'halfway',
      subagentType: 'inner',
      toolUseId: 'tu1'
    })
    tracker.apply(progress({ usage: { total_tokens: 20, tool_uses: 2, duration_ms: 9 } }))
    expect(tracker.list()[0]).toMatchObject({ usage: { totalTokens: 20, toolUses: 2, durationMs: 9 }, summary: 'halfway', lastToolName: 'Bash', toolUseId: 'tu1' })
  })

  it('tool_use_id filled late: a level upsert has none, a later progress fills it', () => {
    const { tracker } = setup()
    tracker.apply(level([entry()]))
    expect(tracker.list()[0]!.toolUseId).toBeNull()
    tracker.apply(progress({ tool_use_id: 'tu9' }))
    expect(tracker.list()[0]!.toolUseId).toBe('tu9')
  })

  it('an unknown id creates the row (P16)', () => {
    const { tracker } = setup()
    expect(tracker.apply(progress({ task_id: 'Z', description: 'lost start' }))).toBe(true)
    expect(tracker.list()[0]).toMatchObject({ id: 'Z', state: 'running', description: 'lost start' })
  })
})

describe('task_updated', () => {
  it('status maps completed, failed, killed and running; description comes from the patch', () => {
    const { tracker, advance } = setup()
    tracker.apply(started())
    advance(2000)
    tracker.apply(updated({ status: 'completed', end_time: 1 }))
    expect(tracker.list()[0]).toMatchObject({ state: 'completed', endedAt: iso(2000) })
    tracker.apply(updated({ status: 'running' }))
    expect(tracker.list()[0]).toMatchObject({ state: 'running', endedAt: null })
    advance(1000)
    tracker.apply(updated({ status: 'failed' }))
    expect(tracker.list()[0]).toMatchObject({ state: 'failed', endedAt: iso(3000) })
    tracker.apply(updated({ status: 'killed', description: 'renamed' }))
    expect(tracker.list()[0]).toMatchObject({ state: 'stopped', description: 'renamed' })
    tracker.apply(updated({ status: 'paused' }))
    expect(tracker.list()[0]).toMatchObject({ state: 'running', endedAt: null })
  })

  it('unknown ids: task_updated returns false and creates nothing (P16)', () => {
    const { tracker } = setup()
    expect(tracker.apply(updated({ status: 'completed' }, { task_id: 'nope' }))).toBe(false)
    expect(tracker.list()).toEqual([])
  })
})

describe('task_notification', () => {
  it('usage from notification: failed, endedAt set, usage replaced; one without usage keeps the last', () => {
    const { tracker, advance } = setup()
    tracker.apply(started())
    tracker.apply(progress())
    advance(4000)
    tracker.apply(notification({ status: 'failed', usage: { total_tokens: 99, tool_uses: 3, duration_ms: 4000 }, tool_use_id: 'tu1' }))
    expect(tracker.list()[0]).toMatchObject({ state: 'failed', endedAt: iso(4000), usage: { totalTokens: 99, toolUses: 3, durationMs: 4000 }, toolUseId: 'tu1' })
    tracker.apply(notification({ status: 'stopped' }))
    expect(tracker.list()[0]).toMatchObject({ state: 'stopped', usage: { totalTokens: 99, toolUses: 3, durationMs: 4000 } })
  })

  it('its summary is not used (P11)', () => {
    const { tracker } = setup()
    tracker.apply(started())
    tracker.apply(notification({ summary: 'NOTE-TEXT' }))
    expect(JSON.stringify(tracker.list())).not.toContain('NOTE-TEXT')
  })

  it('an unknown id creates the row with an empty description, then ends it (P16)', () => {
    const { tracker } = setup()
    tracker.apply(notification({ task_id: 'Z', status: 'completed' }))
    expect(tracker.list()[0]).toMatchObject({ id: 'Z', description: '', state: 'completed' })
  })
})

describe('background_tasks_changed', () => {
  it('foreground survives the level: a started task that was never listed stays running', () => {
    const { tracker } = setup()
    tracker.apply(started({ is_backgrounded: false }))
    tracker.apply(level([]))
    expect(tracker.list()[0]!.state).toBe('running')
  })

  it('level ends a listed task; a later notification with failed still wins', () => {
    const { tracker, advance } = setup()
    tracker.apply(level([entry()]))
    advance(3000)
    tracker.apply(level([]))
    expect(tracker.list()[0]).toMatchObject({ state: 'completed', endedAt: iso(3000) })
    advance(1000)
    tracker.apply(notification({ status: 'failed' }))
    expect(tracker.list()[0]).toMatchObject({ state: 'failed', endedAt: iso(4000) })
  })

  it('level parent: listed with a parent, then listed without one, keeps the parent', () => {
    const { tracker } = setup()
    tracker.apply(level([entry({ parent_task_id: 'p' })]))
    tracker.apply(level([entry()]))
    expect(tracker.list()[0]!.parentTaskId).toBe('p')
  })

  it('a listed unknown id is upserted with no tool_use_id; a known one updates description and ambient', () => {
    const { tracker } = setup()
    tracker.apply(level([entry({ subagent_type: 'inner', description: 'first' })]))
    expect(tracker.list()[0]).toMatchObject({ toolUseId: null, subagentType: 'inner', description: 'first' })
    tracker.apply(started({ tool_use_id: 'tu1' }))
    tracker.apply(level([entry({ description: 'second' })]))
    expect(tracker.list()[0]).toMatchObject({ toolUseId: 'tu1', description: 'second', subagentType: 'inner' })
  })

  it('a task that a notification already ended is not touched again when it leaves the level', () => {
    const { tracker, advance } = setup()
    tracker.apply(level([entry()]))
    advance(1000)
    tracker.apply(notification({ status: 'failed' }))
    advance(1000)
    tracker.apply(level([]))
    expect(tracker.list()[0]).toMatchObject({ state: 'failed', endedAt: iso(1000) })
  })
})

describe('run ids', () => {
  it('a frame whose run_id sorts before the stored one is dropped', () => {
    const { tracker } = setup()
    tracker.apply(started({ run_id: 'b', description: 'new' }))
    expect(tracker.apply(progress({ run_id: 'a', description: 'late' }))).toBe(false)
    expect(tracker.apply(notification({ run_id: 'a' }))).toBe(false)
    expect(tracker.list()[0]).toMatchObject({ description: 'new', state: 'running', usage: null })
  })

  it('new run: a later run_id resets state, usage, tool and summary, keeps parent and tool_use_id', () => {
    const { tracker, advance } = setup()
    tracker.apply(started({ run_id: 'r1', parent_task_id: 'p', tool_use_id: 'tu1' }))
    tracker.apply(progress({ run_id: 'r1', last_tool_name: 'Bash', summary: 's' }))
    advance(1000)
    tracker.apply(notification({ run_id: 'r1', status: 'completed' }))
    advance(1000)
    tracker.apply(started({ run_id: 'r2', description: 'resumed' }))
    expect(tracker.list()[0]).toEqual({
      id: 'A',
      description: 'resumed',
      state: 'running',
      startedAt: iso(2000),
      endedAt: null,
      parentTaskId: 'p',
      toolUseId: 'tu1',
      subagentType: null,
      lastToolName: null,
      summary: null,
      usage: null
    })
  })

  it('a frame without run_id counts as the current run', () => {
    const { tracker } = setup()
    tracker.apply(started({ run_id: 'r1' }))
    tracker.apply(progress({ last_tool_name: 'Read' }))
    expect(tracker.list()[0]).toMatchObject({ lastToolName: 'Read', state: 'running' })
  })
})

describe('ambient, cap and endAll', () => {
  it('ambient tasks are kept but not listed; their children are listed with the ambient parent id', () => {
    const { tracker } = setup()
    tracker.apply(started({ task_id: 'W', ambient: true }))
    tracker.apply(started({ task_id: 'C', parent_task_id: 'W' }))
    expect(tracker.list().map((t) => [t.id, t.parentTaskId])).toEqual([['C', 'W']])
    tracker.apply(started({ task_id: 'W', ambient: false }))
    expect(tracker.list().map((t) => t.id)).toEqual(['W', 'C'])
  })

  it('cap: at most 100 finished tasks, the oldest endedAt dropped; running ones never', () => {
    const { tracker, advance } = setup()
    tracker.apply(started({ task_id: 'live' }))
    for (let i = 0; i < 105; i++) {
      tracker.apply(started({ task_id: `t${i}` }))
      advance(10)
      tracker.apply(notification({ task_id: `t${i}`, status: 'completed' }))
    }
    const ids = tracker.list().map((t) => t.id)
    expect(ids).toContain('live')
    expect(ids.filter((id) => id !== 'live')).toHaveLength(100)
    expect(ids).not.toContain('t0')
    expect(ids).not.toContain('t4')
    expect(ids).toContain('t5')
    expect(ids).toContain('t104')
  })

  it('endAll: running becomes ended_with_session; finished rows stay; the level is forgotten', () => {
    const { tracker, advance } = setup()
    tracker.apply(started({ task_id: 'R' }))
    tracker.apply(started({ task_id: 'D' }))
    tracker.apply(notification({ task_id: 'D', status: 'completed' }))
    tracker.apply(level([entry({ task_id: 'R' })]))
    advance(5000)
    tracker.endAll()
    expect(tracker.list().map((t) => [t.id, t.state])).toEqual([
      ['R', 'ended_with_session'],
      ['D', 'completed']
    ])
    expect(tracker.list()[0]!.endedAt).toBe(iso(5000))
    // inLevel is gone with the process: a running row revived by an update is not ended by an empty level
    tracker.apply(updated({ status: 'running' }, { task_id: 'R' }))
    tracker.apply(level([]))
    expect(tracker.list()[0]!.state).toBe('running')
  })
})
