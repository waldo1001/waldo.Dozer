import { BrowserWindow } from 'electron'
import type { DozerApi } from '../../shared/contracts'
import { emitEvent } from '../ipc/registry'
import { chatFolder } from '../sessions/chat'
import { dozerHome } from '../platform/paths'
import { getProfileStore } from '../profiles/instance'
import { sessionManager } from '../sessions/singleton'
import { makeHome } from './home'
import { operatorStore } from './instance'
import { emitMemoryChanged } from './memory/instance'
import { pauseSchedulesOf, spacesOfUser } from './reach/instance'
import { createOperatorService } from './service'

let instance: DozerApi['operators'] | undefined

/** Slice 210: the one `operators` API of the running app, on the real store, profiles and session manager; built on the first call. Tests build their own with `createOperatorService`. */
export function operatorService(): DozerApi['operators'] {
  instance ??= createOperatorService({
    store: operatorStore(),
    getProfile: (id) => getProfileStore().get(id),
    getAccount: (id) => getProfileStore().getAccount(id),
    sessions: { list: () => sessionManager().list(), start: (request) => sessionManager().start(request) },
    chatFolder: () => chatFolder(),
    dozerHome: () => dozerHome(),
    makeHome: (id) => makeHome(id),
    emit: (operators) => emitEvent(() => BrowserWindow.getAllWindows(), 'operators:changed', operators),
    emitMemory: (id) => emitMemoryChanged(id),
    spaces: () => spacesOfUser(),
    pauseSchedules: (id) => pauseSchedulesOf(id)
  })
  return instance
}
