import { realpathSync } from 'node:fs'
import type { McpSdkServerConfigWithInstance } from '@anthropic-ai/claude-agent-sdk'
import type { Operator, OperatorId } from '../../../shared/contracts'
import { keepsMemory, operatorOfPath } from '../../../shared/operators'
import { isInside } from '../home'
import { memoryAppend } from './prompt'
import { createMemoryStore, type MemoryStore } from './store'
import { memoryServer } from './tools'

/** Slice 211 (B5.1): what the session manager needs from operator memory. */
export interface OperatorMemoryPort {
  /** A new in-process server for one launch in the folder of an operator with `keepMemory`; `undefined` elsewhere. */
  serverFor(projectPath: string): McpSdkServerConfigWithInstance | undefined
  /** The memory text of B3, read from disk now; `undefined` when the folder is not an operator's with `keepMemory`. */
  append(projectPath: string): string | undefined
  /** True for a path that, resolved with `realpathSync`, is inside the memory folder of that operator. */
  allowsRead(projectPath: string, filePath: string): boolean
}

export interface OperatorMemoryDeps {
  operators(): Operator[]
  memoryDirOf(id: OperatorId): string
  now?: () => Date
  /** `operators:memory-changed` for this operator. */
  onChanged(id: OperatorId): void
}

export function createOperatorMemoryPort(deps: OperatorMemoryDeps): OperatorMemoryPort {
  const now = deps.now ?? (() => new Date())
  const keeper = (projectPath: string): Operator | undefined => {
    const op = operatorOfPath(deps.operators(), projectPath)
    return op !== undefined && keepsMemory(op) ? op : undefined
  }
  const storeOf = (op: Operator): MemoryStore => createMemoryStore(deps.memoryDirOf(op.id), now)
  return {
    serverFor(projectPath) {
      const op = keeper(projectPath)
      return op ? memoryServer(storeOf(op), () => deps.onChanged(op.id)) : undefined
    },
    append(projectPath) {
      const op = keeper(projectPath)
      return op ? memoryAppend(storeOf(op).snapshot()) : undefined
    },
    allowsRead(projectPath, filePath) {
      const op = keeper(projectPath)
      if (!op || typeof filePath !== 'string' || filePath === '') return false
      try {
        return isInside(realpathSync(deps.memoryDirOf(op.id)), realpathSync(filePath))
      } catch {
        return false
      }
    }
  }
}
