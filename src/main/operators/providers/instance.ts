import { paths } from '../../platform/paths'
import { operatorStore } from '../instance'
import { emitMemoryChanged } from '../memory/instance'
import { reachActions } from '../reach/instance'
import { createOperatorProviders, type OperatorProvidersPort } from './port'

let port: OperatorProvidersPort | undefined

/** Slice 214a (B4.2): the one provider port of the running app, on the operator store, the real data folder and the reach actions; built on the first call. */
export function operatorProvidersPort(): OperatorProvidersPort {
  port ??= createOperatorProviders({
    operators: () => operatorStore().list(),
    memoryDirOf: (id) => paths.operatorMemoryDir(id),
    onMemoryChanged: emitMemoryChanged,
    actions: () => reachActions()
  })
  return port
}
