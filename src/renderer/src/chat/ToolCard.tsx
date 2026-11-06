import { useState } from 'react'
import type { ReactNode } from 'react'
import type { ViewBlock } from './model'
import { editPairs } from './summary'
import { toolCardHead } from './toolCardHead'

type ToolBlock = Extract<ViewBlock, { type: 'tool' }>

const RESULT_LIMIT = 20_000

function clip(text: string): string {
  return text.length > RESULT_LIMIT ? text.slice(0, RESULT_LIMIT) + `\n… ${text.length - RESULT_LIMIT} more characters` : text
}

function EditColumns({ name, input }: { name: string; input: Record<string, unknown> }): React.JSX.Element | null {
  const pairs = editPairs(name, input)
  if (pairs.length === 0) return null
  return (
    <div className="tool-edits">
      {pairs.map((pair, index) => (
        <div className="tool-edit" key={index}>
          <div className="tool-edit-side before">
            <div className="tool-label">Before</div>
            <pre>{pair.before || ' '}</pre>
          </div>
          <div className="tool-edit-side after">
            <div className="tool-label">After</div>
            <pre>{pair.after || ' '}</pre>
          </div>
        </div>
      ))}
    </div>
  )
}

/**
 * Collapsed by default: tool name and a one-line summary. Expanded: the input (a before/after block for edits),
 * the result, and any subagent activity, which arrives pre-rendered as `children` and stays collapsed inside.
 */
export function ToolCard({ block, live, children }: { block: ToolBlock; live: boolean; children?: ReactNode }): React.JSX.Element {
  const [open, setOpen] = useState(false)
  const head = toolCardHead(block.name, block.input)
  const state = block.result === null ? (live ? 'running' : 'unknown') : block.result.isError ? 'error' : 'ok'
  const hasEdits = editPairs(block.name, block.input).length > 0
  const steps = block.children.length
  return (
    <div className={`tool-card ${state}${head.kind === 'plain' ? '' : ` tool-${head.kind}`}`}>
      <button type="button" className="tool-head" aria-expanded={open} onClick={() => setOpen(!open)}>
        <span className="chevron" aria-hidden="true" />
        <span className="tool-name">{head.name}</span>
        <span className="tool-summary">{head.summary}</span>
        {steps > 0 && <span className="tool-steps">{steps === 1 ? '1 step' : `${steps} steps`}</span>}
        <span className={`tool-dot ${state}`} role="img" aria-label={state === 'error' ? 'Failed' : state === 'running' ? 'Running' : 'Done'} />
      </button>
      {open && (
        <div className="tool-body">
          {hasEdits ? (
            <EditColumns name={block.name} input={block.input} />
          ) : (
            <>
              <div className="tool-label">Input</div>
              <pre>{JSON.stringify(block.input, null, 2)}</pre>
            </>
          )}
          {block.result && (
            <>
              <div className="tool-label">{block.result.isError ? 'Error' : 'Result'}</div>
              <pre className={block.result.isError ? 'is-error' : undefined}>{clip(block.result.content) || '(empty)'}</pre>
            </>
          )}
          {children}
        </div>
      )}
    </div>
  )
}
