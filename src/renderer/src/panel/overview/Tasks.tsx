import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { SessionId, TaskView } from '../../../../shared/contracts'
import { api } from '../../lib/api'
import { errorText } from './ContextRefresh'
import { buildTaskTree, flattenNode, type TaskNode } from './TasksModel'
import { TaskRow } from './TasksRow'
import './Tasks.css'

/** T9: how long `Not in this chat.` stays on a row. */
export const NOTE_MS = 4000
export const NOT_IN_CHAT = 'Not in this chat.'

/**
 * The Tasks section (slice 17c, T5-T9): the tasks of the session as a tree, each row a way to its tool card. Main sends the flat list
 * (`session:tasks`, at most every 500 ms); `panel.tasks` gives the current one to a panel that opens late. `onJumpToTool` answers whether the
 * card was found; when it was not, the row says so for 4 s.
 */
export function Tasks({ sessionId, onJumpToTool }: { sessionId: SessionId; onJumpToTool: (toolUseId: string) => boolean }): React.JSX.Element {
  const [tasks, setTasks] = useState<TaskView[]>([])
  const [notes, setNotes] = useState<ReadonlySet<string>>(new Set())
  const [error, setError] = useState<string | null>(null)
  const [, setTick] = useState(0)
  const timers = useRef(new Map<string, ReturnType<typeof setTimeout>>())

  useEffect(() => {
    let live = true
    let received = false
    setTasks([])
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

  const tree = useMemo(() => buildTaskTree(tasks), [tasks])
  const anyRunning = tasks.some((task) => task.state === 'running')
  useEffect(() => {
    if (!anyRunning) return
    const timer = setInterval(() => setTick((n) => n + 1), 1000)
    return () => clearInterval(timer)
  }, [anyRunning])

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
  const rows = (nodes: TaskNode[]): React.JSX.Element[] =>
    nodes.flatMap(flattenNode).map(({ task, depth }) => (
      <TaskRow key={task.id} task={task} depth={depth} note={notes.has(task.id) ? NOT_IN_CHAT : null} onJump={() => jump(task)} onStop={() => stop(task)} />
    ))

  return (
    <details open className="po-section">
      <summary>Tasks</summary>
      {tasks.length === 0 && <div className="task-empty">No tasks yet.</div>}
      <div className="task-list">{rows(tree.running)}</div>
      {tree.finished.length > 0 && (
        <details className="task-finished">
          <summary>{tree.finishedCount} finished</summary>
          <div className="task-list">{rows(tree.finished)}</div>
        </details>
      )}
      {error && <div className="po-error">{error}</div>}
    </details>
  )
}
