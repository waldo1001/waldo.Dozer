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
    startConversation: (id, request) => api().startConversation(id, request),
    addSpace: (id, path, computer) => api().addSpace(id, path, computer),
    removeSpace: (id, path, computer) => api().removeSpace(id, path, computer),
    setAlwaysAllow: (id, path, on, computer) => api().setAlwaysAllow(id, path, on, computer),
    memory: (id) => api().memory(id),
    noteRead: (id, file) => api().noteRead(id, file),
    noteSave: (id, input) => api().noteSave(id, input),
    noteRemove: (id, file) => api().noteRemove(id, file),
    noteRestore: (id, removedFile) => api().noteRestore(id, removedFile),
    inboxAddText: (id, text) => api().inboxAddText(id, text),
    inboxAddFile: (id, file) => api().inboxAddFile(id, file),
    inboxRead: (id, name, done) => api().inboxRead(id, name, done)
  }
}

export function registerOperators(): void {
  registerGroup('operators', operatorsHandlers(() => operatorService()))
}
