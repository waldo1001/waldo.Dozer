import { useContext, useEffect, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import { pathFromToolInput } from '../../../shared/chatPaths'
import type { ViewBlock } from './model'
import { OpenPathContext } from './openPath'
import { editPairs } from './summary'
import { toolCardHead } from './toolCardHead'
import { jumpRole, ToolJumpContext } from './toolJump'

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
  // Slice 17c, T10: a card on the path of a jump from the Tasks section starts open (a nested card is mounted by its parent opening), and the target scrolls itself into view.
  const jump = useContext(ToolJumpContext)
  const role = jumpRole(jump, block.id)
  // `manual` is the user's own choice; until there is one, a running card with output opens by itself and closes with its result (decision 702).
  const [manual, setManual] = useState<boolean | null>(role !== 'none' ? true : null)
  const [flash, setFlash] = useState(false)
  const cardRef = useRef<HTMLDivElement>(null)
  const seq = jump?.seq
  useEffect(() => {
    if (role !== 'none') setManual(true)
  }, [seq, role])
  useEffect(() => {
    if (role !== 'target') return
    cardRef.current?.scrollIntoView({ block: 'start', inline: 'nearest' })
    setFlash(true)
    jump?.onArrived()
  }, [seq, role])
  // A separate effect: `onArrived` changes `jump`, which would cancel a timer set in the effect above.
  useEffect(() => {
    if (!flash) return
    const timer = setTimeout(() => setFlash(false), 1500)
    return () => clearTimeout(timer)
  }, [flash])
  const openPath = useContext(OpenPathContext)
  const filePath = openPath ? pathFromToolInput(block.name, block.input) : null
  const head = toolCardHead(block.name, block.input)
  const state = block.result === null ? (live ? 'running' : 'unknown') : block.result.isError ? 'error' : 'ok'
  const liveOutput = block.result === null && live && block.liveOutput ? block.liveOutput : null
  const open = manual ?? liveOutput !== null
  const hasEdits = editPairs(block.name, block.input).length > 0
  const steps = block.children.length
  return (
    <div
      ref={cardRef}
      data-tool-id={block.id}
      className={`tool-card ${state}${head.kind === 'plain' ? '' : ` tool-${head.kind}`}${flash ? ' tool-jump' : ''}`}
    >
      <button type="button" className="tool-head" aria-expanded={open} onClick={() => setManual(!open)}>
        <span className="chevron" aria-hidden="true" />
        <span className="tool-name">{head.name}</span>
        {openPath && filePath ? (
          // Slice 17b: a button inside the head button is invalid HTML, so the path is a span with role button (P-3). Stops the click so the card does not toggle.
          <span
            className="tool-summary tool-path"
            role="button"
            tabIndex={0}
            title="Show in the Files tab"
            onClick={(event) => {
              event.stopPropagation()
              openPath({ path: filePath, line: null })
            }}
            onKeyDown={(event) => {
              if (event.key !== 'Enter' && event.key !== ' ') return
              event.preventDefault()
              event.stopPropagation()
              openPath({ path: filePath, line: null })
            }}
          >
            {head.summary}
          </span>
        ) : (
          <span className="tool-summary">{head.summary}</span>
        )}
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
          {liveOutput !== null && (
            <>
              <div className="tool-label">Output</div>
              <pre className="tool-live">{liveOutput}</pre>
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
