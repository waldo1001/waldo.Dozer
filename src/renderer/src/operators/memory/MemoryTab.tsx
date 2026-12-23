import type { Operator, OperatorMemory } from '../../../../shared/contracts'
import { InboxPart } from './InboxPart'
import { LogPart } from './LogPart'
import { MEMORY_PARTS, PART_LABELS, keepsMemory, type MemoryPart } from './model'
import { NotesPart } from './NotesPart'
import { useOperatorMemory } from './useOperatorMemory'
import { useState } from 'react'
import './memory.css'

export interface MemoryTabViewProps {
  operatorId: string
  operatorName: string
  keepMemory: boolean
  /** Null until the first answer. */
  memory: OperatorMemory | null
  loadError: string | null
  part: MemoryPart
  onPart(part: MemoryPart): void
}

/** Slice 211b (B7.3, B7.4): the Memory tab as a view of its props. */
export function MemoryTabView({ operatorId, operatorName, keepMemory, memory, loadError, part, onPart }: MemoryTabViewProps): React.JSX.Element {
  if (!keepMemory) return <p className="muted">This operator keeps no memory. Turn on Keep memory on the Settings tab.</p>
  return (
    <div className="mem-tab">
      <div className="mem-parts" role="group" aria-label="Memory part">
        {MEMORY_PARTS.map((p) => (
          <button key={p} type="button" className={p === part ? 'button selected' : 'button'} aria-pressed={p === part} onClick={() => onPart(p)}>
            {PART_LABELS[p]}
          </button>
        ))}
      </div>
      {loadError !== null && <p className="form-error">{loadError}</p>}
      {memory === null ? (
        loadError === null ? (
          <p className="muted">Loading...</p>
        ) : null
      ) : part === 'notes' ? (
        <NotesPart operatorId={operatorId} memory={memory} />
      ) : part === 'log' ? (
        <LogPart log={memory.log} />
      ) : (
        <InboxPart operatorId={operatorId} operatorName={operatorName} inbox={memory.inbox} filed={memory.filed} filedCount={memory.filedCount} />
      )}
    </div>
  )
}

/** The container: loads the memory of the operator and keeps the chosen part for this screen, starting on Notes. */
export function MemoryTab({ operator }: { operator: Operator }): React.JSX.Element {
  const keepMemory = keepsMemory(operator)
  const { memory, error } = useOperatorMemory(operator.id, keepMemory)
  const [part, setPart] = useState<MemoryPart>('notes')
  return <MemoryTabView operatorId={operator.id} operatorName={operator.name} keepMemory={keepMemory} memory={memory} loadError={error} part={part} onPart={setPart} />
}
