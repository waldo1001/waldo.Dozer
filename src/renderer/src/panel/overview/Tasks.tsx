import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import type { SessionId, TaskView } from '../../../../shared/contracts'
import { api } from '../../lib/api'
import { errorText } from './ContextRefresh'
import { buildTaskTree, collapsedParts, scrollCapPx, taskCountsText, visibleRows, type TaskNode } from './TasksModel'
import { TaskRow } from './TasksRow'
import { useTasksFold } from './tasksFold'
import './Tasks.css'

/** T9: how long `Not in this chat.` stays on a row. */
export const NOTE_MS = 4000
export const NOT_IN_CHAT = 'Not in this chat.'

export interface TasksSectionViewProps {
  tasks: TaskView[]
  folded: boolean
  onToggleFold: (folded: boolean) => void
  expanded: ReadonlySet<string>
  onToggleTask: (taskId: string) => void
  notes: ReadonlySet<string>
  error: string | null
  onJump: (task: TaskView) => void
  onStop: (task: TaskView) => void
  /** The scroller, for the height measuring of `TasksSection`; the pure view does not use it. */
  scrollRef?: React.Ref<HTMLDivElement>
  /** The finished fold opened or closed: the rows on show changed without a render, so the height is measured again. */
  onFoldToggle?: () => void
}

/**
 * Slice 60a B3, B6-B9, B11. The pure block, pinned above Usage: a head with the counts, folded or open, and when open the visible rows of the
 * running trees, then the finished trees in their own closed fold. 0 tasks draw nothing (B2).
 */
export function TasksSectionView({ tasks, folded, onToggleFold, expanded, onToggleTask, notes, error, onJump, onStop, scrollRef, onFoldToggle }: TasksSectionViewProps): React.JSX.Element | null {
  if (tasks.length === 0) return null
  const tree = buildTaskTree(tasks)
  const rows = (nodes: TaskNode[]): React.JSX.Element[] =>
    visibleRows(nodes, expanded).map((node) => {
      const { task } = node
      const open = expanded.has(task.id)
      return (
        <TaskRow
          key={task.id}
          task={task}
          depth={node.depth}
          note={notes.has(task.id) ? NOT_IN_CHAT : null}
          onJump={() => onJump(task)}
          onStop={() => onStop(task)}
          caret={node.children.length === 0 ? 'none' : open ? 'expanded' : 'collapsed'}
          onToggle={() => onToggleTask(task.id)}
          extraMeta={open ? [] : collapsedParts(node)}
        />
      )
    })
  return (
    <section className="tasks-section" aria-label="Tasks">
      <button className="tasks-head" aria-expanded={!folded} onClick={() => onToggleFold(!folded)}>
        <span className="tasks-caret" aria-hidden>
          {folded ? '▸' : '▾'}
        </span>
        <span className="tasks-title">Tasks</span>
        <span className="tasks-summary">{taskCountsText(tasks)}</span>
      </button>
      {!folded && (
        <div className="tasks-scroll" ref={scrollRef}>
          <div className="task-list">{rows(tree.running)}</div>
          {tree.finished.length > 0 && (
            <details className="task-finished" onToggle={onFoldToggle}>
              <summary>{tree.finishedCount} finished</summary>
              <div className="task-list">{rows(tree.finished)}</div>
            </details>
          )}
          {error && <div className="po-error">{error}</div>}
        </div>
      )}
    </section>
  )
}

/**
 * The state around the block (slice 17c, T5-T9, kept): main sends the flat list (`session:tasks`, at most every 500 ms); `panel.tasks` gives the
 * current one to a panel that opens late. `onJumpToTool` answers whether the card was found; when it was not, the row says so for 4 s.
 * Slice 60a adds the fold (remembered), the per-task carets (in memory, all collapsed) and the 3-row height cap.
 */
export function TasksSection({ sessionId, onJumpToTool }: { sessionId: SessionId; onJumpToTool: (toolUseId: string) => boolean }): React.JSX.Element | null {
  const [tasks, setTasks] = useState<TaskView[]>([])
  const [notes, setNotes] = useState<ReadonlySet<string>>(new Set())
  const [error, setError] = useState<string | null>(null)
  const [expanded, setExpanded] = useState<ReadonlySet<string>>(new Set())
  const [folded, setFolded] = useTasksFold()
  const [, setTick] = useState(0)
  const [, setLayout] = useState(0)
  const timers = useRef(new Map<string, ReturnType<typeof setTimeout>>())
  const scroller = useRef<HTMLDivElement | null>(null)

  useEffect(() => {
    let live = true
    let received = false
    setTasks([])
    setExpanded(new Set())
    const off = api.on('session:tasks', (payload) => {
      if (payload.sessionId !== sessionId) return // another pane's session
      received = true
      setTasks(payload.tasks)
    })
    void api.panel
      .tasks(sessionId)
      .then((current) => {
        if (live && !received) setTasks(current)
      })
      .catch(() => undefined)
    return () => {
      live = false
      off()
    }
  }, [sessionId])
  useEffect(() => {
    const pending = timers.current
    return () => {
      for (const timer of pending.values()) clearTimeout(timer)
      pending.clear()
    }
  }, [])

  const anyRunning = tasks.some((task) => task.state === 'running')
  useEffect(() => {
    if (!anyRunning) return
    const timer = setInterval(() => setTick((n) => n + 1), 1000)
    return () => clearInterval(timer)
  }, [anyRunning])

  // B10: the block grows with its rows up to three, then scrolls. Measured after every render, and when the content resizes (a fold opens).
  useLayoutEffect(() => {
    const el = scroller.current
    if (!el) return
    const measure = (): void => {
      const bottoms = Array.from(el.querySelectorAll<HTMLElement>('.task-row, .task-finished > summary'))
        // A closed `details` hides its rows, but Chromium may still report their size (content-visibility), so ask the fold too.
        .filter((row) => row.offsetHeight > 0 && !(row.matches('.task-row') && row.closest('details:not([open])')))
        .map((row) => row.offsetTop + row.offsetHeight)
      const cap = scrollCapPx(bottoms)
      el.style.maxHeight = cap === null ? '' : `${cap}px`
    }
    measure()
    if (typeof ResizeObserver === 'undefined') return
    const observer = new ResizeObserver(measure)
    for (const child of Array.from(el.children)) observer.observe(child)
    return () => observer.disconnect()
  })

  const jump = useCallback(
    (task: TaskView): void => {
      if (task.toolUseId === null || onJumpToTool(task.toolUseId)) return
      const id = task.id
      setNotes((current) => new Set(current).add(id))
      clearTimeout(timers.current.get(id))
      timers.current.set(
        id,
        setTimeout(() => {
          timers.current.delete(id)
          setNotes((current) => {
            const next = new Set(current)
            next.delete(id)
            return next
          })
        }, NOTE_MS)
      )
    },
    [onJumpToTool]
  )
  const stop = (task: TaskView): void => {
    setError(null)
    void api.panel.stopTask(sessionId, task.id).catch((e) => setError(errorText(e)))
  }
  const toggleTask = useCallback((taskId: string): void => {
    setExpanded((current) => {
      const next = new Set(current)
      if (!next.delete(taskId)) next.add(taskId)
      return next
    })
  }, [])

  return (
    <TasksSectionView
      tasks={tasks}
      folded={folded}
      onToggleFold={setFolded}
      expanded={expanded}
      onToggleTask={toggleTask}
      notes={notes}
      error={error}
      onJump={jump}
      onStop={stop}
      scrollRef={scroller}
      onFoldToggle={() => setLayout((n) => n + 1)}
    />
  )
}
