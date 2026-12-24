import { keepsMemory, operatorOfPath } from '../../../shared/operators'
import { operatorTextFor } from './prompt'
import { operatorCalls, type OperatorCalls, type OperatorCallsDeps } from './tools'

/** Slice 214a (B2, B4): what the session manager needs from operators on the Codex and Copilot paths. */
export interface OperatorProvidersPort {
  /** B2.1: the text of the conversation, read from disk now; `undefined` when the folder is not an operator's. */
  textFor(projectPath: string, provider: 'codex' | 'copilot'): string | undefined
  /** B4.2: the tools and calls of the session; `undefined` when the folder is not an operator's. */
  callsFor(sessionId: string, projectPath: string, provider?: 'codex' | 'copilot'): OperatorCalls | undefined
  /** B4.5: the memory folder of the operator when it keeps memory. */
  memoryDir(projectPath: string): string | undefined
  /** B4.4: the name of the operator. */
  nameOf(projectPath: string): string | undefined
}

export type OperatorProvidersDeps = OperatorCallsDeps

export function createOperatorProviders(deps: OperatorProvidersDeps): OperatorProvidersPort {
  const ownerOf = (projectPath: string) => operatorOfPath(deps.operators(), projectPath)
  return {
    textFor: (projectPath, provider) => operatorTextFor(deps, projectPath, provider),
    callsFor: (sessionId, projectPath, provider) => operatorCalls(deps, sessionId, projectPath, provider),
    memoryDir(projectPath) {
      const op = ownerOf(projectPath)
      return op !== undefined && keepsMemory(op) ? deps.memoryDirOf(op.id) : undefined
    },
    nameOf: (projectPath) => ownerOf(projectPath)?.name
  }
}
