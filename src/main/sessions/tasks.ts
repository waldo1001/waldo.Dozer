import type { SDKMessage } from '@anthropic-ai/claude-agent-sdk'
import type { TaskView } from '../../shared/contracts'

/**
 * Slice 17c: the tasks of one session, from the `system` messages `task_started`, `task_progress`, `task_updated`, `task_notification` and
 * `background_tasks_changed` (docs/SDK-FACTS.md, "Observed in slice 17a", P-5). `translate()` ignores them; `SessionManager.handleMessage`
 * calls `apply` first. In memory only, one tracker per `LiveSession`. The merge rules are the table of the spec (docs/slices/17-right-panel.md).
 */

type Loose = Record<string, unknown>
const isObject = (value: unknown): value is Loose => typeof value === 'object' && value !== null && !Array.isArray(value)
const str = (value: unknown): string | undefined => (typeof value === 'string' ? value : undefined)

/** Finished tasks kept; the one with the oldest `endedAt` goes first. */
const MAX_FINISHED = 100

interface Row extends TaskView {
  /** The run this row shows (`run_id`); undefined until a frame names one. */
  runId: string | undefined
  /** Listed in a `background_tasks_changed` and not left yet. Per process (P10). */
  inLevel: boolean
  ambient: boolean
}

type Finished = Exclude<TaskView['state'], 'running' | 'ended_with_session'>

function usageOf(value: unknown): TaskView['usage'] | undefined {
  if (!isObject(value)) return undefined
  const n = (v: unknown): number => (typeof v === 'number' && Number.isFinite(v) ? v : 0)
  return { totalTokens: n(value['total_tokens']), toolUses: n(value['tool_uses']), durationMs: n(value['duration_ms']) }
}

/** `task_notification.status`. */
function notificationState(status: unknown): Finished {
  return status === 'failed' ? 'failed' : status === 'stopped' ? 'stopped' : 'completed'
}

/** `task_updated.patch.status`; undefined for a value this reader does not know. */
function patchState(status: unknown): { state: TaskView['state']; ended: boolean } | undefined {
  switch (status) {
    case 'completed':
      return { state: 'completed', ended: true }
    case 'failed':
      return { state: 'failed', ended: true }
    case 'killed':
      return { state: 'stopped', ended: true }
    case 'running':
    case 'pending':
    case 'paused':
      return { state: 'running', ended: false }
    default:
      return undefined
  }
}

export class TaskTracker {
  private readonly rows = new Map<string, Row>()

  constructor(private readonly now: () => Date) {}

  /** Returns whether the list the renderer sees changed. */
  apply(message: SDKMessage): boolean {
    const m = message as unknown as Loose
    if (m['type'] !== 'system') return false
    let changed: boolean
    switch (m['subtype']) {
      case 'task_started':
        changed = this.onStarted(m)
        break
      case 'task_progress':
        changed = this.onProgress(m)
        break
      case 'task_updated':
        changed = this.onUpdated(m)
        break
      case 'task_notification':
        changed = this.onNotification(m)
        break
      case 'background_tasks_changed':
        changed = this.onLevel(m)
        break
      default:
        return false
    }
    if (this.prune()) changed = true
    return changed
  }

  /** In insertion order. `inLevel`, `ambient` and the run id stay inside; an ambient task is kept and not listed. */
  list(): TaskView[] {
    return [...this.rows.values()].filter((row) => !row.ambient).map(toView)
  }

  /** The run ended (`pump` exit, `closeRun`): what still ran ends with the session, and the level is gone with the process. */
  endAll(): void {
    const at = this.now().toISOString()
    for (const row of this.rows.values()) {
      if (row.state === 'running') {
        row.state = 'ended_with_session'
        row.endedAt = at
      }
      row.inLevel = false
    }
  }

  // ---- frames ----

  private onStarted(m: Loose): boolean {
    const id = str(m['task_id'])
    if (id === undefined) return false
    const gate = this.gate(id, str(m['run_id']))
    if (gate === 'late') return false
    return this.merge(id, gate, (row, created) => {
      row.description = str(m['description']) ?? row.description
      row.ambient = m['ambient'] === true
      row.parentTaskId = str(m['parent_task_id']) ?? row.parentTaskId
      row.toolUseId = str(m['tool_use_id']) ?? row.toolUseId
      row.subagentType = str(m['subagent_type']) ?? row.subagentType
      if (created) row.runId = str(m['run_id'])
    })
  }

  private onProgress(m: Loose): boolean {
    const id = str(m['task_id'])
    if (id === undefined) return false
    const gate = this.gate(id, str(m['run_id']))
    if (gate === 'late') return false
    return this.merge(id, gate, (row) => {
      row.description = str(m['description']) ?? row.description
      row.usage = usageOf(m['usage']) ?? row.usage
      row.toolUseId = str(m['tool_use_id']) ?? row.toolUseId
      row.subagentType = str(m['subagent_type']) ?? row.subagentType
      row.lastToolName = str(m['last_tool_name']) ?? row.lastToolName
      row.summary = str(m['summary']) ?? row.summary
    })
  }

