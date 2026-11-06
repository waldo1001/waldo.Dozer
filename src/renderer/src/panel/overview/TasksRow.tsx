import type { TaskView } from '../../../../shared/contracts'
import { formatDuration } from '../../chat/format'
import { indentPx, taskMetaParts } from './TasksModel'

/** The elapsed time of a running row (re-rendered by `Tasks` every second); the duration the SDK reported, else the span, of a finished one. */
function timeOf(task: TaskView): string {
  const start = Date.parse(task.startedAt)
  if (task.state === 'running') return formatDuration(Math.max(0, Date.now() - start))
  if (task.usage) return formatDuration(task.usage.durationMs)
  const end = task.endedAt === null ? Number.NaN : Date.parse(task.endedAt)
  return Number.isNaN(end) ? '' : formatDuration(Math.max(0, end - start))
}

/**
 * Slice 17c, T6. No `api` import, so a test can render it. The main part is a button only when the task has a `toolUseId` (T9: otherwise there is
 * no card to go to); Stop is a sibling of it, never inside.
 */
export function TaskRow({ task, depth, note, onJump, onStop }: { task: TaskView; depth: number; note: string | null; onJump: () => void; onStop: () => void }): React.JSX.Element {
  const meta = taskMetaParts(task)
  const body = (
    <>
      <span className="task-desc">
        <span className="task-text" title={task.description}>
          {task.description || '(no description)'}
        </span>
        <span className="task-time">{timeOf(task)}</span>
      </span>
      {meta.length > 0 && <span className="task-meta">{meta.join(' · ')}</span>}
      {task.summary !== null && (
        <span className="task-summary" title={task.summary}>
          {task.summary}
        </span>
      )}
    </>
  )
  return (
    <div className={`task-row ${task.state}`} data-task-id={task.id} style={{ paddingLeft: `${indentPx(depth)}px` }}>
      <div className="task-line">
        {task.toolUseId !== null ? (
          <button className="task-row-main" type="button" data-tool-use-id={task.toolUseId} onClick={onJump}>
            {body}
          </button>
        ) : (
          <div className="task-row-main">{body}</div>
        )}
        {task.state === 'running' && (
          <button className="po-button task-stop" type="button" onClick={onStop}>
            Stop
          </button>
        )}
      </div>
      {note !== null && <div className="task-note">{note}</div>}
    </div>
  )
}
