import type { Operator, OperatorMemory } from '../../../../shared/contracts'
import { Brainmap } from '../brainmap/Brainmap'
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
  part: TabPart
  onPart(part: TabPart): void
  /** Slice 211c: a click on a dot of the Brainmap. */
  onOpenNote?(file: string): void
  /** Slice 211c: the note the Notes part starts on (the one that was clicked on the map). */
  openFile?: string | null
}

/** Slice 211c (B7.4): the four parts; the fourth is the Brainmap. */
export type TabPart = MemoryPart | 'brainmap'
const TAB_PARTS: readonly TabPart[] = [...MEMORY_PARTS, 'brainmap']
const TAB_LABELS: Record<TabPart, string> = { ...PART_LABELS, brainmap: 'Brainmap' }

/** Slice 211b (B7.3, B7.4): the Memory tab as a view of its props. */
export function MemoryTabView({ operatorId, operatorName, keepMemory, memory, loadError, part, onPart, onOpenNote, openFile = null }: MemoryTabViewProps): React.JSX.Element {
  if (!keepMemory) return <p className="muted">This operator keeps no memory. Turn on Keep memory on the Settings tab.</p>
  return (
    <div className="mem-tab">
      <div className="mem-parts" role="group" aria-label="Memory part">
        {TAB_PARTS.map((p) => (
          <button key={p} type="button" className={p === part ? 'button selected' : 'button'} aria-pressed={p === part} onClick={() => onPart(p)}>
            {TAB_LABELS[p]}
          </button>
        ))}
      </div>
      {loadError !== null && <p className="form-error">{loadError}</p>}
      {memory === null ? (
        loadError === null ? (
          <p className="muted">Loading...</p>
        ) : null
      ) : part === 'notes' ? (
        <NotesPart operatorId={operatorId} memory={memory} initialFile={openFile} />
      ) : part === 'log' ? (
        <LogPart log={memory.log} />
      ) : part === 'brainmap' ? (
        <Brainmap notes={memory.notes} onOpen={(file) => onOpenNote?.(file)} />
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
  const [part, setPart] = useState<TabPart>('notes')
  const [openFile, setOpenFile] = useState<string | null>(null)
  // B8.4: a click on a dot switches to Notes with that note selected; picking Notes by hand starts on the newest again.
  const choose = (next: TabPart): void => {
    setOpenFile(null)
    setPart(next)
  }
  const open = (file: string): void => {
    setOpenFile(file)
    setPart('notes')
  }
  return <MemoryTabView operatorId={operator.id} operatorName={operator.name} keepMemory={keepMemory} memory={memory} loadError={error} part={part} onPart={choose} onOpenNote={open} openFile={openFile} />
}
