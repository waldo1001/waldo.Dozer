import { BrowserWindow } from 'electron'
import { createOperatorMemoryPort, type OperatorMemoryPort } from './port'
import { emitEvent } from '../../ipc/registry'
import { paths } from '../../platform/paths'
import { operatorStore } from '../instance'
import type { OperatorId } from '../../../shared/contracts'

let port: OperatorMemoryPort | undefined

/** Slice 211: `operators:memory-changed` to every window; one place for the tools and the calls of the Memory tab. */
export function emitMemoryChanged(operatorId: OperatorId): void {
  emitEvent(() => BrowserWindow.getAllWindows(), 'operators:memory-changed', { operatorId })
}

/** Slice 211 (B5.5): the one memory port of the running app, on the operator store and the real data folder; built on the first call. */
export function operatorMemoryPort(): OperatorMemoryPort {
  port ??= createOperatorMemoryPort({ operators: () => operatorStore().list(), memoryDirOf: (id) => paths.operatorMemoryDir(id), onChanged: emitMemoryChanged })
  return port
}
