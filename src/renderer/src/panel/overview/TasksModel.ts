import type { TaskView } from '../../../../shared/contracts'
import { formatTokens } from './ContextFormat'

export interface TaskNode {
  task: TaskView
  depth: number
  children: TaskNode[]
}
export interface TaskTree {
  running: TaskNode[]
  finished: TaskNode[]
  /** Tasks (not trees) in `finished`. */
  finishedCount: number
}

const time = (iso: string | null): number | null => {
  if (iso === null) return null
  const ms = Date.parse(iso)
  return Number.isNaN(ms) ? null : ms
}
const byId = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0)

/**
 * Slice 17c, T1-T4. Pure. Main sends a flat list; the tree comes from `parentTaskId` only (P9: `spawn_depth` is not used). A task is a root when
 * it has no parent, its parent is not in the list, it is its own parent, or it lies on a cycle of parents. Nothing else makes a root and no task
 * is dropped: every other task hangs under its parent, and a chain of parents ends at a root or at a cycle, whose members are roots.
 */
export function buildTaskTree(tasks: TaskView[]): TaskTree {
  const index = new Map(tasks.map((task) => [task.id, task]))
  const isRoot = (task: TaskView): boolean => {
    const parent = task.parentTaskId
    if (parent === null || parent === task.id || !index.has(parent)) return true
    const seen = new Set([task.id])
    let current: string | null = parent
    while (current !== null && index.has(current)) {
      if (current === task.id) return true // on a cycle
      if (seen.has(current)) return false // hangs off a cycle that does not pass through this task
      seen.add(current)
      current = index.get(current)!.parentTaskId
    }
    return false
  }

  const childrenOf = new Map<string, TaskView[]>()
  const roots: TaskView[] = []
  for (const task of tasks) {
    if (isRoot(task)) roots.push(task)
    else childrenOf.set(task.parentTaskId!, [...(childrenOf.get(task.parentTaskId!) ?? []), task])
  }

  const build = (task: TaskView, depth: number): TaskNode => ({
    task,
    depth,
    children: (childrenOf.get(task.id) ?? [])
      .sort((a, b) => (time(a.startedAt) ?? 0) - (time(b.startedAt) ?? 0) || byId(a.id, b.id))
      .map((child) => build(child, depth + 1))
  })
  const anyRunning = (node: TaskNode): boolean => node.task.state === 'running' || node.children.some(anyRunning)
  const count = (node: TaskNode): number => 1 + node.children.reduce((sum, child) => sum + count(child), 0)

  const nodes = roots.map((root) => build(root, 0))
  const running = nodes.filter(anyRunning).sort((a, b) => (time(a.task.startedAt) ?? 0) - (time(b.task.startedAt) ?? 0) || byId(a.task.id, b.task.id))
  const finished = nodes.filter((node) => !anyRunning(node)).sort((a, b) => {
    const ea = time(a.task.endedAt)
    const eb = time(b.task.endedAt)
    if (ea === null && eb !== null) return 1
    if (eb === null && ea !== null) return -1
    return (eb ?? 0) - (ea ?? 0) || byId(a.task.id, b.task.id)
  })
  return { running, finished, finishedCount: finished.reduce((sum, node) => sum + count(node), 0) }
}

/** `mcp__…` → `MCP`, as the tool cards fold it. */
export function toolLabel(name: string): string {
  return name.startsWith('mcp__') ? 'MCP' : name
}

const STATE_TEXT: Partial<Record<TaskView['state'], string>> = { failed: 'Failed', stopped: 'Stopped', ended_with_session: 'Ended with session' }

/** Line 2 of a row, the present parts unjoined. */
export function taskMetaParts(task: TaskView): string[] {
  const parts: string[] = []
  const state = STATE_TEXT[task.state]
  if (state) parts.push(state)
  if (task.subagentType) parts.push(task.subagentType)
  if (task.lastToolName) parts.push(`last: ${toolLabel(task.lastToolName)}`)
  if (task.usage) {
    parts.push(`${formatTokens(task.usage.totalTokens)} tokens`)
    parts.push(task.usage.toolUses === 1 ? '1 tool' : `${task.usage.toolUses} tools`)
  }
  return parts
}

/** Indent of a row: 14 px per level, at most 6 levels (T2). */
export const indentPx = (depth: number): number => Math.min(depth, 6) * 14

/** The rows of a node and its descendants, in display order. */
export function flattenNode(node: TaskNode): TaskNode[] {
  return [node, ...node.children.flatMap(flattenNode)]
}

/** Slice 60a B4: the head's summary. Counts tasks, not trees; a 0 part is left out. */
export function taskCountsText(tasks: TaskView[]): string {
  const running = tasks.filter((task) => task.state === 'running').length
  const finished = tasks.length - running
  return [running > 0 ? `${running} running` : null, finished > 0 ? `${finished} finished` : null].filter((part) => part !== null).join(' · ')
}

/** Slice 60a B8: depth-first like `flattenNode`, but the children of a node only when its task id is in `expanded`. */
export function visibleRows(nodes: TaskNode[], expanded: ReadonlySet<string>): TaskNode[] {
  return nodes.flatMap((node) => [node, ...(expanded.has(node.task.id) ? visibleRows(node.children, expanded) : [])])
}

/** Slice 60a B9: extra meta parts of a collapsed node: all its descendants, and the running ones among them. `[]` for a leaf. */
export function collapsedParts(node: TaskNode): string[] {
  if (node.children.length === 0) return []
  const all = node.children.flatMap(flattenNode)
  const running = all.filter((child) => child.task.state === 'running').length
  return [all.length === 1 ? '1 subtask' : `${all.length} subtasks`, ...(running > 0 ? [`${running} running`] : [])]
}

/** Slice 60a B10: how many rows show before the block scrolls. */
export const TASKS_MAX_ROWS = 3

/** The scroller's max height: the bottom of the third row, rounded up; `null` (no cap) up to three rows. */
export function scrollCapPx(rowBottoms: number[]): number | null {
  return rowBottoms.length <= TASKS_MAX_ROWS ? null : Math.ceil(rowBottoms[TASKS_MAX_ROWS - 1]!)
}
