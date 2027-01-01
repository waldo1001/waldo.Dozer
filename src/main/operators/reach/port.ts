import type { McpSdkServerConfigWithInstance } from '@anthropic-ai/claude-agent-sdk'
import type { AppSettings, Operator, OperatorId } from '../../../shared/contracts'
import { reachAppend, spacesOf } from '../../../shared/operatorReach'
import { operatorOfPath } from '../../../shared/operators'
import type { ReachActions } from './actions'
import { reachServer } from './server'

/** Slice 212 (B2.1): what the session manager needs from the reach of operators. */
export interface OperatorReachPort {
  /** A new in-process server for one launch of the session `sessionId` in the folder of an operator; `undefined` elsewhere. */
  serverFor(sessionId: string, projectPath: string): McpSdkServerConfigWithInstance | undefined
  /** The `# Your reach` block of B6, read now; `undefined` when the folder is not an operator's. */
  append(projectPath: string): string | undefined
  /** True when the folder belongs to an operator that is not removed. */
  owns(projectPath: string): boolean
  /** The operator, removed ones included. */
  operator(id: OperatorId): Operator | undefined
  /** B3.6: `Always allow for this space` answered on a card. */
  setAlwaysAllow(operatorId: OperatorId, path: string, on: boolean, computer?: string): void
  /** B3.5: the limit of open sessions an operator may have started. */
  maxOpen(): number
}

export interface OperatorReachDeps {
  operators(): Operator[]
  actions(): ReachActions
  setAlwaysAllow(operatorId: OperatorId, path: string, on: boolean, computer?: string): void
  settings(): Pick<AppSettings, 'operatorMaxOpen'>
}

export function createOperatorReachPort(deps: OperatorReachDeps): OperatorReachPort {
  const ownerOf = (projectPath: string): Operator | undefined => operatorOfPath(deps.operators(), projectPath)
  return {
    serverFor: (sessionId, projectPath) => (ownerOf(projectPath) ? reachServer(deps.actions(), sessionId) : undefined),
    append(projectPath) {
      const op = ownerOf(projectPath)
      return op ? reachAppend(spacesOf(op)) : undefined
    },
    owns: (projectPath) => ownerOf(projectPath) !== undefined,
    operator: (id) => deps.operators().find((o) => o.id === id),
    setAlwaysAllow: (operatorId, path, on, computer) => deps.setAlwaysAllow(operatorId, path, on, computer),
    maxOpen: () => deps.settings().operatorMaxOpen
  }
}
