import type { Operator, OperatorId } from '../../../shared/contracts'
import { NOTES_CAP, NOTES_CAP_SMALL } from '../../../shared/operatorMemory'
import { reachAppend, spacesOf } from '../../../shared/operatorReach'
import { keepsMemory, operatorAppend, operatorOfPath } from '../../../shared/operators'
import { createMemoryStore } from '../memory/store'
import { memoryAppend } from '../memory/prompt'

/** Slice 214a (B2): what the text of an operator's conversation on Codex and Copilot is built from. */
export interface OperatorTextDeps {
  operators(): Operator[]
  memoryDirOf(id: OperatorId): string
  now?(): Date
}

/**
 * B2.1, B2.3: the text a Codex or Copilot conversation in the folder of an operator starts with: the operator's own text, a blank line, the memory
 * (with `keepMemory`; the notes loaded up to `NOTES_CAP_SMALL` characters on these providers), a blank line, the reach. `undefined` when the folder
 * belongs to no operator. Read from disk now.
 */
export function operatorTextFor(deps: OperatorTextDeps, projectPath: string, provider: 'codex' | 'copilot'): string | undefined {
  const op = operatorOfPath(deps.operators(), projectPath)
  if (op === undefined) return undefined
  const cap = provider === 'codex' || provider === 'copilot' ? NOTES_CAP_SMALL : NOTES_CAP
  const parts = [operatorAppend(op)]
  if (keepsMemory(op)) parts.push(memoryAppend(createMemoryStore(deps.memoryDirOf(op.id), deps.now ?? (() => new Date())).snapshot(cap)))
  parts.push(reachAppend(spacesOf(op)))
  return parts.join('\n\n')
}
