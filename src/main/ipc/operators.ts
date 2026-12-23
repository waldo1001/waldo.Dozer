import type { DozerApi } from '../../shared/contracts'
import { operatorService } from '../operators/runtime'
import { registerGroup } from './registry'

/** Slice 210: the `operators` group. Every argument is checked in `createOperatorService`; the service is built on the first call. */
export function operatorsHandlers(api: () => DozerApi['operators']): DozerApi['operators'] {
  return {
    list: () => api().list(),
    create: (input) => api().create(input),
    update: (id, changes) => api().update(id, changes),
    remove: (id) => api().remove(id),
    restore: (id) => api().restore(id),
    startConversation: (id, request) => api().startConversation(id, request)
  }
}

export function registerOperators(): void {
  registerGroup('operators', operatorsHandlers(() => operatorService()))
}