  private onUpdated(m: Loose): boolean {
    const id = str(m['task_id'])
    if (id === undefined || !this.rows.has(id)) return false // P16: it may carry no description, so it cannot create a row
    const gate = this.gate(id, str(m['run_id']))
    if (gate === 'late') return false
    const patch = isObject(m['patch']) ? m['patch'] : {}
    return this.merge(id, gate, (row) => {
      row.description = str(patch['description']) ?? row.description
      const next = patchState(patch['status'])
      if (next) {
        row.state = next.state
        row.endedAt = next.ended ? this.now().toISOString() : null
      }
    })
  }

  private onNotification(m: Loose): boolean {
    const id = str(m['task_id'])
    if (id === undefined) return false
    const gate = this.gate(id, str(m['run_id']))
    if (gate === 'late') return false
    return this.merge(id, gate, (row, created) => {
      if (created) row.description = ''
      row.state = notificationState(m['status'])
      row.endedAt = this.now().toISOString()
      row.usage = usageOf(m['usage']) ?? row.usage
      row.toolUseId = str(m['tool_use_id']) ?? row.toolUseId
      if (created) row.ambient = m['ambient'] === true
    })
  }

  private onLevel(m: Loose): boolean {
    const entries = Array.isArray(m['tasks']) ? m['tasks'].filter(isObject) : []
    const listed = new Set<string>()
    let changed = false
    for (const entry of entries) {
      const id = str(entry['task_id'])
      if (id === undefined) continue
      listed.add(id)
      const gate = this.gate(id, str(entry['run_id']))
      if (gate === 'late') continue
      if (
        this.merge(id, gate, (row, created) => {
          row.description = str(entry['description']) ?? row.description
          row.ambient = entry['ambient'] === true
          row.subagentType = str(entry['subagent_type']) ?? row.subagentType
          row.parentTaskId = str(entry['parent_task_id']) ?? row.parentTaskId
          row.inLevel = true
          if (created) row.runId = str(entry['run_id'])
        })
      ) {
        changed = true
      }
    }
    const at = this.now().toISOString()
    for (const row of this.rows.values()) {
      if (!row.inLevel || listed.has(row.id)) continue
      row.inLevel = false
      if (row.state === 'running') {
        row.state = 'completed'
        row.endedAt = at
        changed = true
      }
    }
    return changed
  }

  // ---- helpers ----

  /**
   * `late`: the frame names a run that sorts before the stored one (dropped). `new`: a later run. `same`: no run id, or the same one
   * (a row that has no run id yet adopts the frame's).
   */
  private gate(id: string, runId: string | undefined): 'late' | 'new' | 'same' | 'unknown' {
    const row = this.rows.get(id)
    if (!row) return 'unknown'
    if (runId === undefined) return 'same'
    if (row.runId === undefined) {
      row.runId = runId
      return 'same'
    }
    if (runId < row.runId) return 'late'
    return runId > row.runId ? 'new' : 'same'
  }

  /** Finds or creates the row, starts a new run when the gate says so, runs `fn`, and tells whether anything changed. */
  private merge(id: string, gate: 'new' | 'same' | 'unknown', fn: (row: Row, created: boolean) => void): boolean {
    let row = this.rows.get(id)
    const created = row === undefined
    if (!row) {
      row = {
        id,
        description: '',
        state: 'running',
        startedAt: this.now().toISOString(),
        endedAt: null,
        parentTaskId: null,
        toolUseId: null,
        subagentType: null,
        lastToolName: null,
        summary: null,
        usage: null,
        runId: undefined,
        inLevel: false,
        ambient: false
      }
      this.rows.set(id, row)
    }
    const before = JSON.stringify(row)
    if (gate === 'new') this.newRun(row)
    fn(row, created)
    return created || JSON.stringify(row) !== before
  }

  /** A resumed task keeps its parent and its tool_use_id (`sdk.d.ts`, `parent_task_id`). */
  private newRun(row: Row): void {
    row.state = 'running'
    row.endedAt = null
    row.usage = null
    row.lastToolName = null
    row.summary = null
    row.startedAt = this.now().toISOString()
    row.inLevel = false
  }

  /** Keeps at most MAX_FINISHED finished rows. */
  private prune(): boolean {
    const finished = [...this.rows.values()].filter((row) => row.state !== 'running')
    if (finished.length <= MAX_FINISHED) return false
    const oldestFirst = finished.map((row, index) => ({ row, index })).sort((a, b) => (a.row.endedAt ?? '').localeCompare(b.row.endedAt ?? '') || a.index - b.index)
    for (const { row } of oldestFirst.slice(0, finished.length - MAX_FINISHED)) this.rows.delete(row.id)
    return true
  }
}

function toView(row: Row): TaskView {
  return {
    id: row.id,
    description: row.description,
    state: row.state,
    startedAt: row.startedAt,
    endedAt: row.endedAt,
    parentTaskId: row.parentTaskId,
    toolUseId: row.toolUseId,
    subagentType: row.subagentType,
    lastToolName: row.lastToolName,
    summary: row.summary,
    usage: row.usage
  }
}
